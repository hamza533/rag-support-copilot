"""Postgres-backed job queue and worker.

- Workers claim jobs with `SELECT ... FOR UPDATE SKIP LOCKED`, so many workers never collide.
- A claimed job holds a lease (`lease_expires_at`) that a heartbeat renews. If the worker dies
  (crash, OOM, Render free instance going to sleep), the lease expires and the next claim picks
  the job up again. Work is written so a re-run is safe (see app/ingest.py).
- Failures retry with exponential backoff and jitter. After `max_attempts` the job ends in
  `failed`, the dead-letter status, with its last error kept for the admin UI.
- On shutdown the worker stops claiming, lets the in-flight job finish within a grace period,
  and otherwise releases it back to the queue.
"""

from __future__ import annotations

import asyncio
import contextlib
import logging
import os
import socket
import uuid
from collections.abc import Awaitable, Callable
from datetime import UTC, datetime, timedelta
from typing import Any

from sqlalchemy import select, text
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.config import get_settings
from app.db import session_scope
from app.logging_setup import job_id_var
from app.models import Job
from app.retry import backoff_delay

log = logging.getLogger(__name__)


class JobLostError(RuntimeError):
    """The lease was taken over by another worker; stop without writing results."""


class PermanentJobError(RuntimeError):
    """An error that retrying cannot fix (bad input). Goes straight to the dead-letter status."""


def now() -> datetime:
    return datetime.now(UTC)


async def enqueue(
    session: AsyncSession,
    kind: str,
    *,
    source_id: uuid.UUID | None = None,
    payload: dict[str, Any] | None = None,
    idempotency_key: str | None = None,
    max_attempts: int | None = None,
) -> Job:
    """Add a job. Returns the existing job if the idempotency key or the
    one-active-job-per-source rule says this work is already queued."""
    if source_id is not None:
        active = await session.scalar(
            select(Job).where(Job.source_id == source_id, Job.status.in_(("queued", "running")))
        )
        if active is not None:
            return active
    if idempotency_key:
        existing = await session.scalar(select(Job).where(Job.idempotency_key == idempotency_key))
        if existing is not None:
            return existing
    job = Job(
        kind=kind,
        source_id=source_id,
        payload=payload or {},
        idempotency_key=idempotency_key,
        max_attempts=max_attempts or get_settings().job_max_attempts,
        status="queued",
        progress=0,
        attempts=0,
        progress_note="queued",
    )
    session.add(job)
    try:
        async with session.begin_nested():
            await session.flush()
    except IntegrityError:
        # A concurrent request inserted the same job first; return that one.
        if idempotency_key:
            found = await session.scalar(select(Job).where(Job.idempotency_key == idempotency_key))
        else:
            found = await session.scalar(
                select(Job).where(Job.source_id == source_id, Job.status.in_(("queued", "running")))
            )
        if found is None:
            raise
        return found
    return job


CLAIM_SQL = text(
    """
    WITH candidate AS (
        SELECT id FROM jobs
        WHERE (status = 'queued' AND run_after <= now())
           OR (status = 'running' AND lease_expires_at < now())
        ORDER BY run_after, created_at
        FOR UPDATE SKIP LOCKED
        LIMIT 1
    )
    UPDATE jobs j SET
        status = 'running',
        attempts = j.attempts + 1,
        locked_by = :worker,
        lease_expires_at = now() + make_interval(secs => :lease),
        started_at = coalesce(j.started_at, now()),
        progress_note = CASE WHEN j.status = 'running'
                             THEN 'recovered after worker lease expired'
                             ELSE 'started' END
    FROM candidate WHERE j.id = candidate.id
    RETURNING j.id
    """
)


async def claim(worker_id: str) -> Job | None:
    lease = get_settings().job_lease_s
    async with session_scope() as session:
        job_id = await session.scalar(CLAIM_SQL, {"worker": worker_id, "lease": lease})
        if job_id is None:
            return None
        job = await session.get(Job, job_id)
        if job is not None and job.attempts > job.max_attempts:
            # Reclaimed after too many crashes: dead-letter it instead of running again.
            job.status = "failed"
            job.error = (job.error or "") + "\nexceeded max attempts (worker kept dying)"
            job.finished_at = now()
            job.locked_by = None
            return None
        return job


class JobContext:
    """Passed to handlers: progress reporting and lease ownership checks."""

    def __init__(self, job: Job, worker_id: str) -> None:
        self.job_id = job.id
        self.kind = job.kind
        self.source_id = job.source_id
        self.payload = dict(job.payload or {})
        self.attempt = job.attempts
        self.worker_id = worker_id

    async def progress(self, pct: int, note: str = "") -> None:
        """Report progress. Raises JobLostError if another worker took the job over."""
        async with session_scope() as session:
            result = await session.execute(
                text(
                    "UPDATE jobs SET progress = :p, progress_note = :n "
                    "WHERE id = :id AND locked_by = :w"
                ),
                {
                    "p": max(0, min(100, pct)),
                    "n": note[:500],
                    "id": self.job_id,
                    "w": self.worker_id,
                },
            )
            if getattr(result, "rowcount", 1) == 0:
                raise JobLostError(f"job {self.job_id} is no longer owned by {self.worker_id}")

    async def assert_owner(self, session: AsyncSession) -> None:
        """Lock the job row and confirm this worker still owns it. Call inside the
        transaction that publishes results, so a stale worker can never publish."""
        owner = await session.scalar(
            text("SELECT locked_by FROM jobs WHERE id = :id FOR UPDATE"), {"id": self.job_id}
        )
        if owner != self.worker_id:
            raise JobLostError(f"job {self.job_id} is now owned by {owner}")


