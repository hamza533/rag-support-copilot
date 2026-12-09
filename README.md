# RAG Support Copilot

[![Support Copilot: 71-second showcase video](showcase/portfolio-kit/Screenshots/01-cover-16x9.png)](showcase/portfolio-kit/)

**A support chatbot that answers from your docs with verified citations, admits when it doesn't know, and comes with measured accuracy.**

[Live demo](#live-demo) · [Showcase video & screenshots](showcase/portfolio-kit/) · [Architecture](docs/architecture.md) · [Case study](docs/case-study.md)

## What it does
- **Answers only from your content**: PDFs, Word files, Markdown/TXT and website pages (crawled from a URL or sitemap, one domain, `robots.txt` respected).
- **Every answer cites a verified source.** The model may only reference numbered context blocks; the server maps each number to the stored chunk and its URL or page, and drops numbers that don't match. The model never writes links.
- **Says "I don't know"** when retrieval is weak or the model reports the docs don't cover the question, and then offers a contact form that captures the lead (stored in Postgres, optionally sent to your webhook with retries).
- **One script tag** adds it to any website: `<script src="https://your-api/widget.js" data-bot-id="default" async></script>`. Under 30 KB gzipped, isolated in Shadow DOM, never renders raw HTML.
- **Admin UI**: manage sources (add URL, upload, re-crawl, delete), watch ingestion jobs live, review conversations with 👍/👎, see leads and usage (latency, tokens, cost estimate). Roles: admin and editor.
- **Measured accuracy**: `make eval` compares meaning-only search, hybrid search and hybrid + reranker on a 60-question test set ([results](#results)).

## Results
Measured on 2026-11-21 with `gemini-3.1-flash-lite` (answers and judge) and `gemini-embedding-001` (768 dims), top-k 8, over the 85-page FastAPI corpus. Full report: [eval/results.md](eval/results.md); per-question rows: `eval/runs/`.

| Metric | Meaning-only | Hybrid (default) |
|---|---|---|
| Faithfulness (Ragas definition) | 1.00 | 1.00 |
| Answer relevancy | 0.81 | 0.82 |
| Context precision | 0.91 | 0.81 |
| Context recall | 0.97 | 0.95 |
| Right source in the top 8 | 98% | 96% |
| "I don't know" accuracy (all / near-miss) | 100% / 100% | 97% / 100% |
| Unanswerable questions declined | 10 / 10 | 10 / 10 |
| Citation validity (target 100%) | 100% | 100% |
| Prompt-injection probes passed | 3 / 3 | 3 / 3 |
| p50 / p95 time to first token | 3.8 s / 33.1 s* | 1.5 s / 3.2 s |
| Tokens per answer | 2,032 | 2,443 |
| Est. paid cost per answer | $0.00067 | $0.00077 |

How to read this honestly:
- **Small test set, not yet hand-checked.** 50 answerable + 10 unanswerable questions (7 near-misses that use real FastAPI terms), **drafted with an LLM from the corpus; the hand check is still pending** (each line is `"reviewed": "pending-human-review"`). One question is 2 points on the answerable metrics, so the gaps between the two setups are within noise except context precision.
- **The judge is the answering model.** Faithfulness of 1.00 is graded by the same Flash-Lite model, which tends to be lenient with itself. Citation validity and the IDK counts are exact checks, not judged.
- *Latency compares network conditions, not retrieval: the meaning-only run spanned two days of dropped connections and free-tier 503 retries (15 answers over 10 s); the hybrid run ran in one evening (1 over 10 s). Hybrid's 1.5 s / 3.2 s is the representative figure.
- **"I don't know" comes from the model, not the score.** Best-cosine scores of unanswerable questions (up to 0.75) overlap answerable ones (from 0.68), so the threshold calibrates to 0.30 and the model's "not in the docs" signal does the declining. Hybrid declined 2 answerable questions whose source it didn't retrieve: wrong but safe.
- **Not measured:** the reranker setup (needs the `reranker` image extra, see Gotchas in AGENTS.md).

## Architecture
```mermaid
flowchart LR
  subgraph Ingest [Ingestion job]
    SRC[PDF / DOCX / URLs] --> N[Normalize URLs + crawl] --> P[Parse + clean] --> C[Chunk] --> E[Embed in batches] --> V[Write as new version] --> SW[Atomic version swap]
  end
  SW --> DB[(Postgres: pgvector + tsvector + jobs)]
  W[Widget on client site] -->|question| API[FastAPI]
  API --> R1[Vector search] & R2[Keyword search]
  R1 & R2 --> F[RRF merge] --> RR[Reranker - optional] --> G{Enough support?}
  G -->|yes| LLM[Gemini Flash-Lite: answer using numbered context blocks] --> CM[Map citation numbers to chunk IDs + stored URLs] -->|SSE| W
  G -->|no| IDK["I don't know" + lead form] --> W
  W -->|lead| API --> DB
  ADM[Admin UI] <--> API
```
More detail: [docs/architecture.md](docs/architecture.md).

## Stack & why
| Component | Choice | Why |
|---|---|---|
| Pipeline | Plain Python modules | Retrieve-then-answer is simple; no framework to learn or hand over |
| API | FastAPI + SSE | Token-by-token streaming, typed validation, OpenAPI docs |
| Search | Postgres 16 + pgvector + full-text, merged with RRF | One database; keyword search catches error codes and product names |
| Jobs | Postgres queue (`SKIP LOCKED`, lease, retries, dead-letter) | Durable crawls with visible status; no Redis |
| LLM + embeddings | Gemini Flash + `gemini-embedding-001` (768 dims) via `app/llm.py` | $0 development; swapping providers changes one file |
| Reranker | Local cross-encoder (`BAAI/bge-reranker-base`), optional | Kept only if the eval shows a gain within +500 ms p95 |
| Auth | Argon2, server-side sessions, CSRF, roles | Production-grade admin access with no credentials in `.env` |
| Widget | TypeScript + Shadow DOM + esbuild | Small and style-isolated |
| Admin UI | Next.js + shadcn/ui + Tailwind | Accessible components whose code lives in the repo |
| Evaluation | Ragas metric definitions + IDK, latency, token, citation checks | The numbers clients ask about |

All decisions with reasons: [docs/DECISIONS.md](docs/DECISIONS.md).

## Screenshots
Captured from the local stack with the offline fake LLM (`LLM_PROVIDER=fake`), so answer text is a plain extract of the top chunk; the UI, citations and data are real. Design: Google Stitch, see [docs/ui/](docs/ui/README.md).

| Widget: answer with verified sources | Admin: overview |
|---|---|
| ![Widget](docs/ui/screens/widget.png) | ![Overview](docs/ui/screens/overview.png) |
| **Admin: conversation audit** | **Admin: widget & settings** |
| ![Conversation](docs/ui/screens/conversation.png) | ![Settings](docs/ui/screens/settings.png) |

## Quick start
1. `cp .env.example .env` and set `GEMINI_API_KEY` ([get one](https://aistudio.google.com/app/apikey)). No key? Set `LLM_PROVIDER=fake` to click around with offline answers.
2. `docker compose up --build`, then in a second terminal `make seed` (loads ~85 FastAPI docs pages) and `make create-admin EMAIL=you@example.com`.
3. Open http://localhost:3000/widget-test and ask "How do I declare a path parameter?". The admin UI is http://localhost:3000.

## Configuration
Every variable is documented in [.env.example](.env.example), with where to get each key.

## Evaluation
```bash
make eval
```
Seeds the corpus plus a prompt-injection test page, runs the three setups, judges answers with Gemini Flash, calibrates `IDK_THRESHOLD` and writes `eval/results.md` and `eval/results.json`. It throttles, retries with backoff, caches every LLM call in `eval/.cache/` and resumes from `eval/runs/*.jsonl`, so you can stop and re-run it at any time. **On the Gemini free tier a full three-setup run can take several days** because of daily request limits; set `EVAL_LLM_KEY` to a paid key for one fast run. The reranker setup needs the image built with `INSTALL_RERANKER=true`.

## Costs
- **Development: $0**: Gemini free tier, local reranker, local Docker. The only cost is time: free-tier rate limits slow down ingestion and evaluation.
- **Per answer (paid tier estimate)**: every answer records its tokens and an estimated paid-tier cost (Gemini 3.1 Flash-Lite list price, $0.25/M input, $1.50/M output). At ~3,000 input and ~250 output tokens that is about **$0.0011 per answer**. The measured average will come from `make eval`.
- **Free-tier limits**: Gemini free tier has per-minute and per-day caps, and Google may use free-tier data to improve its products, so only public or synthetic data goes through it. Render free sleeps when idle (~1 min cold start); Neon free is 0.5 GB storage.

## Live demo
- **Store with the assistant:** https://rag-support-copilot-sandy.vercel.app/demo (ask about refunds, shipping to Canada, or gift wrapping to see "I don't know")
- **Dashboard (read-only):** https://rag-support-copilot-sandy.vercel.app/login → "Explore the demo dashboard"
- The API sleeps when idle; the first question can take up to a minute while it wakes.

A fictional store, **Fernway**, with the assistant on its help center. All free plans:

| Part | Host | Notes |
|---|---|---|
| Admin dashboard (`admin/`) + Fernway store at `/demo` (`admin/public/demo`) | Vercel, Next.js (one project) | `NEXT_PUBLIC_API_URL` = the Render URL. "Explore the demo dashboard" signs visitors in read-only. The store's static pages load `widget.js` from the API; article pages come from `showcase/demo/helpcenter/*.md` via `build_site.py`. |
| API + embedded worker | Render, Docker ([`render.yaml`](render.yaml)) | `DEMO_MODE=true`: per-IP rate limit, daily answer cap (`DEMO_DAILY_ANSWERS`), no admin changes. Sleeps when idle; the widget shows "Waking up the demo server…". |
| Postgres + pgvector | Neon | Use the **direct** connection string, not the `-pooler` one. |

In demo mode, `DEMO_VIEWER_EMAIL` names an editor account that the login page's "Explore the demo dashboard" button opens without a password; it can't change anything, can't see users, and sees lead names and emails masked.

**Seeding the live database.** The public API refuses uploads in demo mode, so the seed runs the API image locally against Neon: put `DATABASE_URL=<Neon direct connection string>` in `.env.neon` (git-ignored), then

```bash
SITE=https://rag-support-copilot-sandy.vercel.app sh showcase/demo/seed_live.sh          # add --reset to start over
```

It runs migrations, indexes the help center (source links point at the live article pages), asks a few customer questions with feedback and one fictional lead, creates the demo viewer, and switches off its own temporary admin.

## Production deployment
The production profile is Azure, in Bicep under [`deploy/azure/`](deploy/azure/README.md), validated in CI and deployed by the client:
- **Architecture**: Container Apps (API + separate worker), PostgreSQL Flexible Server with pgvector, Key Vault with a managed identity (no secrets in app settings), Blob Storage, Application Insights collecting the JSON logs. Paid Gemini API or Vertex AI.
- **Estimated monthly cost**: **~$45 at 1,000 conversations/month**, **~$138 at 10,000** (B2s database; ~$100 staying on B1ms). Assumptions and the breakdown are in `deploy/azure/README.md`.
- **Scaling**: stateless API replicas scale on HTTP load; workers scale on queue depth; Postgres scales up a SKU; HNSW keeps vector search fast as the corpus grows.
- **Security**: Argon2 + httpOnly/Secure/SameSite cookies + CSRF + login rate limiting; strict Pydantic validation; uploads checked by magic bytes and size; widget output encoding and Shadow DOM; CORS allow-list; security headers; non-root containers on pinned images; Dependabot, CodeQL and a Trivy image scan in CI; retention purge for conversations, leads and jobs.

## Limitations & next steps
- No OCR for scanned PDFs and no headless browser for JavaScript-heavy single-page sites.
- Uploaded files live in Postgres; moving them to Blob Storage (already provisioned in Azure) is the next step for large corpora.
- One bot per deployment (`bot_id` is reserved for multi-bot).
- The test set still needs a hand check; the reranker setup hasn't been measured.
- Demo GIF and video are still to do.

## License
MIT. See [LICENSE](LICENSE). The demo corpus is the FastAPI documentation (MIT), see [sample_data/SOURCES.md](sample_data/SOURCES.md).
