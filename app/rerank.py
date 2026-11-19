"""Optional local cross-encoder reranker (RERANKER=on).

Install with `uv sync --extra reranker`. The model is loaded once, on first use, and runs on
CPU in a worker thread so it never blocks the event loop.
"""

from __future__ import annotations

import asyncio
import threading
from typing import TYPE_CHECKING, Any

from app.config import get_settings

if TYPE_CHECKING:
    from app.retrieve import Hit

_model: Any = None
_lock = threading.Lock()


def _load() -> Any:
    global _model
    with _lock:
        if _model is None:
            try:
                from sentence_transformers import CrossEncoder
            except ImportError as exc:  # pragma: no cover - depends on optional extra
                raise RuntimeError(
                    "RERANKER=on needs the reranker extra: uv sync --extra reranker"
                ) from exc
            _model = CrossEncoder(get_settings().reranker_model, max_length=512, device="cpu")
    return _model


def _score(query: str, texts: list[str]) -> list[float]:
    model = _load()
    return [float(x) for x in model.predict([(query, t) for t in texts], batch_size=16)]


async def rerank(query: str, hits: list[Hit]) -> list[Hit]:
    scores = await asyncio.to_thread(_score, query, [f"{h.heading_path}\n{h.text}" for h in hits])
    for h, sc in zip(hits, scores, strict=True):
        h.rerank_score = sc
    return sorted(hits, key=lambda h: h.rerank_score or 0.0, reverse=True)


def warm_up() -> None:
    """Load the model at startup so the first question doesn't pay the load time."""
    _load()
