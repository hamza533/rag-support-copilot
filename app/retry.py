"""Retry with exponential backoff and full jitter for external calls."""

import asyncio
import logging
import random
from collections.abc import Awaitable, Callable

import httpx

log = logging.getLogger(__name__)

RETRYABLE_STATUS = {408, 409, 425, 429, 500, 502, 503, 504}


class RetryableError(Exception):
    """Raise to force a retry for errors that are not HTTP-level."""


def is_retryable(exc: BaseException) -> bool:
    if isinstance(exc, RetryableError):
        return True
    if isinstance(exc, httpx.HTTPStatusError):
        return exc.response.status_code in RETRYABLE_STATUS
    return isinstance(exc, httpx.TransportError | asyncio.TimeoutError)


def backoff_delay(attempt: int, base: float = 0.5, cap: float = 30.0) -> float:
    """Full-jitter backoff: random value in [0, min(cap, base * 2**attempt)]."""
    return random.uniform(0, min(cap, base * (2**attempt)))


async def with_retry[T](
    fn: Callable[[], Awaitable[T]],
    *,
    attempts: int = 4,
    base: float = 0.5,
    cap: float = 30.0,
    what: str = "call",
) -> T:
    for attempt in range(attempts):
        try:
            return await fn()
        except Exception as exc:
            if attempt == attempts - 1 or not is_retryable(exc):
                raise
            delay = backoff_delay(attempt, base, cap)
            # 429 responses may include Retry-After; honour it when it is longer.
            if isinstance(exc, httpx.HTTPStatusError):
                retry_after = exc.response.headers.get("retry-after", "")
                if retry_after.isdigit():
                    delay = max(delay, min(float(retry_after), cap))
            log.warning(
                "retrying",
                extra={
                    "what": what,
                    "attempt": attempt + 1,
                    "delay_s": round(delay, 2),
                    "error": type(exc).__name__,
                },
            )
            await asyncio.sleep(delay)
    raise AssertionError("unreachable")
