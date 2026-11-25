# Stitch design reference

Source: Google Stitch project "SupportPilot AI Customer Support Platform" (project id 16685042084934675804), read on 2026-11-19. The design calls the product "SupportPilot"; the app uses the name "Support Copilot" and the product name from `PRODUCT_NAME`.

Screenshots of the canvas (800 px captures, for reference only): `stitch/`.

## Design system ("SupportPilot Design System")
| Token | Value | Use |
|---|---|---|
| Primary | `#4F46E5` (indigo) | primary buttons, active nav pill, user chat bubbles, links, citation chips |
| Secondary | `#0F172A` (slate-900) | headings, "Inverted" buttons, code blocks |
| Tertiary | `#059669` (emerald) | success, grounded answers, "verified sources", online dots |
| Neutral | `#64748B` (slate-500) | muted text, borders tinted from the slate scale |
| Headline / label font | Geist | |
| Body font | Inter | |

Buttons: Primary (indigo filled), Secondary (light indigo `#EEF2FF` fill, indigo text), Inverted (slate-900), Outlined (white + slate border). Status chips are small rounded pills (green / amber / red). Cards: white, 1 px slate-200 border, ~12–16 px radius.

## Screens on the canvas
1. **Chat widget on website** (`stitch/chat-widget.jpg`): 380 px panel. Header with an indigo logo chip (paper plane), title + "AI Assistant" pill, "● Online" status line; telemetry strip and "Demo limit: 48/50 queries used"; indigo user bubbles on the right, light assistant bubbles on the left with inline `[1]` citation chips; "Verified documentation sources (n)" cards with title, external-link mark and a quoted snippet; "Helpful" pill + thumbs down; rounded composer with a square indigo send button; footer "Document-verified citations"; round launcher with a green online dot and an "Ask AI Docs ✨" pill.
2. **Overview dashboard** (`stitch/overview-dashboard.jpg`): sidebar (logo, "Demo mode" pill, Overview / Knowledge sources / Conversations / Leads / Widget & Settings, daily usage meter, "All systems operational"); header "System Overview & Analytics" with a "Live" eyebrow and Last 7 days / Export / Add Source actions; 4 KPI cards (questions, answered with sources, "I don't know" rate, leads captured) with sparklines; question volume chart (answered vs fallback bars + total line); "RAG Evaluation Results" card (faithfulness, answer relevancy, context precision, context recall); "Top unanswered questions" table with confidence pills and an "Add a source" action.
3. **Knowledge sources** (`stitch/knowledge-sources-add-url.jpg`): KPI cards, sources table with status chips (Ingested / Processing / Failed), upload dropzone, and the "Add Website URL to Knowledge Base" modal (URL, crawl page limit, same-domain toggle, estimated ingestion footprint, "Start Crawl & Ingestion").

## Screens described but not on the canvas
Stitch's assistant listed three more screens that were not present on the canvas when read; the admin UI follows these descriptions:
4. **Conversations & quality audits**: two-pane layout, filterable list (unanswered only, negative feedback) on the left, full transcript with retrieval cosine scores on the right.
5. **Leads & inquiries**: table with contact, intent and webhook status (delivered / failed with retry); slide-out drawer with the transcript and a webhook retry action.
6. **Widget & settings**: one-line embed script with copy, CORS allowed-origins list, widget preview; RAG threshold, reranker, citation display and lead-webhook test.

## Deviations
- Settings are environment-managed (stateless containers, 12-factor), so the settings screen is read-only except the webhook test.
- No crawl schedule ("crawl frequency" in the modal): re-crawls are manual or scripted.
- Numbers in the design are illustrative; the app shows real data from the API (`/api/admin/stats`, `/api/admin/eval`, `/api/admin/unanswered`).
- Customer-facing and admin copy uses plain language instead of the design's technical labels (for example "Answers linked to a source" instead of "grounded answers with citations", "Add website" instead of "Start Crawl & Ingestion", "Overview" instead of "Engine telemetry"), so non-technical owners can read it. Layout and components are unchanged.
