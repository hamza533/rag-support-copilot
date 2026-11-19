/** App name in the UI (the design's "SupportPilot"); the product being supported comes from the API. */
export const APP_NAME = "Support Copilot";
export const APP_VERSION = "v0.1";

/** Browser-facing API origin (widget.js, /ready, /docs). Inlined at build time. */
export const API_URL = (process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000").replace(
  /\/+$/,
  "",
);
