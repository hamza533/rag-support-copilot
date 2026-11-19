# Changelog

All notable changes. Versions follow [Semantic Versioning](https://semver.org/); images are tagged with the version.

## [Unreleased]

## [0.1.0] - 2026-11-19
### Added
- Ingestion of PDF, DOCX, Markdown/TXT and websites (single-domain crawler with robots.txt, sitemap support, URL normalization).
- Safe re-indexing with versioned chunks and an atomic version swap.
- Postgres job queue with SKIP LOCKED claims, heartbeat leases, retries with backoff and dead-letter status; embedded or separate worker.
- Hybrid retrieval (pgvector + full-text, RRF) with an optional local cross-encoder reranker.
- Grounded answering over SSE with server-side citation mapping, prompt-injection delimiting and "I don't know" handling.
- Lead capture with idempotent webhook delivery.
- Admin API with Argon2 auth, sessions, CSRF and admin/editor roles; demo mode.
- Embeddable Shadow DOM widget, Next.js admin UI, evaluation runner, Azure Bicep profile, CI.
