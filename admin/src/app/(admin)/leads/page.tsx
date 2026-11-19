"use client";

import { Mail, MessagesSquare, RotateCcw } from "lucide-react";
import Link from "next/link";
import { useState } from "react";

import { ActionButton } from "@/components/action-button";
import { PageHeader } from "@/components/shell/page-header";
import { matchesQuery, useShell } from "@/components/shell/shell-context";
import { EmptyState, ErrorAlert, TableSkeleton } from "@/components/states";
import { WebhookBadge } from "@/components/status";
import { Transcript } from "@/components/transcript";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Separator } from "@/components/ui/separator";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { runAction } from "@/lib/actions";
import { useAuth } from "@/lib/auth";
import { formatDateTime, formatRelative, truncate } from "@/lib/format";
import type { Lead } from "@/lib/types";
import { useResource } from "@/lib/use-resource";

const EMAIL_RE = /^[^\s@<>"']+@[^\s@<>"']+\.[^\s@<>"']+$/;

function LeadConversation({ id }: { id: string }) {
  const { api } = useAuth();
  const { data, error, loading } = useResource(`lead-conv:${id}`, (signal) =>
    api.conversation(id, signal),
  );
  if (error)
    return (
      <p className="text-muted-foreground text-sm">Couldn&apos;t load the conversation: {error}</p>
    );
  if (!data && loading) return <Skeleton className="h-32" />;
  return data ? <Transcript messages={data.messages} /> : null;
}

function LeadDrawer({
  lead,
  onClose,
  onChanged,
}: {
  lead: Lead | null;
  onClose: () => void;
  onChanged: () => void;
}) {
  const { api } = useAuth();
  const { settings } = useShell();
  const [busy, setBusy] = useState(false);
  const webhookOff = settings
    ? !settings.lead_webhook_configured
    : lead?.webhook_status === "not_configured";

  async function retry() {
    if (!lead) return;
    setBusy(true);
    const ok = await runAction(() => api.retryLeadWebhook(lead.id), {
      success: "Webhook delivery re-queued.",
    });
    setBusy(false);
    if (ok) onChanged();
  }

  return (
    <Sheet open={lead !== null} onOpenChange={(o) => !o && onClose()}>
      <SheetContent
        side="right"
        className="w-full gap-0 overflow-y-auto sm:max-w-xl"
        data-testid="lead-drawer"
      >
        {lead && (
          <>
            <SheetHeader className="border-b p-6">
              <SheetTitle className="font-heading text-lg">{lead.name}</SheetTitle>
              <SheetDescription>Captured {formatDateTime(lead.created_at)}</SheetDescription>
            </SheetHeader>
            <div className="flex flex-col gap-6 p-6">
              <section className="flex flex-col gap-2">
                <h3 className="text-muted-foreground text-xs font-medium tracking-wide uppercase">
                  Contact
                </h3>
                {EMAIL_RE.test(lead.email) ? (
                  <a
                    href={`mailto:${lead.email}`}
                    className="text-primary inline-flex items-center gap-2 text-sm font-medium hover:underline"
                  >
                    <Mail className="size-4" aria-hidden />
                    {lead.email}
                  </a>
                ) : (
                  <span className="text-sm">{lead.email}</span>
                )}
              </section>
              <section className="flex flex-col gap-2">
                <h3 className="text-muted-foreground text-xs font-medium tracking-wide uppercase">
                  Question
                </h3>
                <p className="bg-muted rounded-lg p-3 text-sm whitespace-pre-wrap">
                  {lead.question}
                </p>
              </section>
              <section className="flex flex-col gap-3">
                <h3 className="text-muted-foreground text-xs font-medium tracking-wide uppercase">
                  Webhook delivery
                </h3>
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <WebhookBadge status={lead.webhook_status} attempts={lead.webhook_attempts} />
                  <ActionButton
                    variant="outline"
                    size="sm"
                    onClick={() => void retry()}
                    disabled={busy || webhookOff || lead.webhook_status === "delivered"}
                    data-testid="lead-retry-webhook"
                  >
                    <RotateCcw className="size-4" aria-hidden />
                    Retry webhook
                  </ActionButton>
                </div>
                {webhookOff && (
                  <p className="text-muted-foreground text-xs">
                    Set LEAD_WEBHOOK_URL to forward leads to your CRM.
                  </p>
                )}
              </section>
              <Separator />
              <section className="flex flex-col gap-3">
                <div className="flex items-center justify-between gap-3">
                  <h3 className="text-muted-foreground text-xs font-medium tracking-wide uppercase">
                    Conversation
                  </h3>
                  {lead.conversation_id && (
                    <Button asChild variant="ghost" size="sm">
                      <Link
                        href={`/conversations/${encodeURIComponent(lead.conversation_id)}`}
                        data-testid="lead-conversation-link"
                      >
                        <MessagesSquare className="size-4" aria-hidden />
                        Open
                      </Link>
                    </Button>
                  )}
                </div>
                {lead.conversation_id ? (
                  <LeadConversation id={lead.conversation_id} />
                ) : (
                  <p className="text-muted-foreground text-sm">
                    No conversation is linked to this lead.
                  </p>
                )}
              </section>
            </div>
          </>
        )}
      </SheetContent>
    </Sheet>
  );
}

