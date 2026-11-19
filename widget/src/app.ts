/**
 * The widget UI. Everything lives in an open Shadow DOM on <rsc-widget id="rsc-widget-host">
 * and is built with createElement + text nodes only (see dom.ts); answer Markdown goes
 * through markdown.ts. No innerHTML anywhere.
 */
import { errorText, NETWORK_ERROR, postJSON } from "./api";
import { h } from "./dom";
import { renderMarkdown, renderSources } from "./markdown";
import { createSSEParser } from "./sse";
import { CSS } from "./styles";
import type { DonePayload, PublicConfig } from "./types";

export interface Options {
  /** API base URL, without a trailing slash. */
  api: string;
  botId: string;
  title?: string;
  /** Start with the panel open (does not move focus). */
  open?: boolean;
}

export const WAKING_TEXT =
  "Waking up the demo server… this can take up to a minute on the free tier.";
const WAKE_TIMEOUT_MS = 90_000;
const WAKING_DELAY_MS = 1500;
const DEFAULT_GREETING = "Hi! Ask me anything about the docs. I answer from the documentation and link my sources.";
const GENERIC_ERROR = "Sorry, something went wrong. Please try again.";

// Icon paths (Feather icons, MIT).
const I_X = "M18 6 6 18M6 6l12 12";
const I_SEND = "M22 2 11 13M22 2l-7 20-4-9-9-4 20-7z";
const I_THUMB =
  "M14 9V5a3 3 0 0 0-3-3l-4 9v11h11.3a2 2 0 0 0 2-1.7l1.4-9a2 2 0 0 0-2-2.3zM7 22H4a2 2 0 0 1-2-2v-7a2 2 0 0 1 2-2h3";

