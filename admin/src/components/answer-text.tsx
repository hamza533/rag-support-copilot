import { Fragment, type ReactNode } from "react";

/**
 * Renders an assistant answer's small Markdown subset as React elements, the same subset the
 * widget renders: fenced code blocks, `inline code`, **bold**, "- " / "1. " lists, paragraphs
 * and [n] citation chips. Everything is text nodes: the answer is never interpreted as HTML,
 * and no link is ever created from model text.
 */

const INLINE = /(`[^`\n]+`|\*\*[^*\n]+\*\*|\[\d{1,3}\])/g;

function inline(text: string, keyBase: string): ReactNode[] {
  return text.split(INLINE).map((part, i) => {
    const key = `${keyBase}-${i}`;
    if (part.startsWith("`") && part.endsWith("`") && part.length > 2) {
      return (
        <code key={key} className="bg-background/70 rounded px-1 py-0.5 font-mono text-[0.85em]">
          {part.slice(1, -1)}
        </code>
      );
    }
    if (part.startsWith("**") && part.endsWith("**") && part.length > 4) {
      return (
        <strong key={key} className="font-semibold">
          {part.slice(2, -2)}
        </strong>
      );
    }
    if (/^\[\d{1,3}\]$/.test(part)) {
      return (
        <sup
          key={key}
          className="bg-secondary text-secondary-foreground ml-0.5 rounded px-1 py-px text-[0.7em] font-semibold"
        >
          {part.slice(1, -1)}
        </sup>
      );
    }
    return <Fragment key={key}>{part}</Fragment>;
  });
}

type Block =
  | { kind: "code"; lang: string; text: string }
  | { kind: "list"; ordered: boolean; start: number; items: string[] }
  | { kind: "p"; text: string };

function blocks(src: string): Block[] {
  const out: Block[] = [];
  const lines = src.replace(/\r\n/g, "\n").split("\n");
  let para: string[] = [];
  const flush = () => {
    if (para.join("").trim()) out.push({ kind: "p", text: para.join("\n").trim() });
    para = [];
  };
  let code: { marker: string; lang: string; body: string[] } | null = null;
  for (const line of lines) {
    if (code) {
      if (line.trim().startsWith(code.marker)) {
        out.push({ kind: "code", lang: code.lang, text: code.body.join("\n") });
        code = null;
      } else {
        code.body.push(line);
      }
      continue;
    }
    const fence = line.match(/^\s*(```|~~~)\s*([\w+-]*)\s*$/);
    if (fence) {
      flush();
      code = { marker: fence[1] ?? "```", lang: fence[2] ?? "", body: [] };
      continue;
    }
    const item = line.match(/^\s*(?:([-*])|(\d+)[.)])\s+(.*)$/);
    if (item) {
      flush();
      const ordered = !item[1];
      const text = item[3] ?? "";
      const last = out[out.length - 1];
      if (last && last.kind === "list" && last.ordered === ordered) last.items.push(text);
      else out.push({ kind: "list", ordered, start: Number(item[2] ?? 1) || 1, items: [text] });
      continue;
    }
    if (!line.trim()) flush();
    else para.push(line);
  }
  if (code) out.push({ kind: "code", lang: code.lang, text: code.body.join("\n") }); // unclosed
  flush();
  return out;
}

export function AnswerText({ text }: { text: string }) {
  return (
    <div className="flex flex-col gap-2.5">
      {blocks(text).map((b, i) => {
        if (b.kind === "code") {
          return (
            <pre
              key={i}
              className="overflow-x-auto rounded-lg bg-slate-900 px-3 py-2.5 font-mono text-xs leading-relaxed text-slate-100"
            >
              <code>{b.text}</code>
            </pre>
          );
        }
        if (b.kind === "list") {
          const items = b.items.map((it, j) => <li key={j}>{inline(it, `${i}-${j}`)}</li>);
          // Keep the model's numbering ("3." after a code block), like the widget does.
          return b.ordered ? (
            <ol key={i} start={b.start} className="list-decimal pl-5">
              {items}
            </ol>
          ) : (
            <ul key={i} className="list-disc pl-5">
              {items}
            </ul>
          );
        }
        return (
          <p key={i} className="whitespace-pre-wrap">
            {inline(b.text, `${i}`)}
          </p>
        );
      })}
    </div>
  );
}
