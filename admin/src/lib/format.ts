/** Display helpers. Everything returns plain strings; React escapes them on render. */

const dateTime = new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" });
const shortDay = new Intl.DateTimeFormat(undefined, {
  month: "short",
  day: "numeric",
  timeZone: "UTC",
});
const integer = new Intl.NumberFormat(undefined, { maximumFractionDigits: 0 });
const decimal = new Intl.NumberFormat(undefined, { maximumFractionDigits: 1 });
const rtf = new Intl.RelativeTimeFormat(undefined, { numeric: "auto" });

export const DASH = "—";

export function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return DASH;
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? DASH : dateTime.format(d);
}

export function formatRelative(iso: string | null | undefined, now = Date.now()): string {
  if (!iso) return DASH;
  const t = new Date(iso).getTime();
  if (Number.isNaN(t)) return DASH;
  const sec = Math.round((t - now) / 1000);
  const abs = Math.abs(sec);
  if (abs < 45) return rtf.format(sec, "second");
  if (abs < 45 * 60) return rtf.format(Math.round(sec / 60), "minute");
  if (abs < 22 * 3600) return rtf.format(Math.round(sec / 3600), "hour");
  if (abs < 26 * 86400) return rtf.format(Math.round(sec / 86400), "day");
  return formatDateTime(iso);
}

/** "2024-05-01" (UTC day) -> "May 1". */
export function formatDay(day: string): string {
  const d = new Date(`${day}T00:00:00Z`);
  return Number.isNaN(d.getTime()) ? day : shortDay.format(d);
}

export function formatInt(n: number | null | undefined): string {
  return n === null || n === undefined ? DASH : integer.format(n);
}

export function formatDecimal(n: number | null | undefined): string {
  return n === null || n === undefined ? DASH : decimal.format(n);
}

export function formatMs(ms: number | null | undefined): string {
  if (ms === null || ms === undefined) return DASH;
  return ms < 1000 ? `${integer.format(ms)} ms` : `${(ms / 1000).toFixed(2)} s`;
}

export function formatPercent(ratio: number | null | undefined): string {
  if (ratio === null || ratio === undefined) return DASH;
  return `${(ratio * 100).toFixed(1)}%`;
}

export function formatUsd(n: number | null | undefined, digits = 4): string {
  if (n === null || n === undefined) return DASH;
  return `$${n.toFixed(digits)}`;
}

/** Returns the URL only when it is http(s); anything else (javascript:, upload://) is not a link. */
export function safeHttpUrl(value: string | null | undefined): string | null {
  if (!value) return null;
  try {
    const u = new URL(value);
    return u.protocol === "http:" || u.protocol === "https:" ? u.href : null;
  } catch {
    return null;
  }
}

export function truncate(text: string | null | undefined, max = 120): string {
  if (!text) return "";
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
}

const dateOnly = new Intl.DateTimeFormat(undefined, { dateStyle: "medium" });

export function formatDate(iso: string | null | undefined): string {
  if (!iso) return DASH;
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? DASH : dateOnly.format(d);
}
