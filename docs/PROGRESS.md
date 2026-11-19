# Progress

## Status
**Milestone:** MVP build (v0.1.0) on branch `feat/mvp`.

**Done**
- Backend: ingestion (PDF/DOCX/MD/URL crawl), URL normalization, chunking, batch embeddings, versioned atomic re-index, Postgres job queue (SKIP LOCKED, lease + heartbeat, retries, dead-letter, graceful shutdown, embedded/separate worker), hybrid retrieval with RRF, optional reranker, grounded SSE answering with server-side citation mapping and IDK handling, prompt-injection delimiting, lead capture with idempotent webhook retries, retention purge, auth (Argon2, sessions, CSRF, admin/editor), Postgres rate limits, demo mode, JSON logs with request IDs, `/health` + `/ready`, optional Sentry.
- Alembic migration 0001 (pgvector, HNSW, GIN, generated tsvector, partial unique index for one active job per source).
- Tests: unit (URL normalization, parsing/chunking, magic bytes, citation filter, injection delimiters) + integration against real Postgres (re-index success/failure/killed worker, job queue, API: SSE citations, IDK, origin, rate limit, demo cap, leads + webhook retry/idempotency, auth/CSRF/roles, login rate limit, URL de-dup, upload type check).
- Widget (`widget/`), admin UI (`admin/`), Playwright e2e, eval runner, demo corpus (85 FastAPI docs pages, MIT) and a 60-question test set, Bicep profile, CI/CodeQL/Dependabot/deploy workflows, render.yaml.

**In progress / not yet verified**
- Admin UI styling against the Google Stitch design (project 16685042084934675804): the build session couldn't open it (not signed in), so the UI uses shadcn tokens to be restyled later. See docs/ui/README.md.
- `make eval` has not been run with a Gemini key, so README results, the reranker decision and the calibrated `IDK_THRESHOLD` are pending.
- The Playwright e2e and the GitHub workflows haven't run on GitHub yet (no remote).

**Next**
1. Export or share the Stitch screens into `docs/ui/` and restyle the admin UI tokens + shell to match.
2. Add a real `GEMINI_API_KEY`, `docker compose up`, `make seed`, then `make eval` (expect multi-day on free tier, or set `EVAL_LLM_KEY`). Copy numbers into README, record the reranker + threshold decisions in DECISIONS.md.
3. Hand-review `eval/testset.jsonl` (all lines are `"reviewed": "pending-human-review"`).
4. Push to GitHub, open a PR, get CI green.
5. Deploy the demo (Render + Neon + Vercel), record GIF/video, draft the Upwork case study.

## Blockers / open questions
- Stitch design access (sign-in or an export).
- Gemini API key for the evaluation.
- SPEC §4 says "Ragas"; we implement the Ragas metric definitions ourselves (DECISIONS.md). Confirm that's acceptable.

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
