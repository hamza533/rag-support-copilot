import Script from "next/script";

import { API_URL } from "@/lib/config";

export { API_URL };

/**
 * Embeds the real widget exactly as a customer site would: one script tag. The page is a
 * plain document load (links to it are <a>, not client-side navigation) because widget.js
 * guards against loading twice per page.
 */
export function WidgetEmbed() {
  return (
    <Script
      src={`${API_URL}/widget.js`}
      data-bot-id="default"
      data-open="true"
      strategy="afterInteractive"
    />
  );
}
