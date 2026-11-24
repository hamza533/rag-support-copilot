# Showcase video: design spec and storyboard

Mode: **autonomous free creation** (video-shotcraft pipeline). The owner chose "you decide everything";
decisions below are recorded instead of confirmed.

## 0. Product brief

| Item | Decision |
|---|---|
| Product | Support Copilot: a support chatbot that answers from your docs with verified citations, says "I don't know" (and captures a lead) instead of guessing, with an admin dashboard and measured accuracy. |
| Use | Portfolio piece (Upwork, LinkedIn, Behance) for a freelance AI engineer. |
| Audience | Clients hiring for a "chatbot on our docs" / RAG build; mostly non-technical founders and product people, some engineers. |
| Core message | It answers *with proof*, it is honest when it doesn't know, and you can measure it. |
| Must-show features | 1 cited streaming answer in the embeddable widget · 2 "I don't know" + lead form · 3 admin dashboard (quality, latency, gaps) · 4 adding a docs source · 5 measured accuracy · brand open/close. |
| Format | 1920×1080, 30 fps, ~40 s, English, captions on every feature shot (works muted in feeds). |
| Audio | No BGM given → Agent picks `bgm-tech-house.mp3` from the library; SFX from the library. Two renders: with BGM and without (SFX kept). |
| Data | All on-screen data is public or fictional: FastAPI docs (MIT) as the corpus, demo questions, fictional lead "Sam Rivera / sam.rivera@example.com", demo admin `admin@example.com`. Eval numbers are the real measured results (`eval/results.json`, hybrid setup). |

### Requirement → execution decisions

| Requirement | Decision |
|---|---|
| Real product, not a mock | Every product surface is a real 2x screenshot from the running stack (`scripts/showcase/video-capture.mjs`); motion is added in Remotion. Hand-built pieces: title cards, captions, the odometer metric, the outro wordmark (non-replication surfaces, Q1). |
| Portfolio viewers watch muted, on small screens | Captions 60 px Geist 600 on a light scrim (Q11 ≥ 56 px). |
| Credibility | Numbers in the video equal `eval/results.json`; the metric shot names what is measured. |
| 40 s attention span | Open ≤ 3.5 s, one feature per shot, 2 breathing title cards. |

## 1. Visual direction

Three directions considered:
1. **Product-native light (chosen):** the admin's own light slate/indigo UI, Geist headlines, soft indigo/emerald radial light, white cards with slate borders. Calm, trustworthy B2B.
2. Dark "AI launch" (navy, glows): reads more "launch film", but the product UI is light; every cut would flip brightness. Rejected (principle 2: visual language grows from the product).
3. Paper/serif (Ink Press template): wrong product voice. Rejected.

Styleframe: skipped as a separate HTML file. The portfolio slides (`showcase/screenshots/portfolio/*.png`) were built from the same tokens and already validate type, palette and composition at 16:9 and 4:3.

### Tokens (from `docs/ui/stitch-design.md` and the admin CSS)

| Token | Value |
|---|---|
| Background | `#F8FAFC`, radial light `#E0E7FF` (top right) and `#ECFDF5` (bottom left) |
| Ink / muted | `#0F172A` / `#64748B` |
| Primary (indigo) | `#4F46E5`, soft `#EEF2FF` |
| Success (emerald) | `#059669` |
| Border | `#E2E8F0`; cards radius 16–18, shadow `0 40px 90px rgba(15,23,42,.18)` |
| Type | Geist 800 headlines (tracking −0.025em), Geist 600 captions, Inter body; the admin's own self-hosted font files |

### Motion personality

Preset **professional / trustworthy (B2B)**: main move ~21 f, `bezier(0,0,0.2,1)`, no overshoot on fades and pans. Exceptions where something lands (per judgement rules): pop-ins and fly-ins use `bezier(0.34,1.4,0.44,1)` (y1 > 1). Camera never shakes (Q3). Three words: *calm, precise, confident*.

## 2. Feature → shot mapping

