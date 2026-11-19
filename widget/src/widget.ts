/**
 * Entry point for widget.js:
 *   <script src="https://api.example.com/widget.js" data-bot-id="default" async></script>
 * Optional: data-api (API base URL; defaults to the script's own origin), data-title,
 * data-open="true". The bundle is an IIFE; the only global it sets is the load guard.
 */
import { mount } from "./app";

declare global {
  interface Window {
    __ragSupportCopilotLoaded?: boolean;
  }
}

(() => {
  if (window.__ragSupportCopilotLoaded) return;
  window.__ragSupportCopilotLoaded = true;

  const script = (document.currentScript ||
    document.querySelector('script[src*="widget.js"][data-bot-id]')) as HTMLScriptElement | null;
  const data: DOMStringMap = script ? script.dataset : {};
  let api: string;
  try {
    api = data.api ? new URL(data.api, location.href).href : new URL(script ? script.src : "").origin;
  } catch {
    console.warn("[rag-support-copilot] can't work out the API URL: set data-api on the script tag");
    return;
  }

  const start = () => {
    if (document.getElementById("rsc-widget-host")) return;
    mount({ api, botId: data.botId || "default", title: data.title, open: data.open === "true" });
  };
  if (document.body) start();
  else document.addEventListener("DOMContentLoaded", start);
})();
