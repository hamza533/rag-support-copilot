/**
 * Same-origin proxy: /api/auth/* and /api/admin/* -> ${API_INTERNAL_URL}/api/...
 *
 * Why a route handler and not a `rewrites()` entry: rewrites are resolved when `next build`
 * runs, so a standalone image would be stuck with the build-time API URL. This handler reads
 * API_INTERNAL_URL (fallback NEXT_PUBLIC_API_URL) at request time, so one image works in
 * docker compose (http://api:8000), on Vercel and on Azure.
 *
 * Request and response bodies are streamed through untouched (multipart uploads work), and
 * the API's Set-Cookie headers are passed back, so the session cookie is first-party.
 */
import type { NextRequest } from "next/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** The admin UI only needs these; the widget talks to the API directly. */
const ALLOWED_PREFIXES = ["/api/auth/", "/api/admin/"];
const TIMEOUT_MS = 120_000; // uploads, and a free-tier API waking up

// Hop-by-hop headers (RFC 9110 §7.6.1) plus ones fetch recomputes.
const DROP_REQUEST = new Set([
  "connection",
  "keep-alive",
  "proxy-authenticate",
  "proxy-authorization",
  "te",
  "trailer",
  "transfer-encoding",
  "upgrade",
  "host",
  "content-length",
  "expect",
]);
// fetch() has already decoded the body, so the encoding/length headers no longer apply.
const DROP_RESPONSE = new Set([
  "connection",
  "keep-alive",
  "transfer-encoding",
  "content-encoding",
  "content-length",
  "set-cookie",
]);

function upstreamBase(): string | null {
  const base = process.env.API_INTERNAL_URL || process.env.NEXT_PUBLIC_API_URL || "";
  return base ? base.replace(/\/+$/, "") : null;
}

function jsonError(status: number, detail: string): Response {
  return Response.json({ detail }, { status, headers: { "Cache-Control": "no-store" } });
}

async function proxy(req: NextRequest): Promise<Response> {
  const base = upstreamBase();
  if (!base) return jsonError(500, "The admin server has no API_INTERNAL_URL configured.");

  const { pathname, search } = req.nextUrl;
  if (!ALLOWED_PREFIXES.some((p) => pathname.startsWith(p))) return jsonError(404, "Not found.");

  const headers = new Headers();
  req.headers.forEach((value, key) => {
    if (!DROP_REQUEST.has(key.toLowerCase())) headers.set(key, value);
  });
  headers.set("x-forwarded-host", req.headers.get("host") ?? req.nextUrl.host);
  headers.set("x-forwarded-proto", req.nextUrl.protocol.replace(":", ""));

  const hasBody = req.method !== "GET" && req.method !== "HEAD";
  const init: RequestInit & { duplex?: "half" } = {
    method: req.method,
    headers,
    body: hasBody ? req.body : undefined,
    redirect: "manual",
    cache: "no-store",
    signal: AbortSignal.any([req.signal, AbortSignal.timeout(TIMEOUT_MS)]),
  };
  if (hasBody) init.duplex = "half"; // required by Node's fetch to stream a request body

  let upstream: Response;
  try {
    upstream = await fetch(`${base}${pathname}${search}`, init);
  } catch (err) {
    const timedOut = err instanceof DOMException && err.name === "TimeoutError";
    return jsonError(
      timedOut ? 504 : 502,
      timedOut
        ? "The API took too long to respond. Try again in a moment."
        : "The API is unreachable or still waking up. Try again in a moment.",
    );
  }

  const out = new Headers();
  upstream.headers.forEach((value, key) => {
    if (!DROP_RESPONSE.has(key.toLowerCase())) out.set(key, value);
  });
  for (const cookie of upstream.headers.getSetCookie()) out.append("set-cookie", cookie);
  out.set("Cache-Control", "no-store");

  const noBody = upstream.status === 204 || upstream.status === 304 || req.method === "HEAD";
  return new Response(noBody ? null : upstream.body, {
    status: upstream.status,
    statusText: upstream.statusText,
    headers: out,
  });
}

export const GET = proxy;
export const POST = proxy;
export const PATCH = proxy;
export const PUT = proxy;
export const DELETE = proxy;
