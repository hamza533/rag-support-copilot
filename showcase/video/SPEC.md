# Showcase video: design spec and storyboard (v2, narrated)

Mode: **autonomous free creation** (video-shotcraft pipeline). Owner direction for v2: "more
professional and user friendly, show which problem it solves, no technical details, warm and
professional voice-over". Owner choices: a friendly fictional help-center demo, a warm female voice.

## 0. Product brief

| Item | Decision |
|---|---|
| Product | Support Copilot: an AI assistant that answers customers from a company's own help content, links every answer to its source, and says "I don't know" (and takes the customer's details) instead of guessing; with a dashboard. |
| Use | Portfolio piece (Upwork, LinkedIn, Behance) for a freelance AI engineer. |
| Audience | Business owners and support managers, mostly non-technical. |
| Story | Problem → solution → proof: repetitive questions and guessing chatbots → answers from your own content with sources → honest fallback and leads → visibility → easy upkeep → tested trust → sign-off. |
| No technical details | No stack names, no model names, no metrics jargon (faithfulness, citations, injection, latency); the dashboard's telemetry row and evaluation card are softly blurred. |
| Format | 1920×1080, 30 fps, ~70 s, English narration + short on-screen lines for muted viewing. |
| Voice | Gemini text-to-speech, voice "Sulafat" (warm female), prefix "Say warmly and professionally, at a calm pace:"; script in `voiceover.json`, clips in `public/vo/`, measured spans in `public/vo/timing.json`. |
| Audio | Narration on top; music bed at 0.10; effects ~30 % lower than v1. Two renders: with music and without (narration + effects). |
| Data | A separate demo copy of the app (`docker compose -p rsc-demo`) with a clearly fictional store, "Fernway" (help pages in `showcase/demo/helpcenter`, links on the reserved `help.fernway.example` domain, a hand-built help page in `showcase/demo/site`). Fictional people only (Jordan Lee, Sam Rivera, example.com addresses). The trust numbers are the real measured results (`eval/results.json`, hybrid): citation validity 100 %, 10/10 unanswerable questions declined. |

## 1. Visual direction

Unchanged from v1: product-native light (slate/indigo, Geist + Inter, the admin's own fonts),
calm B2B motion (`bezier(0,0,0.2,1)`; landings `bezier(0.34,1.4,0.44,1)`), C-style focus
hand-offs at every seam (14 f overlap). The Fernway help page uses its own warm sand/green palette
so it reads as a customer's website, with the indigo widget on top.

## 2. Feature → shot mapping

| # | Beat | Card / technique |
|---|---|---|
| 0 | The problem: the same questions pile up; answered one by one; generic chatbots guess | custom scene (accelerating feed, R2) + blur-slide headlines |
| 1 | Meet Support Copilot | typography/blur-slide |
| 2 | Clear answer with its source | interaction/ai-stream-response + push onto the citation |
| 3 | "I don't know" + contact details | interaction/input-trigger-moves A |
| 4 | See what customers ask, and what's missing | opening/crane-rise-reveal |
| 5 | Add your help site or guides | custom dialog morph |
| 6 | Tested for trust | data/odometer-digit-roll |
| 7 | Sign-off | outro/outro-group-photo-launch |

## 3. Storyboard (as built; `src/Main.tsx` SHOTS is the source of truth)

Every shot lasts at least its narration line + 18 f + the 14 f hand-off; narration starts 8–14 f
into the shot (44 f in the outro, as the wordmark lands).

| # | Shot | Narration | On-screen |
|---|---|---|---|
| 0 | Customer questions arrive faster and faster (the same few repeating) → "Answered one by one." → a generic chatbot's confident answer lands and is stamped "Made up" | "Every day, your customers ask the same questions. Where's my order? How do refunds work? Your team answers them one by one, and many chatbots simply guess." | "The same questions. / Every single day." → "Answered one by one. / While more keep arriving." → "Or worse, guessed. / Many chatbots make answers up." |
| 1 | Logo lands, wordmark, tagline | "Meet Support Copilot. It answers from your own help content, and shows where every answer comes from." | "Answers from your own help content." |
| 2 | Fernway help page → widget; "How long does a refund take?" typed; answer streams; source card; push onto "Returns and refunds" | "A customer asks a question, and gets a clear answer in seconds, with a link to the exact page it came from." | "Clear answers, with the page they came from." |
| 3 | "Do you offer gift wrapping?" → "I don't know…"; contact form; name/email typed; Send clicked; thank-you note | "When the answer isn't in your content, it doesn't make one up. It says so, and collects the customer's details, so your team can follow up." | "No made-up answers. It takes a message instead." |
| 4 | Dashboard: KPI row → crane down to the unanswered-questions table (telemetry and evaluation softly blurred) | "You see every conversation, how often it helps, and which questions your help center doesn't cover yet." | "See what customers ask, and what's missing." |
| 5 | Sources page; Add source → dialog; help-site address typed | "Keeping it up to date is simple. Add your help site, or upload your guides." | "Add your help site or upload your guides." |
| 6 | "100%" rolls; "of the sources it cited were real"; chip "Said “I don’t know” to 10 of 10 questions it couldn’t answer"; note "Measured on 60 test questions." | "In our testing, every source it cited was real, and it said "I don't know" to every question it couldn't answer." | (on the card) |
| 7 | Group photo of the product around the wordmark | "Support Copilot. Answers your customers can trust." | "Answers your customers can trust." |

## 4. Deliberate deviations

- The problem scene is custom (no library card): a feed with accelerating arrivals and a rest before each narration beat (R2/R3), one stamp, no glints.
- ai-stream-response: one paragraph streams in over ~1 frame per 4 px of height, then one converging source block; camera pushes 1→1.5 and later 2.3 onto the citation so the source reads at full size.
- crane-rise-reveal starts at zoom 1.52 on the KPI row and rises to full-bleed zoom 1.0; row pulse 0.15 ink.
- input-trigger-moves A punches in to 1.3 (card 1.4) about a pivot left of the click: the panel sits at the frame's right edge.
- Dashboard telemetry (latency, tokens, cost) and the evaluation card are blurred: technical detail the owner asked to keep out.
- Typing at ~18 characters per second.
- BGM is a bed, not cut-to-beat; narration drives the cuts. Audio output lag not measured; cues pulled 1 f earlier per the skill's ~1.3 f measurement.
- The narration is synthetic (Gemini TTS); check Google's terms for commercial use of generated audio before paid use.
- The answer shot holds 28 f on the customer's help page before pushing in; during the citation close-up the help page on the left is softly blurred so the eye stays on the source card.
- The "I don't know" shot pushes gently onto the reply (1.5 → 1.8) and back before the form is filled in; the Send punch-in pivots on the panel's right edge, and the cursor fades out after the click.
- Product copy on screen (widget, dashboard, sources) was rewritten in plain language for this cut; see `docs/ui/stitch-design.md`.
