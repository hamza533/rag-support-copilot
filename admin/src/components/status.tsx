import { FileText, Globe, type LucideIcon } from "lucide-react";
import type { ReactNode } from "react";

import { Progress } from "@/components/ui/progress";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import type { Job, JobStatus, Source, SourceType, WebhookStatus } from "@/lib/types";
import { cn } from "@/lib/utils";

/** Status colors map to tokens (success / warning / destructive / primary) in globals.css. */
const TONE = {
  neutral: "bg-muted text-muted-foreground",
  success: "bg-success/12 text-success",
  warning: "bg-warning/12 text-warning",
  danger: "bg-destructive/10 text-destructive",
  primary: "bg-secondary text-secondary-foreground",
} as const;

export type Tone = keyof typeof TONE;

/** Stitch status chip: small rounded-full pill with a dot. */
export function StatusChip({
  tone,
  children,
  className,
  dot = true,
  testId,
  status,
}: {
  tone: Tone;
  children: ReactNode;
  className?: string;
  dot?: boolean;
  testId?: string;
  status?: string;
}) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-medium whitespace-nowrap",
        TONE[tone],
        className,
      )}
      data-testid={testId}
      data-status={status}
    >
      {dot && <span className="size-1.5 rounded-full bg-current" aria-hidden />}
      {children}
    </span>
  );
}

/** Small rounded square with a tinted background, used in card corners. */
const CHIP = {
  indigo: "bg-secondary text-primary",
  green: "bg-success/12 text-success",
  red: "bg-destructive/10 text-destructive",
  violet: "bg-violet/12 text-violet",
  amber: "bg-warning/12 text-warning",
  slate: "bg-muted text-muted-foreground",
} as const;

export function IconChip({
  icon: Icon,
  color = "indigo",
  className,
}: {
  icon: LucideIcon;
  color?: keyof typeof CHIP;
  className?: string;
}) {
  return (
    <span
      className={cn(
        "flex size-9 shrink-0 items-center justify-center rounded-lg",
        CHIP[color],
        className,
      )}
    >
      <Icon className="size-4.5" aria-hidden />
    </span>
  );
}

// ------------------------------------------------------------------ jobs

const JOB_TONE: Record<JobStatus, Tone> = {
  queued: "warning",
  running: "warning",
  succeeded: "success",
  failed: "danger",
};

export function jobStatusLabel(status: JobStatus): string {
  return status === "failed" ? "failed (dead-letter)" : status;
}

export function isActiveJob(job: Pick<Job, "status"> | null | undefined): boolean {
  return job?.status === "queued" || job?.status === "running";
}

export function JobStatusBadge({ job }: { job: Pick<Job, "status" | "attempts" | "error"> }) {
  // A failed attempt goes back to `queued` with its error kept until the retry runs.
  const retrying = job.status === "queued" && job.attempts > 0 && !!job.error;
  return (
    <StatusChip tone={JOB_TONE[job.status] ?? "neutral"} testId="job-status" status={job.status}>
      {retrying ? "queued (retrying)" : jobStatusLabel(job.status)}
    </StatusChip>
  );
}

export function JobProgress({ job, className }: { job: Job; className?: string }) {
  const value = Math.max(0, Math.min(100, job.progress ?? 0));
  return (
    <div className={cn("flex min-w-36 flex-col gap-1", className)}>
      <div className="flex items-center gap-2">
        <Progress value={value} className="h-1.5" aria-label="Job progress" />
        <span className="text-muted-foreground w-9 text-right text-xs tabular-nums">{value}%</span>
      </div>
      {job.progress_note && (
        <span className="text-muted-foreground truncate text-xs" title={job.progress_note}>
          {job.progress_note}
        </span>
      )}
    </div>
  );
}

// ------------------------------------------------------------------ sources

/** Ingested / Processing n% / Failed (error in a tooltip) / Not indexed. */
export function SourceStatusChip({ source }: { source: Source }) {
  const job = source.latest_job;
  if (job && isActiveJob(job)) {
    return (
      <StatusChip tone="warning" testId="job-status" status={job.status}>
        Processing {Math.round(job.progress ?? 0)}%
      </StatusChip>
    );
  }
  if (job?.status === "failed") {
    return (
      <Tooltip>
        <TooltipTrigger asChild>
          <span tabIndex={0} className="inline-flex">
            <StatusChip tone="danger" testId="job-status" status="failed">
              Failed
            </StatusChip>
          </span>
        </TooltipTrigger>
        <TooltipContent className="max-w-sm">
          {job.error || "The last ingestion failed."}
          {source.active_version > 0 ? " The previous version is still live." : ""}
        </TooltipContent>
      </Tooltip>
    );
  }
  if (job?.status === "succeeded" || source.active_version > 0) {
    return (
      <StatusChip tone="success" testId="job-status" status={job?.status ?? "succeeded"}>
        Ingested
      </StatusChip>
    );
  }
  return (
    <StatusChip tone="neutral" testId="job-status" status="none">
      Not indexed
    </StatusChip>
  );
}

const SOURCE_LABEL: Record<string, string> = {
  pdf: "PDF",
  docx: "DOCX",
  md: "Markdown",
  url: "Website",
};

export function sourceTypeLabel(type: SourceType): string {
  return SOURCE_LABEL[type] ?? type;
}

export function SourceTypeIcon({ type }: { type: SourceType }) {
  return (
    <IconChip
      icon={type === "url" ? Globe : FileText}
      color={
        type === "url" ? "indigo" : type === "pdf" ? "red" : type === "docx" ? "violet" : "slate"
      }
      className="size-8"
    />
  );
}

// ------------------------------------------------------------------ leads

const WEBHOOK: Record<string, { tone: Tone; label: string }> = {
  delivered: { tone: "success", label: "Delivered" },
  pending: { tone: "warning", label: "Pending" },
  failed: { tone: "danger", label: "Failed" },
  not_configured: { tone: "neutral", label: "Not configured" },
};

export function WebhookBadge({ status, attempts }: { status: WebhookStatus; attempts: number }) {
  const w = WEBHOOK[status] ?? { tone: "neutral" as Tone, label: status };
  return (
    <div className="flex items-center gap-2">
      <StatusChip tone={w.tone} testId="webhook-status" status={status}>
        {w.label}
      </StatusChip>
      {attempts > 0 && (
        <span className="text-muted-foreground text-xs tabular-nums">
          {attempts} {attempts === 1 ? "attempt" : "attempts"}
        </span>
      )}
    </div>
  );
}
