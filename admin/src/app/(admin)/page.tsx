"use client";

import {
  CheckCircle2,
  FlaskConical,
  HelpCircle,
  MessageCircleQuestion,
  Plus,
  ThumbsDown,
  ThumbsUp,
  UserRound,
} from "lucide-react";
import Link from "next/link";
import { useState } from "react";

import { ActionButton } from "@/components/action-button";
import { DailyChart, fillDays, type ChartMode } from "@/components/daily-chart";
import { DeltaPill, KpiCard, MiniStat } from "@/components/kpi-card";
import { PageHeader } from "@/components/shell/page-header";
import { useShell } from "@/components/shell/shell-context";
import { AddUrlDialog } from "@/components/source-dialogs";
import { EmptyState, ErrorAlert } from "@/components/states";
import { IconChip, StatusChip } from "@/components/status";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Progress } from "@/components/ui/progress";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useAuth } from "@/lib/auth";
import { summarizeEval } from "@/lib/eval";
import {
  DASH,
  formatDate,
  formatDateTime,
  formatDecimal,
  formatInt,
  formatMs,
  formatPercent,
  formatRelative,
  formatUsd,
  truncate,
} from "@/lib/format";
import type { Stats } from "@/lib/types";
import { useResource } from "@/lib/use-resource";

const RANGES = [7, 30, 90] as const;

/** % change of the current period vs the one before it; null when there is no baseline. */
function change(current: number, previous: number): number | null {
  if (previous <= 0) return null;
  return ((current - previous) / previous) * 100;
}

function previousPeriod(cur: Stats, both: Stats | undefined) {
  if (!both) return null;
  const answers = both.answers - cur.answers;
  const idk = Math.round(both.idk_rate * both.answers) - Math.round(cur.idk_rate * cur.answers);
  return {
    answers,
    idk,
    leads: both.leads - cur.leads,
    idkRate: answers > 0 ? idk / answers : null,
  };
}

