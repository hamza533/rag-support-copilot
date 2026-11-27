/** Liveness of the admin UI process (used by the Docker HEALTHCHECK). Does not call the API. */
export const dynamic = "force-dynamic";

export function GET() {
  return Response.json({ status: "ok" }, { headers: { "Cache-Control": "no-store" } });
}
