// End-to-end-ish test of the mounted widget against a mocked API (fetch + SSE stream).
import assert from "node:assert/strict";
import { test } from "node:test";
import { waitFor, win } from "./setup";
import { mount } from "../src/app";

const API = "https://api.example.com";
const CONV = "11111111-2222-4333-8444-555555555555";
const MSG = "99999999-2222-4333-8444-555555555555";

interface Call {
  url: string;
  init: RequestInit;
  body: Record<string, unknown> | null;
}
const calls: Call[] = [];

function sse(events: [string, unknown][]): Response {
  const text = events.map(([e, d]) => `event: ${e}\ndata: ${JSON.stringify(d)}\n\n`).join("");
  const bytes = new TextEncoder().encode(text);
  // Deliver in awkward 7-byte chunks to exercise incremental parsing.
  let i = 0;
  const stream = new ReadableStream<Uint8Array>({
    pull(c) {
      if (i >= bytes.length) return c.close();
      c.enqueue(bytes.slice(i, (i += 7)));
    },
  });
  return new Response(stream, { status: 200, headers: { "Content-Type": "text/event-stream" } });
}

let chatReply: () => Response = () =>
  sse([
    ["meta", { conversation_id: CONV }],
    ["token", { text: "Run **npm" }],
    ["token", { text: " install** <img src=x onerror=alert(1)> [1]" }],
    [
      "done",
      {
        message_id: MSG,
        text: "Run **npm install** <img src=x onerror=alert(1)> [1] [2]",
        idk: false,
        lead_form: false,
        citations: [
          { number: 1, chunk_id: "a", source_id: "s", title: "Install", url: "https://docs.example.com/install", url_or_page: "https://docs.example.com/install", heading_path: "Guide > Install" },
          { number: 2, chunk_id: "b", source_id: "t", title: "Evil", url: "javascript:alert(1)", url_or_page: "javascript:alert(1)", heading_path: "" },
        ],
        usage: { tokens_in: 100, tokens_out: 20, estimated_paid_cost_usd: 0.00002 },
        timing: { ttft_ms: 300, total_ms: 1200 },
      },
    ],
  ]);

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

Object.assign(globalThis, {
  fetch: async (input: string, init: RequestInit = {}) => {
    calls.push({ url: input, init, body: typeof init.body === "string" ? JSON.parse(init.body) : null });
    const path = input.slice(API.length).split("?")[0];
    if (path === "/health") return json(200, { status: "ok" });
    if (path === "/api/public/config")
      return json(200, { bot_id: "default", product_name: "Acme", greeting: "Hello from **Acme**", demo_mode: true });
    if (path === "/api/chat") return chatReply();
    if (path === "/api/feedback") return json(200, { ok: true });
    if (path === "/api/leads") return json(201, { ok: true, id: "lead-1" });
    return json(404, { detail: "not found" });
  },
});

const host = mount({ api: `${API}/`, botId: "default" });
const root = host.shadowRoot!;
const $ = <T extends Element = HTMLElement>(id: string) => root.querySelector(`[data-testid="${id}"]`) as T | null;
const $$ = (id: string) => Array.from(root.querySelectorAll(`[data-testid="${id}"]`));
const launcher = $<HTMLButtonElement>("rsc-launcher")!;
const panel = $("rsc-panel")!;
const input = $<HTMLTextAreaElement>("rsc-input")!;

function askQuestion(text: string) {
  input.value = text;
  input.dispatchEvent(new win.KeyboardEvent("keydown", { key: "Enter", bubbles: true }) as unknown as Event);
}

test("mounts into an open shadow root on #rsc-widget-host", () => {
  assert.equal(host.id, "rsc-widget-host");
  assert.equal(document.getElementById("rsc-widget-host"), host);
  assert.equal(host.children.length, 0, "no light-DOM children");
  assert.ok(root, "open shadow root");
  assert.equal(launcher.tagName, "BUTTON");
  assert.equal(launcher.getAttribute("aria-label"), "Open support chat");
  assert.equal(panel.getAttribute("role"), "dialog");
  assert.ok(panel.getAttribute("aria-label"));
  assert.equal(panel.hidden, true);
  assert.equal(root.querySelector(".msgs")?.getAttribute("aria-live"), "polite");
  assert.ok(root.textContent?.includes("Answers come from the docs. Verify important details."));
});

test("opening wakes the server, loads config and focuses the input", async () => {
  launcher.click();
  assert.equal(panel.hidden, false);
  assert.equal(launcher.getAttribute("aria-expanded"), "true");
  assert.equal(root.activeElement, input);
  await waitFor(() => root.querySelector(".greeting"));
  assert.equal(root.querySelector(".greeting strong")?.textContent, "Acme");
  assert.equal(root.querySelector(".title")?.textContent, "Acme support");
  assert.equal($("rsc-waking")!.hidden, true);
  assert.ok(calls.some((c) => c.url === `${API}/health`));
  assert.ok(calls.some((c) => c.url === `${API}/api/public/config?bot_id=default`));
});

