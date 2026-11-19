"""Fixed-window rate limits stored in Postgres (works across API replicas, no Redis)."""

from __future__ import annotations

from fastapi import Request
from sqlalchemy import text

from app.config import get_settings
from app.db import session_scope

HIT_SQL = text(
    """
    INSERT INTO rate_counters (key, window_start, count)
    VALUES (:key, to_timestamp(floor(extract(epoch FROM now()) / :w) * :w), 1)
    ON CONFLICT (key, window_start) DO UPDATE SET count = rate_counters.count + 1
    RETURNING count
    """
)

PEEK_SQL = text(
    """
    SELECT coalesce(sum(count), 0) FROM rate_counters
    WHERE key = :key AND window_start = to_timestamp(floor(extract(epoch FROM now()) / :w) * :w)
    """
)


async def hit(key: str, window_s: int, limit: int) -> bool:
    """Count one event. Returns False when the limit for this window is exceeded.
    Runs in its own transaction so the count sticks even if the request later fails."""
    async with session_scope() as session:
        count = await session.scalar(HIT_SQL, {"key": key, "w": window_s})
    return int(count or 0) <= limit


async def peek(key: str, window_s: int) -> int:
    async with session_scope() as session:
        return int(await session.scalar(PEEK_SQL, {"key": key, "w": window_s}) or 0)


def client_ip(request: Request) -> str:
    hops = get_settings().forwarded_hops
    if hops > 0:
        chain = [
            p.strip() for p in request.headers.get("x-forwarded-for", "").split(",") if p.strip()
        ]
        if len(chain) >= hops:
            return chain[-hops]
    return request.client.host if request.client else "unknown"
