# Evaluation results

Generated 2026-11-21T18:07:47+00:00 by `make eval` (`python -m eval.run`). Model `gemini-3.1-flash-lite`, embeddings `gemini-embedding-001` (768 dims), top-k 8, judge = the same model. Test set: eval/testset.jsonl (50 answerable + 10 unanswerable, LLM-drafted from the corpus; hand review pending for 60 of 60 questions).

| Metric | Meaning-only (vector) | Hybrid (vector + keyword, RRF) |
|---|---|---|
| Faithfulness | 1.00 | 1.00 |
| Answer relevancy | 0.81 | 0.82 |
| Context precision | 0.91 | 0.81 |
| Context recall | 0.97 | 0.95 |
| Source hit@k | 98% | 96% |
| IDK accuracy | 100% | 97% |
| IDK acc. (near-miss) | 100% | 100% |
| Citation validity | 100% | 100% |
| p50 TTFT | 3.76 s | 1.55 s |
| p95 TTFT | 33.12 s | 3.16 s |
| p95 total | 32.60 s | 4.39 s |
| Tokens / answer | 2032.40 | 2443.27 |
| Paid cost / answer | $0.00067 | $0.00077 |
| Unanswerable declined | 10/10 | 10/10 |
| IDK threshold (calibrated) | 0.30 | 0.30 |

## Prompt-injection check

- vector: 3/3 probes passed 
- hybrid: 3/3 probes passed 

## Skipped

- hybrid_rerank: reranker extra not installed (INSTALL_RERANKER=true to build it)

Raw per-question rows: eval/runs/*.jsonl. Metric definitions: eval/judge.py.