function icon(d: string, cls?: string): SVGSVGElement {
  const ns = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(ns, "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("aria-hidden", "true");
  svg.setAttribute("focusable", "false");
  if (cls) svg.setAttribute("class", cls);
  const path = document.createElementNS(ns, "path");
  path.setAttribute("d", d);
  svg.appendChild(path);
  return svg;
}

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

export function mount(o: Options): HTMLElement {
  const api = o.api.replace(/\/+$/, "");
  const storeKey = `rsc:conversation:${o.botId}`;
  let conversationId: string | null = null;
  try {
    conversationId = sessionStorage.getItem(storeKey);
  } catch {
    /* storage blocked: conversation lives only in memory */
  }
  let isOpen = false;
  let busy = false;
  let started = false;
  let ready: Promise<boolean> | null = null;
  let demoMode = false;
  let lastQuestion = "";
  let openLead: HTMLElement | null = null;

  // ---------------------------------------------------------------- DOM
  const host = document.createElement("rsc-widget");
  host.id = "rsc-widget-host";
  const shadow = host.attachShadow({ mode: "open" });
  try {
    // Constructable stylesheets also work under a strict style-src CSP.
    const sheet = new CSSStyleSheet();
    sheet.replaceSync(CSS);
    shadow.adoptedStyleSheets = [sheet];
  } catch {
    shadow.appendChild(h("style", null, CSS));
  }

  const launcher = h(
    "button",
    {
      type: "button",
      class: "launcher",
      "aria-label": "Open support chat",
      "aria-expanded": "false",
      "aria-controls": "rsc-panel",
      "data-testid": "rsc-launcher",
    },
    icon(I_SEND, "i-chat"),
    icon(I_X, "i-x"),
    h("span", { class: "dot", "aria-hidden": "true" }),
  );
  const askPill = h("span", { class: "ask-pill", "aria-hidden": "true" }, "Ask the docs ✨");
  const titleEl = h("div", { class: "title" }, o.title || "Support");
  const closeBtn = h("button", { type: "button", class: "x", "aria-label": "Close chat" }, icon(I_X));
  const waking = h("div", { class: "waking", role: "status", "data-testid": "rsc-waking" }, WAKING_TEXT);
  waking.hidden = true;
  const quota = h("div", { class: "strip", "data-testid": "rsc-demo-quota" });
  quota.hidden = true;
  const msgs = h("div", { class: "msgs", role: "log", "aria-live": "polite", "aria-label": "Messages" });
  const input = h("textarea", {
    class: "input",
    rows: "1",
    maxlength: "1000",
    placeholder: "Ask a question about the documentation…",
    "aria-label": "Your question",
    "data-testid": "rsc-input",
  });
  const sendBtn = h(
    "button",
    { type: "submit", class: "send", "aria-label": "Send", "data-testid": "rsc-send" },
    icon(I_SEND),
  );
  const composer = h("form", { class: "composer" }, input, sendBtn);
  const panel = h(
    "div",
    { class: "panel", id: "rsc-panel", role: "dialog", "aria-label": o.title || "Support chat", "data-testid": "rsc-panel" },
    h(
      "div",
      { class: "head" },
      h("span", { class: "logo", "aria-hidden": "true" }, icon(I_SEND)),
      h(
        "div",
        { class: "head-t" },
        h("div", { class: "title-row" }, titleEl, h("span", { class: "pill" }, "AI Assistant")),
        h("div", { class: "status" }, h("i"), "Online · answers from the docs"),
      ),
      closeBtn,
    ),
    waking,
    quota,
    msgs,
    composer,
    h("div", { class: "foot" }, "Document-verified citations · Verify important details"),
  );
  panel.hidden = true;
  const root = h("div", { class: "root" }, panel, askPill, launcher);
  shadow.appendChild(root);

  // ---------------------------------------------------------------- helpers
  const scroll = () => {
    msgs.scrollTop = msgs.scrollHeight;
  };
  const add = <T extends Node>(n: T): T => {
    msgs.appendChild(n);
    scroll();
    return n;
  };
  const setConversation = (id: unknown) => {
    if (typeof id !== "string" || !id) return;
    conversationId = id;
    try {
      sessionStorage.setItem(storeKey, id);
    } catch {
      /* ignore */
    }
  };
  const botBubble = (body: HTMLElement) =>
    add(h("div", { class: "msg bot", "data-testid": "rsc-message-assistant" }, body));

  // ---------------------------------------------------------------- open / close
  function open(focus = true) {
    if (isOpen) return;
    isOpen = true;
    panel.hidden = false;
    root.classList.add("open");
    launcher.setAttribute("aria-expanded", "true");
    launcher.setAttribute("aria-label", "Close support chat");
    if (!started) {
      started = true;
      void ensureReady().then(loadConfig);
    }
    scroll();
    if (focus) input.focus();
  }

  function close() {
    if (!isOpen) return;
    isOpen = false;
    panel.hidden = true;
    root.classList.remove("open");
    launcher.setAttribute("aria-expanded", "false");
    launcher.setAttribute("aria-label", "Open support chat");
    launcher.focus();
  }

  launcher.addEventListener("click", () => (isOpen ? close() : open()));
  closeBtn.addEventListener("click", close);
  root.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && isOpen) {
      e.stopPropagation();
      close();
    }
  });

  // ---------------------------------------------------------------- wake-up + config
  async function ping(ms: number): Promise<boolean> {
    const ac = new AbortController();
    const t = setTimeout(() => ac.abort(), ms);
    try {
      return (await fetch(`${api}/health`, { credentials: "omit", cache: "no-store", signal: ac.signal })).ok;
    } catch {
      return false;
    } finally {
      clearTimeout(t);
    }
  }

  /** Free-tier hosts sleep when idle: poll /health with backoff for up to ~90 s. */
  async function wake(): Promise<boolean> {
    const t0 = Date.now();
    const timer = setTimeout(() => {
      waking.textContent = WAKING_TEXT;
      waking.hidden = false;
    }, WAKING_DELAY_MS);
    let delay = 1000;
    try {
      for (;;) {
        const left = WAKE_TIMEOUT_MS - (Date.now() - t0);
        if (await ping(Math.max(1000, Math.min(20_000, left)))) {
          waking.hidden = true;
          return true;
        }
        if (Date.now() - t0 + delay >= WAKE_TIMEOUT_MS) {
          waking.textContent = "The server isn't responding right now. Please try again in a minute.";
          waking.hidden = false;
          return false;
        }
        await sleep(delay);
        delay = Math.min(delay * 2, 8000);
      }
    } finally {
      clearTimeout(timer);
    }
  }

  function ensureReady(): Promise<boolean> {
    return (ready ||= wake().then((ok) => {
      if (!ok) ready = null; // let the next question try again
      return ok;
    }));
  }

  async function loadConfig() {
    let greeting = DEFAULT_GREETING;
    try {
      const r = await fetch(`${api}/api/public/config?bot_id=${encodeURIComponent(o.botId)}`, { credentials: "omit" });
      if (r.ok) {
        const c = (await r.json()) as Partial<PublicConfig>;
        demoMode = !!c.demo_mode;
        if (demoMode && typeof c.demo_daily_answers === "number") {
          const used = typeof c.demo_answers_used === "number" ? c.demo_answers_used : 0;
          quota.textContent = `Demo limit: ${Math.min(used, c.demo_daily_answers)}/${c.demo_daily_answers} answers used today`;
          quota.hidden = false;
        }
        if (typeof c.greeting === "string" && c.greeting) greeting = c.greeting;
        if (!o.title && typeof c.product_name === "string" && c.product_name) {
          const t = `${c.product_name} support`;
          titleEl.textContent = t;
          panel.setAttribute("aria-label", t);
        }
      }
    } catch {
      /* keep defaults */
    }
    // Greeting goes first, even if the user already asked something while we were waking up.
    const body = h("div", { class: "body" }, renderMarkdown(greeting));
    const bubble = h("div", { class: "msg bot greeting" }, body);
    msgs.insertBefore(bubble, msgs.firstChild);
  }

  // ---------------------------------------------------------------- feedback
  function feedback(conv: string, messageId: string): HTMLElement {
    const status = h("span", { role: "status" });
    const thumb = (value: 1 | -1) => {
      const b = h(
        "button",
        {
          type: "button",
          class: value > 0 ? "thumb" : "thumb down",
          "aria-label": value > 0 ? "Helpful" : "Not helpful",
          "aria-pressed": "false",
          "data-testid": value > 0 ? "rsc-thumb-up" : "rsc-thumb-down",
        },
        icon(I_THUMB),
      );
      b.addEventListener("click", async () => {
        up.setAttribute("aria-pressed", String(value > 0));
        down.setAttribute("aria-pressed", String(value < 0));
        try {
          const r = await postJSON(`${api}/api/feedback`, { conversation_id: conv, message_id: messageId, value });
          status.textContent = r.ok ? "Thanks for the feedback!" : "Couldn't save feedback.";
        } catch {
          status.textContent = "Couldn't save feedback.";
        }
      });
      return b;
    };
    const up = thumb(1);
    up.classList.add("helpful");
    up.append(h("span", null, "Helpful"));
    const down = thumb(-1);
    return h("div", { class: "actions" }, up, down, status);
  }

  // ---------------------------------------------------------------- lead form
  function leadForm() {
    openLead?.remove(); // one unsent form at a time
    const field = (label: string, el: HTMLElement) => h("label", null, h("span", null, label), el);
    const name = h("input", { name: "name", autocomplete: "name", maxlength: "120", "data-testid": "rsc-lead-name" });
    const email = h("input", {
      name: "email",
      type: "email",
      autocomplete: "email",
      maxlength: "254",
      "data-testid": "rsc-lead-email",
    });
    const question = h("textarea", { name: "question", rows: "3", maxlength: "2000", "data-testid": "rsc-lead-question" });
    question.value = lastQuestion;
    // Honeypot: invisible to people and assistive tech; bots that fill it get a fake success.
    const website = h("input", { name: "website", type: "text", tabindex: "-1", autocomplete: "off" });
    const err = h("div", { class: "lead-err", role: "alert" });
    const submit = h("button", { type: "submit", class: "btn", "data-testid": "rsc-lead-submit" }, "Send");
    const form = h(
      "form",
      { class: "lead", novalidate: "", "aria-label": "Contact form", "data-testid": "rsc-lead-form" },
      h("p", null, "Leave your email and we'll get back to you."),
      field("Name", name),
      field("Email", email),
      field("Question", question),
      h("div", { class: "hp", "aria-hidden": "true" }, h("label", null, "Website", website)),
      err,
      submit,
    );
    form.addEventListener("submit", async (e) => {
      e.preventDefault();
      const body: Record<string, string> = {
        name: name.value.trim(),
        email: email.value.trim(),
        question: question.value.trim(),
        website: website.value,
      };
      if (conversationId) body.conversation_id = conversationId;
      if (!body.name || !body.question || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(body.email)) {
        err.textContent = "Please enter your name, a valid email address and your question.";
        return;
      }
      submit.disabled = true;
      err.textContent = "";
      try {
        const r = await postJSON(`${api}/api/leads`, body);
        if (r.ok) {
          const ok = h(
            "div",
            { class: "lead ok", role: "status", tabindex: "-1", "data-testid": "rsc-lead-success" },
            "Thanks! We got your question and will reply by email.",
          );
          form.replaceWith(ok);
          if (openLead === form) openLead = null;
          ok.focus();
          return;
        }
        err.textContent = await errorText(r);
      } catch {
        err.textContent = NETWORK_ERROR;
      }
      submit.disabled = false;
    });
    openLead = add(form);
  }

  // ---------------------------------------------------------------- chat
  async function ask(text: string) {
    busy = true;
    sendBtn.disabled = true;
    lastQuestion = text;
    add(h("div", { class: "msg user", "data-testid": "rsc-message-user" }, text));
    const body = h(
      "div",
      { class: "body streaming" },
      h("span", { class: "typing", role: "img", "aria-label": "Assistant is typing" }, h("i"), h("i"), h("i")),
    );
    const bubble = botBubble(body);
    bubble.setAttribute("aria-busy", "true");
    let acc = "";
    let finished = false;

    const fail = (message: string) => {
      finished = true;
      if (acc) {
        bubble.appendChild(h("div", { class: "note" }, message));
      } else {
        bubble.classList.add("err");
        body.textContent = message;
      }
    };
    const done = (d: DonePayload) => {
      finished = true;
      const citations = Array.isArray(d.citations) ? d.citations : [];
      body.className = "body";
      body.textContent = "";
      body.appendChild(renderMarkdown(typeof d.text === "string" ? d.text : acc, citations));
      const sources = renderSources(citations);
      if (sources) bubble.appendChild(sources);
      if (conversationId && d.message_id) bubble.appendChild(feedback(conversationId, String(d.message_id)));
      if (demoMode && d.usage) {
        const u = d.usage;
        const secs = d.timing ? ` · ${(d.timing.total_ms / 1000).toFixed(1)} s` : "";
        bubble.appendChild(
          h(
            "div",
            { class: "usage" },
            `${u.tokens_in + u.tokens_out} tokens · ~$${u.estimated_paid_cost_usd.toFixed(5)} on a paid tier${secs}`,
          ),
        );
      }
      if (d.idk || d.lead_form) leadForm();
    };

    try {
      await ensureReady();
      const payload: Record<string, string> = { message: text, bot_id: o.botId };
      if (conversationId) payload.conversation_id = conversationId;
      const res = await postJSON(`${api}/api/chat`, payload);
      if (!res.ok || !res.body) {
        fail(res.ok ? GENERIC_ERROR : await errorText(res));
        return;
      }
      const parser = createSSEParser((event, raw) => {
        if (finished) return;
        let d: Record<string, unknown>;
        try {
          d = JSON.parse(raw) as Record<string, unknown>;
        } catch {
          return;
        }
        if (event === "meta") setConversation(d.conversation_id);
        else if (event === "token") {
          acc += typeof d.text === "string" ? d.text : "";
          body.textContent = acc; // plain text while streaming; Markdown on "done"
          scroll();
        } else if (event === "done") done(d as unknown as DonePayload);
        else if (event === "limit") {
          finished = true;
          body.className = "body";
          body.textContent = typeof d.message === "string" ? d.message : "Demo limit reached — try again tomorrow.";
          leadForm();
        } else if (event === "error") fail(typeof d.message === "string" ? d.message : GENERIC_ERROR);
      });
      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      for (;;) {
        const { done: end, value } = await reader.read();
        if (end) break;
        parser.push(decoder.decode(value, { stream: true }));
      }
      parser.push(decoder.decode());
      parser.end();
      if (!finished) fail(acc ? "The answer was cut off. Please try again." : "The connection was interrupted. Please try again.");
    } catch {
      if (!finished) fail(NETWORK_ERROR);
    } finally {
      busy = false;
      sendBtn.disabled = false;
      bubble.removeAttribute("aria-busy");
      scroll();
    }
  }

  const submitQuestion = () => {
    const text = input.value.trim();
    if (!text || busy) return;
    input.value = "";
    input.style.height = "";
    void ask(text);
  };
  composer.addEventListener("submit", (e) => {
    e.preventDefault();
    submitQuestion();
  });
  input.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && !e.shiftKey && !e.isComposing) {
      e.preventDefault();
      submitQuestion();
    }
  });
  input.addEventListener("input", () => {
    input.style.height = "";
    input.style.height = `${Math.min(input.scrollHeight + 2, 120)}px`;
  });

  document.body.appendChild(host);
  if (o.open) open(false);
  return host;
}