function EvalCard() {
  const { api } = useAuth();
  const { settings } = useShell();
  const { data, error, loading } = useResource("eval", (signal) => api.evalResults(signal));
  const preferred =
    settings?.reranker === "on" || settings?.reranker === true
      ? "hybrid_rerank"
      : settings?.retrieval_mode;
  const summary = summarizeEval(data, preferred);

  return (
    <Card className="shadow-card rounded-xl">
      <CardHeader className="flex flex-row items-start justify-between gap-3">
        <div className="flex flex-col gap-1">
          <CardTitle className="font-heading text-base">RAG Evaluation Results</CardTitle>
          <CardDescription>
            {summary ? (
              <>
                {summary.setupLabel ? `${summary.setupLabel} · ` : ""}Last run{" "}
                {formatDate(summary.runAt)}
              </>
            ) : (
              "Measured on the committed test set"
            )}
          </CardDescription>
        </div>
        {summary ? (
          <StatusChip tone={summary.passing ? "success" : "warning"}>
            {summary.passing ? "Passing" : "Needs attention"}
          </StatusChip>
        ) : (
          <IconChip icon={FlaskConical} color="violet" />
        )}
      </CardHeader>
      <CardContent>
        {error ? (
          <p className="text-muted-foreground text-sm">
            Couldn&apos;t load evaluation results: {error}
          </p>
        ) : !data && loading ? (
          <div className="flex flex-col gap-4">
            {Array.from({ length: 4 }, (_, i) => (
              <Skeleton key={i} className="h-8" />
            ))}
          </div>
        ) : !summary ? (
          <EmptyState title="No evaluation yet">
            Run <code className="bg-muted rounded px-1">make eval</code> to measure faithfulness,
            relevancy and context quality on the test set.
          </EmptyState>
        ) : (
          <ul className="flex flex-col gap-4" data-testid="eval-scores">
            {summary.scores.map((s) => (
              <li key={s.key} className="flex flex-col gap-1.5">
                <div className="flex items-center justify-between text-sm">
                  <span className="font-heading font-medium">{s.label}</span>
                  <span className="tabular-nums">
                    <span className="font-semibold">
                      {s.value === null ? DASH : s.value.toFixed(2)}
                    </span>
                    <span className="text-muted-foreground"> / 1.0</span>
                  </span>
                </div>
                <Progress
                  value={(s.value ?? 0) * 100}
                  className="h-1.5"
                  aria-label={`${s.label} score`}
                />
              </li>
            ))}
            {(summary.citationValidity !== null || summary.idkAccuracy !== null) && (
              <li className="text-muted-foreground flex flex-wrap gap-x-4 gap-y-1 border-t pt-3 text-xs">
                {summary.citationValidity !== null && (
                  <span>Citation validity {formatPercent(summary.citationValidity)}</span>
                )}
                {summary.idkAccuracy !== null && (
                  <span>
                    &ldquo;I don&apos;t know&rdquo; accuracy {formatPercent(summary.idkAccuracy)}
                  </span>
                )}
              </li>
            )}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}

function UnansweredCard({ days, onAddSource }: { days: number; onAddSource: () => void }) {
  const { api } = useAuth();
  const { data, error, loading } = useResource(
    `unanswered:${days}`,
    (signal) => api.unanswered({ days, limit: 10 }, signal),
    {
      intervalMs: 60_000,
    },
  );

  return (
    <Card className="shadow-card gap-0 overflow-hidden rounded-xl py-0">
      <CardHeader className="flex flex-row items-center justify-between gap-3 border-b py-5">
        <div className="flex flex-col gap-1">
          <CardTitle className="font-heading text-base">Top unanswered questions</CardTitle>
          <CardDescription>
            Questions the bot declined in the last {days} days. Add a source that covers them.
          </CardDescription>
        </div>
        <StatusChip tone="danger">Documentation gaps</StatusChip>
      </CardHeader>
      {error ? (
        <p className="text-muted-foreground p-6 text-sm">
          Couldn&apos;t load unanswered questions: {error}
        </p>
      ) : !data && loading ? (
        <div className="flex flex-col gap-3 p-6">
          {Array.from({ length: 3 }, (_, i) => (
            <Skeleton key={i} className="h-8" />
          ))}
        </div>
      ) : data && data.length === 0 ? (
        <EmptyState title="No documentation gaps">
          Every question in this period got a sourced answer.
        </EmptyState>
      ) : data ? (
        <Table data-testid="unanswered-table">
          <TableHeader>
            <TableRow>
              <TableHead className="pl-6">Customer question</TableHead>
              <TableHead className="text-right">Frequency</TableHead>
              <TableHead>Closest match</TableHead>
              <TableHead>Last seen</TableHead>
              <TableHead className="pr-6 text-right">
                <span className="sr-only">Action</span>
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {data.map((q) => (
              <TableRow key={`${q.question}-${q.conversation_id}`}>
                <TableCell className="max-w-md pl-6">
                  {q.conversation_id ? (
                    <Link
                      href={`/conversations/${encodeURIComponent(q.conversation_id)}`}
                      className="line-clamp-2 font-medium hover:underline"
                      title={q.question}
                    >
                      {truncate(q.question, 160)}
                    </Link>
                  ) : (
                    <span className="line-clamp-2 font-medium">{truncate(q.question, 160)}</span>
                  )}
                </TableCell>
                <TableCell className="text-right tabular-nums">{formatInt(q.count)}×</TableCell>
                <TableCell>
                  {q.best_score === null ? (
                    <span className="text-muted-foreground">{DASH}</span>
                  ) : (
                    <StatusChip tone="danger" dot={false} className="tabular-nums">
                      {q.best_score.toFixed(2)}
                    </StatusChip>
                  )}
                </TableCell>
                <TableCell className="whitespace-nowrap" title={formatDateTime(q.last_seen)}>
                  {formatRelative(q.last_seen)}
                </TableCell>
                <TableCell className="pr-6 text-right">
                  <ActionButton size="sm" onClick={onAddSource}>
                    <Plus className="size-4" aria-hidden />
                    Add a source
                  </ActionButton>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      ) : null}
    </Card>
  );
}

export default function OverviewPage() {
  const { api } = useAuth();
  const [days, setDays] = useState<number>(7);
  const [mode, setMode] = useState<ChartMode>("all");
  const [addOpen, setAddOpen] = useState(false);
  const {
    data: s,
    error,
    loading,
    reload,
  } = useResource(`stats:${days}`, (signal) => api.stats(days, signal), {
    intervalMs: 30_000,
  });
  // Twice the window: the difference is the previous period, for the delta pills.
  const { data: both } = useResource(
    `stats2:${days}`,
    (signal) => api.stats(Math.min(days * 2, 90), signal),
    {
      intervalMs: 60_000,
    },
  );
  const prev = s && both && both.days === days * 2 ? previousPeriod(s, both) : null;
  const points = s ? fillDays(s.daily, s.days) : [];
  const idkCount = s ? Math.round(s.idk_rate * s.answers) : 0;
  const grounded = s ? s.answers - idkCount : 0;
  const rangeLabel = `vs previous ${days} days`;

  return (
    <>
      <PageHeader
        eyebrow="Overview"
        live
        title="System Overview & Analytics"
        description="How your assistant is helping customers, and what your help content is missing."
        actions={
          <>
            <Select value={String(days)} onValueChange={(v) => setDays(Number(v))}>
              <SelectTrigger className="bg-card w-36" aria-label="Period">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {RANGES.map((d) => (
                  <SelectItem key={d} value={String(d)}>
                    Last {d} days
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <ActionButton onClick={() => setAddOpen(true)} data-testid="overview-add-source">
              <Plus className="size-4" aria-hidden />
              Add source
            </ActionButton>
          </>
        }
      />
      <AddUrlDialog open={addOpen} onOpenChange={setAddOpen} />
      {error && <ErrorAlert message={error} onRetry={() => void reload()} />}

      {!s && loading ? (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {Array.from({ length: 4 }, (_, i) => (
            <Skeleton key={i} className="h-40 rounded-xl" />
          ))}
        </div>
      ) : s ? (
        <div className="flex flex-col gap-6" data-testid="overview">
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <KpiCard
              label="Questions this period"
              value={formatInt(s.answers)}
              icon={MessageCircleQuestion}
              chip="indigo"
              delta={
                prev && change(s.answers, prev.answers) !== null ? (
                  <DeltaPill value={change(s.answers, prev.answers)!} />
                ) : undefined
              }
              hint={
                prev && change(s.answers, prev.answers) !== null
                  ? rangeLabel
                  : `${formatInt(s.conversations)} conversations`
              }
              spark={points.map((p) => p.answers)}
              sparkColor="var(--chart-3)"
            />
            <KpiCard
              label="Answered with sources"
              value={s.answers ? formatPercent(1 - s.idk_rate) : DASH}
              icon={CheckCircle2}
              chip="green"
              hint={`${formatInt(grounded)} answers linked to a source`}
              spark={points.map((p) => p.answers - p.idk)}
              sparkColor="var(--chart-1)"
            />
            <KpiCard
              label={`"I don't know" rate`}
              value={formatPercent(s.idk_rate)}
              icon={HelpCircle}
              chip="red"
              delta={
                prev && prev.idkRate !== null ? (
                  <DeltaPill
                    value={(s.idk_rate - prev.idkRate) * 100}
                    goodWhenUp={false}
                    suffix=" pts"
                  />
                ) : undefined
              }
              hint={
                prev && prev.idkRate !== null
                  ? rangeLabel
                  : `${formatInt(idkCount)} declined questions`
              }
              spark={points.map((p) => p.idk)}
              sparkColor="var(--chart-2)"
            />
            <KpiCard
              label="Leads captured"
              value={formatInt(s.leads)}
              icon={UserRound}
              chip="violet"
              delta={
                prev && change(s.leads, prev.leads) !== null ? (
                  <DeltaPill value={change(s.leads, prev.leads)!} />
                ) : undefined
              }
              hint={
                prev && change(s.leads, prev.leads) !== null ? rangeLabel : "From the contact form"
              }
            />
          </div>

          <Card className="shadow-card rounded-xl py-5">
            <CardContent
              className="grid grid-cols-2 gap-x-6 gap-y-4 sm:grid-cols-3 lg:grid-cols-6"
              data-testid="telemetry-row"
            >
              <MiniStat
                label="TTFT p50"
                value={formatMs(s.ttft_p50_ms)}
                hint={`p95 ${formatMs(s.ttft_p95_ms)}`}
              />
              <MiniStat label="Total p95" value={formatMs(s.total_p95_ms)} hint="Full answer" />
              <MiniStat
                label="Tokens / answer"
                value={formatDecimal(s.tokens_per_answer)}
                hint="In + out"
              />
              <MiniStat
                label="Est. paid cost"
                value={formatUsd(s.estimated_paid_cost_usd)}
                hint="Free tier: $0"
              />
              <MiniStat
                label="Feedback"
                value={
                  <span className="flex items-center gap-3">
                    <span className="flex items-center gap-1">
                      <ThumbsUp className="text-success size-4" aria-label="Thumbs up" />
                      {formatInt(s.thumbs_up)}
                    </span>
                    <span className="flex items-center gap-1">
                      <ThumbsDown className="text-destructive size-4" aria-label="Thumbs down" />
                      {formatInt(s.thumbs_down)}
                    </span>
                  </span>
                }
                hint="Visitor ratings"
              />
              <MiniStat
                label="Jobs"
                value={
                  <Link href="/jobs" className="hover:underline">
                    {formatInt(s.active_jobs)} active ·{" "}
                    <span className={s.failed_jobs ? "text-destructive" : undefined}>
                      {formatInt(s.failed_jobs)} failed
                    </span>
                  </Link>
                }
                hint={`${formatInt(s.sources)} sources · ${formatInt(s.chunks)} chunks`}
              />
            </CardContent>
          </Card>

          <div className="grid gap-6 lg:grid-cols-3">
            <Card className="shadow-card rounded-xl lg:col-span-2">
              <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-3">
                <div className="flex flex-col gap-1">
                  <CardTitle className="font-heading text-base">
                    Questions volume &amp; answer distribution
                  </CardTitle>
                  <CardDescription>Per day, last {s.days} days (UTC)</CardDescription>
                </div>
                <Tabs value={mode} onValueChange={(v) => setMode(v as ChartMode)}>
                  <TabsList>
                    <TabsTrigger value="all">All</TabsTrigger>
                    <TabsTrigger value="grounded">Answered</TabsTrigger>
                    <TabsTrigger value="fallbacks">I don&apos;t know</TabsTrigger>
                  </TabsList>
                </Tabs>
              </CardHeader>
              <CardContent>
                <DailyChart points={points} mode={mode} />
              </CardContent>
            </Card>
            <EvalCard />
          </div>

          <UnansweredCard days={days} onAddSource={() => setAddOpen(true)} />
        </div>
      ) : null}
    </>
  );
}
