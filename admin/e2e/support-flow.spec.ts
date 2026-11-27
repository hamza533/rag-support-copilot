/**
 * Main user flow (SPEC §9, CONVENTIONS §10): sign in -> add a source -> ask in the widget ->
 * cited answer -> unanswerable question -> lead form -> lead and conversation visible in admin,
 * plus the widget's Shadow DOM isolation on a page with hostile CSS.
 *
 * Runs serially on one page: the admin login is rate limited (5 attempts / 15 min per email),
 * so the suite signs in once. Playwright locators pierce the widget's open shadow root.
 */
import { expect, test, type Page } from "@playwright/test";

const ADMIN_EMAIL = process.env.E2E_ADMIN_EMAIL ?? "";
const ADMIN_PASSWORD = process.env.E2E_ADMIN_PASSWORD ?? "";
const API_URL = (process.env.E2E_API_URL || "http://localhost:8000").replace(/\/+$/, "");

const DOC_NAME = "acme-returns-policy.md";
const DOC = [
  "# Acme returns policy",
  "",
  "Acme accepts returns within 45 days of delivery when items are unused. " +
    "Refunds go to the original payment method within 5 business days.",
  "",
].join("\n");

const ANSWERABLE = "How many days do I have to return an item?";
const UNANSWERABLE = "What is the best sourdough hydration ratio?";
const LEAD_NAME = `E2E Tester ${Date.now()}`;
const LEAD_EMAIL = `e2e+${Date.now()}@example.com`;

const INGEST_TIMEOUT = 60_000;
const ANSWER_TIMEOUT = 60_000;

test.describe.configure({ mode: "serial" });

let page: Page;

test.beforeAll(async ({ browser }) => {
  page = await browser.newPage();
});

test.afterAll(async () => {
  await page?.close();
});

async function openWidget(p: Page) {
  const launcher = p.getByTestId("rsc-launcher");
  await expect(launcher, "widget.js did not mount (is the API serving /widget.js?)").toBeVisible({
    timeout: 30_000,
  });
  const panel = p.getByTestId("rsc-panel");
  if (!(await panel.isVisible())) await launcher.click();
  await expect(panel).toBeVisible();
}

async function ask(p: Page, question: string) {
  const assistant = p.getByTestId("rsc-message-assistant");
  const before = await assistant.count();
  await p.getByTestId("rsc-input").fill(question);
  await p.getByTestId("rsc-send").click();
  await expect(p.getByTestId("rsc-message-user").last()).toHaveText(question);
  await expect(assistant).toHaveCount(before + 1, { timeout: ANSWER_TIMEOUT });
  return assistant.last();
}

test("1. sign in shows the overview", async () => {
  expect(ADMIN_EMAIL, "set E2E_ADMIN_EMAIL").not.toBe("");
  expect(ADMIN_PASSWORD, "set E2E_ADMIN_PASSWORD").not.toBe("");
  const health = await page.request.get(`${API_URL}/health`);
  expect(health.ok(), `API not healthy at ${API_URL}/health`).toBeTruthy();

  await page.goto("/");
  await expect(page).toHaveURL(/\/login/);
  await page.getByLabel("Email").fill(ADMIN_EMAIL);
  await page.getByLabel("Password").fill(ADMIN_PASSWORD);
  await page.getByRole("button", { name: "Sign in" }).click();

  await expect(page).toHaveURL(/\/$/);
  await expect(page.getByRole("heading", { name: "System Overview & Analytics" })).toBeVisible();
  await expect(page.getByTestId("overview")).toBeVisible();
});

