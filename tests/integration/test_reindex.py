"""Safe re-indexing: failures keep the previous version live; success swaps atomically."""

from __future__ import annotations

import uuid
from typing import Any

import pytest
from sqlalchemy import func, select

from app import ingest
from app.crawl import CrawlError
from app.db import session_scope
from app.jobs import JobContext, JobLostError, enqueue
from app.models import Chunk, Job, Source, Upload
from app.retrieve import retrieve
from tests.integration.conftest import add_markdown_source, run_jobs

V1 = "# Pricing\n\nThe starter plan includes webhooks and costs nothing.\n"
V2 = "# Pricing\n\nThe starter plan now includes analytics dashboards.\n"


async def chunk_versions(source_id: uuid.UUID) -> dict[int, int]:
    async with session_scope() as s:
        rows = (
            await s.execute(
                select(Chunk.version, func.count())
                .where(Chunk.source_id == source_id)
                .group_by(Chunk.version)
            )
        ).all()
    return {v: n for v, n in rows}


async def get_source(source_id: uuid.UUID) -> Source:
    async with session_scope() as s:
        src = await s.get(Source, source_id)
        assert src is not None
        return src


async def replace_upload(source_id: uuid.UUID, body: str) -> None:
    async with session_scope() as s:
        up = Upload(filename="doc.md", kind="md", size_bytes=len(body), data=body.encode())
        s.add(up)
        await s.flush()
        src = await s.get(Source, source_id)
        assert src is not None
        src.upload_id = up.id


async def top_text(query: str) -> str:
    async with session_scope() as s:
        r = await retrieve(s, query, mode="hybrid")
    return r.hits[0].text if r.hits else ""


async def test_successful_reindex_swaps_atomically(db: None) -> None:
    sid = await add_markdown_source(V1, "https://docs.test/pricing/")
    await run_jobs()
    assert (await get_source(sid)).active_version == 1
    assert "webhooks" in await top_text("starter plan")

    await replace_upload(sid, V2)
    async with session_scope() as s:
        await enqueue(s, "upload", source_id=sid)
    await run_jobs()
    src = await get_source(sid)
    assert src.active_version == 2
    assert await chunk_versions(sid) == {2: src.chunk_count}  # old version deleted
    assert "analytics" in await top_text("starter plan")


async def test_failed_embedding_keeps_previous_version(
    db: None, monkeypatch: pytest.MonkeyPatch
) -> None:
    sid = await add_markdown_source(V1, "https://docs.test/pricing/")
    await run_jobs()
    await replace_upload(sid, V2)

    async def broken_embed(*_: Any, **__: Any) -> list[list[float]]:
        raise RuntimeError("quota exceeded")

    monkeypatch.setattr(ingest.llm, "embed", broken_embed)
    async with session_scope() as s:
        job = await enqueue(s, "upload", source_id=sid)
        job_id = job.id
    await run_jobs()
    monkeypatch.undo()  # embeddings work again for the retrieval check below
    async with session_scope() as s:
        job_row = await s.get(Job, job_id)
        assert job_row is not None
        assert job_row.status == "queued" and "quota exceeded" in (job_row.error or "")
    src = await get_source(sid)
    assert src.active_version == 1
    assert "webhooks" in await top_text("starter plan")


async def test_failed_recrawl_keeps_previous_version(
    db: None, monkeypatch: pytest.MonkeyPatch
) -> None:
    async def fake_crawl(url: str, **_: Any) -> list[Any]:
        from app.crawl import Page
        from app.parse import parse_markdown

        return [Page(url, parse_markdown(V1, page_or_url=url))]

    monkeypatch.setattr(ingest, "crawl", fake_crawl)
    async with session_scope() as s:
        src = Source(
            type="url",
            uri="https://site.test/",
            title="",
            active_version=0,
            chunk_count=0,
            max_pages=5,
        )
        s.add(src)
        await s.flush()
        sid = src.id
        await enqueue(s, "ingest", source_id=sid)
    await run_jobs()
    assert (await get_source(sid)).active_version == 1

    async def failing_crawl(url: str, **_: Any) -> list[Any]:
        raise CrawlError("could not fetch start URL: connection refused")

    monkeypatch.setattr(ingest, "crawl", failing_crawl)
    async with session_scope() as s:
        await enqueue(s, "recrawl", source_id=sid)
    await run_jobs()
    src_after = await get_source(sid)
    assert src_after.active_version == 1
    assert set((await chunk_versions(sid)).keys()) == {1}
    assert "webhooks" in await top_text("starter plan webhooks")


async def test_killed_worker_mid_ingest_does_not_corrupt_index(db: None) -> None:
    """A worker that wrote new chunks but lost its lease (crash / sleep) never publishes.
    The next run cleans its leftovers and swaps cleanly."""
    sid = await add_markdown_source(V1, "https://docs.test/pricing/")
    await run_jobs()
    await replace_upload(sid, V2)

    class StaleCtx(JobContext):
        def __init__(self) -> None:
            self.job_id, self.worker_id, self.payload, self.attempt = uuid.uuid4(), "dead", {}, 1

        async def progress(self, pct: int, note: str = "") -> None:
            return None

        async def assert_owner(self, session: Any) -> None:
            raise JobLostError("lease expired")

    with pytest.raises(JobLostError):
        await ingest.ingest_source(sid, StaleCtx())
    versions = await chunk_versions(sid)
    assert 1 in versions and 2 in versions  # v2 rows written but never published
    assert (await get_source(sid)).active_version == 1
    assert "webhooks" in await top_text("starter plan")

    async with session_scope() as s:
        await enqueue(s, "upload", source_id=sid)
    await run_jobs()
    src = await get_source(sid)
    assert src.active_version == 2  # the abandoned v2 rows were dropped and rewritten
    assert set((await chunk_versions(sid)).keys()) == {2}
    assert "analytics" in await top_text("starter plan")
