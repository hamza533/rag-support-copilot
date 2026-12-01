import type { NextConfig } from "next";

/**
 * NEXT_PUBLIC_API_URL is the API origin as seen by the browser (widget.js and the widget's
 * own API calls). It is inlined at build time, so it's a Docker build arg.
 * API_INTERNAL_URL (runtime) is where the server-side proxy in src/app/api/[...path] sends
 * admin requests; see that file for why this isn't a rewrite.
 */
const apiUrl = process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000";
let apiOrigin = "";
try {
  apiOrigin = new URL(apiUrl).origin;
} catch {
  throw new Error(`NEXT_PUBLIC_API_URL is not a valid URL: ${apiUrl}`);
}

const isDev = process.env.NODE_ENV !== "production";

function csp({ widget }: { widget: boolean }): string {
  const scriptSrc = [
    "'self'",
    "'unsafe-inline'", // Next.js inline bootstrap scripts (no nonce pipeline in this app)
    ...(isDev ? ["'unsafe-eval'"] : []), // React dev tooling / fast refresh only
    ...(widget ? [apiOrigin] : []), // widget.js is served by the API
  ];
  return [
    "default-src 'self'",
    `script-src ${scriptSrc.join(" ")}`,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data:",
    "font-src 'self'",
    `connect-src 'self' ${apiOrigin}`,
    "frame-ancestors 'none'",
    "frame-src 'none'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
  ].join("; ");
}

function securityHeaders(widget: boolean) {
  return [
    { key: "Content-Security-Policy", value: csp({ widget }) },
    { key: "X-Content-Type-Options", value: "nosniff" },
    { key: "X-Frame-Options", value: "DENY" },
    { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
    {
      key: "Permissions-Policy",
      value: "camera=(), microphone=(), geolocation=(), payment=(), usb=(), browsing-topics=()",
    },
    // Browsers ignore HSTS over plain http (local dev); it applies once served over HTTPS.
    { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains" },
    { key: "Cross-Origin-Opener-Policy", value: "same-origin" },
  ];
}

const nextConfig: NextConfig = {
  output: "standalone",
  poweredByHeader: false,
  reactStrictMode: true,
  async headers() {
    // When several entries set the same header, the last matching one wins.
    return [
      { source: "/:path*", headers: securityHeaders(false) },
      { source: "/widget-test", headers: securityHeaders(true) },
      { source: "/widget-test/:path*", headers: securityHeaders(true) },
      // The Fernway demo store (public/demo): static pages with the widget embedded.
      { source: "/demo", headers: securityHeaders(true) },
      { source: "/demo/:path*", headers: securityHeaders(true) },
    ];
  },
  async rewrites() {
    // public/ has no directory index: /demo serves the store's home page.
    return [{ source: "/demo", destination: "/demo/index.html" }];
  },
};

export default nextConfig;
