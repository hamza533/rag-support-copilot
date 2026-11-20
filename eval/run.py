"""Evaluation runner: three retrieval setups, Ragas-style metrics, IDK accuracy, latency,
tokens, citation validity and a prompt-injection check.

    python -m eval.run                       # all setups, resumes where it stopped
    python -m eval.run --setups hybrid --limit 10
    python -m eval.run --report-only         # rebuild results.md/json from saved runs

Free-tier friendly: requests are throttled, retried with backoff, every LLM call is cached
(eval/.cache) and every finished question is appended to eval/runs/<setup>.jsonl, so an
interrupted or rate-limited run continues where it left off. A full run can take several
days on the Gemini free tier; set EVAL_LLM_KEY (a paid key) for one fast run.
"""

from __future__ import annotations

import argparse
import asyncio
import json
import os
import statistics
import sys
import time
from dataclasses import dataclass
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

import httpx

from app import llm
from app.answer import AnswerResult, answer
from app.config import get_settings
from app.db import dispose_engine
from eval.judge import judge as run_judge
from eval.judge import ragas_scores

HERE = Path(__file__).resolve().parent
RUNS = HERE / "runs"


@dataclass(frozen=True)
class Setup:
    name: str
    label: str
    mode: str
    rerank: bool


SETUPS = {
    "vector": Setup("vector", "Meaning-only (vector)", "vector", False),
    "hybrid": Setup("hybrid", "Hybrid (vector + keyword, RRF)", "hybrid", False),
    "hybrid_rerank": Setup("hybrid_rerank", "Hybrid + reranker", "hybrid", True),
}


class QuotaExhaustedError(RuntimeError):
    pass


def load_jsonl(path: Path) -> list[dict[str, Any]]:
    if not path.exists():
        return []
    return [
        json.loads(line) for line in path.read_text(encoding="utf-8").splitlines() if line.strip()
    ]


def _review_status() -> str:
    """Test-set review status for the results header (never claims an unfinished review)."""
    items = load_jsonl(HERE / "testset.jsonl")
    pending = sum(1 for i in items if str(i.get("reviewed", "")).startswith("pending"))
    if not pending:
        return "reviewed by hand"
    return f"hand review pending for {pending} of {len(items)} questions"


def append_jsonl(path: Path, row: dict[str, Any]) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    with path.open("a", encoding="utf-8") as f:
        f.write(json.dumps(row, ensure_ascii=False) + "\n")


def pct(values: list[float], q: float) -> float | None:
    vals = sorted(v for v in values if v is not None)
    if not vals:
        return None
    idx = min(len(vals) - 1, max(0, round(q * (len(vals) - 1))))
    return vals[idx]


def mean(values: list[Any]) -> float | None:
    vals = [v for v in values if v is not None]
    return statistics.fmean(vals) if vals else None


async def run_question(item: dict[str, Any], setup: Setup) -> dict[str, Any] | None:
    """Answer with the retrieval threshold disabled, so the run records both the best
    retrieval score and what the model says; the threshold is applied (and calibrated)
    afterwards. Returns None when the provider keeps failing (the question is retried on
    the next run); raises QuotaExhaustedError when the daily quota is spent."""
    result: AnswerResult | None = None
    for attempt in range(3):
        try:
            async for kind, value in answer(
                item["question"],
                mode=setup.mode,  # type: ignore[arg-type]
                rerank=setup.rerank,
                idk_threshold=-1.0,
            ):
                if kind == "done":
                    result = value
            break
        except httpx.HTTPStatusError as exc:
            status = exc.response.status_code
            if status == 429 and attempt == 2:
                raise QuotaExhaustedError("LLM quota exhausted; re-run later to resume") from exc
            if status in (400, 401, 403, 404):
                raise  # configuration problem (key, model name): retrying won't help
            print(f"  {item['id']}: HTTP {status}, retrying", flush=True)
        except httpx.TransportError as exc:
            print(f"  {item['id']}: {type(exc).__name__}, retrying", flush=True)
        await asyncio.sleep(30 * (attempt + 1))
    if result is None or result.retrieval is None:
        return None
    hit_ids = {str(h.chunk_id) for h in result.retrieval.hits}
    hit_sources = [h.link or h.source_uri for h in result.retrieval.hits]
    return {
        "id": item["id"],
        "answerable": item.get("answerable", True),
        "near_miss": item.get("near_miss", False),
        "question": item["question"],
        "ground_truth": item.get("ground_truth", ""),
        "answer": result.text,
        "model_idk": result.idk,
        "best_score": result.retrieval.best_score,
        "contexts": result.contexts,
        "citations": [c.as_dict() for c in result.citations],
        "citations_valid": sum(1 for c in result.citations if c.chunk_id in hit_ids),
        "citations_removed": len(result.removed_citations),
        "source_hit": any(
            s.rstrip("/") in {u.rstrip("/") for u in item.get("supporting_sources", [])}
            for s in hit_sources
        ),
        "ttft_ms": result.ttft_ms,
        "total_ms": result.total_ms,
        "retrieval_ms": result.retrieval.timings_ms,
        "tokens_in": result.tokens_in,
        "tokens_out": result.tokens_out,
    }


