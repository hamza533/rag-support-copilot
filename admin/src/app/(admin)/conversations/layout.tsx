"use client";

/**
 * Two-pane "Conversations & quality audits": the filterable list stays mounted on the left
 * while /conversations/[id] renders the selected transcript on the right. On small screens
 * only one pane shows at a time.
 */
import { MessageSquare, ThumbsDown, ThumbsUp } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState, type ReactNode } from "react";

import { PageHeader } from "@/components/shell/page-header";
import { matchesQuery, useShell } from "@/components/shell/shell-context";
import { EmptyState, ErrorAlert, TableSkeleton } from "@/components/states";
import { StatusChip } from "@/components/status";
import { Card } from "@/components/ui/card";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useAuth } from "@/lib/auth";
import { formatDateTime, formatRelative, truncate } from "@/lib/format";
import { useResource } from "@/lib/use-resource";
import { cn } from "@/lib/utils";

type Filter = "all" | "unanswered" | "negative";

export default function ConversationsLayout({ children }: { children: ReactNode }) {
  const { api } = useAuth();
  const { query } = useShell();
  const pathname = usePathname();
  const selectedId = decodeURIComponent(pathname.split("/")[2] ?? "");
  const [filter, setFilter] = useState<Filter>("all");
  const params = {
    feedback: filter === "negative" ? ("down" as const) : undefined,
    idk: filter === "unanswered" ? true : undefined,
    limit: 100,
  };
  const { data, error, loading, reload } = useResource(
    `conversations:${filter}`,
    (signal) => api.conversations(params, signal),
    {
      intervalMs: 15_000,
    },
  );
  const rows = (data ?? []).filter((c) => matchesQuery(query, c.first_question, c.origin));

  return (
    <>
      <PageHeader
        eyebrow="Quality audits"
        title="Conversations & quality audits"
        description="What visitors asked, what the bot cited and how fast it answered."
      />
      {error && <ErrorAlert message={error} onRetry={() => void reload()} />}
      <div className="grid gap-6 lg:grid-cols-[minmax(0,380px)_minmax(0,1fr)]">
        <Card
          className={cn(
            "shadow-card gap-0 overflow-hidden rounded-xl py-0",
            selectedId && "hidden lg:flex",
          )}
        >
          <div className="border-b p-3">
            <Tabs value={filter} onValueChange={(v) => setFilter(v as Filter)}>
              <TabsList className="w-full">
                <TabsTrigger value="all">All</TabsTrigger>
                <TabsTrigger value="unanswered">Unanswered</TabsTrigger>
                <TabsTrigger value="negative">Negative feedback</TabsTrigger>
              </TabsList>
            </Tabs>
          </div>
          {!data && loading ? (
            <TableSkeleton rows={6} />
          ) : data && rows.length === 0 ? (
            <EmptyState title="No conversations match">
              Conversations appear here once someone uses the widget.
            </EmptyState>
          ) : (
            <ul
              className="max-h-[calc(100dvh-16rem)] divide-y overflow-y-auto"
              data-testid="conversations-table"
            >
              {rows.map((c) => {
                const active = c.id === selectedId;
                return (
                  <li key={c.id} data-testid="conversation-row">
                    <Link
                      href={`/conversations/${encodeURIComponent(c.id)}`}
                      aria-current={active ? "page" : undefined}
                      className={cn(
                        "flex flex-col gap-1.5 px-4 py-3 transition-colors",
                        active ? "bg-secondary" : "hover:bg-muted/60",
                      )}
                    >
                      <div className="flex items-start justify-between gap-3">
                        <span
                          className={cn(
                            "line-clamp-2 text-sm font-medium",
                            active && "text-secondary-foreground",
                          )}
                        >
                          {truncate(c.first_question, 140) || "(no question)"}
                        </span>
                        <span
                          className="text-muted-foreground shrink-0 text-xs"
                          title={formatDateTime(c.last_at)}
                        >
                          {formatRelative(c.last_at)}
                        </span>
                      </div>
                      <div className="text-muted-foreground flex flex-wrap items-center gap-2 text-xs">
                        <span className="flex items-center gap-1">
                          <MessageSquare className="size-3" aria-hidden />
                          {c.messages}
                        </span>
                        {c.any_idk && <StatusChip tone="danger">Unanswered</StatusChip>}
                        {c.ups > 0 && (
                          <span className="text-success flex items-center gap-1" title="Thumbs up">
                            <ThumbsUp className="size-3" aria-label="Thumbs up" />
                            {c.ups}
                          </span>
                        )}
                        {c.downs > 0 && (
                          <span
                            className="text-destructive flex items-center gap-1"
                            title="Thumbs down"
                          >
                            <ThumbsDown className="size-3" aria-label="Thumbs down" />
                            {c.downs}
                          </span>
                        )}
                        {c.origin && <span className="truncate">{c.origin}</span>}
                      </div>
                    </Link>
                  </li>
                );
              })}
            </ul>
          )}
        </Card>
        <div className={cn("min-w-0", !selectedId && "hidden lg:block")}>{children}</div>
      </div>
    </>
  );
}
