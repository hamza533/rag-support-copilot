import type { Metadata } from "next";

import { SuggestedQuestions } from "./suggested-questions";
import { API_URL, WidgetEmbed } from "./widget-embed";

export const metadata: Metadata = { title: "Widget test" };

export default function WidgetTestPage() {
  return (
    <main className="mx-auto flex max-w-2xl flex-col gap-8 px-4 py-12 sm:px-6">
      <header className="flex flex-col gap-3">
        <p className="text-primary text-sm font-medium">Public test page</p>
        <h1 className="text-3xl font-semibold tracking-tight">Try the support widget</h1>
        <p className="text-muted-foreground leading-relaxed">
          This page embeds the real widget with one script tag, the same way a customer site would.
          The chat opens in the corner. It answers only from the indexed docs, links every answer to
          its source, and says &ldquo;I don&apos;t know&rdquo; (with a contact form) when the docs
          don&apos;t cover the question.
        </p>
      </header>

      <section className="flex flex-col gap-3" aria-labelledby="try-heading">
        <h2 id="try-heading" className="text-lg font-semibold">
          Questions to try
        </h2>
        <SuggestedQuestions />
        <p className="text-muted-foreground text-sm">
          The last one isn&apos;t in the docs: expect &ldquo;I don&apos;t know&rdquo; and the lead
          form.
        </p>
      </section>

      <section className="flex flex-col gap-3" aria-labelledby="embed-heading">
        <h2 id="embed-heading" className="text-lg font-semibold">
          Embed code
        </h2>
        <pre className="bg-muted overflow-x-auto rounded-lg p-4 text-xs">
          <code>{`<script src="${API_URL}/widget.js" data-bot-id="default" async></script>`}</code>
        </pre>
        <p className="text-muted-foreground text-sm">
          The widget renders inside a Shadow DOM, so the host page&apos;s CSS can&apos;t break it.{" "}
          <a href="/widget-test/conflict" className="text-primary font-medium hover:underline">
            See it on a page with hostile CSS
          </a>
          .
        </p>
      </section>

      <WidgetEmbed />
    </main>
  );
}
