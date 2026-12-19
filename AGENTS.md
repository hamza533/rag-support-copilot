# AGENTS.md

## Project
A support chatbot that answers from your docs with verified citations, admits when it doesn't know, and comes with measured accuracy. Full requirements: docs/SPEC.md. Shared rules: docs/CONVENTIONS.md.

## Start here
1. Read docs/PROGRESS.md (current status + next step).
2. Read docs/SPEC.md and docs/DECISIONS.md before changing the stack.

## Commands
make setup | make dev | make test | make lint | make check | make eval | make seed

Also: `make create-admin EMAIL=you@example.com`, `make widget`, `make widget-size`, `make e2e`, `make bicep`, `make seed-reset`.

## Structure
```
app/            FastAPI API + job worker (plain modules, no framework)
  llm.py          the ONLY provider module (Gemini REST; LLM_PROVIDER=fake for tests)
  crawl.py parse.py chunking.py ingest.py   ingestion pipeline
  retrieve.py rerank.py answer.py           hybrid search, reranker, grounded answering
  jobs.py handlers.py                       Postgres job queue + job handlers
  auth.py ratelimit.py                      sessions/CSRF/roles, Postgres rate limits
  api/public.py api/admin.py                widget + admin endpoints
  cli.py                                    create-admin, worker, seed
migrations/     Alembic (schema, pgvector, indexes)
widget/         embeddable widget (TypeScript, Shadow DOM, esbuild) -> app/static/widget.js
admin/          admin UI (Next.js + shadcn/ui + Tailwind) + Playwright e2e tests
eval/           testset.jsonl, run.py (three setups), judge.py, results.md/json, runs/
sample_data/    demo corpus (FastAPI docs, MIT) + injection test page
deploy/azure/   Bicep production profile (validated in CI, not deployed)
docs/           SPEC, CONVENTIONS, PROGRESS, DECISIONS, architecture, ui/
```

## Rules
- Follow docs/SPEC.md stack; adding a dependency requires a DECISIONS.md entry.
- `make check` must pass before committing; never commit secrets.
- Small conventional commits on a feat/ or fix/ branch.
- End every session by updating docs/PROGRESS.md (status, next step, session log line).
- The app never creates tables: every schema change is an Alembic migration.
- Only `app/llm.py` talks to an LLM provider.
- Logs carry IDs and metadata only: never questions, answers, document text, emails or keys.

## MCP servers
| Server | Why | Claude Code | Cursor / Codex / Antigravity |
|---|---|---|---|
| shadcn | install/browse UI components for admin/ | in .mcp.json | `pnpm dlx shadcn@latest mcp init --client cursor` (or `codex`); Antigravity: add `npx shadcn@latest mcp` in its MCP settings |
| neon (deploy step only) | manage the demo DB | `claude mcp add --transport http neon https://mcp.neon.tech/mcp` then `/mcp` to log in | add URL `https://mcp.neon.tech/mcp?readonly=true` in the tool's MCP settings |

## Gotchas
- **Gemini free tier limits.** Embeddings and chat have per-minute and per-day request caps. Ingestion throttles and retries with backoff; a 429 storm just means jobs retry later. `make eval` caches every LLM call in `eval/.cache/` and appends finished questions to `eval/runs/*.jsonl`, so re-running resumes. A full three-setup eval can take several days on the free tier; `EVAL_LLM_KEY` (paid) does it in one go. Free-tier data may be used by Google: only synthetic/public data goes through it.
- **Embedding dimension must match the pgvector column.** `EMBEDDING_DIM` (768) is baked into `chunks.embedding vector(768)` by migration 0001. Changing it needs a new migration that alters the column and a full re-embed (`make seed-reset` or re-crawl every source).
- **The reranker is off on the demo.** `RERANKER=on` needs the `reranker` extra (`INSTALL_RERANKER=true` at image build, pulls torch, ~1.5 GB) and doesn't fit Render's free 512 MB. The eval skips the reranker setup when it isn't installed.
- **Atomic re-index.** New chunks go in as `version = N+1` (invisible), then one transaction flips `sources.active_version` and deletes other versions. Never write chunks of the active version directly. Leftovers of an abandoned attempt are deleted at the start of the next run.
- **Stuck jobs recover by lease.** A running job holds `lease_expires_at`, renewed by a heartbeat. If the worker dies (or Render's free instance sleeps mid-crawl) the lease expires and the next claim picks the job up again. A worker that lost its lease raises `JobLostError` on its next progress update and can't publish (`assert_owner` runs inside the swap transaction). After `max_attempts` a job ends in `failed` (dead-letter); retry it from the Jobs page.
- **Citation mapping.** The model may only write `[n]`. `answer.CitationFilter` keeps numbers that match a retrieved block, removes the rest and strips model-written Markdown links; the server maps `n` → chunk ID → stored URL/page. Never let model text become a link.
- **Widget rules.** Shadow DOM (`:host{all:initial}`) so host CSS can't leak in; DOM built with `textContent` only (no `innerHTML`), so answers can't inject HTML/script; links only from citation data and only http(s). `ALLOWED_ORIGINS` is a browser-side check, not auth: per-IP rate limits always apply. CI fails if `widget.js` exceeds 30 KB gzipped.
- **CORS.** The admin UI calls the API through a Next.js rewrite (`/api/*`), so admin cookies are first-party and SameSite=Lax works. The API's CORS allow-list is `ALLOWED_ORIGINS` + `ADMIN_ORIGIN`.
- **Render cold start.** The free instance sleeps after ~15 min idle and takes up to ~1 min to wake. The widget pings `/health` and shows "Waking up the demo server…". With `WORKER_MODE=embedded`, queued jobs only run while the instance is awake.

## Public-facing docs

README.md and docs/case-study.md are read by recruiters and clients. Keep them to what the project does and what it has proven. Open items, known limits, pending evaluations and next steps go in docs/PROGRESS.md (section "Open items and known limits"), not in the README or the case study.
