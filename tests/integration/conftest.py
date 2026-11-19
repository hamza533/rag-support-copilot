from __future__ import annotations

import subprocess
import sys
import uuid
from collections.abc import AsyncIterator
from typing import Any

import httpx
import pytest
from sqlalchemy import text

from app.config import get_settings
from app.db import get_engine, session_scope
from app.jobs import Job, claim, enqueue, run_one
from app.models import Source, Upload

TABLES = (
    "rate_counters, sessions, users, leads, messages, conversations, jobs, chunks, sources, uploads"
)


def pytest_collection_modifyitems(items: list[pytest.Item]) -> None:
    for item in items:
        if "integration" in str(item.fspath):
            item.add_marker(pytest.mark.integration)


@pytest.fixture(scope="session")
async def db_ready() -> AsyncIterator[None]:
    try:
        async with get_engine().connect() as conn:
            await conn.execute(text("SELECT 1"))
    except Exception as exc:  # pragma: no cover - depends on environment
        pytest.skip(f"no test database at DATABASE_URL ({type(exc).__name__})")
    subprocess.run([sys.executable, "-m", "alembic", "upgrade", "head"], check=True)
    import app.handlers  # noqa: F401  (register job handlers)

    yield


@pytest.fixture
async def db(db_ready: None) -> AsyncIterator[None]:
    async with session_scope() as session:
        await session.execute(text(f"TRUNCATE {TABLES} CASCADE"))
    yield


@pytest.fixture
def settings(monkeypatch: pytest.MonkeyPatch) -> Any:
    """Mutable settings; monkeypatch.setattr(settings, ...) is undone after each test."""
    return get_settings()


@pytest.fixture
async def client(db: None) -> AsyncIterator[httpx.AsyncClient]:
    from app.main import app

    transport = httpx.ASGITransport(app=app, client=("10.0.0.1", 1234))
    async with httpx.AsyncClient(transport=transport, base_url="http://test") as c:
        yield c


async def add_markdown_source(text_body: str, uri: str, filename: str = "doc.md") -> uuid.UUID:
    async with session_scope() as session:
        upload = Upload(
            filename=filename, kind="md", size_bytes=len(text_body), data=text_body.encode()
        )
        session.add(upload)
        await session.flush()
        src = Source(
            type="md", uri=uri, title=filename, active_version=0, chunk_count=0, upload_id=upload.id
        )
        session.add(src)
        await session.flush()
        await enqueue(session, "upload", source_id=src.id)
        return src.id


async def run_jobs(worker_id: str = "test-worker", limit: int = 50) -> list[Job]:
    """Claim and run queued jobs until none are due."""
    done = []
    for _ in range(limit):
        job = await claim(worker_id)
        if job is None:
            break
        await run_one(job, worker_id)
        done.append(job)
    return done


def parse_sse(body: str) -> list[tuple[str, dict[str, Any]]]:
    import json

    events = []
    for block in body.strip().split("\n\n"):
        name, data = "", ""
        for line in block.splitlines():
            if line.startswith("event:"):
                name = line[6:].strip()
            elif line.startswith("data:"):
                data += line[5:].strip()
        if name:
            events.append((name, json.loads(data or "{}")))
    return events
