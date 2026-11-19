"""LLM-as-judge for the four Ragas metrics, with every call cached on disk.

Metric definitions follow Ragas (docs.ragas.io):
- faithfulness       = supported claims in the answer / all claims in the answer
- answer relevancy   = mean cosine(question, questions generated back from the answer)
- context precision  = mean of precision@k over the ranks k whose context is useful
- context recall     = ground-truth statements attributable to the contexts / all statements

One judge call per (question, setup) returns everything needed for all four, which keeps the
free-tier request count low. See docs/DECISIONS.md for why we don't import the ragas package.
"""

from __future__ import annotations

import hashlib
import json
import math
import os
from pathlib import Path
from typing import Any

from app import llm

CACHE = Path(__file__).resolve().parent / ".cache"

JUDGE_SCHEMA: dict[str, Any] = {
    "type": "OBJECT",
    "properties": {
        "answer_claims": {
            "type": "ARRAY",
            "items": {
                "type": "OBJECT",
                "properties": {"claim": {"type": "STRING"}, "supported": {"type": "BOOLEAN"}},
                "required": ["claim", "supported"],
            },
        },
        "ground_truth_statements": {
            "type": "ARRAY",
            "items": {
                "type": "OBJECT",
                "properties": {
                    "statement": {"type": "STRING"},
                    "attributable": {"type": "BOOLEAN"},
                },
                "required": ["statement", "attributable"],
            },
        },
        "context_useful": {"type": "ARRAY", "items": {"type": "BOOLEAN"}},
        "generated_questions": {"type": "ARRAY", "items": {"type": "STRING"}},
        "noncommittal": {"type": "BOOLEAN"},
    },
    "required": [
        "answer_claims",
        "ground_truth_statements",
        "context_useful",
        "generated_questions",
        "noncommittal",
    ],
}

PROMPT = """You are grading a retrieval-augmented support bot. Be strict and literal.

QUESTION:
{question}

GROUND TRUTH ANSWER:
{ground_truth}

BOT ANSWER:
{answer}

RETRIEVED CONTEXTS (numbered):
{contexts}

Return JSON with:
- answer_claims: break the BOT ANSWER into atomic factual claims (ignore citation markers
  like [2]); for each, supported = true only if it can be directly inferred from the
  RETRIEVED CONTEXTS.
- ground_truth_statements: break the GROUND TRUTH into atomic statements; attributable =
  true only if the statement is supported by the RETRIEVED CONTEXTS.
- context_useful: one boolean per retrieved context, in order ({n} items): true if that
  context is useful for arriving at the GROUND TRUTH answer.
- generated_questions: 3 different questions that the BOT ANSWER would be a good answer to.
- noncommittal: true if the BOT ANSWER is evasive or says it doesn't know.
"""


def _key(*parts: str) -> str:
    return hashlib.sha256("\x1f".join(parts).encode()).hexdigest()


def cached(kind: str, key: str) -> Any | None:
    path = CACHE / kind / f"{key}.json"
    if path.exists():
        return json.loads(path.read_text(encoding="utf-8"))
    return None


def store(kind: str, key: str, value: Any) -> None:
    path = CACHE / kind / f"{key}.json"
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix(".tmp")
    tmp.write_text(json.dumps(value), encoding="utf-8")
    tmp.replace(path)


async def judge(
    question: str, ground_truth: str, answer: str, contexts: list[str]
) -> dict[str, Any]:
    ctx = "\n\n".join(f"[{i}] {c}" for i, c in enumerate(contexts, start=1)) or "(none)"
    prompt = PROMPT.format(
        question=question, ground_truth=ground_truth, answer=answer, contexts=ctx, n=len(contexts)
    )
    key = _key("judge-v1", prompt)
    if (hit := cached("judge", key)) is not None:
        return dict(hit)
    out = await llm.generate_json(
        prompt, JUDGE_SCHEMA, api_key=os.environ.get("EVAL_LLM_KEY") or None
    )
    store("judge", key, out)
    return out


async def embed_cached(texts: list[str]) -> list[list[float]]:
    out: list[list[float] | None] = []
    missing: list[tuple[int, str]] = []
    for i, t in enumerate(texts):
        hit = cached("embed", _key("q", t))
        out.append(hit)
        if hit is None:
            missing.append((i, t))
    if missing:
        vectors = await llm.embed([t for _, t in missing], task="query")
        for (i, t), v in zip(missing, vectors, strict=True):
            store("embed", _key("q", t), v)
            out[i] = v
    return [v for v in out if v is not None]


def _cos(a: list[float], b: list[float]) -> float:
    dot = sum(x * y for x, y in zip(a, b, strict=True))
    na, nb = math.sqrt(sum(x * x for x in a)), math.sqrt(sum(y * y for y in b))
    return dot / (na * nb) if na and nb else 0.0


async def ragas_scores(question: str, verdict: dict[str, Any]) -> dict[str, float | None]:
    claims = verdict.get("answer_claims") or []
    faithfulness = (sum(1 for c in claims if c.get("supported")) / len(claims)) if claims else None

    statements = verdict.get("ground_truth_statements") or []
    recall = (
        (sum(1 for s in statements if s.get("attributable")) / len(statements))
        if statements
        else None
    )

    useful = [bool(u) for u in verdict.get("context_useful") or []]
    precision = None
    if useful:
        hits, acc = 0, 0.0
        for k, u in enumerate(useful, start=1):
            if u:
                hits += 1
                acc += hits / k
        precision = acc / hits if hits else 0.0

    gen = [q for q in verdict.get("generated_questions") or [] if q.strip()][:3]
    relevancy = None
    if gen:
        vecs = await embed_cached([question, *gen])
        relevancy = (
            0.0
            if verdict.get("noncommittal")
            else sum(_cos(vecs[0], v) for v in vecs[1:]) / len(gen)
        )
    return {
        "faithfulness": faithfulness,
        "answer_relevancy": relevancy,
        "context_precision": precision,
        "context_recall": recall,
    }
