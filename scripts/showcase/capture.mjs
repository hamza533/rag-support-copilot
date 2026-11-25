// Portfolio screenshots of the running local stack (admin :3000, API :8000).
// Run in the Playwright image with --network host; see scripts/showcase/README.md.
// Env: ADMIN_EMAIL, ADMIN_PASSWORD, OUT (output dir), ONLY (comma list of shot names, optional).
import { chromium } from "playwright";
import { mkdirSync } from "node:fs";

const BASE = process.env.BASE_URL || "http://localhost:3000";
const HOST_PAGE = process.env.HOST_PAGE || `${BASE}/widget-test`;
const IDK_Q = process.env.IDK_Q || "What is the best sourdough hydration ratio?";
const ADD_URL = process.env.ADD_URL || "https://fastapi.tiangolo.com/tutorial/";
const OUT = process.env.OUT || "/out";
const ONLY = (process.env.ONLY || "").split(",").filter(Boolean);
const want = (name) => ONLY.length === 0 || ONLY.includes(name);
mkdirSync(OUT, { recursive: true });

const browser = await chromium.launch();
const ctx = await browser.newContext({
  viewport: { width: 1440, height: 900 },
  deviceScaleFactor: 2,
  colorScheme: "light",
  locale: "en-US",
  timezoneId: "UTC",
});
const page = await ctx.newPage();

async function settle(p = page) {
  await p.waitForLoadState("networkidle").catch(() => {});
  await p.evaluate(() => document.fonts.ready);
  await p.waitForTimeout(700);
}
async function shot(name, p = page, opts = {}) {
  await settle(p);
  await p.screenshot({ path: `${OUT}/${name}.png`, ...opts });
  console.log("saved", name);
}

// ---- admin
await page.goto(`${BASE}/login`);
await page.getByLabel("Email").fill(process.env.ADMIN_EMAIL);
await page.getByLabel("Password").fill(process.env.ADMIN_PASSWORD);
await page.getByRole("button", { name: "Sign in" }).click();
await page.waitForURL(/\/$/);

if (want("overview")) {
  await page.goto(`${BASE}/`);
  await page.getByTestId("overview").waitFor();
  await shot("overview");
  await page.setViewportSize({ width: 1440, height: 1330 });
  await shot("overview-full");
  await page.setViewportSize({ width: 1440, height: 900 });
}
if (want("sources")) {
  await page.goto(`${BASE}/sources`);
  await page.getByTestId("sources-table").waitFor();
  await shot("sources");
  await page.getByTestId("add-url-button").click();
  await page.getByTestId("add-url-input").fill(ADD_URL);
  await shot("sources-add-url");
}
if (want("conversations")) {
  await page.goto(`${BASE}/conversations`);
  await page.getByTestId("conversations-table").waitFor();
  const row = page.getByTestId("conversation-row").filter({ hasText: process.env.CONV_TEXT || "query parameter optional" }).first();
  await row.click();
  await page.getByTestId("transcript").waitFor();
  await shot("conversation");
}
if (want("leads")) {
  await page.goto(`${BASE}/leads`);
  await page.getByTestId("leads-table").waitFor();
  await shot("leads");
  const lead = page.getByTestId("lead-row").first();
  await lead.getByRole("button").first().click();
  await page.getByTestId("lead-drawer").waitFor();
  await shot("lead-drawer");
}
if (want("jobs")) {
  await page.goto(`${BASE}/jobs`);
  await shot("jobs");
}
if (want("settings")) {
  await page.goto(`${BASE}/settings`);
  await shot("settings");
}

// ---- widget on the public test page (live answers from the model)
async function ask(p, question, timeout = 180_000) {
  const assistant = p.getByTestId("rsc-message-assistant");
  const before = await assistant.count();
  await p.getByTestId("rsc-input").fill(question);
  await p.getByTestId("rsc-send").click();
  await assistant.nth(before).waitFor({ timeout });
  await p.waitForTimeout(1500); // callers then wait for citations or the lead form
}
async function openWidget(p) {
  const launcher = p.getByTestId("rsc-launcher");
  await launcher.waitFor();
  const panel = p.getByTestId("rsc-panel");
  if (!(await panel.isVisible())) await launcher.click();
  await panel.waitFor();
}

// Scroll the widget's message list: last question at the top, or to the end.
async function scrollMessages(p, where) {
  await p.getByTestId("rsc-message-user").last().evaluate((el, to) => {
    let box = el.parentElement;
    while (box && getComputedStyle(box).overflowY !== "auto") box = box.parentElement;
    if (!box) return;
    if (to === "end") box.scrollTop = box.scrollHeight;
    else box.scrollTop += el.getBoundingClientRect().top - box.getBoundingClientRect().top - 12;
  }, where);
}

if (want("widget")) {
  const w = await ctx.newPage();
  await w.goto(HOST_PAGE);
  await openWidget(w);
  await ask(w, process.env.WIDGET_Q || "How do I declare a path parameter with a type?");
  await w.getByTestId("rsc-citation").first().waitFor({ timeout: 180_000 });
  // The panel is 600px tall: one shot with the question at the top, one with the sources.
  await scrollMessages(w, "question");
  await shot("widget-answer", w);
  await scrollMessages(w, "end");
  await shot("widget-sources", w);
  await w.close();
}
if (want("widget-idk")) {
  const w = await ctx.newPage();
  await w.goto(HOST_PAGE);
  await openWidget(w);
  await ask(w, IDK_Q);
  const form = w.getByTestId("rsc-lead-form").last();
  await form.waitFor({ timeout: 180_000 });
  await form.getByTestId("rsc-lead-name").fill("Sam Rivera");
  await form.getByTestId("rsc-lead-email").fill("sam.rivera@example.com");
  await scrollMessages(w, "question");
  await shot("widget-idk", w);
  await w.close();
}

await browser.close();
