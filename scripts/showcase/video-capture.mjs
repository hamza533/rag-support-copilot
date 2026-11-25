// Textures for the showcase video (showcase/video/public): real 2x screenshots of the running
// stack at 1920x1080, element cutouts, and layout.json with bounding boxes in CSS px.
// Env: ADMIN_EMAIL, ADMIN_PASSWORD, OUT (public dir), ONLY (comma list: widget,idk,dashboard,sources,fonts).
import { chromium } from "playwright";
import { mkdirSync, writeFileSync, readFileSync, existsSync } from "node:fs";

const BASE = process.env.BASE_URL || "http://localhost:3000";
// The page the widget is embedded on (a customer site); defaults to the admin's test page.
const HOST_PAGE = process.env.HOST_PAGE || `${BASE}/widget-test`;
const IDK_Q = process.env.IDK_Q || "What is the best sourdough hydration ratio?";
const ADD_URL = process.env.ADD_URL || "https://fastapi.tiangolo.com/tutorial/";
const OUT = process.env.OUT || "/out";
const TEX = `${OUT}/textures`;
const ONLY = (process.env.ONLY || "").split(",").filter(Boolean);
const want = (n) => ONLY.length === 0 || ONLY.includes(n);
mkdirSync(TEX, { recursive: true });
mkdirSync(`${OUT}/fonts`, { recursive: true });

const layoutPath = `${OUT}/layout.json`;
// Only this run's keys; merged into the file on save so parallel runs don't clobber each other.
const layout = {};
const save = () => {
  const cur = existsSync(layoutPath) ? JSON.parse(readFileSync(layoutPath, "utf8")) : {};
  writeFileSync(layoutPath, JSON.stringify({ ...cur, ...layout }, null, 2));
};

const browser = await chromium.launch();
const ctx = await browser.newContext({
  viewport: { width: 1920, height: 1080 },
  deviceScaleFactor: 2,
  colorScheme: "light",
  locale: "en-US",
  timezoneId: "UTC",
});

async function settle(p) {
  await p.waitForLoadState("networkidle").catch(() => {});
  await p.evaluate(() => document.fonts.ready);
  await p.waitForTimeout(700);
}
const box = async (loc) => {
  const b = await loc.boundingBox();
  return b && { x: Math.round(b.x), y: Math.round(b.y), w: Math.round(b.width), h: Math.round(b.height) };
};
// Run code inside the widget's shadow root.
const inWidget = (p, fn, arg) =>
  p.evaluate(
    ([src, a]) => {
      const host = document.getElementById("rsc-widget-host");
      const root = host.shadowRoot;
      return new Function("root", "arg", src)(root, a);
    },
    [fn, arg],
  );
const STYLE = (css) => `let s=root.getElementById('vid-style'); if(!s){s=document.createElement('style');s.id='vid-style';root.appendChild(s);} s.textContent=${JSON.stringify(css)};`;

