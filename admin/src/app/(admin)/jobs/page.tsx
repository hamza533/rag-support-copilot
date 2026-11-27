"use client";

import { ChevronDown, ChevronRight, RotateCcw } from "lucide-react";
import { Fragment, useState } from "react";

import { ActionButton } from "@/components/action-button";
import { PageHeader } from "@/components/shell/page-header";
import { matchesQuery, useShell } from "@/components/shell/shell-context";
import { EmptyState, ErrorAlert, TableSkeleton } from "@/components/states";
import { JobProgress, JobStatusBadge } from "@/components/status";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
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
import { DASH, formatDateTime, formatRelative } from "@/lib/format";
import type { JobRow, JobStatus } from "@/lib/types";
import { useResource } from "@/lib/use-resource";

const FILTERS: { value: JobStatus | "all"; label: string }[] = [
  { value: "all", label: "All statuses" },
  { value: "queued", label: "Queued" },
  { value: "running", label: "Running" },
  { value: "succeeded", label: "Succeeded" },
  { value: "failed", label: "Failed (dead-letter)" },
];

const KIND_LABEL: Record<string, string> = {
  ingest: "Crawl",
  recrawl: "Re-crawl",
  upload: "File index",
  webhook: "Lead webhook",
  purge: "Retention purge",
};

function sourceLabel(job: JobRow): string {
  if (job.source_title) return job.source_title;
  if (job.source_uri) return job.source_uri;
  return job.kind === "webhook" ? "Lead delivery" : DASH;
}

export default function JobsPage() {
  const { api } = useAuth();
  const { query } = useShell();
  const [status, setStatus] = useState<JobStatus | "all">("all");
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const [busyId, setBusyId] = useState<string | null>(null);
  const filter = status === "all" ? "" : status;
  const { data, error, loading, reload } = useResource(
    `jobs:${filter}`,
    (signal) => api.jobs({ limit: 100, status: filter }, signal),
    { intervalMs: 2000 },
  );

  function toggle(id: string) {
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  async function retry(job: JobRow) {
    setBusyId(job.id);
    await runAction(() => api.retryJob(job.id), { success: "Job re-queued." });
    setBusyId(null);
    await reload();
  }

  return (
    <>
      <PageHeader
        eyebrow="Ingestion pipeline"
        live
        title="Jobs"
        description="Ingestion and webhook jobs, live. Failing jobs retry with backoff; after the last attempt they stay failed (dead-letter) until retried."
        actions={
          <Select value={status} onValueChange={(v) => setStatus(v as JobStatus | "all")}>
            <SelectTrigger className="bg-card w-52" aria-label="Filter by status">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {FILTERS.map((f) => (
                <SelectItem key={f.value} value={f.value}>
                  {f.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        }
      />
      {error && <ErrorAlert message={error} onRetry={() => void reload()} />}

      <Card className="shadow-card gap-0 overflow-hidden rounded-xl py-0">
        {!data && loading ? (
          <TableSkeleton />
        ) : data && data.length === 0 ? (
          <EmptyState title="No jobs">
            {status === "all"
              ? "Adding, re-crawling or uploading a source creates a job."
              : "No jobs with this status."}
          </EmptyState>
        ) : data ? (
          <Table data-testid="jobs-table">
            <TableHeader>
              <TableRow>
                <TableHead className="pl-4">Kind</TableHead>
                <TableHead>Source</TableHead>
                <TableHead>Status</TableHead>
                <TableHead>Progress</TableHead>
                <TableHead className="text-right">Attempts</TableHead>
                <TableHead>Created</TableHead>
                <TableHead className="pr-4 text-right">
                  <span className="sr-only">Actions</span>
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {data
                .filter((j) =>
                  matchesQuery(query, j.source_title, j.source_uri, j.kind, j.status, j.error),
                )
                .map((job) => {
                  const open = expanded.has(job.id);
                  return (
                    <Fragment key={job.id}>
                      <TableRow data-testid="job-row">
                        <TableCell className="pl-4 font-medium whitespace-nowrap">
                          {KIND_LABEL[job.kind] ?? job.kind}
                        </TableCell>
                        <TableCell className="max-w-64">
                          <div className="truncate" title={job.source_uri ?? undefined}>
                            {sourceLabel(job)}
                          </div>
                        </TableCell>
                        <TableCell>
                          <JobStatusBadge job={job} />
                        </TableCell>
                        <TableCell>
                          <JobProgress job={job} />
                        </TableCell>
                        <TableCell className="text-right tabular-nums">
                          {job.attempts}/{job.max_attempts}
                        </TableCell>
                        <TableCell
                          className="whitespace-nowrap"
                          title={formatDateTime(job.created_at)}
                        >
                          {formatRelative(job.created_at)}
                        </TableCell>
                        <TableCell className="pr-4">
                          <div className="flex justify-end gap-1">
                            {job.error && (
                              <Button
                                variant="ghost"
                                size="sm"
                                onClick={() => toggle(job.id)}
                                aria-expanded={open}
                                aria-controls={`job-error-${job.id}`}
                              >
                                {open ? (
                                  <ChevronDown className="size-4" aria-hidden />
                                ) : (
                                  <ChevronRight className="size-4" aria-hidden />
                                )}
                                Error
                              </Button>
                            )}
                            {job.status === "failed" && (
                              <ActionButton
                                variant="outline"
                                size="sm"
                                onClick={() => void retry(job)}
                                disabled={busyId === job.id}
                                data-testid="job-retry"
                              >
                                <RotateCcw className="size-4" aria-hidden />
                                Retry
                              </ActionButton>
                            )}
                          </div>
                        </TableCell>
                      </TableRow>
                      {open && job.error && (
                        <TableRow className="hover:bg-transparent">
                          <TableCell
                            colSpan={7}
                            className="px-4 pt-0 pb-4"
                            id={`job-error-${job.id}`}
                          >
                            <pre className="bg-muted text-destructive max-h-64 overflow-auto rounded-md p-3 text-xs whitespace-pre-wrap">
                              {job.error}
                            </pre>
                            <p className="text-muted-foreground mt-2 text-xs">
                              Started {formatDateTime(job.started_at)} · Finished{" "}
                              {formatDateTime(job.finished_at)}
                              {job.status === "queued" && job.run_after
                                ? ` · Next attempt ${formatRelative(job.run_after)}`
                                : ""}
                            </p>
                          </TableCell>
                        </TableRow>
                      )}
                    </Fragment>
                  );
                })}
            </TableBody>
          </Table>
        ) : null}
      </Card>
    </>
  );
}
