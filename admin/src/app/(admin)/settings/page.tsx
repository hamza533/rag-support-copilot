"use client";

import {
  Check,
  Code2,
  Copy,
  ExternalLink,
  Globe2,
  Loader2,
  Send,
  SlidersHorizontal,
  Webhook,
} from "lucide-react";
import { useState, type ReactNode } from "react";

import { ActionButton } from "@/components/action-button";
import { PageHeader } from "@/components/shell/page-header";
import { useShell } from "@/components/shell/shell-context";
import { ErrorAlert } from "@/components/states";
import { IconChip, StatusChip } from "@/components/status";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { errorMessage } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { API_URL } from "@/lib/config";
import { formatInt } from "@/lib/format";
import type { WebhookTestResult } from "@/lib/types";

function SettingsCard({
  icon,
  title,
  description,
  children,
  action,
}: {
  icon: Parameters<typeof IconChip>[0]["icon"];
  title: string;
  description?: ReactNode;
  children: ReactNode;
  action?: ReactNode;
}) {
  return (
    <Card className="shadow-card rounded-xl">
      <CardHeader className="flex flex-row items-start gap-3">
        <IconChip icon={icon} />
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <CardTitle className="font-heading text-base">{title}</CardTitle>
          {description && <CardDescription>{description}</CardDescription>}
        </div>
        {action}
      </CardHeader>
      <CardContent>{children}</CardContent>
    </Card>
  );
}

function EnvRow({ label, value, env }: { label: string; value: ReactNode; env: string }) {
  return (
    <div className="flex items-center justify-between gap-4 py-2.5">
      <dt className="font-heading text-sm font-medium">{label}</dt>
      <dd className="flex min-w-0 items-center gap-2 text-sm">
        <span className="truncate tabular-nums">{value}</span>
        <span
          className="bg-muted text-muted-foreground rounded px-1.5 py-0.5 font-mono text-[10px]"
          title={`Set with ${env}`}
        >
          env: {env}
        </span>
      </dd>
    </div>
  );
}

function EmbedSnippet() {
  const snippet = `<script src="${API_URL}/widget.js" data-bot-id="default" async></script>`;
  const [copied, setCopied] = useState(false);
  async function copy() {
    try {
      await navigator.clipboard.writeText(snippet);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      /* clipboard blocked: the snippet can be selected by hand */
    }
  }
  return (
    <div className="flex flex-col gap-3">
      <div className="relative">
        <pre className="overflow-x-auto bg-code text-code-foreground rounded-lg p-4 pr-24 text-xs">
          <code data-testid="embed-snippet">{snippet}</code>
        </pre>
        <Button
          size="sm"
          variant="secondary"
          className="absolute top-2.5 right-2.5"
          onClick={() => void copy()}
          aria-label="Copy embed code"
        >
          {copied ? (
            <Check className="size-4" aria-hidden />
          ) : (
            <Copy className="size-4" aria-hidden />
          )}
          {copied ? "Copied" : "Copy"}
        </Button>
      </div>
      <p className="text-muted-foreground text-xs">
        Paste it before <code>&lt;/body&gt;</code>. Optional attributes: <code>data-title</code>,{" "}
        <code>data-open=&quot;true&quot;</code>, <code>data-api</code>. The widget runs in a Shadow
        DOM, so your site&apos;s CSS can&apos;t break it.
      </p>
    </div>
  );
}

