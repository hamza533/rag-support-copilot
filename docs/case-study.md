# Case study: RAG Support Copilot

**A support chatbot that answers only from a company's own docs, links every answer to its source, and says "I don't know" when the docs don't cover a question.**

Portfolio project · designed and built by Hamza Alam Khan with an AI-assisted workflow (Claude Code) · Nov–Dec 2026 · [README](../README.md) · [Live demo](https://rag-support-copilot-sandy.vercel.app/demo) · [Evaluation](../eval/results.md) · [Decisions](DECISIONS.md)

## The problem

Support chatbots that guess are worse than none: a confident wrong answer about refunds or shipping costs a customer and the company's trust. Companies need answers they can check, and a clear handoff when the docs run out.

## What I built

Ingestion for PDFs, Word files, Markdown and whole websites (crawled from a URL or sitemap). Hybrid search (meaning plus keywords) feeds a grounded answer that streams with numbered citations. When retrieval is weak or the model reports the docs don't cover the question, the bot says so and captures the customer's details as a lead. One script tag adds the chat widget to any website, and an admin UI manages sources, ingestion jobs, conversations, leads and usage.

## Key decisions

- **The model never writes links.** It may only cite numbered context blocks; the server maps each number to the stored chunk and its URL, and drops any number that doesn't match.
- **"I don't know" uses the best cosine score, not the fused ranking score**, because rank-based scores can't tell a strong match from the best of many weak ones.
- **Atomic re-indexing.** New chunks go in as an invisible new version and one transaction swaps it live, so a failed re-crawl leaves the previous version in place.
- **A widget that can't be hijacked**: Shadow DOM isolation, text-only rendering (no HTML from answers), links only from citation data, and a CI check that keeps it under 30 KB gzipped.
- **A crawler with an SSRF guard**: every request and redirect is checked against private and reserved addresses after DNS resolution.

## Challenges

- **Free-tier limits made a full evaluation take days.** Every model call is cached on disk and finished questions are appended, so a run resumes where it stopped.
- **Search results crowded out during re-indexing**: pgvector's iterative scan keeps searching until enough rows from the live version are found.
- **Honest grading**: the same model answers and judges, so the README notes that faithfulness is self-graded, while citation validity and "I don't know" counts are exact checks.

## Results

On a 60-question test set (50 answerable, 10 unanswerable) over an 85-page docs corpus, hybrid search:

- 100% citation validity; 10/10 unanswerable questions declined; 3/3 prompt-injection probes passed
- Right source in the top 8 for 96% of questions; context recall 0.95
- 1.5 s / 3.2 s to first token (p50 / p95); about $0.0008 per answer at paid prices
- 64 pytest tests, 31 widget tests and 6 Playwright end-to-end tests

The test set was drafted with an LLM and still needs a hand check.

## Stack

Python, FastAPI, PostgreSQL with pgvector (hybrid search with RRF), Gemini, TypeScript widget (esbuild, Shadow DOM), Next.js admin with shadcn/ui, Playwright, Docker; demo on Vercel, Render and Neon; production profile on Azure (Bicep).

## Limits and next steps

No OCR for scanned PDFs; one bot per deployment; the optional reranker is built but not yet measured.
