/** HTTP helpers shared by the widget. All requests omit cookies. */

export const NETWORK_ERROR = "Couldn't reach the server. Check your connection and try again.";

export function postJSON(url: string, data: unknown): Promise<Response> {
  return fetch(url, {
    method: "POST",
    credentials: "omit",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(data),
  });
}

interface ValidationIssue {
  loc?: unknown[];
  msg?: unknown;
}

/** Turns a FastAPI error response (403 / 422 / 429 / 5xx) into one friendly sentence. */
export async function errorText(res: Response): Promise<string> {
  let detail: unknown;
  try {
    detail = ((await res.json()) as { detail?: unknown }).detail;
  } catch {
    /* not JSON */
  }
  if (res.status === 403) return "This chat isn't enabled for this website.";
  if (typeof detail === "string" && detail) return detail;
  if (Array.isArray(detail)) {
    const parts = (detail as ValidationIssue[])
      .map((d) => {
        if (!d || typeof d.msg !== "string") return "";
        const msg = d.msg.replace(/^Value error, /, "");
        const field = Array.isArray(d.loc) ? d.loc[d.loc.length - 1] : null;
        return typeof field === "string" && field !== "body"
          ? `${field[0].toUpperCase()}${field.slice(1).replace(/_/g, " ")}: ${msg}`
          : msg;
      })
      .filter(Boolean);
    if (parts.length) return parts.join(" ");
  }
  if (res.status === 429) return "Too many requests. Please wait a minute and try again.";
  if (res.status === 422) return "Please check what you entered and try again.";
  return `Something went wrong (error ${res.status}). Please try again.`;
}