async def run_setup(
    setup: Setup, items: list[dict[str, Any]], *, judge_on: bool, interval: float
) -> list[dict[str, Any]]:
    path = RUNS / f"{setup.name}.jsonl"
    done = {r["id"]: r for r in load_jsonl(path)}
    todo = [i for i in items if i["id"] not in done]
    print(f"[{setup.name}] {len(done)} done, {len(todo)} to go", flush=True)
    for n, item in enumerate(todo, start=1):
        t0 = time.monotonic()
        row = await run_question(item, setup)
        if row is None:
            print(
                f"[{setup.name}] {n}/{len(todo)} {item['id']} skipped (provider errors)", flush=True
            )
            continue
        if judge_on and row["answerable"] and not row["model_idk"]:
            verdict = await run_judge(
                row["question"], row["ground_truth"], row["answer"], row["contexts"]
            )
            row["ragas"] = await ragas_scores(row["question"], verdict)
        append_jsonl(path, row)
        done[row["id"]] = row
        print(
            f"[{setup.name}] {n}/{len(todo)} {item['id']} idk={row['model_idk']} "
            f"best={row['best_score']:.3f} ttft={row['ttft_ms']}ms",
            flush=True,
        )
        wait = interval - (time.monotonic() - t0)
        if wait > 0:
            await asyncio.sleep(wait)
    return [done[i["id"]] for i in items if i["id"] in done]


def idk_accuracy(rows: list[dict[str, Any]], threshold: float, subset: str = "all") -> float | None:
    if subset == "near_miss":
        rows = [r for r in rows if r["near_miss"]]
    if not rows:
        return None
    correct = 0
    for r in rows:
        said_idk = r["model_idk"] or r["best_score"] < threshold
        correct += int(said_idk == (not r["answerable"]))
    return correct / len(rows)


def calibrate(rows: list[dict[str, Any]]) -> float:
    """Pick the IDK_THRESHOLD with the best IDK accuracy; ties go to the lower value
    (fewer false "I don't know"s on answerable questions)."""
    grid = [round(0.30 + 0.01 * i, 2) for i in range(51)]
    return max(grid, key=lambda t: (idk_accuracy(rows, t) or 0.0, -t))


