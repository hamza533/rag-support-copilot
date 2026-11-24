// Portfolio images (Upwork / Behance / LinkedIn) from the raw screenshots in showcase/screenshots/raw.
// Each slide: headline + one real screenshot in a browser frame, in the admin's design tokens.
// Run in the Playwright image (see scripts/showcase/README.md). Env: RAW, OUT.
import { chromium } from "playwright";
import { readFileSync, mkdirSync } from "node:fs";

const RAW = process.env.RAW || "/raw";
const ADMIN = process.env.ADMIN_URL || "http://localhost:3000";
const OUT = process.env.OUT || "/out";
mkdirSync(OUT, { recursive: true });
const img = (name) => `data:image/png;base64,${readFileSync(`${RAW}/${name}.png`).toString("base64")}`;

// The admin's self-hosted Geist/Inter (next/font): copy its @font-face rules with absolute URLs.
async function adminFonts() {
  const html = await (await fetch(`${ADMIN}/login`)).text();
  const out = [];
  for (const href of new Set(html.match(/\/_next\/static\/css\/[^"]+\.css/g) ?? [])) {
    const cssText = await (await fetch(ADMIN + href)).text();
    for (const rule of cssText.match(/@font-face\{[^}]+\}/g) ?? []) {
      if (!/font-family:(Geist|Inter)[;}]/.test(rule)) continue;
      // Inline as data: URLs (fonts from another origin would need CORS headers).
      const url = rule.match(/url\((\/_next\/[^)]+\.woff2)\)/)?.[1];
      if (!url) continue;
      const b64 = Buffer.from(await (await fetch(ADMIN + url)).arrayBuffer()).toString("base64");
      out.push(rule.replace(`url(${url})`, `url(data:font/woff2;base64,${b64})`));
    }
  }
  if (!out.length) throw new Error("no admin fonts found: is the admin running?");
  return out.join("\n");
}
const FONTS = await adminFonts();

// Design tokens from docs/ui/stitch-design.md
const T = {
  primary: "#4F46E5",
  primarySoft: "#EEF2FF",
  ink: "#0F172A",
  muted: "#64748B",
  border: "#E2E8F0",
  ok: "#059669",
  bg: "#F8FAFC",
};
const PLANE = `<svg viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M22 2 11 13"/><path d="M22 2 15 22l-4-9-9-4 20-7z"/></svg>`;

const css = `
${FONTS}
*{box-sizing:border-box;margin:0}
body{width:var(--w);height:var(--h);overflow:hidden;font-family:Inter,system-ui,sans-serif;color:${T.ink};
  background:radial-gradient(1100px 700px at 85% -10%, #E0E7FF 0%, transparent 60%),
             radial-gradient(900px 600px at -10% 110%, #ECFDF5 0%, transparent 55%), ${T.bg}}
.brand{display:flex;align-items:center;gap:12px;font-family:Geist;font-weight:700;font-size:22px}
.logo{width:44px;height:44px;border-radius:12px;background:${T.primary};display:flex;align-items:center;justify-content:center;
  box-shadow:0 8px 24px rgba(79,70,229,.35)}
.logo svg{width:22px;height:22px}
.eyebrow{font-family:Geist;font-weight:600;font-size:18px;letter-spacing:.14em;text-transform:uppercase;color:${T.primary}}
h1{font-family:Geist;font-weight:800;letter-spacing:-.025em;line-height:1.05}
.sub{color:${T.muted};line-height:1.45}
.frame{position:absolute;border-radius:18px;background:#fff;border:1px solid ${T.border};overflow:hidden;
  box-shadow:0 40px 90px rgba(15,23,42,.18),0 8px 24px rgba(15,23,42,.08)}
.bar{height:44px;display:flex;align-items:center;gap:8px;padding:0 18px;border-bottom:1px solid ${T.border};background:#fff}
.bar i{width:12px;height:12px;border-radius:50%;background:#E2E8F0;display:block}
.shot{background-repeat:no-repeat}
.chip{display:inline-flex;align-items:center;gap:8px;padding:10px 18px;border-radius:999px;background:#fff;border:1px solid ${T.border};
  font-family:Geist;font-weight:600;font-size:20px;box-shadow:0 2px 8px rgba(15,23,42,.05)}
.dot{width:9px;height:9px;border-radius:50%;background:${T.ok}}
`;

