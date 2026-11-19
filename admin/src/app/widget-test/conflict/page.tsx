import type { Metadata } from "next";

import { WidgetEmbed } from "../widget-embed";

export const metadata: Metadata = { title: "Widget test: conflicting CSS" };

/**
 * Deliberately hostile global CSS, present only on this page. It restyles every button, div
 * and font on the host page; the widget's launcher and panel must look exactly as on
 * /widget-test because they live in a Shadow DOM.
 */
const HOSTILE_CSS = `
button { background: red !important; color: yellow !important; font-size: 32px !important; border-radius: 0 !important; padding: 20px !important; }
div { border: 3px dashed orange !important; }
* { font-family: serif !important; line-height: 3 !important; letter-spacing: 2px !important; }
input, textarea { background: black !important; color: lime !important; }
p { color: purple !important; }
`;

export default function WidgetConflictPage() {
  return (
    <main className="mx-auto flex max-w-2xl flex-col gap-6 px-4 py-12 sm:px-6">
      <style>{HOSTILE_CSS}</style>
      <h1 className="text-3xl font-semibold">Widget on a page with conflicting CSS</h1>
      <p>
        This page applies aggressive global rules with <code>!important</code>: red 32px buttons,
        dashed orange borders on every div and a serif font everywhere. The host page below is
        affected; the widget in the corner should not be.
      </p>
      <div className="flex flex-wrap gap-3">
        <button type="button" data-testid="host-button">
          A host page button
        </button>
        <input aria-label="A host page input" defaultValue="A host page input" />
      </div>
      <p>
        <a href="/widget-test">Back to the normal test page</a>
      </p>
      <WidgetEmbed />
    </main>
  );
}
