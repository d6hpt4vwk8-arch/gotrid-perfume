"use client";

import { useEffect } from "react";
import { usePathname } from "next/navigation";
import { useConsent } from "@/lib/consent-context";

// GA4 measurement id ("G-XXXXXXXXXX") from the Analytics property of the info@ Google account. Unset = nothing loads.
// Public ID of the GA4 stream for gotridperfume.cz (not a secret); the env var can override it.
const MEASUREMENT_ID = process.env.NEXT_PUBLIC_GA_MEASUREMENT_ID || "G-1SVJDRVT06";

let gaLoaded = false;

function loadGa(id: string) {
  if (gaLoaded || typeof window === "undefined") return;
  gaLoaded = true;
  // dataLayer/gtag and the Consent Mode defaults are already queued by (shop)/layout.tsx; the consent 'update' is
  // pushed by the ConsentProvider, so by the time this runs analytics_storage is granted.
  const script = document.createElement("script");
  script.async = true;
  script.src = `https://www.googletagmanager.com/gtag/js?id=${encodeURIComponent(id)}`;
  document.head.appendChild(script);
  window.gtag?.("js", new Date());
  window.gtag?.("config", id, { anonymize_ip: true });
}

/**
 * Google Analytics 4 — loads only after analytics consent (same gate as Clarity and Meta Pixel) and skips the order
 * confirmation pages (order number and e-mail live there). Page views of later client-side navigations are sent by
 * GA4's own enhanced measurement (history changes).
 */
export function GoogleAnalytics() {
  const { consent } = useConsent();
  const pathname = usePathname();
  const isOrderPage = pathname?.startsWith("/objednavka") || pathname?.startsWith("/sk/objednavka");

  useEffect(() => {
    if (consent?.analytics && MEASUREMENT_ID && !isOrderPage) {
      loadGa(MEASUREMENT_ID);
    }
  }, [consent?.analytics, isOrderPage]);

  return null;
}
