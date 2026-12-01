import { NextResponse, type NextRequest } from "next/server";

/** Name of the API's httpOnly session cookie (app/auth.py COOKIE). */
const SESSION_COOKIE = "rsc_session";

/**
 * Fast path: no session cookie -> straight to /login. A cookie that exists but has expired is
 * caught client-side, where /api/auth/me returns 401 and the AuthProvider redirects.
 */
export function middleware(req: NextRequest) {
  if (req.cookies.has(SESSION_COOKIE)) return NextResponse.next();
  const url = req.nextUrl.clone();
  const next = `${req.nextUrl.pathname}${req.nextUrl.search}`;
  url.pathname = "/login";
  url.search = next && next !== "/" ? `?next=${encodeURIComponent(next)}` : "";
  return NextResponse.redirect(url);
}

export const config = {
  // Public: sign-in, the widget test pages, the demo store (/demo), the API proxy (it must
  // stream uploads untouched), health check and Next's own assets.
  matcher: [
    "/((?!login|widget-test|demo|api/|healthz|_next/|__next|favicon\\.ico|robots\\.txt).*)",
  ],
};
