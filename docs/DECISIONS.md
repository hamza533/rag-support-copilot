# Decisions

Short entries: chose X over Y because Z. Newest at the bottom. These feed the README "Stack & why" section and the case study.

## Stack (from SPEC §4)
- **Plain Python modules over LangChain/LangGraph**: retrieve-then-answer is ~300 lines of readable code; a framework would add indirection a client has to learn.
- **Postgres (pgvector + tsvector) over a separate vector DB or Elasticsearch**: one database to run, back up and explain; keyword search catches error codes and product names that embeddings blur.
- **Postgres job queue (`SKIP LOCKED`, lease, retries, dead-letter) over Redis/Celery**: durable, visible job status with no broker to operate; `WORKER_MODE=embedded` runs it inside the API on Render's free tier.
- **Gemini Flash(-Lite) + Gemini embeddings (768 dims) over OpenAI**: $0 development with one key; 768 dims keeps the demo inside Neon's free 1 GB. Only `app/llm.py` changes for another provider.
- **Built-in auth (Argon2, server-side sessions, CSRF, roles) over an auth SaaS**: no external dependency or per-seat cost for a small admin team; no credentials in `.env`.
- **Plain TypeScript widget in Shadow DOM, bundled with esbuild, over React/Preact**: smallest bundle (budget 30 KB gzipped) and full style isolation from the host page.
- **Next.js + shadcn/ui + Tailwind for the admin UI**: same stack as the other portfolio repos; component code lives in the repo.

## Implementation choices
- **Gemini via its REST API with `httpx` over the `google-genai` SDK**: streaming, batch embeddings and JSON-schema output are three small HTTP calls (~150 lines in `app/llm.py`), with our own timeouts, retries and throttling; one fewer dependency and nothing to swap when moving to Vertex AI or OpenAI.
- **Hashed bag-of-words "fake" provider (`LLM_PROVIDER=fake`)**: tests and the Playwright e2e run in CI with no API key, deterministically. It is never used for evaluation numbers.
- **Approximate token counting (≈4 chars/token) over `tiktoken`**: only used to size chunks; real token counts for cost come from Gemini's `usageMetadata`. `tiktoken` uses OpenAI's tokenizer anyway.
- **Uploads stored in Postgres (`uploads` table, `bytea`) over Blob Storage in this version**: API containers stay stateless with no extra service on the free demo; files are small (≤ 20 MB) and kept only while their source exists. The Azure profile already provisions a private Blob container and identity role for moving them out (next step, noted in the README).
- **`defusedxml` added for sitemap parsing**: sitemaps are untrusted XML from the internet; the stdlib parser is open to entity-expansion attacks. Tiny, pure-Python dependency.
- **`sentry-sdk` as a regular dependency**: optional error tracking per CONVENTIONS §10; it does nothing unless `SENTRY_DSN` is set, and `send_default_pii=False`.
- **`email-validator`**: Pydantic's `EmailStr` needs it for lead and login validation.
- **URL normalization keeps path case**: SPEC asks to "standardize case". We lower-case scheme and host (case-insensitive by RFC 3986) but keep the path, because paths are case-sensitive on most servers and lower-casing them points at a different, often missing, page. Tracking params (`utm_*`, `gclid`, `fbclid`, …), fragments, default ports, duplicate slashes and trailing slashes are removed; remaining query params are sorted.
- **A crawled website is one source**: all pages of a crawl are chunks of one `url` source, each chunk keeping its own page URL. Re-crawling swaps the whole site atomically, which matches the SPEC's "if a crawl fails, the previous version stays live".
- **`failed` is the dead-letter status**: matches the SPEC data model (`queued | running | succeeded | failed`). A failing attempt goes back to `queued` with `run_after` in the future and the error kept; after `max_attempts` it stays `failed` until an admin retries it.
- **One active job per source (partial unique index)**: double-clicking "re-crawl" returns the job already queued instead of racing two versions.
- **"I don't know" threshold on the best cosine score, not the RRF score**: RRF scores depend only on rank, so they can't tell a strong match from the best of many weak ones. The reranker, when on, only reorders.
- **Ragas metric definitions implemented in `eval/judge.py` over importing the `ragas` package**: `ragas` pulls in LangChain (excluded by SPEC §4), and its calls can't go through our disk cache/resume, which the free tier needs (a run spans days). We implement the same four definitions (faithfulness, answer relevancy, context precision, context recall) with one cached Gemini Flash judge call per question. *This deviates from SPEC §4 "Ragas"; revisit if a client requires the package itself.*
- **Demo mode blocks all admin mutations (HTTP 403)**: the public demo admin is view-only; the demo corpus is (re)built from the CLI with `make seed-reset`.
- **Admin UI calls the API through a Next.js rewrite**: cookies stay first-party (SameSite=Lax) even with the UI on Vercel and the API on Render, so no third-party cookies are needed.
- **Rate limits in Postgres (fixed windows) over in-memory**: they hold across API replicas, keeping containers stateless.
- **Default chat model `gemini-3.1-flash-lite` (2026-11-19)**: `gemini-2.5-flash` returns 404 for new API keys, and `gemini-3.8-flash` allows only 20 free-tier requests per day per model, too few for a 60-question eval (~400-500 calls) or a public demo. Flash-Lite works on the free tier and costs $0.25/M input, $1.50/M output (Google's launch price; `PRICE_*` settings feed the cost estimate). Trade-off: weaker than full Flash; switch with `LLM_MODEL=gemini-3.8-flash` on a paid key and re-run `make eval`. Gemini 3 models get `thinkingLevel: minimal` to keep time-to-first-token low.

## Measured (`make eval`, 2026-11-21, gemini-3.1-flash-lite, see eval/results.md)
- **`IDK_THRESHOLD` = 0.30 (was an uncalibrated 0.55)**: the value with the best "I don't know" accuracy on both setups. Best-cosine scores of unanswerable questions (max 0.75) overlap answerable ones (min 0.68), so a high cut-off would refuse good questions; the model's `NO_ANSWER` signal does the declining (10/10 unanswerable declined, 0 false declines with meaning-only, 2 with hybrid). Re-calibrate after the hand review of the test set or a model change.
- **Retrieval mode stays `hybrid`, but the measurement doesn't favour it on this corpus**: quality is within noise of meaning-only except context precision (0.81 vs 0.91), and hybrid missed the source of 2 answerable questions. Its latency advantage in the run was network conditions, not retrieval. Open question for the owner: switch the default to `RETRIEVAL_MODE=vector`, or keep hybrid for exact-term queries (error names, config keys) that this test set barely covers. Decide after the hand review.
- **Reranker (`RERANKER`)**: still unmeasured: the `reranker` extra isn't in the image (≈1.5 GB of torch). Default `off`; it is off on the demo regardless (memory). Rule stays: keep it on only if `hybrid_rerank` beats `hybrid` on quality, adds ≤ 500 ms p95 and fits in memory.
