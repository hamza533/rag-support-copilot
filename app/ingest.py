"""Ingestion: load -> parse -> chunk -> embed -> write new version -> atomic swap.

Safe re-indexing:
1. New chunks are written under `version = N+1`. Retrieval only reads `active_version`, so
   these rows are invisible while they are being written.
2. One transaction switches `sources.active_version` to N+1 and deletes every other version.
3. Any failure before step 2 (crawl error, embedding quota, worker killed) leaves version N
   live. Leftover rows of an abandoned version are cleaned up at the start of the next run.
"""

from __future__ import annotations

import asyncio
import hashlib
import logging
import uuid
from dataclasses import dataclass

from sqlalchemy import delete, func, select, text

from app import llm
from app.chunking import ChunkDraft, chunk_sections, embedding_text
from app.config import get_settings
from app.crawl import CrawlBlockedError, CrawlError, crawl
from app.db import session_scope
from app.jobs import JobContext, PermanentJobError
from app.models import Chunk, Source, Upload
from app.parse import ParsedDoc, UnsupportedFileError, parse_bytes

log = logging.getLogger(__name__)

INSERT_BATCH = 100


class SourceChangedError(RuntimeError):
    """The source's file was replaced while it was being indexed; index the new one."""


@dataclass
class DocDrafts:
    title: str
    drafts: list[ChunkDraft]


async def _load_documents(source: Source, ctx: JobContext | None) -> list[DocDrafts]:
    s = get_settings()
    docs: list[ParsedDoc] = []
    if source.type == "url":

        async def on_progress(done: int, limit: int, url: str) -> None:
            if ctx:
                await ctx.progress(int(5 + 40 * done / max(1, limit)), f"crawled {done} pages")

        try:
            pages = await crawl(source.uri, max_pages=source.max_pages, on_progress=on_progress)
        except CrawlBlockedError as exc:
            raise PermanentJobError(str(exc)) from exc
        except CrawlError as exc:
            raise RuntimeError(str(exc)) from exc  # retryable: sites go down temporarily
        docs = [p.doc for p in pages]
    else:
        if source.upload_id is None:
            raise PermanentJobError("source has no uploaded file")
        async with session_scope() as session:
            upload = await session.get(Upload, source.upload_id)
            if upload is None:
                raise PermanentJobError("uploaded file is missing")
            data, filename, kind = upload.data, upload.filename, upload.kind
        page_or_url = source.uri if source.uri.startswith(("http://", "https://")) else ""
        try:
            doc = await asyncio.to_thread(parse_bytes, data, kind, filename, page_or_url)
        except UnsupportedFileError as exc:
            raise PermanentJobError(str(exc)) from exc
        if kind == "pdf":
            for sec in doc.sections:
                sec.page_or_url = f"{filename}, {sec.page_or_url}"
        elif not page_or_url:
            for sec in doc.sections:
                sec.page_or_url = filename
        docs = [doc]
    out = [
        DocDrafts(d.title, chunk_sections(d.sections, s.chunk_tokens, s.chunk_overlap_tokens))
        for d in docs
    ]
    if not any(d.drafts for d in out):
        raise PermanentJobError("no text could be extracted from this source")
    return out


async def ingest_source(source_id: uuid.UUID, ctx: JobContext | None = None) -> int:
    """(Re-)index one source. Returns the new chunk count."""
    async with session_scope() as session:
        source = await session.get(Source, source_id)
        if source is None:
            raise PermanentJobError("source was deleted")
        session.expunge(source)
        # Clean rows left by an abandoned earlier attempt (never the live version).
        await session.execute(
            delete(Chunk).where(
                Chunk.source_id == source_id, Chunk.version != source.active_version
            )
        )
        max_version = await session.scalar(
            select(func.coalesce(func.max(Chunk.version), 0)).where(Chunk.source_id == source_id)
        )
        new_version = max(int(max_version or 0), source.active_version) + 1
        # Reuse embeddings of unchanged chunks: saves free-tier embedding quota on re-crawls.
        rows = await session.execute(
            select(Chunk.text_hash, Chunk.embedding).where(
                Chunk.source_id == source_id, Chunk.version == source.active_version
            )
        )
        reuse = {h: list(e) for h, e in rows.all()}

    if ctx:
        await ctx.progress(5, "loading content")
    docs = await _load_documents(source, ctx)
    all_drafts = [(d.title, dr) for d in docs for dr in d.drafts]
    content_hash = hashlib.sha256(
        "\n".join(dr.text_hash for _, dr in all_drafts).encode()
    ).hexdigest()

    to_embed = [
        (i, embedding_text(t, dr))
        for i, (t, dr) in enumerate(all_drafts)
        if dr.text_hash not in reuse
    ]
    vectors: dict[int, list[float]] = {}
    batch = get_settings().embed_batch_size
    for start in range(0, len(to_embed), batch):
        part = to_embed[start : start + batch]
        embedded = await llm.embed([t for _, t in part], task="document")
        vectors.update({i: v for (i, _), v in zip(part, embedded, strict=True)})
        if ctx:
            done = min(len(to_embed), start + batch)
            await ctx.progress(
                50 + int(40 * done / max(1, len(to_embed))),
                f"embedded {done}/{len(to_embed)} chunks",
            )

    # Write the new version in batches; invisible to retrieval until the swap.
    for start in range(0, len(all_drafts), INSERT_BATCH):
        async with session_scope() as session:
            for i, (title, dr) in enumerate(all_drafts[start : start + INSERT_BATCH], start):
                session.add(
                    Chunk(
                        source_id=source_id,
                        version=new_version,
                        ordinal=i,
                        title=title,
                        text=dr.text,
                        text_hash=dr.text_hash,
                        heading_path=dr.heading_path,
                        page_or_url=dr.page_or_url,
                        token_count=dr.token_count,
                        embedding=vectors.get(i) or reuse[dr.text_hash],
                    )
                )
    if ctx:
        await ctx.progress(95, "publishing new version")

    # Atomic swap: one transaction flips the active version and drops the old one.
    async with session_scope() as session:
        if ctx:
            await ctx.assert_owner(session)
        locked = await session.get(Source, source_id, with_for_update=True)
        if locked is None:
            raise PermanentJobError("source was deleted during ingestion")
        if locked.upload_id != source.upload_id:
            raise SourceChangedError("a new file was uploaded during ingestion")
        written = await session.scalar(
            select(func.count())
            .select_from(Chunk)
            .where(Chunk.source_id == source_id, Chunk.version == new_version)
        )
        if written != len(all_drafts):
            raise RuntimeError(f"expected {len(all_drafts)} new chunks, found {written}")
        locked.active_version = new_version
        locked.chunk_count = len(all_drafts)
        locked.content_hash = content_hash
        locked.ingested_at = func.now()
        if docs and (len(docs) == 1 or not locked.title):
            locked.title = docs[0].title[:300]
        await session.execute(
            delete(Chunk).where(Chunk.source_id == source_id, Chunk.version != new_version)
        )
    log.info(
        "source_indexed",
        extra={"source_id": str(source_id), "version": new_version, "chunks": len(all_drafts)},
    )
    return len(all_drafts)


async def active_chunk_total() -> int:
    async with session_scope() as session:
        n = await session.scalar(
            text(
                "SELECT count(*) FROM chunks c JOIN sources s ON s.id = c.source_id "
                "AND c.version = s.active_version"
            )
        )
        return int(n or 0)
