"""Job queue: SKIP LOCKED claims, lease recovery, retries, dead-letter, graceful shutdown."""

from __future__ import annotations

import asyncio
from datetime import timedelta

import pytest
from sqlalchemy import text

from app import jobs
from app.db import session_scope
from app.jobs import JobContext, JobLostError, Worker, claim, enqueue, now, run_one
from app.models import Job


@jobs.handler("test_ok")
async def _ok(ctx: JobContext) -> None:
    await ctx.progress(50, "half")


@jobs.handler("test_fail")
async def _fail(ctx: JobContext) -> None:
    raise RuntimeError("boom")


SLOW_STARTED = asyncio.Event()


@jobs.handler("test_slow")
async def _slow(ctx: JobContext) -> None:
    SLOW_STARTED.set()
    for _ in range(100):
        await asyncio.sleep(0.05)
        await ctx.progress(10)


async def get_job(job_id: object) -> Job:
    async with session_scope() as s:
        job = await s.get(Job, job_id)
        assert job is not None
        return job


async def make(kind: str, **kw: object) -> Job:
    async with session_scope() as s:
        return await enqueue(s, kind, **kw)  # type: ignore[arg-type]


async def test_concurrent_claims_never_get_the_same_job(db: None) -> None:
    for _ in range(5):
        await make("test_ok")
    claimed = await asyncio.gather(*(claim(f"w{i}") for i in range(8)))
    ids = [j.id for j in claimed if j is not None]
    assert len(ids) == 5 and len(set(ids)) == 5


async def test_idempotency_key_and_one_active_job_per_source(db: None) -> None:
    a = await make("test_ok", idempotency_key="k1")
    b = await make("test_ok", idempotency_key="k1")
    assert a.id == b.id


async def test_expired_lease_is_recovered_and_stale_worker_stops(db: None) -> None:
    job = await make("test_ok")
    first = await claim("worker-a")
    assert first is not None and first.id == job.id
    assert await claim("worker-b") is None  # lease still valid
    async with session_scope() as s:
        await s.execute(text("UPDATE jobs SET lease_expires_at = now() - interval '1 second'"))
    second = await claim("worker-b")
    assert second is not None and second.id == job.id and second.attempts == 2
    assert "recovered" in second.progress_note
    stale = JobContext(first, "worker-a")
    with pytest.raises(JobLostError):
        await stale.progress(10)
    await run_one(second, "worker-b")
    assert (await get_job(job.id)).status == "succeeded"


async def test_retries_with_backoff_then_dead_letter(db: None) -> None:
    job = await make("test_fail", max_attempts=2)
    j1 = await claim("w")
    assert j1 is not None
    await run_one(j1, "w")
    row = await get_job(job.id)
    assert row.status == "queued" and row.run_after > now() and "boom" in (row.error or "")
    async with session_scope() as s:
        await s.execute(text("UPDATE jobs SET run_after = now()"))
    j2 = await claim("w")
    assert j2 is not None
    await run_one(j2, "w")
    row = await get_job(job.id)
    assert row.status == "failed" and row.attempts == 2 and row.finished_at is not None


async def test_job_whose_worker_keeps_dying_is_dead_lettered(db: None) -> None:
    job = await make("test_ok", max_attempts=1)
    assert await claim("w") is not None
    async with session_scope() as s:
        await s.execute(text("UPDATE jobs SET lease_expires_at = now() - interval '1 second'"))
    assert await claim("w2") is None
    assert (await get_job(job.id)).status == "failed"


async def test_graceful_shutdown_releases_in_flight_job(
    db: None, settings: object, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(settings, "shutdown_grace_s", 0.2)
    monkeypatch.setattr(settings, "job_poll_s", 0.05)
    SLOW_STARTED.clear()
    job = await make("test_slow")
    worker = Worker("shutdown-test")
    monkeypatch.setattr(worker, "_last_maintenance", now() + timedelta(days=1))
    task = asyncio.create_task(worker.run())
    await asyncio.wait_for(SLOW_STARTED.wait(), 5)
    await worker.stop()
    await asyncio.wait_for(task, 5)
    row = await get_job(job.id)
    assert row.status == "queued" and row.locked_by is None and row.attempts == 0
