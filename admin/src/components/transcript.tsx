"use client";

import {
  ChevronDown,
  ChevronRight,
  ExternalLink,
  FileText,
  ThumbsDown,
  ThumbsUp,
} from "lucide-react";
import { useState } from "react";

import { AnswerText } from "@/components/answer-text";
import { StatusChip } from "@/components/status";
import { DASH, formatDateTime, formatInt, formatMs, formatUsd, safeHttpUrl } from "@/lib/format";
import type { Citation, Message } from "@/lib/types";
import { cn } from "@/lib/utils";

/** A cited source as a small card. Links only for http(s) URLs; the snippet is plain text. */
function SourceCard({ c }: { c: Citation }) {
  const href = safeHttpUrl(c.url ?? c.url_or_page);
  const label = c.title || c.url_or_page || c.chunk_id;
  const where = [c.heading_path, !href ? c.url_or_page : null]
    .filter((x) => x && x !== label)
    .join(" · ");
  return (
    <li className="bg-card flex gap-3 rounded-lg border p-3" data-testid="citation">
      <span className="bg-secondary text-secondary-foreground flex size-6 shrink-0 items-center justify-center rounded-md text-xs font-semibold tabular-nums">
        {c.number}
      </span>
      <div className="min-w-0 flex-1">
        {href ? (
          <a
            href={href}
            target="_blank"
            rel="noopener noreferrer nofollow"
            className="text-primary inline-flex max-w-full items-center gap-1 text-sm font-medium hover:underline"
          >
            <span className="truncate">{label}</span>
            <ExternalLink className="size-3 shrink-0" aria-hidden />
          </a>
        ) : (
          <span className="inline-flex max-w-full items-center gap-1 text-sm font-medium">
            <FileText className="text-muted-foreground size-3.5 shrink-0" aria-hidden />
            <span className="truncate">{label}</span>
          </span>
        )}
        {where && <div className="text-muted-foreground truncate text-xs">{where}</div>}
        {c.snippet && (
          <blockquote className="text-muted-foreground mt-1.5 border-l-2 pl-2 text-xs italic">
            &ldquo;{c.snippet}&rdquo;
          </blockquote>
        )}
      </div>
    </li>
  );
}

function Telemetry({ m }: { m: Message }) {
  const [open, setOpen] = useState(false);
  const hits = m.retrieval_scores?.hits ?? [];
  const best = m.retrieval_scores?.best;
  const items: [string, string][] = [
    ["Best cosine", typeof best === "number" ? best.toFixed(3) : DASH],
    ["First token", formatMs(m.ttft_ms)],
    ["Total", formatMs(m.total_ms)],
    [
      "Tokens",
      m.tokens_in === null && m.tokens_out === null
        ? DASH
        : `${formatInt(m.tokens_in ?? 0)} in · ${formatInt(m.tokens_out ?? 0)} out`,
    ],
    ["Est. paid cost", formatUsd(m.cost_usd, 5)],
  ];
  return (
    <div className="flex flex-col gap-2">
      <dl className="text-muted-foreground flex flex-wrap gap-x-4 gap-y-1 text-xs">
        {items.map(([k, v]) => (
          <div key={k} className="flex gap-1">
            <dt>{k}</dt>
            <dd className="text-foreground font-medium tabular-nums">{v}</dd>
          </div>
        ))}
        {m.retrieval_scores?.mode && (
          <div className="flex gap-1">
            <dt>Mode</dt>
            <dd className="text-foreground font-medium">
              {m.retrieval_scores.mode}
              {m.retrieval_scores.reranked ? " + rerank" : ""}
            </dd>
          </div>
        )}
      </dl>
      {hits.length > 0 && (
        <div>
          <button
            type="button"
            onClick={() => setOpen((o) => !o)}
            aria-expanded={open}
            className="text-muted-foreground hover:text-foreground inline-flex items-center gap-1 text-xs font-medium"
          >
            {open ? (
              <ChevronDown className="size-3.5" aria-hidden />
            ) : (
              <ChevronRight className="size-3.5" aria-hidden />
            )}
            Retrieved chunks ({hits.length})
          </button>
          {open && (
            <ol className="mt-2 flex flex-col gap-1 text-xs">
              {hits.map((h, i) => (
                <li key={`${h.chunk_id}-${i}`} className="flex items-center gap-3 tabular-nums">
                  <span className="text-muted-foreground w-5">{i + 1}.</span>
                  <span className="w-24">
                    cos {typeof h.cosine === "number" ? h.cosine.toFixed(3) : DASH}
                  </span>
                  {typeof h.rerank === "number" && (
                    <span className="w-24">rerank {h.rerank.toFixed(3)}</span>
                  )}
                  <span className="text-muted-foreground truncate font-mono" title={h.chunk_id}>
                    {h.chunk_id}
                  </span>
                </li>
              ))}
            </ol>
          )}
        </div>
      )}
    </div>
  );
}

function MessageItem({ m }: { m: Message }) {
  const isUser = m.role === "user";
  const citations = m.citations ?? [];
  return (
    <li
      className={cn("flex flex-col gap-2", isUser ? "items-end" : "items-start")}
      data-testid={`message-${m.role}`}
    >
      <div className="text-muted-foreground flex items-center gap-2 text-xs">
        <span className="font-heading font-medium">{isUser ? "Visitor" : "Assistant"}</span>
        <span>{formatDateTime(m.created_at)}</span>
        {m.idk && <StatusChip tone="danger">I don&apos;t know</StatusChip>}
        {m.feedback === 1 && (
          <ThumbsUp className="text-success size-3.5" aria-label="Rated helpful" />
        )}
        {m.feedback === -1 && (
          <ThumbsDown className="text-destructive size-3.5" aria-label="Rated not helpful" />
        )}
      </div>
      <div
        className={cn(
          "max-w-[85%] rounded-2xl px-4 py-3 text-sm leading-relaxed break-words",
          isUser
            ? "bg-primary text-primary-foreground rounded-br-md whitespace-pre-wrap"
            : "bg-muted text-foreground rounded-bl-md",
        )}
      >
        {/* Never interpreted as HTML: visitor text is plain text, answers go through a
            Markdown-subset renderer that only creates text nodes. */}
        {isUser || m.idk ? m.text : <AnswerText text={m.text} />}
      </div>
      {!isUser && (
        <div className="flex w-full max-w-[85%] flex-col gap-3">
          {citations.length > 0 && (
            <ol className="grid gap-2 sm:grid-cols-2" aria-label="Citations">
              {citations.map((c) => (
                <SourceCard key={`${c.number}-${c.chunk_id}`} c={c} />
              ))}
            </ol>
          )}
          <Telemetry m={m} />
        </div>
      )}
    </li>
  );
}

export function Transcript({ messages }: { messages: Message[] }) {
  if (!messages.length) return <p className="text-muted-foreground text-sm">No messages.</p>;
  return (
    <ol className="flex flex-col gap-6" data-testid="transcript">
      {messages.map((m) => (
        <MessageItem key={m.id} m={m} />
      ))}
    </ol>
  );
}