export default function LeadsPage() {
  const { api } = useAuth();
  const { query } = useShell();
  const { data, error, loading, reload } = useResource("leads", (signal) => api.leads(signal), {
    intervalMs: 15_000,
  });
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const selected = data?.find((l) => l.id === selectedId) ?? null;
  const rows = (data ?? []).filter((l) => matchesQuery(query, l.name, l.email, l.question));

  return (
    <>
      <PageHeader
        eyebrow="Lead capture"
        title="Leads & inquiries"
        description="Visitors who left their email when the bot couldn't answer. Delivery to LEAD_WEBHOOK_URL is retried automatically."
      />
      {error && <ErrorAlert message={error} onRetry={() => void reload()} />}

      <Card className="shadow-card gap-0 overflow-hidden rounded-xl py-0">
        {!data && loading ? (
          <TableSkeleton />
        ) : data && data.length === 0 ? (
          <EmptyState title="No leads yet">
            When the bot says &ldquo;I don&apos;t know&rdquo;, the widget offers a contact form.
            Submissions show up here.
          </EmptyState>
        ) : data && rows.length === 0 ? (
          <EmptyState title="No leads match your search" />
        ) : data ? (
          <Table data-testid="leads-table">
            <TableHeader>
              <TableRow>
                <TableHead className="pl-5">Name</TableHead>
                <TableHead>Email</TableHead>
                <TableHead>Question</TableHead>
                <TableHead>Captured</TableHead>
                <TableHead className="pr-5">Webhook</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((lead) => (
                <TableRow
                  key={lead.id}
                  data-testid="lead-row"
                  className="cursor-pointer"
                  onClick={() => setSelectedId(lead.id)}
                >
                  <TableCell className="max-w-40 pl-5">
                    {/* The name is the keyboard-accessible way to open the drawer. */}
                    <button
                      type="button"
                      className="max-w-full truncate text-left font-medium hover:underline"
                      onClick={(e) => {
                        e.stopPropagation();
                        setSelectedId(lead.id);
                      }}
                      title={lead.name}
                    >
                      {lead.name}
                    </button>
                  </TableCell>
                  <TableCell className="max-w-56 truncate">{lead.email}</TableCell>
                  <TableCell className="max-w-md">
                    <span className="line-clamp-1" title={lead.question}>
                      {truncate(lead.question, 140)}
                    </span>
                  </TableCell>
                  <TableCell className="whitespace-nowrap" title={formatDateTime(lead.created_at)}>
                    {formatRelative(lead.created_at)}
                  </TableCell>
                  <TableCell className="pr-5">
                    <WebhookBadge status={lead.webhook_status} attempts={lead.webhook_attempts} />
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        ) : null}
      </Card>

      <LeadDrawer
        lead={selected}
        onClose={() => setSelectedId(null)}
        onChanged={() => void reload()}
      />
    </>
  );
}
