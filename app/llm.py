"""The only module that talks to an LLM provider.

Swapping Gemini for OpenAI / Azure OpenAI for a client means changing this file only.
Everything else calls `embed`, `stream_chat` and `generate_json`.

`LLM_PROVIDER=fake` gives deterministic, offline embeddings and answers. It is used by the
test suite and the Playwright end-to-end run in CI, so neither needs an API key.
"""

from __future__ import annotations

import asyncio
import hashlib
import json
import math
import re
import time
from collections.abc import AsyncIterator, Sequence
from dataclasses import dataclass, field
from typing import Any, Literal

import httpx

from app.config import get_settings
from app.retry import backoff_delay, is_retryable, with_retry

GEMINI_BASE = "https://generativelanguage.googleapis.com/v1beta"

EmbedTask = Literal["document", "query"]


@dataclass
class ChatTurn:
    role: Literal["user", "assistant"]
    text: str


@dataclass
class StreamResult:
    """Filled in while `stream_chat` runs; read it after the stream is exhausted."""

    tokens_in: int = 0
    tokens_out: int = 0
    raw: list[str] = field(default_factory=list)


class _Throttle:
    """Keeps a minimum interval between calls (free-tier requests-per-minute limits)."""

    def __init__(self, min_interval_s: float) -> None:
        self.min_interval_s = min_interval_s
        self._lock = asyncio.Lock()
        self._last = 0.0

    async def wait(self) -> None:
        async with self._lock:
            delay = self._last + self.min_interval_s - time.monotonic()
            if delay > 0:
                await asyncio.sleep(delay)
            self._last = time.monotonic()


_embed_throttle = _Throttle(0.7)
_client: httpx.AsyncClient | None = None


def _http() -> httpx.AsyncClient:
    global _client
    if _client is None:
        s = get_settings()
        _client = httpx.AsyncClient(
            timeout=httpx.Timeout(s.llm_timeout_s, connect=10.0),
            headers={"x-goog-api-key": s.gemini_api_key},
        )
    return _client


async def aclose() -> None:
    global _client
    if _client is not None:
        await _client.aclose()
    _client = None


def _normalize(vec: Sequence[float]) -> list[float]:
    norm = math.sqrt(sum(v * v for v in vec)) or 1.0
    return [v / norm for v in vec]


# --------------------------------------------------------------------------- embeddings


async def embed(texts: Sequence[str], task: EmbedTask = "document") -> list[list[float]]:
    """Embed texts in batches with retry and backoff. Vectors are L2-normalized."""
    s = get_settings()
    if s.llm_provider == "fake":
        return [_fake_embedding(t, s.embedding_dim) for t in texts]
    out: list[list[float]] = []
    for start in range(0, len(texts), s.embed_batch_size):
        out.extend(await _gemini_embed_batch(texts[start : start + s.embed_batch_size], task))
    return out


async def _gemini_embed_batch(texts: Sequence[str], task: EmbedTask) -> list[list[float]]:
    s = get_settings()
    model = s.embedding_model
    body = {
        "requests": [
            {
                "model": f"models/{model}",
                "content": {"parts": [{"text": t}]},
                "taskType": "RETRIEVAL_DOCUMENT" if task == "document" else "RETRIEVAL_QUERY",
                "outputDimensionality": s.embedding_dim,
            }
            for t in texts
        ]
    }

    async def call() -> list[list[float]]:
        await _embed_throttle.wait()
        r = await _http().post(f"{GEMINI_BASE}/models/{model}:batchEmbedContents", json=body)
        r.raise_for_status()
        vectors = [e["values"] for e in r.json()["embeddings"]]
        if any(len(v) != s.embedding_dim for v in vectors):
            raise ValueError("embedding dimension mismatch: check EMBEDDING_DIM")
        return [_normalize(v) for v in vectors]

    return await with_retry(call, attempts=6, base=1.0, cap=60.0, what="embed")


_WORD = re.compile(r"[a-z0-9_]+")
_FAKE_STOPWORDS = frozenset(
    "the and for are was were with that this from have has had how what when where which who why "
    "can could does did you your our they them their its into about many much will would should "
    "not but all any".split()
)


def _fake_embedding(text: str, dim: int) -> list[float]:
    """Hashed bag of words: texts sharing words get similar vectors. Offline and deterministic.

    Stopwords are dropped and a plural "s" is stripped, so "returns" matches "return".
    """
    vec = [0.0] * dim
    for word in _WORD.findall(text.lower()):
        if len(word) < 3 or word in _FAKE_STOPWORDS:
            continue
        if len(word) > 3 and word.endswith("s") and not word.endswith("ss"):
            word = word[:-1]
        h = int.from_bytes(hashlib.blake2b(word.encode(), digest_size=8).digest(), "big")
        vec[h % dim] += 1.0 if (h >> 32) & 1 else -1.0
    if not any(vec):
        vec[0] = 1.0
    return _normalize(vec)


# --------------------------------------------------------------------------- chat