test("streams an answer, renders Markdown, citations and feedback", async () => {
  askQuestion("How do I install it?");
  assert.equal($("rsc-message-user")?.textContent, "How do I install it?");
  const answer = await waitFor(() => $("rsc-message-assistant")?.querySelector(".sources") && $("rsc-message-assistant"));
  assert.equal(answer.querySelector("strong")?.textContent, "npm install");
  assert.equal(answer.querySelectorAll("img, script").length, 0);
  assert.ok(answer.textContent?.includes("<img src=x onerror=alert(1)>"));
  const refs = Array.from(answer.querySelectorAll("sup"));
  assert.equal(refs.length, 2);
  assert.equal(refs[0].querySelector("a")?.getAttribute("href"), "https://docs.example.com/install");
  assert.equal(refs[1].querySelector("a"), null, "javascript: citation is not linked");
  const sources = $$("rsc-citation");
  assert.equal(sources.length, 2);
  assert.equal(sources[0].getAttribute("href"), "https://docs.example.com/install");
  assert.equal(sources[1].tagName, "SPAN");
  assert.ok(answer.querySelector(".usage")?.textContent?.includes("120 tokens"));

  const chat = calls.find((c) => c.url === `${API}/api/chat`)!;
  assert.equal(chat.init.method, "POST");
  assert.deepEqual(chat.body, { message: "How do I install it?", bot_id: "default" });

  $<HTMLButtonElement>("rsc-thumb-up")!.click();
  await waitFor(() => calls.find((c) => c.url === `${API}/api/feedback`));
  const fb = calls.find((c) => c.url === `${API}/api/feedback`)!;
  assert.deepEqual(fb.body, { conversation_id: CONV, message_id: MSG, value: 1 });
  assert.equal($("rsc-thumb-up")!.getAttribute("aria-pressed"), "true");
  assert.equal($("rsc-thumb-down")!.getAttribute("aria-pressed"), "false");
});

test("an idk answer shows the lead form; submitting it shows success", async () => {
  chatReply = () =>
    sse([
      ["meta", { conversation_id: CONV }],
      ["done", { message_id: MSG, text: "I don't know that one.", idk: true, lead_form: true, citations: [] }],
    ]);
  askQuestion("Do you ship to Mars?");
  const form = await waitFor(() => $<HTMLFormElement>("rsc-lead-form"));
  const chat = calls.filter((c) => c.url === `${API}/api/chat`)[1];
  assert.equal(chat.body?.conversation_id, CONV, "conversation id from meta is reused");
  assert.equal($<HTMLTextAreaElement>("rsc-lead-question")!.value, "Do you ship to Mars?");
  const honeypot = form.querySelector('input[name="website"]') as HTMLInputElement;
  assert.equal(honeypot.getAttribute("tabindex"), "-1");
  assert.equal(honeypot.closest(".hp")?.getAttribute("aria-hidden"), "true");

  // Invalid email: client-side message, no request.
  $<HTMLInputElement>("rsc-lead-name")!.value = "Ada";
  $<HTMLInputElement>("rsc-lead-email")!.value = "nope";
  form.dispatchEvent(new win.Event("submit", { cancelable: true }) as unknown as Event);
  assert.ok(form.querySelector('[role="alert"]')?.textContent);
  assert.equal(calls.filter((c) => c.url === `${API}/api/leads`).length, 0);

  $<HTMLInputElement>("rsc-lead-email")!.value = "ada@example.com";
  form.dispatchEvent(new win.Event("submit", { cancelable: true }) as unknown as Event);
  await waitFor(() => $("rsc-lead-success"));
  assert.equal($("rsc-lead-form"), null);
  const lead = calls.find((c) => c.url === `${API}/api/leads`)!;
  assert.deepEqual(lead.body, {
    name: "Ada",
    email: "ada@example.com",
    question: "Do you ship to Mars?",
    website: "",
    conversation_id: CONV,
  });
});

test("rate limit and demo cap responses are shown nicely", async () => {
  chatReply = () => json(429, { detail: "Too many requests. Please wait a minute and try again." });
  askQuestion("again?");
  await waitFor(() => root.querySelector(".bot.err"));
  assert.equal(root.querySelector(".bot.err")?.textContent, "Too many requests. Please wait a minute and try again.");

  chatReply = () => sse([["meta", { conversation_id: CONV }], ["limit", { message: "Demo limit reached — try again tomorrow.", lead_form: true }]]);
  askQuestion("one more");
  await waitFor(() => $("rsc-lead-form"));
  const bubbles = $$("rsc-message-assistant");
  assert.equal(bubbles[bubbles.length - 1].textContent, "Demo limit reached — try again tomorrow.");
});

test("Escape closes the panel and returns focus to the launcher", () => {
  input.focus();
  input.dispatchEvent(new win.KeyboardEvent("keydown", { key: "Escape", bubbles: true }) as unknown as Event);
  assert.equal(panel.hidden, true);
  assert.equal(launcher.getAttribute("aria-expanded"), "false");
  assert.equal(root.activeElement, launcher);
});

test("every request omits credentials", () => {
  assert.ok(calls.length >= 6);
  for (const c of calls) assert.equal(c.init.credentials, "omit", c.url);
});
