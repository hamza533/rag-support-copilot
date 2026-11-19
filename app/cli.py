"""Command line: create-admin, worker, seed.

python -m app.cli create-admin --email you@example.com [--role admin]
python -m app.cli worker
python -m app.cli seed [--reset] [--include-injection] [--no-wait]
"""

from __future__ import annotations

import argparse
import asyncio
import getpass
import os
import signal
import sys
import time
from pathlib import Path

from sqlalchemy import delete, select, text

from app.auth import hash_password
from app.config import get_settings
from app.db import dispose_engine, session_scope
from app.jobs import Worker, enqueue
from app.logging_setup import configure_logging
from app.models import Job, Source, Upload, User

ROOT = Path(__file__).resolve().parent.parent
CORPUS = ROOT / "sample_data" / "corpus"
INJECTION = ROOT / "sample_data" / "injection"
DOCS_BASE = "https://fastapi.tiangolo.com/"


async def create_admin(email: str, role: str, password: str | None) -> None:
    password = password or os.environ.get("ADMIN_PASSWORD")
    if not password:
        password = getpass.getpass("Password (min 12 characters): ")
        if password != getpass.getpass("Repeat password: "):
            sys.exit("Passwords don't match.")
    if len(password) < 12:
        sys.exit("Password must be at least 12 characters.")
    email = email.strip().lower()
    async with session_scope() as session:
        user = await session.scalar(select(User).where(User.email == email))
        if user is None:
            session.add(
                User(email=email, password_hash=hash_password(password), role=role, is_active=True)
            )
            print(f"Created {role} {email}")
        else:
            user.password_hash, user.role, user.is_active = hash_password(password), role, True
            print(f"Updated {email}: new password, role {role}")
    await dispose_engine()


async def run_worker() -> None:
    configure_logging(get_settings().log_level)
    import app.handlers  # noqa: F401

    worker = Worker()
    loop = asyncio.get_running_loop()
    stop = asyncio.Event()
    for sig in (signal.SIGTERM, signal.SIGINT):
        try:
            loop.add_signal_handler(sig, stop.set)
        except NotImplementedError:  # Windows dev shells
            signal.signal(sig, lambda *_: stop.set())
    task = asyncio.create_task(worker.run())
    await stop.wait()
    await worker.stop()  # graceful: finish or release the in-flight job
    task.cancel()
    try:
        await task
    except asyncio.CancelledError:
        pass
    await dispose_engine()


def canonical_url(md: Path) -> str:
    """sample_data/corpus/tutorial/first-steps.md -> https://fastapi.tiangolo.com/tutorial/first-steps/"""
    rel = md.relative_to(CORPUS).with_suffix("").as_posix()
    if rel == "index":
        return DOCS_BASE
    if rel.endswith("/index"):
        rel = rel[: -len("/index")]
    return f"{DOCS_BASE}{rel}/"


async def seed(reset: bool, include_injection: bool, wait: bool) -> None:
    configure_logging(get_settings().log_level)
    files = sorted(CORPUS.rglob("*.md"))
    if include_injection:
        files += sorted(INJECTION.glob("*.md"))
    if not files:
        sys.exit(f"No sample documents in {CORPUS}")
    async with session_scope() as session:
        if reset:
            await session.execute(delete(Source))
            await session.execute(delete(Upload))
            print("Removed existing sources.")
        job_ids = []
        for path in files:
            data = path.read_bytes()
            if path.is_relative_to(CORPUS):
                uri = canonical_url(path)
            else:
                uri = f"https://example.com/{path.stem}/"  # synthetic page for the injection test
            upload = Upload(filename=path.name, kind="md", size_bytes=len(data), data=data)
            session.add(upload)
            await session.flush()
            src = await session.scalar(select(Source).where(Source.uri == uri))
            if src is None:
                src = Source(
                    type="md",
                    uri=uri,
                    title=path.stem,
                    active_version=0,
                    chunk_count=0,
                    upload_id=upload.id,
                )
                session.add(src)
                await session.flush()
            else:
                old = src.upload_id
                src.upload_id = upload.id
                await session.flush()
                if old:
                    await session.execute(delete(Upload).where(Upload.id == old))
            job = await enqueue(session, "upload", source_id=src.id)
            job_ids.append(job.id)
    print(f"Queued {len(job_ids)} documents for ingestion.")
    if not wait:
        await dispose_engine()
        return

    worker: Worker | None = None
    task: asyncio.Task[None] | None = None
    if get_settings().worker_mode != "embedded" or os.environ.get("SEED_INLINE_WORKER") == "1":
        import app.handlers  # noqa: F401

        worker = Worker()
        task = asyncio.create_task(worker.run())
    start = time.monotonic()
    while True:
        async with session_scope() as session:
            rows = (
                await session.execute(
                    select(Job.status, text("count(*)"))
                    .where(Job.id.in_(job_ids))
                    .group_by(Job.status)
                )
            ).all()
        counts = {status: int(n) for status, n in rows}
        done = counts.get("succeeded", 0) + counts.get("failed", 0)
        print(f"  {done}/{len(job_ids)} done ({counts})", flush=True)
        if done >= len(job_ids):
            break
        if time.monotonic() - start > 3600:
            print("Timed out waiting for ingestion.")
            break
        await asyncio.sleep(3)
    if worker is not None and task is not None:
        await worker.stop()
        task.cancel()
    await dispose_engine()
    if counts.get("failed"):
        sys.exit(f"{counts['failed']} documents failed; see the Jobs page or the jobs table.")
    print("Seed complete.")


def main() -> None:
    p = argparse.ArgumentParser(prog="python -m app.cli")
    sub = p.add_subparsers(dest="cmd", required=True)
    ca = sub.add_parser("create-admin", help="create or reset an admin/editor user")
    ca.add_argument("--email", required=True)
    ca.add_argument("--role", choices=["admin", "editor"], default="admin")
    ca.add_argument("--password", help="omit to be prompted (or set ADMIN_PASSWORD)")
    sub.add_parser("worker", help="run the job worker (WORKER_MODE=separate)")
    sd = sub.add_parser("seed", help="load the demo corpus")
    sd.add_argument("--reset", action="store_true", help="delete all sources first")
    sd.add_argument(
        "--include-injection",
        action="store_true",
        help="also load the prompt-injection test page (used by the eval)",
    )
    sd.add_argument("--no-wait", action="store_true", help="queue jobs and exit")
    args = p.parse_args()
    if args.cmd == "create-admin":
        asyncio.run(create_admin(args.email, args.role, args.password))
    elif args.cmd == "worker":
        asyncio.run(run_worker())
    elif args.cmd == "seed":
        asyncio.run(seed(args.reset, args.include_injection, not args.no_wait))


if __name__ == "__main__":
    main()
