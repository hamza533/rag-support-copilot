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
- Evaluation finished on 2026-11-21 (`gemini-3.1-flash-lite`, 60 questions × meaning-only and hybrid, 3 injection probes each). Numbers in README and eval/results.md; decisions (threshold 0.30, retrieval mode, reranker) in DECISIONS.md. The daily scheduled task removed itself.
- On GitHub (private): `hamza533/rag-support-copilot`, branches `main` and `feat/mvp`; CI green (all 6 jobs) after pinning trivy-action and applying Debian security updates in the image.
- Showcase: 9 portfolio images (`showcase/screenshots/portfolio/`, Upwork 4:3 + 16:9 cover) and a Remotion video (`showcase/video/`, spec in its SPEC.md), all from real screenshots of the local stack with demo data.
- Fixes found while making them: a question and its answer shared one timestamp (transcript and follow-up history could put the answer first); admin transcripts showed raw Markdown; the widget composer showed two focus rings.
- Showcase v2 (2026-11-25): narrated, problem-first video for non-technical buyers on a fictional store, "Fernway" (separate `docker compose -p rsc-demo` copy; help pages in `showcase/demo/`); widget, dashboard and sources copy rewritten in plain language; portfolio images recaptured. Video and screenshots are packed by hand into `showcase/dist/` (git-ignored).

- Live demo (2026-12-02), all free plans: dashboard + Fernway store on Vercel (https://rag-support-copilot-sandy.vercel.app, store at `/demo`), API on Render (https://rag-support-copilot-api.onrender.com, Virginia, `DEMO_MODE=true`), Postgres on Neon (project `rag-support-copilot`, US East 1, direct connection). Seeded with `showcase/demo/seed_live.sh`. Verified end to end: cited answer with a link to the live article, read-only demo dashboard, masked leads.

**Not yet verified**
- The eval test set is still unreviewed by a human, and the reranker setup is unmeasured.
- Locally the e2e ran with Playwright 1.49.1 (the pinned 1.65.1 browser image couldn't be pulled on this network); CI runs the pinned version and passes.
- The local demo database holds demo conversations spread over the past week (for the dashboard screenshots) and a demo admin `admin@example.com`; not for production.
- Stitch screens 4-6 (conversations, leads, settings) weren't on the canvas; they follow Stitch's written description.

**Next**
1. Hand-review `eval/testset.jsonl`, then re-run `make eval` (cached calls are reused; only changed questions cost quota) and decide `RETRIEVAL_MODE` (see DECISIONS.md).
2. Draft the Upwork case study with the live demo links, the video and the portfolio images (`showcase/`).
3. Optional: hide the per-answer token/cost line in the widget for non-technical visitors.

## Blockers / open questions
- SPEC §4 says "Ragas"; we implement the Ragas metric definitions ourselves (DECISIONS.md). Confirm that's acceptable.

## Gotcha found this session
- The fake embedder is a bag of words, so its cosines are far below real embeddings: run e2e/local fake mode with `IDK_THRESHOLD=0.2` (CI does). The 0.30 default is calibrated for Gemini embeddings (DECISIONS.md).
- `gemini-3.1-flash-lite` on the free tier can return 503 "high demand" for hours; `gemini-3.5-flash-lite` answered on the same key (used briefly for the video capture only).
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
- 2026-11-21 – Claude Code (desktop) – Eval completed via the daily task; README results, calibrated IDK_THRESHOLD 0.30, decisions recorded.
- 2026-11-23/24 – Claude Code (desktop) – Pushed to GitHub, fixed CI (Trivy pin, Debian CVEs); fixed message ordering, admin Markdown and composer focus ring; portfolio screenshots and the Remotion showcase video.
- 2026-11-25/27 – Claude Code (desktop) – Showcase v2: plain-language product copy, Fernway demo help center, warm narrated video (Gemini TTS), recaptured portfolio images, portfolio zip; ruff fixes for the showcase scripts.
- 2026-11-28/12-02 – Claude Code (desktop) – Live demo: Neon + Render + one Vercel project; read-only demo dashboard login with masked leads; Fernway store at /demo with article pages; seed_live.sh; verified end to end.
- 2026-12-09 – Claude Code (desktop) – Committed the portfolio pack (final video with and without music, 8 screenshots) to showcase/portfolio-kit/ and linked it from the README.

## Open items and known limits

Moved out of the public README and case study on 2026-12-19, so those stay focused on what the project does and has proven. Keep this list current; it is for development, not for readers of the README.

### From README: Limitations & next steps

- No OCR for scanned PDFs and no headless browser for JavaScript-heavy single-page sites.
- Uploaded files live in Postgres; moving them to Blob Storage (already provisioned in Azure) is the next step for large corpora.
- One bot per deployment (`bot_id` is reserved for multi-bot).
- The test set still needs a hand check; the reranker setup hasn't been measured.
- Demo GIF and video are still to do.

### From README evaluation notes

**Small test set, not yet hand-checked.** 50 answerable + 10 unanswerable questions (7 near-misses that use real FastAPI terms), **drafted with an LLM from the corpus; the hand check is still pending** (each line is `"reviewed": "pending-human-review"`). One question is 2 points on the answerable metrics, so the gaps between the two setups are within noise except context precision.

### From README evaluation notes

*Latency compares network conditions, not retrieval: the meaning-only run spanned two days of dropped connections and free-tier 503 retries (15 answers over 10 s); the hybrid run ran in one evening (1 over 10 s). Hybrid's 1.5 s / 3.2 s is the representative figure.

### From README evaluation notes

**Not measured:** the reranker setup (needs the `reranker` image extra, see Gotchas in AGENTS.md).

### From docs/case-study.md: Limits and next steps

No OCR for scanned PDFs; one bot per deployment; the optional reranker is built but not yet measured.
