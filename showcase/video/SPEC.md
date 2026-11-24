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
| Format | 1920×1080, 30 fps, ~50 s, English, captions on every feature shot (works muted in feeds). |
| Audio | No BGM given → Agent picks `bgm-tech-house.mp3` from the library; SFX from the library. Two renders: with BGM and without (SFX kept). |
| Data | All on-screen data is public or fictional: FastAPI docs (MIT) as the corpus, demo questions, fictional lead "Sam Rivera / sam.rivera@example.com", demo admin `admin@example.com`. Eval numbers are the real measured results (`eval/results.json`, hybrid setup). |

### Requirement → execution decisions

| Requirement | Decision |
|---|---|
| Real product, not a mock | Every product surface is a real 2x screenshot from the running stack (`scripts/showcase/video-capture.mjs`); motion is added in Remotion. Hand-built pieces: title cards, captions, the odometer metric, the outro wordmark (non-replication surfaces, Q1). |
| Portfolio viewers watch muted, on small screens | Captions 64 px Geist 600 (≈56 px ascender-to-descender measured, Q11 ≥ 56 px) in a lower-third card at the bottom left, clear of the widget panel. |
| Credibility | Numbers in the video equal `eval/results.json`; the metric shot names what is measured. |
| Attention span | Open ≈ 4 s, one feature per shot, 2 breathing title cards, every shot ends in a true rest ≥ 30 f. |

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

Transitions (shot-transitions card): style C focus hand-off at every seam (14 f overlap; outgoing blurs 0→8 px and fades, incoming starts 2 f later and pulls focus). The light UI rules out A (white flash) and the D-style dark card.

## 3. Storyboard (frames @ 30 fps, as built; `src/Main.tsx` SHOTS is the source of truth)

| # | Frames | Shot | Key motion | Caption |
|---|---|---|---|---|
| 1 | 0–125 | Logo chip lands (f6–24, y1 > 1); "Support Copilot" blur-slides over 64 f (≈20 f per word, settled f76); tagline (f34–98); hold to the hand-off (≥ 30 f on the wordmark) | blur-slide | — (brand) |
| 2 | 111–418 | Sharp establishing frame of the docs page (15 f) → camera pushes onto the widget (40 f, viewport stays inside the page). Question types (18 chars/s), Send, bubble lands; answer arrives block by block (summary first, 22 f before the next block), list scrolls with it; sources block converges; one panel completion pulse; camera pushes onto the citation (zoom 2.3: "[4]" and the source card read at full size); 36 f rest | ai-stream-response | "Every answer cites its source." |
| 3 | 404–494 | Title card "No made-up answers." | blur-slide (64 f window) | — |
| 4 | 480–814 | Off-topic question types and sends; "I don't know" lands; lead form converges; name and email type; cursor arcs in (wrist overshoot), 4 f hover lift, clicks Send: press + ripple + punch-in 1→1.3, hold 20 f, back 18 f; form fades into the success note; 36 f rest | cursor performance A | "It says “I don’t know” and takes a message." |
| 5 | 800–975 | Dashboard: close on the KPI row (zoom 1.52, hold 20 f) → 100 f crane to full-bleed zoom 1.0 (top-aligned, the top bar stays whole); each card row pulses once (0.15 ink) as it enters; 41 f static with the documentation-gaps table uncovered | crane-rise-reveal | "See answer quality and documentation gaps." (ends before the static) |
| 6 | 961–1131 | Sources page; "Add source URL" pressed; the real dialog grows out of the button over the app's own 50 % black overlay; URL types in; camera eases onto the dialog; one highlight ring on "Start crawl & ingestion" | custom dialog morph | "Add a docs site or upload PDFs." |
| 7 | 1117–1207 | Title card "Accuracy you can measure." | blur-slide | — |
| 8 | 1193–1358 | "100%" rolls and locks digit by digit (42/49/56 f), lock pulse, label "of citations point to a real source", chips "Faithfulness 0.996 · 10 / 10 off-topic questions declined · 3 / 3 injection probes ignored"; ≥ 45 f static | odometer | (label is the caption) |
| 9 | 1344–1504 | Group photo: widget panel, source card, lead form, KPI card, eval card, dialog fly in; wordmark letterpress; rule; "FastAPI · Postgres + pgvector · Gemini · Next.js"; sign-off hold; fade | outro-group-photo-launch | — (clean) |

Total 1504 f = 50.1 s. Numbers: citation validity 1.0, faithfulness 0.99583, 10/10 unanswerable declined, 3/3 injection probes (eval/results.json, hybrid).

## 4. Deliberate deviations
- ai-stream-response: the 6–8 evidence rows with lagged status icons become the widget's real answer blocks plus one converging sources block (the product has one source card for this answer); its camera is a push (1→1.5, later 2.3 onto the citation) instead of the card's 1.04→1.0 micro-retreat, because the citation must be readable.
- crane-rise-reveal starts at zoom 1.52 on the whole KPI row (3.2 would show one number) and rises toward the bottom; row pulse 0.15 ink on white cards (card: 0.22 on grey).
- input-trigger-moves A punches in to 1.3 (card 1.4) about a pivot left of the click: the panel sits at the frame's right edge and 1.4 pushed the form off-frame.
- The dashboard caption avoids "speed": the demo's p95 latency (one slow 22 s answer) doesn't support it.
- Typing at ~18 characters per second (a quick human typist) to keep the shots under ~10 s.
- BGM is a bed, not cut-to-beat (no beat analysis); all cuts are focus hand-offs, so there are no hard cuts to land on beats.
- Audio output lag is not measured for this pipeline; cues are pulled 1 f earlier per the skill's ~1.3 f measurement for the same Remotion → AAC path.
- Widget answers in the video were captured with `gemini-3.5-flash-lite` because the app's default `gemini-3.1-flash-lite` was returning 503 "high demand" for hours on the free tier; the API was switched back right after. The eval numbers shown are the measured 3.1 Flash-Lite results.
- The dashboard's demo traffic (10 conversations, 1 lead, dates spread over the week) was regenerated with `gemini-3.5-flash-lite` for the same reason; its numbers are real for that run (time to first token p50 1.24 s; one slow 22 s answer sets the p95).
- Q8 "stage light + gold dust" is re-skinned: indigo stage light and 18 white-indigo motes on a light page (gold would clash with the product palette).
- Captions are a white (90 %) lower-third card at the bottom left instead of a centred strip, so they stay readable over UI and never cover the widget panel.
- Shot 6 uses a custom modal morph (no matching card); risk noted, verified by stills.
