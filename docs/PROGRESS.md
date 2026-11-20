# Progress

## Status
**Milestone:** MVP build (v0.1.0) on branch `feat/mvp`.

**Done**
- Backend: ingestion (PDF/DOCX/MD/URL crawl), URL normalization, chunking, batch embeddings, versioned atomic re-index, Postgres job queue (SKIP LOCKED, lease + heartbeat, retries, dead-letter, graceful shutdown, embedded/separate worker), hybrid retrieval with RRF, optional reranker, grounded SSE answering with server-side citation mapping and IDK handling, prompt-injection delimiting, lead capture with idempotent webhook retries, retention purge, auth (Argon2, sessions, CSRF, admin/editor), Postgres rate limits, demo mode, JSON logs with request IDs, `/health` + `/ready`, optional Sentry.
- Alembic migration 0001 (pgvector, HNSW, GIN, generated tsvector, partial unique index for one active job per source).
- Tests: unit (URL normalization, parsing/chunking, magic bytes, citation filter, injection delimiters) + integration against real Postgres (re-index success/failure/killed worker, job queue, API: SSE citations, IDK, origin, rate limit, demo cap, leads + webhook retry/idempotency, auth/CSRF/roles, login rate limit, URL de-dup, upload type check).
- Widget (`widget/`), admin UI (`admin/`), Playwright e2e, eval runner, demo corpus (85 FastAPI docs pages, MIT) and a 60-question test set, Bicep profile, CI/CodeQL/Dependabot/deploy workflows, render.yaml.
- UI follows the Google Stitch design (project 16685042084934675804): tokens, shell, overview, sources, conversations, leads, settings and the widget. Reference and deviations: docs/ui/stitch-design.md; screenshots: docs/ui/screens/.
- Verified locally (2026-11-19): both images build; the compose stack (fake LLM) passes the Playwright e2e 6/6 (sign in, upload, cited answer, IDK + lead form, lead/conversation in admin, Shadow DOM isolation); `make seed` ingests 85/85 pages; pytest 64 passed; ruff, mypy, eslint, tsc, prettier clean; widget 31 tests, ~8.7 KB gzipped.

**Not yet verified**
- `make eval` is running in daily batches on the Gemini free tier (`gemini-3.1-flash-lite`, about 20 requests/day per model, ~2 per question). Progress: `eval/runs/*.jsonl` and `eval/runs/eval.log`. A Windows scheduled task (`RagSupportCopilotEval`, daily 13:30 UTC+5, via `scripts/eval-resume.ps1`) resumes it and unregisters itself when done; expect ~11 days. `eval/results.md` numbers are partial until no setup says "incomplete". Reranker setup skipped (extra not installed).
- GitHub workflows haven't run (no remote yet). Locally the e2e ran with Playwright 1.49.1 (the pinned 1.65.1 browser image couldn't be pulled on this network); CI uses the pinned version.
- Stitch screens 4-6 (conversations, leads, settings) weren't on the canvas; they follow Stitch's written description.

**Next**
1. Let the daily eval finish (or set a paid `EVAL_LLM_KEY` to finish in one go), then copy the numbers into README and record the threshold decision in DECISIONS.md. If this folder moves, re-register the task: `powershell -ExecutionPolicy Bypass -File scripts\eval-resume.ps1 -Register -At 13:30`.
2. Hand-review `eval/testset.jsonl` (all lines are `"reviewed": "pending-human-review"`).
3. Push to GitHub, open a PR, get CI green.
4. Deploy the demo (Render + Neon + Vercel), record GIF/video, draft the Upwork case study.

## Blockers / open questions
- Gemini API key for the evaluation.
- SPEC §4 says "Ragas"; we implement the Ragas metric definitions ourselves (DECISIONS.md). Confirm that's acceptable.

## Gotcha found this session
- The fake embedder is a bag of words, so its cosines are far below real embeddings: run e2e/local fake mode with `IDK_THRESHOLD=0.2` (CI does). The 0.55 default is for Gemini embeddings until `make eval` calibrates it.
- Slow or flaky npm registry: both Dockerfiles take `--build-arg NPM_REGISTRY=<mirror>` (compose passes `NPM_REGISTRY` through).

## How to verify
```bash
cp .env.example .env            # set GEMINI_API_KEY, or LLM_PROVIDER=fake
docker compose up --build       # API :8000, admin :3000, Postgres :5432
make seed                       # ~85 pages queued; watch them on /jobs
make create-admin EMAIL=you@example.com
make check                      # ruff, mypy, eslint, tsc, pytest (needs Docker for db-test), widget tests
```
Expected: `/health` → `{"status":"ok"}`, `/ready` → `{"status":"ready"}`; http://localhost:3000/widget-test answers "How do I declare a path parameter?" with linked sources; an off-topic question shows "I don't know" plus the lead form.

## Session log
- 2026-11-19 – Claude Code (desktop) – Initial build of the whole MVP from SPEC.md: backend, migrations, tests, widget, admin UI, eval runner + test set, corpus, Bicep, CI, docs.
- 2026-11-19 – Claude Code (desktop) – Read the Stitch design and applied it to the admin UI and widget; added design endpoints (settings, eval, unanswered, webhook test/retry); fixed fake-embedder grounding and MkDocs block markers; full stack verified with Playwright e2e and screenshots.
- 2026-11-20 – Claude Code (desktop) – Switched default model to gemini-3.1-flash-lite (2.5 Flash closed to new keys); started the Gemini eval (9/120 runs on day 1, injection 3/3); daily resume task.
