"use client";

import {
  Activity,
  AlertTriangle,
  Database,
  Layers,
  MoreHorizontal,
  Plus,
  RefreshCw,
  Trash2,
} from "lucide-react";
import { useState } from "react";

import { ActionButton } from "@/components/action-button";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { KpiCard } from "@/components/kpi-card";
import { PageHeader } from "@/components/shell/page-header";
import { matchesQuery, useShell } from "@/components/shell/shell-context";
import { AddUrlDialog, UploadDialog, UploadDropzoneCard } from "@/components/source-dialogs";
import { EmptyState, ErrorAlert, TableSkeleton } from "@/components/states";
import {
  isActiveJob,
  SourceStatusChip,
  SourceTypeIcon,
  sourceTypeLabel,
} from "@/components/status";
import { Button } from "@/components/ui/button";
import { Card, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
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
import {
  DASH,
  formatDateTime,
  formatInt,
  formatPercent,
  formatRelative,
  safeHttpUrl,
} from "@/lib/format";
import type { Source } from "@/lib/types";
import { useResource } from "@/lib/use-resource";

export default function SourcesPage() {
  const { api, readOnly } = useAuth();
  const { query } = useShell();
  const { data, error, loading, reload } = useResource("sources", (signal) => api.sources(signal), {
    intervalMs: 2000,
    while: (sources) => sources.some((s) => isActiveJob(s.latest_job)),
  });
  const [toDelete, setToDelete] = useState<Source | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const rows = (data ?? []).filter((s) => matchesQuery(query, s.title, s.uri, s.type));
  const total = data?.length ?? 0;
  const chunks = data?.reduce((n, s) => n + s.chunk_count, 0) ?? 0;
  const failures = data?.filter((s) => s.latest_job?.status === "failed").length ?? 0;
  const healthy = data?.filter((s) => s.latest_job?.status === "succeeded").length ?? 0;

  async function recrawl(src: Source) {
    setBusyId(src.id);
    await runAction(() => api.recrawlSource(src.id), {
      success: src.type === "url" ? "Re-crawl queued." : "Re-index queued.",
    });
    setBusyId(null);
    await reload();
  }

  return (
    <>
      <PageHeader
        eyebrow="Knowledge base"
        title="Knowledge sources"
        description="Documents and websites the bot answers from. Re-indexing swaps in the new version atomically; if it fails, the previous version stays live."
        actions={
          <>
            <UploadDialog onUploaded={() => void reload()} />
            <AddUrlDialog
              onAdded={() => void reload()}
              trigger={
                <ActionButton data-testid="add-url-button">
                  <Plus className="size-4" aria-hidden />
                  Add source URL
                </ActionButton>
              }
            />
          </>
        }
      />
      {error && <ErrorAlert message={error} onRetry={() => void reload()} />}

      <div className="mb-6 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <KpiCard
          label="Total sources"
          value={data ? formatInt(total) : DASH}
          icon={Database}
          chip="indigo"
          hint="Websites and files"
        />
        <KpiCard
          label="Total chunks"
          value={data ? formatInt(chunks) : DASH}
          icon={Layers}
          chip="violet"
          hint="Searchable passages"
        />
        <KpiCard
          label="Active failures"
          value={data ? formatInt(failures) : DASH}
          icon={AlertTriangle}
          chip="red"
          hint={
            failures
              ? "Latest ingestion failed; previous version stays live"
              : "No failed ingestions"
          }
        />
        <KpiCard
          label="Sync health"
          value={data && total ? formatPercent(healthy / total) : DASH}
          icon={Activity}
          chip="green"
          hint="Sources whose latest job succeeded"
        />
      </div>

      <Card className="shadow-card gap-0 overflow-hidden rounded-xl py-0">
        {!data && loading ? (
          <TableSkeleton />
        ) : data && data.length === 0 ? (
          <EmptyState title="No sources yet">
            Add your docs site with <strong>Add source URL</strong> or upload a PDF, DOCX, Markdown
            or TXT file.
          </EmptyState>
        ) : data && rows.length === 0 ? (
          <EmptyState title="No sources match your search" />
        ) : data ? (
          <Table data-testid="sources-table">
            <TableHeader>
              <TableRow>
                <TableHead className="pl-5">Source</TableHead>
                <TableHead>Status</TableHead>
                <TableHead className="text-right">Chunks</TableHead>
                <TableHead className="text-right">Version</TableHead>
                <TableHead>Last ingested</TableHead>
                <TableHead className="pr-5 text-right">
                  <span className="sr-only">Actions</span>
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((src) => {
                const href = safeHttpUrl(src.uri);
                const job = src.latest_job;
                return (
                  <TableRow key={src.id} data-testid="source-row" data-source-title={src.title}>
                    <TableCell className="max-w-96 pl-5">
                      <div className="flex items-center gap-3">
                        <SourceTypeIcon type={src.type} />
                        <div className="min-w-0">
                          <div className="truncate font-medium" title={src.title}>
                            {src.title}
                          </div>
                          <div className="text-muted-foreground flex items-center gap-1.5 text-xs">
                            <span className="shrink-0">{sourceTypeLabel(src.type)}</span>
                            <span aria-hidden>·</span>
                            {href ? (
                              <a
                                href={href}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="truncate hover:underline"
                                title={src.uri}
                              >
                                {src.uri}
                              </a>
                            ) : (
                              <span className="truncate" title={src.uri}>
                                {src.uri}
                              </span>
                            )}
                          </div>
                        </div>
                      </div>
                    </TableCell>
                    <TableCell>
                      <SourceStatusChip source={src} />
                    </TableCell>
                    <TableCell className="text-right tabular-nums" data-testid="source-chunks">
                      {formatInt(src.chunk_count)}
                    </TableCell>
                    <TableCell className="text-right tabular-nums">
                      {src.active_version > 0 ? `v${src.active_version}` : DASH}
                    </TableCell>
                    <TableCell
                      className="whitespace-nowrap"
                      title={formatDateTime(src.ingested_at)}
                    >
                      {formatRelative(src.ingested_at)}
                    </TableCell>
                    <TableCell className="pr-5 text-right">
                      <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                          <Button
                            variant="ghost"
                            size="icon"
                            aria-label={`Actions for ${src.title}`}
                            data-testid="source-actions"
                          >
                            <MoreHorizontal className="size-4" />
                          </Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end">
                          <DropdownMenuItem
                            disabled={readOnly || busyId === src.id || isActiveJob(job)}
                            onSelect={() => void recrawl(src)}
                            data-testid="source-recrawl"
                          >
                            <RefreshCw className="size-4" aria-hidden />
                            {src.type === "url" ? "Re-crawl" : "Re-index"}
                          </DropdownMenuItem>
                          <DropdownMenuSeparator />
                          <DropdownMenuItem
                            variant="destructive"
                            disabled={readOnly}
                            onSelect={() => setToDelete(src)}
                            data-testid="source-delete"
                          >
                            <Trash2 className="size-4" aria-hidden />
                            Delete
                          </DropdownMenuItem>
                        </DropdownMenuContent>
                      </DropdownMenu>
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        ) : null}
      </Card>

      <Card className="shadow-card mt-6 rounded-xl">
        <CardHeader>
          <CardTitle className="font-heading text-base">Upload a document</CardTitle>
          <CardDescription>
            Files are checked by their real type (not the extension) and indexed in the background.
          </CardDescription>
        </CardHeader>
        <div className="px-6">
          <UploadDropzoneCard onUploaded={() => void reload()} />
        </div>
      </Card>

      <ConfirmDialog
        open={toDelete !== null}
        onOpenChange={(o) => !o && setToDelete(null)}
        title="Delete this source?"
        destructive
        confirmLabel="Delete source"
        description={
          <p>
            <strong className="text-foreground">{toDelete?.title}</strong> and its{" "}
            {formatInt(toDelete?.chunk_count ?? 0)} chunks will be removed. The bot stops citing it
            immediately. This can&apos;t be undone.
          </p>
        }
        onConfirm={async () => {
          if (!toDelete) return;
          const ok = await runAction(() => api.deleteSource(toDelete.id), {
            success: "Source deleted.",
          });
          if (ok) await reload();
          return ok;
        }}
      />
    </>
  );
}
