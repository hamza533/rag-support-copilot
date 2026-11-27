/**
 * Small typed fetch helpers for the admin API.
 *
 * Every browser call goes to the same origin (`/api/...`), which the Next.js route handler in
 * src/app/api/[...path]/route.ts proxies to the FastAPI service. The session cookie is
 * therefore first-party. Non-GET requests carry the session's CSRF token.
 */
import type {
  ConversationDetail,
  ConversationSummary,
  EvalResponse,
  Job,
  JobRow,
  JobStatus,
  Lead,
  LoginResponse,
  Me,
  Settings,
  Source,
  SourceMutation,
  Stats,
  UnansweredQuestion,
  User,
  UserCreate,
  UserPatch,
  WebhookTestResult,
} from "./types";

export class ApiError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.name = "ApiError";
    this.status = status;
  }
}

type Method = "GET" | "POST" | "PATCH" | "DELETE";

interface RequestOptions {
  method?: Method;
  json?: unknown;
  form?: FormData;
  csrf?: string | null;
  signal?: AbortSignal;
}

const STATUS_FALLBACK: Record<number, string> = {
  401: "Your session has ended. Please sign in again.",
  403: "You don't have permission to do this.",
  404: "Not found.",
  413: "The file is too large.",
  415: "This file type is not supported.",
  429: "Too many requests. Please wait and try again.",
  502: "The API is unreachable or still waking up. Try again in a moment.",
  503: "The API is unavailable or still waking up. Try again in a moment.",
  504: "The API took too long to respond. Try again in a moment.",
};

/** Turns a FastAPI error body ({detail: string | [{msg, loc}]}) into one readable sentence. */
async function readDetail(res: Response): Promise<string> {
  try {
    const body: unknown = await res.json();
    if (body && typeof body === "object" && "detail" in body) {
      const detail = (body as { detail: unknown }).detail;
      if (typeof detail === "string" && detail) return detail;
      if (Array.isArray(detail)) {
        const msgs = detail
          .map((d) => {
            if (!d || typeof d !== "object") return "";
            const item = d as { msg?: unknown; loc?: unknown };
            const field = Array.isArray(item.loc)
              ? item.loc.filter((x) => x !== "body").join(".")
              : "";
            const msg = typeof item.msg === "string" ? item.msg : "";
            return field && msg ? `${field}: ${msg}` : msg;
          })
          .filter(Boolean);
        if (msgs.length) return msgs.join("; ");
      }
    }
  } catch {
    /* not JSON */
  }
  return STATUS_FALLBACK[res.status] ?? `Request failed (HTTP ${res.status}).`;
}

export async function request<T>(path: string, opts: RequestOptions = {}): Promise<T> {
  const method = opts.method ?? "GET";
  const headers: Record<string, string> = { Accept: "application/json" };
  let body: BodyInit | undefined;
  if (opts.json !== undefined) {
    headers["Content-Type"] = "application/json";
    body = JSON.stringify(opts.json);
  } else if (opts.form) {
    body = opts.form; // the browser sets the multipart boundary
  }
  if (method !== "GET" && opts.csrf) headers["X-CSRF-Token"] = opts.csrf;

  let res: Response;
  try {
    res = await fetch(`/api${path}`, {
      method,
      headers,
      body,
      credentials: "same-origin",
      cache: "no-store",
      signal: opts.signal,
    });
  } catch (err) {
    if (err instanceof DOMException && err.name === "AbortError") throw err;
    throw new ApiError(0, "Network error: can't reach the admin server.");
  }
  if (!res.ok) throw new ApiError(res.status, await readDetail(res));
  if (res.status === 204) return undefined as T;
  return (await res.json()) as T;
}

/** A user-facing message for any thrown value. */
export function errorMessage(err: unknown): string {
  if (err instanceof ApiError) return err.message;
  if (err instanceof Error && err.message) return err.message;
  return "Something went wrong.";
}

