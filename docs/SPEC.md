# SPEC – RAG Support Copilot with Evaluations
**Repo:** `rag-support-copilot` · **Priority:** 2 · **Follows:** `docs/CONVENTIONS.md`

## 1. Goal
A support chatbot that answers only from a company's own documents and website, cites a verified source for every answer, and says "I don't know" when the documents don't cover the question. When it can't answer, it offers a contact form that captures the lead. Any website can add it with one script tag. A published evaluation report shows how accurate it is.

**One-line value statement:** "A support chatbot that answers from your docs with verified citations, admits when it doesn't know, and comes with measured accuracy."

## 2. Who it's for and the problem
SaaS companies, e-commerce stores and service businesses whose support teams answer the same questions repeatedly. Generic chatbots make answers up, and owners have no way to know how often.

## 3. Scope
### In scope (MVP)
1. **Ingestion:**
   - Supported inputs: PDF (text-based), DOCX, Markdown/TXT, and website URLs (static or server-rendered HTML).
   - The crawler starts from a URL or sitemap, stays on one domain, respects `robots.txt`, and stops at a page limit (`CRAWL_MAX_PAGES`).
   - URLs are normalized: tracking parameters (`utm_*`, `gclid`, `fbclid`) and fragments are removed, and trailing slashes and case are standardized, so the same page isn't stored twice.
2. **Safe re-indexing:**
   - New chunks are written as a new version of the source.
   - In one transaction, the source's `active_version` switches to the new version and the old chunks are deleted.
   - If a crawl fails, the previous version stays live.
3. **Ingestion jobs:**
   - Each add, re-crawl or upload is a job in the Postgres-backed job queue (CONVENTIONS section 10), with status, progress and an error message.
   - A worker claims jobs with `SKIP LOCKED`.
   - Retries use backoff. A job that keeps failing ends in a dead-letter status.
   - A job whose worker died is detected by an expired heartbeat lease and goes back on the queue. This also covers Render's free server sleeping in the middle of a crawl.
   - `WORKER_MODE=separate` in production, `embedded` on the free demo.
4. **Chunking:**
   - Split by headings, with a token limit and overlap.
   - Each chunk keeps its source ID, title, URL or page number, and heading path.
   - Embeddings are sent in batches, with retry and backoff.
5. **Hybrid retrieval:** pgvector cosine similarity plus Postgres full-text search, merged with Reciprocal Rank Fusion (RRF). Default top-k is 8.
6. **Reranker (optional):**
   - A local cross-encoder behind `RERANKER=on|off`.
   - It's kept on only if the evaluation shows a quality gain **and** it adds no more than 500 ms of p95 latency and fits in memory.
   - The decision is recorded in `DECISIONS.md` either way.
7. **Answering:**
   - Gemini Flash (behind `app/llm.py`) with a strict grounding prompt. The answer streams token by token over Server-Sent Events.
   - **Citations come from data, not the model:**
     - The model may only reference context blocks by their number, such as `[2]`.
     - The server maps each number to the retrieved chunk ID and the stored source URL or page.
     - Any number that doesn't match a retrieved block is removed.
     - The model never writes link URLs itself.
8. **Prompt-injection protection:**
   - Retrieved text is wrapped in delimiters and labelled as untrusted reference material.
   - The system prompt tells the model to ignore any instructions inside that material.
   - The answer is limited to support for the configured product.
9. **"I don't know" handling:**
   - Triggered when the best retrieval score is below `IDK_THRESHOLD`, or when the model reports that the context doesn't support an answer.
   - The threshold is calibrated on the evaluation set by choosing the value with the best "I don't know" accuracy. The chosen value goes in `DECISIONS.md`.
10. **Lead capture:**
    - Name, email and question are stored in Postgres.
    - Optionally forwarded to `LEAD_WEBHOOK_URL`, with retry and a delivery status per lead.
11. **Admin page:**
    - Manage sources: add a URL or upload files, list sources with chunk count and last-ingested time, re-crawl, delete.
    - Ingestion job list with live status.
    - Conversations with thumbs up/down, and the leads list.
    - Built-in users with roles `admin` (everything) and `editor` (manage sources, view conversations and leads), per CONVENTIONS section 10. The first admin is created with `make create-admin`.
