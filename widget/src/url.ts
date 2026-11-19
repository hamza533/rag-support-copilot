/**
 * URL safety. The only links the widget ever renders come from citation data the server
 * stored at ingestion time, and even those must be absolute http(s) URLs. Anything else
 * (javascript:, data:, vbscript:, relative paths, garbage) is shown as plain text.
 */
export function safeHttpUrl(value: unknown): string | null {
  if (typeof value !== "string" || !value) return null;
  try {
    // No base URL: relative values throw instead of resolving against the host page.
    const u = new URL(value);
    return u.protocol === "http:" || u.protocol === "https:" ? u.href : null;
  } catch {
    return null;
  }
}

/**
 * The single place where the widget creates links. Returns null when the URL isn't a safe
 * absolute http(s) URL, so callers fall back to plain text.
 */
export function makeLink(url: unknown, text: string): HTMLAnchorElement | null {
  const href = safeHttpUrl(url);
  if (!href) return null;
  const a = document.createElement("a");
  a.href = href;
  a.target = "_blank";
  a.rel = "noopener noreferrer nofollow";
  a.textContent = text;
  return a;
}