async def stream_chat(
    system: str, turns: Sequence[ChatTurn], result: StreamResult
) -> AsyncIterator[str]:
    """Stream answer text deltas. Token usage is written to `result`."""
    s = get_settings()
    if s.llm_provider == "fake":
        async for delta in _fake_stream(system, turns, result):
            yield delta
        return
    async for delta in _gemini_stream(system, turns, result):
        yield delta


def _gemini_contents(turns: Sequence[ChatTurn]) -> list[dict[str, Any]]:
    return [
        {"role": "user" if t.role == "user" else "model", "parts": [{"text": t.text}]}
        for t in turns
    ]


def _generation_config(**extra: Any) -> dict[str, Any]:
    cfg: dict[str, Any] = {"temperature": 0.1, "maxOutputTokens": 1024, **extra}
    # Thinking adds seconds to time-to-first-token; grounded support answers don't need it.
    model = get_settings().llm_model
    if "2.5" in model:
        cfg["thinkingConfig"] = {"thinkingBudget": 0}
    elif model.startswith("gemini-3"):
        cfg["thinkingConfig"] = {"thinkingLevel": "minimal"}
    return cfg


async def _gemini_stream(
    system: str, turns: Sequence[ChatTurn], result: StreamResult
) -> AsyncIterator[str]:
    s = get_settings()
    url = f"{GEMINI_BASE}/models/{s.llm_model}:streamGenerateContent?alt=sse"
    body = {
        "systemInstruction": {"parts": [{"text": system}]},
        "contents": _gemini_contents(turns),
        "generationConfig": _generation_config(),
    }
    # Retry only until the first byte arrives; a half-streamed answer can't be replayed.
    started = False
    for attempt in range(4):
        try:
            async with _http().stream("POST", url, json=body) as resp:
                if resp.status_code >= 400:
                    await resp.aread()
                    resp.raise_for_status()
                async for line in resp.aiter_lines():
                    if not line.startswith("data:"):
                        continue
                    data = json.loads(line[5:].strip())
                    usage = data.get("usageMetadata") or {}
                    result.tokens_in = usage.get("promptTokenCount", result.tokens_in)
                    result.tokens_out = usage.get("candidatesTokenCount", result.tokens_out)
                    for cand in data.get("candidates", [])[:1]:
                        for part in (cand.get("content") or {}).get("parts", []):
                            text = part.get("text")
                            if text and not part.get("thought"):
                                started = True
                                result.raw.append(text)
                                yield text
            return
        except (httpx.HTTPStatusError, httpx.TransportError) as exc:
            if started or attempt == 3 or not is_retryable(exc):
                raise
            await asyncio.sleep(backoff_delay(attempt, 1.0, 20.0))


async def _fake_stream(
    system: str, turns: Sequence[ChatTurn], result: StreamResult
) -> AsyncIterator[str]:
    """Answers with the first sentences of context block 1, citing it, or NO_ANSWER."""
    prompt = turns[-1].text if turns else ""
    match = re.search(r"<<<CONTEXT 1>>>.*?\n---\n(.*?)<<<END CONTEXT 1>>>", prompt, re.S)
    if not match:
        answer = "NO_ANSWER"
    else:
        body = " ".join(match.group(1).split())
        sentences = re.split(r"(?<=[.!?])\s+", body)
        answer = " ".join(sentences[:2])[:400] + " [1]"
    result.tokens_in = len(system + prompt) // 4
    result.tokens_out = len(answer) // 4
    for word in re.findall(r"\S+\s*", answer):
        result.raw.append(word)
        yield word
        await asyncio.sleep(0)


# --------------------------------------------------------------------------- structured JSON


async def generate_json(
    prompt: str, schema: dict[str, Any], *, api_key: str | None = None, model: str | None = None
) -> dict[str, Any]:
    """One-shot structured output (used by the evaluation judge)."""
    s = get_settings()
    if s.llm_provider == "fake":
        raise RuntimeError("generate_json needs a real provider (LLM_PROVIDER=gemini)")
    model = model or s.llm_model
    body = {
        "contents": [{"role": "user", "parts": [{"text": prompt}]}],
        "generationConfig": _generation_config(
            responseMimeType="application/json", responseSchema=schema, temperature=0.0
        ),
    }
    headers = {"x-goog-api-key": api_key} if api_key else None

    async def call() -> dict[str, Any]:
        r = await _http().post(
            f"{GEMINI_BASE}/models/{model}:generateContent", json=body, headers=headers
        )
        r.raise_for_status()
        parts = r.json()["candidates"][0]["content"]["parts"]
        text = "".join(p.get("text", "") for p in parts if not p.get("thought"))
        parsed: dict[str, Any] = json.loads(text)
        return parsed

    return await with_retry(call, attempts=6, base=2.0, cap=90.0, what="judge")


def estimate_cost_usd(tokens_in: int, tokens_out: int) -> float:
    s = get_settings()
    return round(tokens_in / 1e6 * s.price_input_per_m + tokens_out / 1e6 * s.price_output_per_m, 6)