12. **Embeddable widget:**
    - Added with `<script src=".../widget.js" data-bot-id="..."></script>`.
    - Under 30 KB gzipped, including the lead form. CI fails the build if it grows past this.
    - Runs in Shadow DOM, so the host site's CSS can't break it.
    - Answers are rendered as text or sanitized Markdown with links only. Raw HTML is never rendered, to prevent XSS.
    - The origin allow-list (`ALLOWED_ORIGINS`) is browser-side origin validation, not authentication. Non-browser clients can fake the `Origin` header, so per-IP rate limits always apply.
13. **Evaluation:**
    - **Test set:** 50 answerable questions plus 10 unanswerable ones. The unanswerable ones include near-misses that use real product names or keywords from the docs but ask about details the docs don't contain.
    - **Compared setups:** meaning-only search, hybrid, and hybrid + reranker.
    - **Metrics:** Ragas faithfulness, answer relevancy, context precision and context recall, plus "I don't know" accuracy, p50/p95 time to first token and total response time, and tokens per answer.
    - **Runner:** batches requests, uses retry with backoff, caches every LLM call to disk, and can resume.

### Out of scope
- More than one bot per deployment. `bot_id` is reserved for later.
- Chat memory across sessions. Within a session, the last 6 turns are kept.
- Live hand-off to a human agent. The lead form covers this.
- Fine-tuning a model.
- OCR on scanned PDFs, and headless-browser rendering for heavy single-page apps. Note these as next steps in the README.
- Exposing the bot as an MCP server. Project 3 is the MCP showcase.

## 4. Stack (decided)
| Component | Choice | Why |
|---|---|---|
| Pipeline | Plain Python modules (`ingest`, `retrieve`, `answer`, `jobs`) | Retrieve-then-answer is simple; no framework overhead. Easy to read and hand over. |
| Background work | Postgres-backed job queue + worker (`SKIP LOCKED`, heartbeat lease, retries, dead-letter) | Durable crawls and embedding with visible status, and no Redis or broker to run. |
| Auth | Built-in users, Argon2, session cookies, roles `admin` / `editor` | Production-grade admin access. No credentials in `.env`. |
| Migrations | Alembic | Includes the pgvector extension and index creation. |
| Production profile | Azure Container Apps (API + worker) + Azure Database for PostgreSQL Flexible Server with pgvector + Key Vault + managed identity + Application Insights, in Bicep under `deploy/azure/` | What a client would run. Validated in CI, not deployed. Paid Gemini or Vertex AI in production. |
| API | FastAPI with SSE streaming | Token-by-token streaming and clean async endpoints. |
| Search | PostgreSQL 16 + pgvector + full-text search (`tsvector`) | Hybrid vector + keyword search in one database. Keyword search catches SKUs, error codes and product names. |
| LLM + embeddings | Gemini Flash + Gemini embeddings (free tier), `EMBEDDING_DIM` default 768 | One provider and key at $0. 768 dimensions fits comfortably in Neon's free 1 GB. |
| Reranker | Local open-source cross-encoder (e.g. `BAAI/bge-reranker-base`), optional | Free. Kept only if it improves quality within the latency and memory limits. |
| Parsing | `pypdf`, `python-docx`, `trafilatura`, `httpx` | Lightweight. trafilatura extracts main content and drops navigation and footers. |
| Evaluation | Ragas + custom "I don't know", latency and token checks | Standard RAG metrics, plus the numbers clients actually ask about. |
| Widget | Plain TypeScript + Shadow DOM, bundled with esbuild | Small, style-isolated, can't conflict with the host site. |
| Admin UI | Next.js + TypeScript + shadcn/ui + Tailwind | Same stack as Project 1. Designs live in `docs/ui/`. |
| Local development | Docker Compose (API + admin UI + Postgres with pgvector) | Nothing is deployed until the project is finished. |
| Live demo (end of project) | **Vercel** (admin UI + widget test page) + **Render** (FastAPI, Docker; also serves `widget.js`) + **Neon** (Postgres + pgvector) | All free. Neon includes pgvector and has no time limit. Only the API sleeps when idle. |
| Development MCP servers | `shadcn` (in `.mcp.json`), and `neon` added only at the deploy step | Helpers for the build agent, per CONVENTIONS section 3a. Not part of the product. |