// Screenshot crop in CSS px of the 1440x900 capture: [x, y, w, h]; scaled to fill the frame width.
function frame({ name, crop, x, y, w, bar = true }) {
  const [cx, cy, cw, ch] = crop;
  const s = w / cw;
  const h = ch * s;
  return `<div class="frame" style="left:${x}px;top:${y}px;width:${w}px">
    ${bar ? '<div class="bar"><i></i><i></i><i></i></div>' : ""}
    <div class="shot" style="width:${w}px;height:${h}px;background-image:url(${img(name)});
      background-size:${1440 * s}px auto;background-position:${-cx * s}px ${-cy * s}px"></div></div>`;
}

function header({ eyebrow, title, sub, top = 84, size = 64 }) {
  return `<div style="position:absolute;left:96px;right:96px;top:${top}px">
    <div class="brand"><div class="logo">${PLANE}</div>Support Copilot</div>
    <div class="eyebrow" style="margin-top:44px">${eyebrow}</div>
    <h1 style="font-size:${size}px;margin-top:14px">${title}</h1>
    <p class="sub" style="font-size:27px;margin-top:18px;max-width:1280px">${sub}</p></div>`;
}

// Widget slides: copy on the left, the full 600px widget panel on the right.
function widgetSlide({ eyebrow, title, sub, name }) {
  return `<div style="position:absolute;left:96px;top:96px;width:690px">
      <div class="brand"><div class="logo">${PLANE}</div>Support Copilot</div>
      <div class="eyebrow" style="margin-top:150px">${eyebrow}</div>
      <h1 style="font-size:62px;margin-top:16px">${title}</h1>
      <p class="sub" style="font-size:26px;margin-top:22px">${sub}</p></div>
    ${frame({ name, crop: [1040, 208, 392, 604], x: 850, y: 100, w: 650, bar: false })}`;
}