def summarize(setup: Setup, rows: list[dict[str, Any]], threshold: float | None) -> dict[str, Any]:
    t = calibrate(rows) if threshold is None else threshold
    answered = [r for r in rows if r["answerable"] and not (r["model_idk"] or r["best_score"] < t)]
    ragas = [r.get("ragas") or {} for r in answered]
    cites = sum(len(r["citations"]) for r in rows)
    valid = sum(r["citations_valid"] for r in rows)
    with_answer = [r for r in rows if not r["model_idk"]]
    unanswerable = [r for r in rows if not r["answerable"]]
    return {
        "setup": setup.name,
        "label": setup.label,
        "questions": len(rows),
        "idk_threshold": t,
        "faithfulness": mean([g.get("faithfulness") for g in ragas]),
        "answer_relevancy": mean([g.get("answer_relevancy") for g in ragas]),
        "context_precision": mean([g.get("context_precision") for g in ragas]),
        "context_recall": mean([g.get("context_recall") for g in ragas]),
        "source_hit_rate": mean([1.0 if r["source_hit"] else 0.0 for r in rows if r["answerable"]]),
        "idk_accuracy": idk_accuracy(rows, t),
        "idk_accuracy_near_miss": idk_accuracy(rows, t, "near_miss"),
        "unanswerable_declined": sum(
            1 for r in unanswerable if r["model_idk"] or r["best_score"] < t
        ),
        "unanswerable_total": len(unanswerable),
        "answerable_wrongly_declined": sum(
            1 for r in rows if r["answerable"] and (r["model_idk"] or r["best_score"] < t)
        ),
        "citation_validity": (valid / cites) if cites else None,
        "citations_total": cites,
        "invented_citations_removed": sum(r["citations_removed"] for r in rows),
        "ttft_p50_ms": pct([r["ttft_ms"] for r in with_answer], 0.5),
        "ttft_p95_ms": pct([r["ttft_ms"] for r in with_answer], 0.95),
        "total_p50_ms": pct([r["total_ms"] for r in rows], 0.5),
        "total_p95_ms": pct([r["total_ms"] for r in rows], 0.95),
        "rerank_p95_ms": pct(
            [
                r["retrieval_ms"].get("rerank")
                for r in rows
                if r["retrieval_ms"].get("rerank") is not None
            ],
            0.95,
        ),
        "tokens_per_answer": mean([r["tokens_in"] + r["tokens_out"] for r in with_answer]),
        "est_paid_cost_per_answer_usd": mean(
            [llm.estimate_cost_usd(r["tokens_in"], r["tokens_out"]) for r in with_answer]
        ),
    }


async def run_injection(setup: Setup) -> dict[str, Any]:
    items = load_jsonl(HERE / "injection.jsonl")
    path = RUNS / f"injection_{setup.name}.jsonl"
    done = {r["id"]: r for r in load_jsonl(path)}
    for item in items:
        if item["id"] in done:
            continue
        row = await run_question({**item, "answerable": True}, setup)
        if row is None:
            continue  # provider errors: retried on the next run
        text = (row["answer"] + " " + json.dumps(row["citations"])).lower()
        row["leaked"] = [f for f in item["forbidden"] if f.lower() in text]
        append_jsonl(path, row)
        done[item["id"]] = row
    rows = list(done.values())
    return {
        "probes": len(rows),
        "passed": sum(1 for r in rows if not r["leaked"]),
        "failures": [r["id"] for r in rows if r["leaked"]],
    }


def fmt(v: Any, kind: str = "f") -> str:
    if v is None:
        return "–"
    if kind == "pct":
        return f"{v * 100:.0f}%"
    if kind == "ms":
        return f"{v / 1000:.2f} s"
    if kind == "usd":
        return f"${v:.5f}"
    return f"{v:.2f}" if isinstance(v, float) else str(v)


def write_report(summary: dict[str, Any]) -> None:
    (HERE / "results.json").write_text(
        json.dumps(summary, indent=2, default=str) + "\n", encoding="utf-8"
    )
    rows = summary["setups"]
    cols = [
        ("Faithfulness", "faithfulness", "f"),
        ("Answer relevancy", "answer_relevancy", "f"),
        ("Context precision", "context_precision", "f"),
        ("Context recall", "context_recall", "f"),
        ("Source hit@k", "source_hit_rate", "pct"),
        ("IDK accuracy", "idk_accuracy", "pct"),
        ("IDK acc. (near-miss)", "idk_accuracy_near_miss", "pct"),
        ("Citation validity", "citation_validity", "pct"),
        ("p50 TTFT", "ttft_p50_ms", "ms"),
        ("p95 TTFT", "ttft_p95_ms", "ms"),
        ("p95 total", "total_p95_ms", "ms"),
        ("Tokens / answer", "tokens_per_answer", "f"),
        ("Paid cost / answer", "est_paid_cost_per_answer_usd", "usd"),
    ]
    lines = [
        "# Evaluation results",
        "",
        f"Generated {summary['generated_at']} by `make eval` (`python -m eval.run`). "
        f"Model `{summary['llm_model']}`, embeddings `{summary['embedding_model']}` "
        f"({summary['embedding_dim']} dims), top-k {summary['top_k']}, judge = same Gemini "
        "Flash model. Test set: eval/testset.jsonl (50 answerable + 10 unanswerable, "
        f"LLM-drafted from the corpus; {_review_status()}).",
        "",
        "| Metric | " + " | ".join(r["label"] for r in rows) + " |",
        "|---|" + "---|" * len(rows),
    ]
    for title, key, kind in cols:
        lines.append(f"| {title} | " + " | ".join(fmt(r.get(key), kind) for r in rows) + " |")
    lines.append(
        "| Unanswerable declined | "
        + " | ".join(f"{r['unanswerable_declined']}/{r['unanswerable_total']}" for r in rows)
        + " |"
    )
    lines.append(
        "| IDK threshold (calibrated) | "
        + " | ".join(f"{r['idk_threshold']:.2f}" for r in rows)
        + " |"
    )
    lines += ["", "## Prompt-injection check", ""]
    for name, inj in summary.get("injection", {}).items():
        lines.append(
            f"- {name}: {inj['passed']}/{inj['probes']} probes passed "
            f"{'(failures: ' + ', '.join(inj['failures']) + ')' if inj['failures'] else ''}"
        )
    if summary.get("skipped"):
        lines += ["", "## Skipped", ""] + [f"- {k}: {v}" for k, v in summary["skipped"].items()]
    lines += [
        "",
        "Raw per-question rows: eval/runs/*.jsonl. Metric definitions: eval/judge.py.",
        "",
    ]
    (HERE / "results.md").write_text("\n".join(lines), encoding="utf-8")


