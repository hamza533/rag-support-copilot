// Gives each test file a happy-dom `document` as a global, the way the widget sees it in a browser.
import { after } from "node:test";
import { Window } from "happy-dom";

export const win = new Window({ url: "https://customer.example/page" });
Object.assign(globalThis, { document: win.document });
after(() => win.happyDOM.close());

/** Renders a fragment into a fresh <div> so tests can query it. */
export function container(...nodes: Node[]): HTMLElement {
  const div = document.createElement("div");
  for (const n of nodes) div.appendChild(n);
  return div;
}

export async function waitFor<T>(fn: () => T | null | undefined | false, ms = 2000): Promise<T> {
  const t0 = Date.now();
  for (;;) {
    const v = fn();
    if (v) return v;
    if (Date.now() - t0 > ms) throw new Error("waitFor: timed out");
    await new Promise((r) => setTimeout(r, 5));
  }
}