| # | Feature | Card (style) | Why |
|---|---|---|---|
| 1 | Brand open | `typography/blur-slide` | Low-energy default reveal; the logo chip lands once |
| 2 | Cited streaming answer | `interaction/ai-stream-response` + PageCam push-in | "Conclusion first, evidence after": answer blocks land, then the source card converges |
| 3 | Breather | `typography/blur-slide` title card | Lead-in for the honesty feature (C2) |
| 4 | "I don't know" + lead | `interaction/input-trigger-moves` A (cursor performance) | First-person: type, click Send, punch-in 1.4 and back |
| 5 | Dashboard | `opening/crane-rise-reveal` | Detail → whole: from one KPI to the full overview, row pulses on crossing |
| 6 | Add a docs source | modal scale-in from its button + typed URL (custom, small) | No library card fits a dialog morph; kept short and flat |
| 7 | Breather | blur-slide title card | Lead-in to the numbers |
| 8 | Measured accuracy | `data/odometer-digit-roll` | One king metric, full screen (100 % citation validity) |
| 9 | Outro | `outro/outro-group-photo-launch` | Group photo of every shown feature around the wordmark (Q8) |

Transitions (shot-transitions card): 1→2 C focus hand-off; 2→3, 4→5 (via card), 6→7 D-style fade through the background; 3→4, 7→8 C; 5→6 A flash-cut is avoided (light UI already bright) → C focus hand-off; 8→9 C.

## 3. Storyboard (frames @ 30 fps, as built; `src/Main.tsx` SHOTS is the source of truth)

Shots overlap by 14 f: every seam is a C-style focus hand-off (outgoing blurs 0→8 px and fades,
incoming starts 2 f later and pulls focus 8 px→0).

| # | Frames | Shot | Key motion | Caption |
|---|---|---|---|---|
| 1 | 0–105 | Logo chip lands (f6–24, y1 > 1), "Support Copilot" blur-slides (f16–52), tagline (f30–74), hold to the cut | blur-slide | — (brand) |
| 2 | 91–331 | Docs page → camera pushes onto the widget (40 f). Question types in the composer at ~25 chars/s, Send, bubble lands; answer arrives block by block (summary first, 22 f before the next block), the list scrolls with it; sources block converges; one panel completion pulse; ≥ 35 f rest | ai-stream-response | "Every answer cites the exact page it came from." |
| 3 | 317–377 | Title card "Not in the docs?" / "It says so, and takes a message." | blur-slide | — |
| 4 | 363–633 | Off-topic question types and sends; "I don't know" lands; lead form converges; name and email type; cursor arcs in (wrist overshoot), clicks Send: press + ripple + punch-in 1→1.4, hold 20 f, back; success note; rest | cursor performance A | "No guessing: it says “I don’t know” and captures the lead." |
| 5 | 619–779 | Dashboard: close on the KPI row (zoom 1.52, hold 20 f) → 100 f crane to the whole page; each card row pulses once as it enters; 40 f static | crane-rise-reveal | "See answer quality, speed and documentation gaps." |
| 6 | 765–905 | Sources page; "Add source URL" pressed; the real dialog grows out of the button; URL types in; camera eases onto the dialog; one highlight ring on "Start crawl & ingestion" | custom dialog morph | "Point it at a docs site, or upload PDFs." |
| 7 | 891–951 | Title card "Accuracy you can measure." | blur-slide | — |
| 8 | 937–1087 | "100%" rolls and locks digit by digit (42/49/56 f), lock pulse, label "of citations point to a real source", three chips | odometer | (label is the caption) |
| 9 | 1073–1233 | Group photo: widget panel, source card, lead form, KPI card, eval card, dialog fly in; wordmark letterpress; rule; "FastAPI · Postgres + pgvector · Gemini · Next.js"; sign-off hold; fade | outro-group-photo-launch | — (clean) |

Total 1233 f = 41.1 s.

## 4. Deliberate deviations
- crane-rise-reveal starts on the top KPI row, so rows enter from the bottom edge (the card's version rises from the bottom row); the row pulse on white cards is 0→0.08 ink instead of 0.22.
- Widget answers in the video were captured with `gemini-3.5-flash-lite` because the app's default `gemini-3.1-flash-lite` was returning 503 "high demand" for hours on the free tier; the API was switched back right after. The eval numbers shown are the measured 3.1 Flash-Lite results.
- The dashboard numbers are the local demo instance's real values; latency there includes free-tier retries.
- Q8 "stage light + gold dust" is re-skinned: indigo stage light and 18 white-indigo motes on a light page (gold would clash with the product palette).
- Captions use a pill scrim (white 88 %) instead of a free-floating strip, so they stay readable over UI.
- Shot 6 uses a custom modal morph (no matching card); risk noted, verified by stills.