// Width of the text typed into a field, with the field's own font (for the typing reveal).
async function measureField(p, loc, relTo) {
  const b = await box(loc);
  const r = relTo ? await box(relTo) : { x: 0, y: 0 };
  const m = await loc.evaluate((el) => {
    const cs = getComputedStyle(el);
    const c = document.createElement("canvas").getContext("2d");
    c.font = `${cs.fontStyle} ${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
    const v = el.value || "";
    // width after each typed character, so the typing reveal never cuts a glyph in half
    const prefix = Array.from({ length: v.length + 1 }, (_, i) => Math.round(c.measureText(v.slice(0, i)).width * 10) / 10);
    return { textW: c.measureText(v).width, prefix, pad: parseFloat(cs.paddingLeft) + parseFloat(cs.borderLeftWidth), text: v };
  });
  return { x: b.x - r.x, y: b.y - r.y, w: b.w, h: b.h, ...m };
}
let lastComposerText = null;

// Ask in a fresh conversation; the free tier sometimes answers 503, so retry on a new page.
async function askLive(ctxPage, question, ready, attempts = 6) {
  let p = ctxPage;
  for (let i = 0; i < attempts; i++) {
    if (i) {
      await p.close();
      p = await ctx.newPage();
      console.log("retrying in 45s", i);
      await new Promise((r) => setTimeout(r, 45_000));
    }
    await openWidget(p);
    await p.getByTestId("rsc-input").fill(question);
    await p.waitForTimeout(200);
    await p.locator(".composer").screenshot({ path: `${TEX}/composer-${ready}.png` });
    lastComposerText = await measureField(p, p.getByTestId("rsc-input"), p.locator(".composer"));
    await p.getByTestId("rsc-send").click();
    const ok = ready === "question" ? p.getByTestId("rsc-citation").first() : p.getByTestId("rsc-lead-form").last();
    const failed = p.getByText("Sorry, something went wrong", { exact: false }).first();
    const won = await Promise.race([
      ok.waitFor({ timeout: 180_000 }).then(() => true),
      failed.waitFor({ timeout: 180_000 }).then(() => false),
    ]).catch(() => false);
    if (won) return p;
  }
  throw new Error("no answer after retries");
}

async function openWidget(p) {
  await p.goto(HOST_PAGE);
  const launcher = p.getByTestId("rsc-launcher");
  await launcher.waitFor();
  if (!(await p.getByTestId("rsc-panel").isVisible())) await launcher.click();
  await p.getByTestId("rsc-panel").waitFor();
  await settle(p);
}

// Message list content as one tall strip: grow the panel so nothing scrolls, then shoot .msgs.
async function shootStrip(p, file) {
  await p.setViewportSize({ width: 1920, height: 2400 });
  await inWidget(p, STYLE(".panel{height:2200px!important;max-height:none!important}"));
  await p.waitForTimeout(400);
  const msgs = p.locator(".msgs");
  const origin = await box(msgs);
  await msgs.screenshot({ path: `${TEX}/${file}` });
  const rel = async (sel, nth = 0) => {
    const loc = p.locator(sel).nth(nth);
    if (!(await loc.count())) return null;
    const b = await box(loc);
    return b && { x: b.x - origin.x, y: b.y - origin.y, w: b.w, h: b.h };
  };
  const parts = {
    strip: { w: origin.w, h: origin.h },
    greeting: await rel(".msg.greeting"),
    user: await rel('[data-testid="rsc-message-user"]', 0),
    bot: await rel('[data-testid="rsc-message-assistant"]', -1),
  };
  // blocks inside the answer bubble (paragraphs, code, lists, sources, actions)
  parts.blocks = await p.locator('[data-testid="rsc-message-assistant"]').last().evaluate((el, o) => {
    const out = [];
    const walk = (node) => {
      for (const c of node.children) {
        const r = c.getBoundingClientRect();
        if (r.height < 4) continue;
        out.push({ tag: c.tagName.toLowerCase(), cls: c.className, x: Math.round(r.x - o.x), y: Math.round(r.y - o.y), w: Math.round(r.width), h: Math.round(r.height) });
      }
    };
    const body = el.querySelector(".body") || el;
    walk(body);
    for (const extra of el.querySelectorAll(".sources,.actions")) {
      const r = extra.getBoundingClientRect();
      out.push({ tag: extra.tagName.toLowerCase(), cls: extra.className, x: Math.round(r.x - o.x), y: Math.round(r.y - o.y), w: Math.round(r.width), h: Math.round(r.height) });
    }
    return out;
  }, origin);
  parts.src = [];
  const n = await p.locator(".src").count();
  for (let i = 0; i < n; i++) parts.src.push(await rel(".src", i));
  await inWidget(p, STYLE(""));
  await p.setViewportSize({ width: 1920, height: 1080 });
  await p.waitForTimeout(300);
  return parts;
}

// ---------------------------------------------------------------- fonts (admin's self-hosted)
if (want("fonts")) {
  const p = await ctx.newPage();
  const html = await (await p.request.get(`${BASE}/login`)).text();
  const faces = [];
  for (const href of new Set(html.match(/\/_next\/static\/css\/[^"]+\.css/g) ?? [])) {
    const css = await (await p.request.get(BASE + href)).text();
    for (const rule of css.match(/@font-face\{[^}]+\}/g) ?? []) {
      const fam = rule.match(/font-family:(Geist|Inter)[;}]/)?.[1];
      const url = rule.match(/url\((\/_next\/[^)]+\.woff2)\)/)?.[1];
      const range = rule.match(/unicode-range:([^;}]+)/)?.[1];
      // keep the Latin subsets only
      if (!fam || !url || (range && !/u\+00\?\?/i.test(range))) continue;
      const name = `${fam.toLowerCase()}-latin.woff2`;
      writeFileSync(`${OUT}/fonts/${name}`, Buffer.from(await (await p.request.get(BASE + url)).body()));
      faces.push({ family: fam, file: name, weight: rule.match(/font-weight:([^;}]+)/)?.[1] ?? "400" });
    }
  }
  layout.fonts = faces;
  save();
  console.log("fonts", faces.map((f) => f.file).join(" "));
  await p.close();
}

// ---------------------------------------------------------------- widget: cited answer
if (want("widget")) {
  const p0 = await ctx.newPage();
  await openWidget(p0);
  const panel = await box(p0.getByTestId("rsc-panel"));
  const msgsWin = await box(p0.locator(".msgs"));
  const composer = await box(p0.locator(".composer"));
  // backplate: panel with an empty message list
  await inWidget(p0, STYLE(".msgs>*{visibility:hidden!important}"));
  await p0.waitForTimeout(200);
  await p0.screenshot({ path: `${TEX}/widget-backplate.png` });
  await inWidget(p0, STYLE(""));
  const q = process.env.WIDGET_Q || "How do I declare a path parameter with a type?";
  const p = await askLive(p0, q, "question");
  await p.waitForTimeout(1500);
  await settle(p);
  // the real panel in its answered state (for the outro)
  await p.getByTestId("rsc-message-user").last().evaluate((el) => {
    let b = el.parentElement;
    while (b && getComputedStyle(b).overflowY !== "auto") b = b.parentElement;
    if (b) b.scrollTop += el.getBoundingClientRect().top - b.getBoundingClientRect().top - 12;
  });
  await p.getByTestId("rsc-panel").screenshot({ path: `${TEX}/panel-answer.png` });
  const strip = await shootStrip(p, "strip-answer.png");
  layout.widget = { page: { w: 1920, h: 1080 }, panel, msgsWin, composer, composerText: lastComposerText, question: q, strip };
  save();
  console.log("widget ok", JSON.stringify(strip.blocks.map((b) => b.tag + ":" + b.h)));
  await p.close();
}

// ---------------------------------------------------------------- widget: I don't know + lead
if (want("idk")) {
  const q = IDK_Q;
  const p = await askLive(await ctx.newPage(), q, "idk");
  const form = p.getByTestId("rsc-lead-form").last();
  await settle(p);
  const empty = await shootStrip(p, "strip-idk-empty.png");
  await form.getByTestId("rsc-lead-name").fill("Sam Rivera");
  await form.getByTestId("rsc-lead-email").fill("sam.rivera@example.com");
  await p.locator("body").click({ position: { x: 20, y: 20 } }); // drop focus ring
  await p.getByTestId("rsc-input").focus();
  await p.waitForTimeout(300);
  const filled = await shootStrip(p, "strip-idk-filled.png");
  // field and button boxes, relative to the strip
  await p.setViewportSize({ width: 1920, height: 2400 });
  await inWidget(p, STYLE(".panel{height:2200px!important;max-height:none!important}"));
  await p.waitForTimeout(300);
  const o = await box(p.locator(".msgs"));
  const rel = async (loc) => {
    const b = await box(loc);
    return { x: b.x - o.x, y: b.y - o.y, w: b.w, h: b.h };
  };
  const fields = {
    form: await rel(form),
    name: await measureField(p, form.getByTestId("rsc-lead-name"), p.locator(".msgs")),
    email: await measureField(p, form.getByTestId("rsc-lead-email"), p.locator(".msgs")),
    question: await rel(form.getByTestId("rsc-lead-question")),
    submit: await rel(form.getByTestId("rsc-lead-submit")),
  };
  await form.screenshot({ path: `${TEX}/lead-form.png` });
  await inWidget(p, STYLE(""));
  await p.setViewportSize({ width: 1920, height: 1080 });
  await form.getByTestId("rsc-lead-submit").click();
  await p.getByTestId("rsc-lead-success").last().waitFor({ timeout: 60_000 });
  await settle(p);
  const success = await shootStrip(p, "strip-idk-success.png");
  success.success = await (async () => {
    await p.setViewportSize({ width: 1920, height: 2400 });
    await inWidget(p, STYLE(".panel{height:2200px!important;max-height:none!important}"));
    await p.waitForTimeout(300);
    const oo = await box(p.locator(".msgs"));
    const b = await box(p.getByTestId("rsc-lead-success").last());
    await inWidget(p, STYLE(""));
    await p.setViewportSize({ width: 1920, height: 1080 });
    return { x: b.x - oo.x, y: b.y - oo.y, w: b.w, h: b.h };
  })();
  layout.idk = { question: q, composerText: lastComposerText, empty, filled, fields, success };
  save();
  console.log("idk ok");
  await p.close();
}

// ---------------------------------------------------------------- composer only (no question sent)
if (ONLY.includes("composer")) {
  const cur = JSON.parse(readFileSync(layoutPath, "utf8"));
  const p = await ctx.newPage();
  for (const [key, file, q] of [
    ["widget", "composer-question.png", cur.widget.question],
    ["idk", "composer-idk.png", cur.idk.question],
  ]) {
    await openWidget(p);
    await p.getByTestId("rsc-input").fill(q);
    await p.waitForTimeout(300);
    await p.locator(".composer").screenshot({ path: `${TEX}/${file}` });
    const t = await measureField(p, p.getByTestId("rsc-input"), p.locator(".composer"));
    const b = await box(p.locator(".composer"));
    layout[key] = { ...cur[key], composerText: t, composerFilledH: b.h };
  }
  save();
  console.log("composer ok");
  await p.close();
}

// ---------------------------------------------------------------- admin pages
if (want("dashboard") || want("sources")) {
  const p = await ctx.newPage();
  await p.goto(`${BASE}/login`);
  await p.getByLabel("Email").fill(process.env.ADMIN_EMAIL);
  await p.getByLabel("Password").fill(process.env.ADMIN_PASSWORD);
  await p.getByRole("button", { name: "Sign in" }).click();
  await p.waitForURL(/\/$/);

  const cards = () =>
    p.evaluate(() =>
      [...document.querySelectorAll("main [data-slot=card], main .shadow-card, main section, main [class*='rounded-xl']")]
        .map((e) => {
          const r = e.getBoundingClientRect();
          return { text: (e.innerText || "").trim().split("\n")[0].slice(0, 40), x: Math.round(r.x), y: Math.round(r.y + scrollY), w: Math.round(r.width), h: Math.round(r.height) };
        })
        .filter((c) => c.w > 150 && c.h > 60),
    );

  if (want("dashboard")) {
    await p.goto(`${BASE}/`);
    await p.getByTestId("overview").waitFor();
    await settle(p);
    const H = await p.evaluate(() => document.documentElement.scrollHeight);
    await p.setViewportSize({ width: 1920, height: H });
    await settle(p);
    await p.screenshot({ path: `${TEX}/dashboard-full.png` });
    const list = await cards();
    // cutouts for the outro
    const kpi = p.locator("main").getByText("Answered with sources", { exact: true }).first();
    const kpiCard = kpi.locator("xpath=ancestor::*[contains(@class,'rounded-xl')][1]");
    await kpiCard.screenshot({ path: `${TEX}/kpi-answered.png` });
    const evalCard = p.locator("main").getByText("RAG Evaluation Results", { exact: true }).locator("xpath=ancestor::*[contains(@class,'rounded-xl')][1]");
    await evalCard.screenshot({ path: `${TEX}/eval-card.png` });
    layout.dashboard = { pageH: H, cards: list, kpiAnswered: await box(kpiCard), evalCard: await box(evalCard) };
    save();
    await p.setViewportSize({ width: 1920, height: 1080 });
    console.log("dashboard ok", H, list.length);
  }

  if (want("sources")) {
    await p.goto(`${BASE}/sources`);
    await p.getByTestId("sources-table").waitFor();
    await settle(p);
    await p.screenshot({ path: `${TEX}/sources-backplate.png` });
    const btn = await box(p.getByTestId("add-url-button"));
    await p.getByTestId("add-url-button").click();
    const dialog = p.getByRole("dialog");
    await dialog.waitFor();
    await settle(p);
    const dlg = await box(dialog);
    await dialog.screenshot({ path: `${TEX}/modal-empty.png` });
    await p.getByTestId("add-url-input").fill(ADD_URL);
    await p.waitForTimeout(300);
    await dialog.screenshot({ path: `${TEX}/modal-filled.png` });
    const input = await measureField(p, p.getByTestId("add-url-input"));
    const submit = await box(p.getByTestId("add-url-submit"));
    layout.sources = { button: btn, dialog: dlg, input, submit };
    save();
    console.log("sources ok");
  }
  await p.close();
}

await browser.close();