test("2. upload a Markdown file and wait for the ingestion job", async () => {
  await page.goto("/sources");
  await expect(page.getByRole("heading", { name: "Knowledge sources" })).toBeVisible();

  await page.getByTestId("upload-button").click();
  await page.getByTestId("upload-input").setInputFiles({
    name: DOC_NAME,
    mimeType: "text/markdown",
    buffer: Buffer.from(DOC, "utf-8"),
  });
  await page.getByTestId("upload-submit").click();

  const row = page.getByTestId("source-row").filter({ hasText: DOC_NAME });
  await expect(row).toHaveCount(1);
  // The page polls every 2 s while the job is queued/running.
  await expect(row.getByTestId("job-status")).toHaveAttribute("data-status", "succeeded", {
    timeout: INGEST_TIMEOUT,
  });
  await expect
    .poll(
      async () => Number((await row.getByTestId("source-chunks").innerText()).replace(/\D/g, "")),
      {
        timeout: INGEST_TIMEOUT,
      },
    )
    .toBeGreaterThanOrEqual(1);
});

test("3. the widget answers with a citation", async () => {
  await page.goto("/widget-test");
  await openWidget(page);
  const answer = await ask(page, ANSWERABLE);
  await expect(answer.getByTestId("rsc-citation").first()).toBeVisible({ timeout: ANSWER_TIMEOUT });
});

test("4. an unanswerable question offers the lead form", async () => {
  await openWidget(page);
  await ask(page, UNANSWERABLE);

  const form = page.getByTestId("rsc-lead-form").last();
  await expect(form).toBeVisible({ timeout: ANSWER_TIMEOUT });
  await form.getByTestId("rsc-lead-name").fill(LEAD_NAME);
  await form.getByTestId("rsc-lead-email").fill(LEAD_EMAIL);
  await form.getByTestId("rsc-lead-question").fill(UNANSWERABLE);
  await form.getByTestId("rsc-lead-submit").click();
  await expect(page.getByTestId("rsc-lead-success").last()).toBeVisible();
});

test("5. the lead and the conversation show up in the admin", async () => {
  await page.goto("/leads");
  const lead = page.getByTestId("lead-row").filter({ hasText: LEAD_NAME });
  await expect(lead).toHaveCount(1);
  await expect(lead).toContainText(LEAD_EMAIL);

  // The lead drawer shows the contact details and the linked conversation's transcript.
  await lead.getByRole("button", { name: LEAD_NAME }).click();
  const drawer = page.getByTestId("lead-drawer");
  await expect(drawer).toBeVisible();
  await expect(drawer.getByTestId("transcript")).toContainText(UNANSWERABLE);

  // The conversation is listed, and its transcript shows both questions and a citation.
  await page.goto("/conversations");
  const conv = page.getByTestId("conversation-row").filter({ hasText: ANSWERABLE }).first();
  await expect(conv).toBeVisible();
  await conv.getByRole("link").click();
  const transcript = page.getByTestId("transcript");
  await expect(transcript).toContainText(ANSWERABLE);
  await expect(transcript).toContainText(UNANSWERABLE);
  await expect(transcript.getByTestId("citation").first()).toBeVisible();
});

test("6. hostile page CSS doesn't reach the widget (Shadow DOM)", async () => {
  await page.goto("/widget-test/conflict");
  const launcher = page.getByTestId("rsc-launcher");
  await expect(launcher).toBeVisible({ timeout: 30_000 });

  // The hostile CSS is live on the host page...
  const hostBg = await page
    .getByTestId("host-button")
    .evaluate((el) => getComputedStyle(el).backgroundColor);
  expect(hostBg).toBe("rgb(255, 0, 0)");

  // ...but not inside the widget.
  const style = await launcher.evaluate((el) => {
    const cs = getComputedStyle(el);
    return { background: cs.backgroundColor, fontSize: cs.fontSize, border: cs.borderStyle };
  });
  expect(style.background).not.toBe("rgb(255, 0, 0)");
  expect(style.fontSize).not.toBe("32px");

  const panel = page.getByTestId("rsc-panel");
  if (await panel.isVisible()) {
    const panelBorder = await panel.evaluate((el) => getComputedStyle(el).borderTopStyle);
    expect(panelBorder).not.toBe("dashed");
  }
});
