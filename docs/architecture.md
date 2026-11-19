# Architecture

```mermaid
flowchart LR
  subgraph Ingest [Ingestion job - Postgres queue, SKIP LOCKED + lease]
    SRC[PDF / DOCX / MD / URLs] --> N[Normalize URLs + crawl<br/>robots.txt, one domain, page limit] --> P[Parse + clean<br/>trafilatura, pypdf, python-docx] --> C[Chunk by headings<br/>token limit + overlap] --> E[Embed in batches<br/>retry + backoff] --> V[Write as version N+1] --> SW[Atomic swap<br/>active_version = N+1]
  end
  SW --> DB[(Postgres 16<br/>pgvector + tsvector + jobs)]
  W[Widget on client site<br/>Shadow DOM] -->|question, SSE| API[FastAPI]
  API --> R1[Vector search<br/>cosine, HNSW] & R2[Keyword search<br/>ts_rank_cd]
  R1 & R2 --> F[RRF merge] --> RR[Reranker - optional] --> G{best cosine >= IDK_THRESHOLD?}
  G -->|yes| LLM[Gemini Flash<br/>numbered, delimited context] --> CM[Citation filter<br/>number -> chunk ID -> stored URL] -->|SSE tokens + citations| W
  G -->|no| IDK["I don't know" + lead form] --> W
  LLM -->|NO_ANSWER| IDK
  W -->|lead| API -->|lead row + webhook job| DB
  ADM[Admin UI - Next.js] -->|/api rewrite, session cookie + CSRF| API
  WK[Worker<br/>embedded or separate] <-->|claim / heartbeat| DB
```

## Request flow (chat)
1. The widget POSTs `/api/chat`. The API checks the `Origin` allow-list (browser check only) and the per-IP rate limit (always), and in demo mode the daily answer cap.
2. Retrieval embeds the question, runs vector and keyword search over chunks of each source's `active_version`, merges them with Reciprocal Rank Fusion (k = 60) and keeps the top 8.
3. If the best cosine similarity is under `IDK_THRESHOLD`, the bot answers "I don't know" and the widget shows the lead form, without calling the LLM.
4. Otherwise the retrieved chunks go to Gemini as numbered blocks between `<<<CONTEXT n>>>` markers, labelled untrusted. The model may answer, cite `[n]`, or reply `NO_ANSWER`.
5. While tokens stream, `CitationFilter` drops citation numbers that don't match a block and strips model-written links. On `done`, the server sends the citations: number → chunk ID → stored URL or page.
6. The message is stored with retrieval scores, time to first token, total time, tokens and estimated paid-tier cost.

## Ingestion flow
Adding a URL, uploading a file or clicking re-crawl creates a job (one active job per source). A worker claims it with `FOR UPDATE SKIP LOCKED`, holds a lease renewed by a heartbeat, writes the new chunks as version N+1, then flips `active_version` and deletes other versions in one transaction. A failure at any earlier point leaves version N live. An expired lease (crashed or sleeping worker) puts the job back on the queue; the stale worker can't publish.

## Production profile (Azure)
See `deploy/azure/README.md`: Container Apps (API + worker), PostgreSQL Flexible Server with pgvector, Key Vault with managed identity, Blob Storage, Application Insights. Validated in CI, not deployed by us.