const W43 = { w: 1600, h: 1200 };
const slides = [
  {
    file: "01-cover-16x9",
    w: 1920,
    h: 1080,
    html: `<div style="position:absolute;left:110px;top:150px;width:760px">
        <div class="brand" style="font-size:26px"><div class="logo" style="width:52px;height:52px">${PLANE}</div>Support Copilot</div>
        <h1 style="font-size:76px;margin-top:56px">The support bot that shows its sources.</h1>
        <p class="sub" style="font-size:29px;margin-top:28px">Answers from your docs with verified citations, says “I don't know” instead of guessing, and comes with measured accuracy.</p>
        <div style="display:flex;flex-wrap:wrap;gap:12px;margin-top:44px">
          <span class="chip"><span class="dot"></span>100% valid citations</span>
          <span class="chip"><span class="dot"></span>Faithfulness 0.996</span>
          <span class="chip"><span class="dot"></span>10/10 off-topic declined</span>
        </div></div>
      ${frame({ name: "overview", crop: [0, 0, 1440, 900], x: 930, y: 150, w: 1100 })}
      ${frame({ name: "widget-answer", crop: [1040, 208, 392, 604], x: 950, y: 330, w: 430, bar: false })}`,
  },
  {
    file: "02-cited-answers",
    ...W43,
    html: widgetSlide({
      eyebrow: "Cited answers",
      title: "Every answer links to the exact doc it came from.",
      sub: "The model may only write [n]; the server maps each number to the stored source. Invented citations are removed, and links never come from model text.",
      name: "widget-answer",
    }),
  },
  {
    file: "03-i-dont-know",
    ...W43,
    html: widgetSlide({
      eyebrow: "Honest fallback",
      title: "Says “I don't know”, then captures the lead.",
      sub: "When the docs don't cover a question it declines instead of guessing, and offers a contact form that lands in the admin and your webhook.",
      name: "widget-idk",
    }),
  },
  {
    file: "04-dashboard",
    ...W43,
    html:
      header({
        eyebrow: "Admin dashboard",
        title: "Quality, speed and doc gaps at a glance.",
        sub: "Answered-with-sources rate, “I don't know” rate, leads, latency, cost per answer, the latest evaluation and the questions your docs don't cover yet.",
      }) +
      frame({ name: "overview-full", crop: [0, 0, 1440, 900], x: 96, y: 440, w: 1408 }),
  },
  {
    file: "05-conversation-audit",
    ...W43,
    html:
      header({
        eyebrow: "Quality audits",
        title: "Audit every conversation and what it cited.",
        sub: "Full transcripts with the sources used, retrieval scores, time to first token, tokens and cost, plus filters for unanswered questions and negative feedback.",
      }) +
      frame({ name: "conversation", crop: [0, 0, 1440, 900], x: 96, y: 440, w: 1408 }),
  },
  {
    file: "06-knowledge-sources",
    ...W43,
    html:
      header({
        eyebrow: "Knowledge base",
        title: "Point it at a docs site, or upload PDFs.",
        sub: "Crawls one domain and respects robots.txt; PDF, DOCX and Markdown uploads. Re-indexing swaps versions atomically, so answers never see a half-built index.",
      }) +
      frame({ name: "sources-add-url", crop: [0, 0, 1440, 900], x: 96, y: 440, w: 1408 }),
  },
  {
    file: "07-measured-accuracy",
    ...W43,
    html: `${header({
      eyebrow: "Measured, not claimed",
      title: "Accuracy you can check.",
      sub: "60-question test set (50 answerable, 10 off-topic) run against the FastAPI docs with Gemini 3.1 Flash-Lite. Hybrid search, the default setup.",
    })}
      <div style="position:absolute;left:96px;right:96px;top:520px;display:grid;grid-template-columns:repeat(3,1fr);gap:24px">
        ${[
          ["0.996", "Faithfulness", "answers stick to the cited text"],
          ["100%", "Citation validity", "every [n] points at a real source"],
          ["10 / 10", "Off-topic declined", "says “I don't know” instead of guessing"],
          ["3 / 3", "Injection probes", "planted instructions in docs ignored"],
          ["0.95", "Context recall", "the needed facts were retrieved"],
          ["1.55 s", "Time to first token", "median, streamed over SSE"],
        ]
          .map(
            ([v, k, d]) => `<div style="background:#fff;border:1px solid ${T.border};border-radius:20px;padding:36px 34px;box-shadow:0 10px 30px rgba(15,23,42,.06)">
          <div style="font-family:Geist;font-weight:800;font-size:66px;letter-spacing:-.03em;color:${T.primary};font-variant-numeric:tabular-nums">${v}</div>
          <div style="font-family:Geist;font-weight:700;font-size:26px;margin-top:10px">${k}</div>
          <div class="sub" style="font-size:20px;margin-top:6px">${d}</div></div>`,
          )
          .join("")}
      </div>
      <p class="sub" style="position:absolute;left:96px;right:96px;bottom:70px;font-size:19px">Judge: the same model (LLM-as-judge, Ragas metric definitions). Test set drafted with an LLM; human review pending. Full numbers in eval/results.md.</p>`,
  },
  {
    file: "08-leads",
    ...W43,
    html:
      header({
        eyebrow: "Leads",
        title: "Unanswered questions become sales leads.",
        sub: "Each lead keeps its transcript and webhook delivery status, with a one-click retry if your CRM endpoint was down.",
      }) +
      frame({ name: "lead-drawer", crop: [0, 0, 1440, 900], x: 96, y: 440, w: 1408 }),
  },
  {
    file: "09-tech-stack",
    ...W43,
    html: `${header({
      eyebrow: "Under the hood",
      title: "Production-minded from day one.",
      sub: "One provider module, one database, everything in Docker. CI runs lint, types, tests, a Playwright end-to-end run and a container security scan.",
    })}
      <div style="position:absolute;left:96px;right:96px;top:560px;display:flex;flex-wrap:wrap;gap:16px">
        ${[
          "FastAPI + SSE streaming",
          "Postgres 16 + pgvector (HNSW)",
          "Hybrid search: vector + full-text, RRF",
          "Optional cross-encoder reranker",
          "Gemini 3.1 Flash-Lite (swappable)",
          "Postgres job queue with leases",
          "Atomic re-indexing",
          "Next.js + shadcn/ui admin",
          "Shadow DOM widget, 30 KB budget",
          "Sessions, CSRF, roles, rate limits",
          "Prompt-injection hardening",
          "Docker Compose · Azure Bicep",
          "GitHub Actions · Trivy · CodeQL",
          "Ragas-style evaluation harness",
        ]
          .map((t) => `<span class="chip" style="font-size:24px;padding:16px 24px">${t}</span>`)
          .join("")}
      </div>`,
  },
];

const browser = await chromium.launch();
for (const s of slides) {
  const page = await browser.newPage({ viewport: { width: s.w, height: s.h }, deviceScaleFactor: 2 });
  await page.setContent(
    `<!doctype html><html><head><meta charset="utf-8"><style>:root{--w:${s.w}px;--h:${s.h}px}${css}</style></head><body>${s.html}</body></html>`,
    { waitUntil: "networkidle" },
  );
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(400);
  const fonts = await page.evaluate(() =>
    [...document.fonts].some((f) => f.family.replace(/"/g, "") === "Geist" && f.status === "loaded"),
  );
  await page.screenshot({ path: `${OUT}/${s.file}.png` });
  console.log("saved", s.file, fonts ? "" : "(Geist NOT loaded)");
  await page.close();
}
await browser.close();