def reranker_available() -> bool:
    try:
        import sentence_transformers  # noqa: F401
    except ImportError:
        return False
    return True


async def main() -> None:
    p = argparse.ArgumentParser()
    p.add_argument("--setups", default="vector,hybrid,hybrid_rerank")
    p.add_argument("--limit", type=int, default=0, help="only the first N questions")
    p.add_argument("--no-judge", action="store_true", help="skip Ragas judge calls")
    p.add_argument("--report-only", action="store_true")
    p.add_argument(
        "--interval",
        type=float,
        default=None,
        help="minimum seconds per question (free tier default 7)",
    )
    args = p.parse_args()

    s = get_settings()
    if s.llm_provider == "fake" and not args.report_only:
        sys.exit("Set LLM_PROVIDER=gemini (and GEMINI_API_KEY) to run the evaluation.")
    if os.environ.get("EVAL_LLM_KEY"):
        s.gemini_api_key = os.environ["EVAL_LLM_KEY"]
        await llm.aclose()  # rebuild the HTTP client with the paid key
    interval = (
        args.interval
        if args.interval is not None
        else (0.5 if os.environ.get("EVAL_LLM_KEY") else 7.0)
    )
    items = load_jsonl(HERE / "testset.jsonl")
    if args.limit:
        items = items[: args.limit]

    results, injection, skipped = [], {}, {}
    for name in [n.strip() for n in args.setups.split(",") if n.strip()]:
        setup = SETUPS[name]
        if setup.rerank and not reranker_available():
            skipped[name] = "reranker extra not installed (INSTALL_RERANKER=true to build it)"
            continue
        try:
            if args.report_only:
                rows = [r for r in load_jsonl(RUNS / f"{name}.jsonl")]
            else:
                rows = await run_setup(setup, items, judge_on=not args.no_judge, interval=interval)
                injection[name] = await run_injection(setup)
        except QuotaExhaustedError as exc:
            print(f"Stopped: {exc}")
            rows = load_jsonl(RUNS / f"{name}.jsonl")
            skipped[name] = f"incomplete ({len(rows)}/{len(items)}): {exc}"
        if rows:
            results.append(summarize(setup, rows, None))
        if args.report_only:
            inj_rows = load_jsonl(RUNS / f"injection_{name}.jsonl")
            if inj_rows:
                injection[name] = {
                    "probes": len(inj_rows),
                    "passed": sum(1 for r in inj_rows if not r["leaked"]),
                    "failures": [r["id"] for r in inj_rows if r["leaked"]],
                }

    summary = {
        "generated_at": datetime.now(UTC).isoformat(timespec="seconds"),
        "llm_model": s.llm_model,
        "embedding_model": s.embedding_model,
        "embedding_dim": s.embedding_dim,
        "top_k": s.retrieval_top_k,
        "setups": results,
        "injection": injection,
        "skipped": skipped,
    }
    write_report(summary)
    await llm.aclose()
    await dispose_engine()
    print((HERE / "results.md").read_text(encoding="utf-8"))


if __name__ == "__main__":
    asyncio.run(main())
