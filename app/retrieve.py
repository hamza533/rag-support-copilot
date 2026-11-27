"""Hybrid retrieval: pgvector cosine + Postgres full-text, merged with Reciprocal Rank Fusion.

Only chunks of each source's `active_version` are visible.
"""

from __future__ import annotations

import time
import uuid
from dataclasses import dataclass, field
from typing import Literal

from sqlalchemy import bindparam, text
from sqlalchemy.ext.asyncio import AsyncSession

from app import llm
from app.config import get_settings

RRF_K = 60
Mode = Literal["vector", "hybrid"]

_ACTIVE = "JOIN sources s ON s.id = c.source_id AND c.version = s.active_version"

VECTOR_SQL = text(
    f"""
    SELECT c.id, 1 - (c.embedding <=> CAST(:q AS vector)) AS score
    FROM chunks c {_ACTIVE}
    ORDER BY c.embedding <=> CAST(:q AS vector)
    LIMIT :n
    """
)

# plainto_tsquery ANDs every word, which rarely matches a full question. OR-ing the terms
# lets ts_rank_cd reward chunks that match more of them (and exact tokens like error codes).
KEYWORD_SQL = text(
    f"""
    WITH q AS (
        SELECT to_tsquery('english',
            replace(plainto_tsquery('english', :q)::text, ' & ', ' | ')) AS query
    )
    SELECT c.id, ts_rank_cd(c.tsv, q.query) AS score
    FROM chunks c {_ACTIVE}, q
    WHERE q.query::text <> '' AND c.tsv @@ q.query
    ORDER BY score DESC
    LIMIT :n
    """
)

DETAIL_SQL = text(
    f"""
    SELECT c.id, c.source_id, c.title, c.text, c.heading_path, c.page_or_url,
           s.uri AS source_uri, s.type AS source_type,
           1 - (c.embedding <=> CAST(:q AS vector)) AS cosine
    FROM chunks c {_ACTIVE}
    WHERE c.id IN :ids
    """
).bindparams(bindparam("ids", expanding=True))


@dataclass
class Hit:
    chunk_id: uuid.UUID
    source_id: uuid.UUID
    title: str
    text: str
    heading_path: str
    page_or_url: str
    source_uri: str
    source_type: str
    cosine: float
    rrf: float = 0.0
    rerank_score: float | None = None

    @property
    def link(self) -> str | None:
        """A clickable URL for the citation, only ever from stored data."""
        for candidate in (self.page_or_url, self.source_uri):
            if candidate.startswith(("https://", "http://")):
                return candidate
        return None

    @property
    def location(self) -> str:
        return self.page_or_url or self.source_uri


@dataclass
class Retrieval:
    hits: list[Hit]
    best_score: float
    mode: str
    reranked: bool = False
    timings_ms: dict[str, int] = field(default_factory=dict)


def rrf_merge(ranked_lists: list[list[uuid.UUID]], k: int = RRF_K) -> dict[uuid.UUID, float]:
    scores: dict[uuid.UUID, float] = {}
    for ranked in ranked_lists:
        for rank, cid in enumerate(ranked, start=1):
            scores[cid] = scores.get(cid, 0.0) + 1.0 / (k + rank)
    return scores


def _vec_literal(v: list[float]) -> str:
    return "[" + ",".join(f"{x:.6f}" for x in v) + "]"


async def retrieve(
    session: AsyncSession,
    query: str,
    *,
    mode: Mode | None = None,
    top_k: int | None = None,
    rerank: bool | None = None,
    query_vector: list[float] | None = None,
) -> Retrieval:
    s = get_settings()
    mode = mode or s.retrieval_mode
    top_k = top_k or s.retrieval_top_k
    use_rerank = (s.reranker == "on") if rerank is None else rerank
    n = max(s.retrieval_candidates, top_k)
    timings: dict[str, int] = {}

    t0 = time.perf_counter()
    qv = query_vector or (await llm.embed([query], task="query"))[0]
    timings["embed"] = int((time.perf_counter() - t0) * 1000)
    q = _vec_literal(qv)

    t0 = time.perf_counter()
    await session.execute(text("SET LOCAL hnsw.ef_search = 100"))
    # The active-version join filters *after* the HNSW scan; while a source is re-indexed its
    # inactive rows would crowd out real hits. Iterative scans (pgvector >= 0.8) keep
    # scanning until LIMIT rows pass the filter, in exact distance order.
    await session.execute(text("SET LOCAL hnsw.iterative_scan = strict_order"))
    vec_rows = (await session.execute(VECTOR_SQL, {"q": q, "n": n})).all()
    ranked = [[r.id for r in vec_rows]]
    if mode == "hybrid":
        kw_rows = (await session.execute(KEYWORD_SQL, {"q": query, "n": n})).all()
        ranked.append([r.id for r in kw_rows])
    fused = rrf_merge(ranked)
    timings["search"] = int((time.perf_counter() - t0) * 1000)

    pool_size = max(top_k * 3, 20) if use_rerank else top_k
    candidate_ids = sorted(fused, key=lambda cid: fused[cid], reverse=True)[:pool_size]
    if not candidate_ids:
        return Retrieval([], 0.0, mode, use_rerank, timings)
    rows = (await session.execute(DETAIL_SQL, {"q": q, "ids": candidate_ids})).all()
    by_id = {
        r.id: Hit(
            r.id,
            r.source_id,
            r.title,
            r.text,
            r.heading_path,
            r.page_or_url,
            r.source_uri,
            r.source_type,
            float(r.cosine),
            fused[r.id],
        )
        for r in rows
    }
    hits = [by_id[cid] for cid in candidate_ids if cid in by_id]

    if use_rerank and hits:
        from app.rerank import rerank as do_rerank

        t0 = time.perf_counter()
        hits = await do_rerank(query, hits)
        timings["rerank"] = int((time.perf_counter() - t0) * 1000)
    hits = hits[:top_k]
    best = max((h.cosine for h in hits), default=0.0)
    return Retrieval(hits, best, mode, use_rerank, timings)