function WebhookTest({ configured }: { configured: boolean }) {
  const { api, isAdmin } = useAuth();
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<
    WebhookTestResult | { ok: false; status_code: null; error: string } | null
  >(null);

  async function send() {
    setBusy(true);
    setResult(null);
    try {
      setResult(await api.testWebhook());
    } catch (err) {
      setResult({ ok: false, status_code: null, error: errorMessage(err) });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2 text-sm">
          <span className="font-heading font-medium">LEAD_WEBHOOK_URL</span>
          {configured ? (
            <StatusChip tone="success">Configured</StatusChip>
          ) : (
            <StatusChip tone="neutral">Not configured</StatusChip>
          )}
        </div>
        {isAdmin && (
          <ActionButton
            variant="inverted"
            size="sm"
            onClick={() => void send()}
            disabled={busy || !configured}
            data-testid="test-webhook"
          >
            {busy ? (
              <Loader2 className="size-4 animate-spin" aria-hidden />
            ) : (
              <Send className="size-4" aria-hidden />
            )}
            Send test event
          </ActionButton>
        )}
      </div>
      {result && (
        <p
          role="status"
          className={result.ok ? "text-success text-sm" : "text-destructive text-sm"}
        >
          {result.ok
            ? `Delivered (HTTP ${result.status_code ?? "?"}).`
            : `Failed: ${result.error ?? "unknown error"}${result.status_code ? ` (HTTP ${result.status_code})` : ""}.`}
        </p>
      )}
      <p className="text-muted-foreground text-xs">
        Each new lead is POSTed as JSON with an <code>Idempotency-Key</code> header and retried with
        backoff.
        {!isAdmin && " Only admins can send a test event."}
      </p>
    </div>
  );
}

export default function SettingsPage() {
  const { settings: s, settingsError, reloadSettings } = useShell();

  return (
    <>
      <PageHeader
        eyebrow="Configuration"
        title="Widget & Settings"
        description="Settings are managed through environment variables (12-factor, stateless containers), so this page is read-only apart from the webhook test."
      />
      {settingsError && (
        <ErrorAlert message={settingsError} onRetry={() => void reloadSettings()} />
      )}
      {!s && !settingsError ? (
        <div className="grid gap-6 lg:grid-cols-2">
          {Array.from({ length: 4 }, (_, i) => (
            <Skeleton key={i} className="h-56 rounded-xl" />
          ))}
        </div>
      ) : s ? (
        <div className="grid gap-6 lg:grid-cols-2" data-testid="settings">
          <div className="lg:col-span-2">
            <SettingsCard
              icon={Code2}
              title="Embed on your site"
              description="One script tag adds the support widget to any page."
            >
              <EmbedSnippet />
            </SettingsCard>
          </div>

          <SettingsCard
            icon={Globe2}
            title="Allowed origins"
            description="Sites where the widget may run. Set ALLOWED_ORIGINS in the environment; this is a browser check, not authentication (per-IP rate limits always apply)."
          >
            {s.allowed_origins.length ? (
              <ul className="flex flex-wrap gap-2">
                {s.allowed_origins.map((o) => (
                  <li key={o} className="bg-muted rounded-full px-3 py-1 font-mono text-xs">
                    {o}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-muted-foreground text-sm">
                No origins configured: browsers on other sites are refused.
              </p>
            )}
            <dl className="mt-4 divide-y border-t">
              <EnvRow label="Admin origin" value={s.admin_origin || "—"} env="ADMIN_ORIGIN" />
              <EnvRow
                label="Rate limit"
                value={`${formatInt(s.rate_limit_per_ip)} / min per IP`}
                env="RATE_LIMIT_PER_IP"
              />
              {s.demo_mode && (
                <EnvRow
                  label="Daily demo answers"
                  value={`${formatInt(s.demo_answers_used)} / ${formatInt(s.demo_daily_answers)}`}
                  env="DEMO_DAILY_ANSWERS"
                />
              )}
            </dl>
          </SettingsCard>

          <SettingsCard
            icon={SlidersHorizontal}
            title="Answering"
            description="How questions are retrieved and answered."
          >
            <dl className="divide-y">
              <EnvRow
                label={`"I don't know" threshold`}
                value={s.idk_threshold.toFixed(2)}
                env="IDK_THRESHOLD"
              />
              <EnvRow label="Top-k" value={formatInt(s.retrieval_top_k)} env="RETRIEVAL_TOP_K" />
              <EnvRow label="Retrieval mode" value={s.retrieval_mode} env="RETRIEVAL_MODE" />
              <EnvRow label="Reranker" value={String(s.reranker)} env="RERANKER" />
              <EnvRow label="LLM" value={s.llm_model} env="LLM_MODEL" />
              <EnvRow
                label="Embeddings"
                value={`${s.embedding_model} (${s.embedding_dim} dims)`}
                env="EMBEDDING_MODEL"
              />
              <EnvRow
                label="Crawl page limit"
                value={formatInt(s.crawl_max_pages)}
                env="CRAWL_MAX_PAGES"
              />
              <EnvRow
                label="Upload limit"
                value={`${formatInt(s.max_upload_mb)} MB`}
                env="MAX_UPLOAD_MB"
              />
              <EnvRow label="Worker" value={s.worker_mode} env="WORKER_MODE" />
            </dl>
          </SettingsCard>

          <SettingsCard
            icon={Webhook}
            title="Lead webhook"
            description="Forward captured leads to your CRM or inbox automation."
          >
            <WebhookTest configured={s.lead_webhook_configured} />
          </SettingsCard>

          <SettingsCard
            icon={ExternalLink}
            title="Live preview"
            description="Try the real widget on a public test page, and on one with hostile CSS."
          >
            <div className="bg-muted/50 flex flex-col items-start gap-3 rounded-lg border border-dashed p-5">
              <p className="text-sm">The test pages embed the same script tag as above.</p>
              <div className="flex flex-wrap gap-2">
                {/* Plain links: a full page load, because widget.js mounts once per page. */}
                <Button asChild>
                  <a href="/widget-test" target="_blank" rel="noopener">
                    Open widget test page
                    <ExternalLink className="size-4" aria-hidden />
                  </a>
                </Button>
                <Button asChild variant="outline">
                  <a href="/widget-test/conflict" target="_blank" rel="noopener">
                    Conflicting CSS test
                  </a>
                </Button>
              </div>
            </div>
          </SettingsCard>
        </div>
      ) : null}
    </>
  );
}