Handler = Callable[[JobContext], Awaitable[None]]
HANDLERS: dict[str, Handler] = {}


def handler(kind: str) -> Callable[[Handler], Handler]:
    def register(fn: Handler) -> Handler:
        HANDLERS[kind] = fn
        return fn

    return register


async def _heartbeat(job_id: uuid.UUID, worker_id: str, lost: asyncio.Event) -> None:
    lease = get_settings().job_lease_s
    while True:
        await asyncio.sleep(max(1.0, lease / 3))
        try:
            async with session_scope() as session:
                renewed = await session.scalar(
                    text(
                        "UPDATE jobs SET lease_expires_at = now() + make_interval(secs => :l) "
                        "WHERE id = :id AND locked_by = :w AND status = 'running' RETURNING id"
                    ),
                    {"l": lease, "id": job_id, "w": worker_id},
                )
            if renewed is None:
                lost.set()
                return
        except Exception:
            log.exception("heartbeat_failed", extra={"job_id": str(job_id)})


async def _finish(job_id: uuid.UUID, worker_id: str, **fields: Any) -> None:
    async with session_scope() as session:
        job = await session.get(Job, job_id, with_for_update=True)
        if job is None or job.locked_by != worker_id:
            return
        for k, v in fields.items():
            setattr(job, k, v)
        job.locked_by = None
        job.lease_expires_at = None


async def run_one(job: Job, worker_id: str) -> None:
    ctx = JobContext(job, worker_id)
    token = job_id_var.set(str(job.id))
    lost = asyncio.Event()
    hb = asyncio.create_task(_heartbeat(job.id, worker_id, lost))
    try:
        fn = HANDLERS.get(job.kind)
        if fn is None:
            raise PermanentJobError(f"no handler for job kind {job.kind!r}")
        log.info("job_started", extra={"kind": job.kind, "attempt": job.attempts})
        await fn(ctx)
        await _finish(
            job.id,
            worker_id,
            status="succeeded",
            progress=100,
            finished_at=now(),
            error=None,
            progress_note="done",
        )
        log.info("job_succeeded", extra={"kind": job.kind})
    except asyncio.CancelledError:
        # Shutdown: hand the job back untouched (attempt not counted).
        await _finish(
            job.id,
            worker_id,
            status="queued",
            attempts=max(0, job.attempts - 1),
            progress_note="released on shutdown",
        )
        raise
    except JobLostError:
        log.warning("job_lost", extra={"kind": job.kind})
    except Exception as exc:
        permanent = isinstance(exc, PermanentJobError)
        msg = f"{type(exc).__name__}: {exc}"[:2000]
        if permanent or job.attempts >= job.max_attempts:
            await _finish(
                job.id,
                worker_id,
                status="failed",
                error=msg,
                finished_at=now(),
                progress_note="failed (dead-letter)",
            )
            log.error("job_dead_lettered", extra={"kind": job.kind, "error": msg})
        else:
            delay = 5 + backoff_delay(job.attempts, base=5.0, cap=600.0)
            await _finish(
                job.id,
                worker_id,
                status="queued",
                error=msg,
                run_after=now() + timedelta(seconds=delay),
                progress_note=f"retrying in {int(delay)}s (attempt {job.attempts})",
            )
            log.warning("job_retry", extra={"kind": job.kind, "error": msg, "delay_s": int(delay)})
    finally:
        hb.cancel()
        with contextlib.suppress(asyncio.CancelledError):
            await hb
        job_id_var.reset(token)


class Worker:
    def __init__(self, worker_id: str | None = None) -> None:
        self.worker_id = worker_id or f"{socket.gethostname()}:{os.getpid()}:{uuid.uuid4().hex[:6]}"
        self._stopping = asyncio.Event()
        self._current: asyncio.Task[None] | None = None
        self._last_maintenance = datetime.min.replace(tzinfo=UTC)

    async def _maybe_schedule_maintenance(self) -> None:
        if now() - self._last_maintenance < timedelta(minutes=30):
            return
        self._last_maintenance = now()
        hour_key = now().strftime("%Y%m%d%H")
        try:
            async with session_scope() as session:
                await enqueue(session, "purge", idempotency_key=f"purge:{hour_key}", max_attempts=3)
        except Exception:
            log.exception("maintenance_enqueue_failed")

    async def run(self) -> None:
        import app.handlers  # noqa: F401  (registers job handlers)

        poll = get_settings().job_poll_s
        log.info("worker_started", extra={"worker_id": self.worker_id})
        while not self._stopping.is_set():
            await self._maybe_schedule_maintenance()
            try:
                job = await claim(self.worker_id)
            except Exception:
                log.exception("claim_failed")
                job = None
            if job is None:
                with contextlib.suppress(TimeoutError):
                    await asyncio.wait_for(self._stopping.wait(), timeout=poll)
                continue
            self._current = asyncio.create_task(run_one(job, self.worker_id))
            try:
                await self._current
            except asyncio.CancelledError:
                if not self._stopping.is_set():
                    raise  # the worker itself was cancelled
            finally:
                self._current = None
        log.info("worker_stopped", extra={"worker_id": self.worker_id})

    async def stop(self) -> None:
        """Graceful shutdown: let the current job finish, or release it after the grace period."""
        self._stopping.set()
        current = self._current
        if current is not None and not current.done():
            done, _ = await asyncio.wait({current}, timeout=get_settings().shutdown_grace_s)
            if not done:
                current.cancel()
                with contextlib.suppress(asyncio.CancelledError):
                    await current