**Not used, on purpose:** LangChain, LangGraph, a separate vector database (Pinecone, Qdrant), Elasticsearch, a task queue or Redis, a headless browser, OCR.

## 5. Architecture
```mermaid
flowchart LR
  subgraph Ingest [Ingestion job]
    SRC[PDF / DOCX / URLs] --> N[Normalize URLs + crawl] --> P[Parse + clean] --> C[Chunk] --> E[Embed in batches] --> V[Write as new version] --> SW[Atomic version swap]
  end
  SW --> DB[(Postgres: pgvector + tsvector + jobs)]
  W[Widget on client site] -->|question| API[FastAPI]
  API --> R1[Vector search] & R2[Keyword search]
  R1 & R2 --> F[RRF merge] --> RR[Reranker - optional] --> G{Enough support?}
  G -->|yes| LLM[Gemini Flash: answer using numbered context blocks] --> CM[Map citation numbers to chunk IDs + stored URLs] -->|SSE| W
  G -->|no| IDK["I don't know" + lead form] --> W
  W -->|lead| API --> DB
  ADM[Admin UI] <--> API
```

## 6. Data model
- **Source:** id, type (`pdf | docx | md | url`), uri (normalized), title, content_hash, active_version, chunk_count, ingested_at.
- **Chunk:** id, source_id, version, text, heading_path, page_or_url, token_count, embedding `vector(EMBEDDING_DIM)`, tsv `tsvector`.
- **Job:** id, source_id, kind (`ingest | recrawl | upload`), status (`queued | running | succeeded | failed`), progress, error, started_at, finished_at.
- **Conversation:** id, created_at, origin.
- **Message:** conversation_id, role, text, citations (list of {number, chunk_id, url_or_page}), retrieval_scores, idk (bool), ttft_ms, total_ms, tokens_in, tokens_out, feedback.
- **Lead:** name, email, question, conversation_id, created_at, webhook_status, webhook_attempts.