function qs(params: Record<string, string | number | boolean | null | undefined>): string {
  const sp = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined && v !== null && v !== "") sp.set(k, String(v));
  }
  const s = sp.toString();
  return s ? `?${s}` : "";
}

const enc = encodeURIComponent;

// ------------------------------------------------------------------ auth (no CSRF needed)

export const authApi = {
  me: (signal?: AbortSignal) => request<Me>("/auth/me", { signal }),
  login: (email: string, password: string) =>
    request<LoginResponse>("/auth/login", { method: "POST", json: { email, password } }),
  logout: (csrf: string) => request<{ ok: boolean }>("/auth/logout", { method: "POST", csrf }),
  /** Public demo only: is the password-free "Explore the demo" sign-in on? */
  demoAvailable: () => request<{ available: boolean }>("/auth/demo"),
  demoLogin: () => request<LoginResponse>("/auth/demo-login", { method: "POST" }),
};

// ------------------------------------------------------------------ admin endpoints

export type FeedbackFilter = "up" | "down" | "any";

export function createAdminApi(csrf: string | null) {
  const get = <T>(path: string, signal?: AbortSignal) => request<T>(path, { signal });
  const send = <T>(method: Method, path: string, json?: unknown) =>
    request<T>(path, { method, json, csrf });

  return {
    stats: (days: number, signal?: AbortSignal) =>
      get<Stats>(`/admin/stats${qs({ days })}`, signal),

    sources: (signal?: AbortSignal) => get<Source[]>("/admin/sources", signal),
    addUrlSource: (url: string, maxPages?: number) =>
      send<SourceMutation>("POST", "/admin/sources/url", {
        url,
        ...(maxPages ? { max_pages: maxPages } : {}),
      }),
    uploadSource: (file: File, canonicalUrl?: string) => {
      const form = new FormData();
      form.append("file", file);
      if (canonicalUrl) form.append("canonical_url", canonicalUrl);
      return request<SourceMutation>("/admin/sources/upload", { method: "POST", form, csrf });
    },
    recrawlSource: (id: string) => send<{ job: Job }>("POST", `/admin/sources/${enc(id)}/recrawl`),
    deleteSource: (id: string) => send<{ ok: boolean }>("DELETE", `/admin/sources/${enc(id)}`),

    jobs: (params: { limit?: number; status?: JobStatus | "" }, signal?: AbortSignal) =>
      get<JobRow[]>(`/admin/jobs${qs(params)}`, signal),
    retryJob: (id: string) => send<Job>("POST", `/admin/jobs/${enc(id)}/retry`),

    conversations: (
      params: { feedback?: FeedbackFilter | ""; idk?: boolean | null; limit?: number },
      signal?: AbortSignal,
    ) => get<ConversationSummary[]>(`/admin/conversations${qs(params)}`, signal),
    conversation: (id: string, signal?: AbortSignal) =>
      get<ConversationDetail>(`/admin/conversations/${enc(id)}`, signal),

    leads: (signal?: AbortSignal) => get<Lead[]>("/admin/leads", signal),
    retryLeadWebhook: (id: string) =>
      send<unknown>("POST", `/admin/leads/${enc(id)}/retry-webhook`),

    unanswered: (params: { days: number; limit?: number }, signal?: AbortSignal) =>
      get<UnansweredQuestion[]>(`/admin/unanswered${qs(params)}`, signal),
    evalResults: (signal?: AbortSignal) => get<EvalResponse>("/admin/eval", signal),

    settings: (signal?: AbortSignal) => get<Settings>("/admin/settings", signal),
    testWebhook: () => send<WebhookTestResult>("POST", "/admin/settings/test-webhook"),

    users: (signal?: AbortSignal) => get<User[]>("/admin/users", signal),
    createUser: (body: UserCreate) => send<User>("POST", "/admin/users", body),
    updateUser: (id: string, patch: UserPatch) =>
      send<User>("PATCH", `/admin/users/${enc(id)}`, patch),
  };
}

export type AdminApi = ReturnType<typeof createAdminApi>;