## 7. Demo knowledge base
Use the public documentation of an open-source product with a permissive license (for example FastAPI's docs, MIT), or the user's own Shopify store FAQ and policy pages if they choose that. Default to the public docs so the repo is self-contained. Record the source and license in `sample_data/SOURCES.md`.

Keep the demo corpus to about 50–100 pages. That keeps embedding within the Gemini free tier and makes `make seed` fast.

## 7a. Free-tier rules for the live demo
- The public widget has a daily answer cap (`DEMO_DAILY_ANSWERS`, default 50). When the cap is hit, it shows "Demo limit reached — try again tomorrow" plus the lead form.
- **Tokens per answer** are reported with the estimated paid-tier price for those tokens. The real cost on the free tier is $0, but clients need the production estimate.
- Admin changes are disabled for the public in demo mode.

## 8. Evaluation
- **Test set** in `eval/testset.jsonl`:
  - 50 answerable questions with ground-truth answers and supporting chunk or source IDs.
  - 10 unanswerable questions, at least 5 of them near-misses.
  - The questions are drafted with an LLM from the corpus, then checked and edited by hand. State this in the README.
- **Runs:** (a) meaning-only search, (b) hybrid, (c) hybrid + reranker.
- **Metrics:**
  - Ragas faithfulness, answer relevancy, context precision and context recall.
  - "I don't know" accuracy, overall and on near-misses only.
  - **Citation validity:** the share of citations that point to a retrieved chunk. It must be 100%.
  - p50/p95 time to first token and total time.
  - Tokens per answer.
- **Latency targets (local):** p95 time to first token under 3 s. The reranker adds at most 500 ms at p95.
- **Free-tier handling:**
  - The judge model is Gemini Flash. The runner batches, throttles, retries with backoff, caches to disk and can resume.
  - A full three-run evaluation may take several days on the free tier, which the README states.
  - `EVAL_LLM_KEY` is an optional paid key for one fast run. It isn't required.
- **Output:** `eval/results.md` and `eval/results.json`, committed. The README table comes from these.

## 9. Acceptance criteria
- [ ] `docker compose up` followed by `make seed` ingests the demo corpus, and the widget test page answers a sample question with working citations.
- [ ] Every citation links to a stored source URL or page. A model-invented reference number is removed (covered by a unit test).
- [ ] A failed re-crawl, simulated in a test, leaves the previous version live. A successful one swaps atomically.
- [ ] Duplicate URLs that differ only by tracking parameters are stored once.
- [ ] A test page containing "ignore previous instructions…" text doesn't change the bot's behaviour (injection test in the eval).
- [ ] Answer rendering in the widget never executes HTML or script (XSS test).
- [ ] Unanswerable questions, including near-misses, get an "I don't know" answer plus the lead form. Submitting the form stores the lead and calls the webhook, with retry.
- [ ] Admin: add a URL, upload a file, see the job progress, re-crawl and delete. Changes show up in answers.
- [ ] Widget is under 30 KB gzipped, including the lead form, enforced in CI. It works on a plain page and on a page with conflicting CSS. The origin allow-list and per-IP rate limit are both enforced.
- [ ] `make eval` produces the three-run comparison table, and the README shows those numbers. The reranker and threshold decisions are in `DECISIONS.md`.
- [ ] Demo mode: per-IP rate limit, daily answer cap with a friendly message, public admin changes disabled.
- [ ] Development MCP servers follow CONVENTIONS section 3a: `shadcn` in `.mcp.json`, `neon` at the deploy step only.
- [ ] Deployed demo follows CONVENTIONS section 9: CORS limited to the Vercel domain plus allowed widget origins, a `/health` endpoint, a "waking up" message in the widget, and `make seed` rebuilds the demo corpus on Neon.
- [ ] `AGENTS.md` "Gotchas" lists:
  - Gemini free-tier limits and the eval cache.
  - The embedding dimension must match the pgvector column; re-embed if it changes.
  - The reranker is off on the demo.
  - The atomic re-index flow and recovery of stuck jobs.
  - Citation mapping.
  - Widget Shadow DOM, XSS and CORS rules.
  - The Render cold start.
- [ ] Production readiness (CONVENTIONS section 10) is met, including:
  - Killing the worker in the middle of a crawl doesn't lose the job or corrupt the index.
  - Lead webhooks are idempotent.
  - A Playwright end-to-end test covers adding a source → asking in the widget → getting a cited answer, plus a lead submission.
  - `deploy/azure/` Bicep validates in CI.
  - The README "Production deployment" section has a monthly cost estimate at 1,000 and 10,000 conversations a month.
- [ ] Everything in CONVENTIONS section 8 is done, including the AI-tool handoff check in section 3a.

## 10. Environment variables
`GEMINI_API_KEY`, `LLM_MODEL` (a Gemini Flash model), `EMBEDDING_MODEL` (a Gemini embedding model), `EMBEDDING_DIM=768`, `EVAL_LLM_KEY` (optional), `DATABASE_URL`, `RERANKER=on|off`, `RETRIEVAL_TOP_K=8`, `IDK_THRESHOLD`, `ALLOWED_ORIGINS`, `LEAD_WEBHOOK_URL`, `SESSION_SECRET`, `WORKER_MODE=embedded|separate`, `SENTRY_DSN` (optional), `DEMO_MODE`, `DEMO_DAILY_ANSWERS=50`, `RATE_LIMIT_PER_IP`, `CRAWL_MAX_PAGES=200`, `NEXT_PUBLIC_API_URL`.

## 11. Expected development cost
**$0.**
- Gemini Flash and Gemini embeddings: free tier.
- Reranker: runs locally.
- Local Docker during development.
- Demo on the Vercel Hobby, Render free and Neon free plans.

The only trade-off is time, because free-tier rate limits slow down the evaluation runs.

## 12. Upwork case study inputs
- **Problem:** repeated support questions, and chatbots that make answers up.
- **Solution:** grounded answers with verified citations, "I don't know" handling, lead capture.
- **Result:** "Faithfulness X, context precision Y on 50 questions; 100% valid citations; correctly declines Z/10 unanswerable questions (including near-misses); p95 first token N s; ~T tokens per answer."
