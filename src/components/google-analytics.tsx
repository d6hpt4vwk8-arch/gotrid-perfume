"use client";

import { useEffect } from "react";
import { usePathname } from "next/navigation";
import { useConsent } from "@/lib/consent-context";

// GA4 measurement id ("G-XXXXXXXXXX") from the Analytics property of the info@ Google account. Unset = nothing loads.
// Public ID of the GA4 stream for gotridperfume.cz (not a secret); the env var can override it.
const MEASUREMENT_ID = process.env.NEXT_PUBLIC_GA_MEASUREMENT_ID || "G-1SVJDRVT06";

let gaLoaded = false;

function loadGa(id: string, marketing: boolean, pageView = true) {
  if (gaLoaded || typeof window === "undefined") return;
  gaLoaded = true;
  // dataLayer/gtag and the "all denied" Consent Mode default are already queued by (shop)/layout.tsx. The
  // ConsentProvider pushes 'update' only when the visitor clicks in the banner, so on every later full page load the
  // stored choice has to be repeated here, before 'config', or GA4 stays in the denied default.
  const ads = marketing ? "granted" : "denied";
  window.gtag?.("consent", "update", {
    analytics_storage: "granted",
    ad_storage: ads,
    ad_user_data: ads,
    ad_personalization: ads,
  });
  const script = document.createElement("script");
  script.async = true;
  script.src = `https://www.googletagmanager.com/gtag/js?id=${encodeURIComponent(id)}`;
  document.head.appendChild(script);
  window.gtag?.("js", new Date());
  window.gtag?.("config", id, { anonymize_ip: true, ...(!pageView && { send_page_view: false }) });
}

/**
 * Google Analytics 4 — loads only after analytics consent (same gate as Clarity and Meta Pixel). No page view is
 * recorded for the order confirmation pages; there only the purchase event below is sent. Page views of later client-side navigations are sent by
 * GA4's own enhanced measurement (history changes).
 */
export function GoogleAnalytics() {
  const { consent } = useConsent();
  const pathname = usePathname();
  const isOrderPage = pathname?.startsWith("/objednavka") || pathname?.startsWith("/sk/objednavka");

  useEffect(() => {
    if (consent?.analytics && MEASUREMENT_ID && !isOrderPage) {
      loadGa(MEASUREMENT_ID, consent.marketing);
    }
  }, [consent?.analytics, consent?.marketing, isOrderPage]);

  return null;
}

/** GA4 'purchase' on the order confirmation page: order number, amounts and products only, once per fresh order. */
export function GaPurchase({
  orderId,
  value,
  shipping,
  currency,
  items,
  createdAt,
}: {
  orderId: string;
  value: number;
  shipping: number;
  currency: "CZK" | "EUR";
  /** item_id is the product code, the same id as in the Google Merchant feeds. */
  items: { item_id: string; item_name: string; price: number; quantity: number }[];
  createdAt: string;
}) {
  const { consent } = useConsent();

  useEffect(() => {
    if (!consent?.analytics || !MEASUREMENT_ID) return;
    if (Date.now() - new Date(createdAt).getTime() > 3 * 60 * 60 * 1000) return;
    const key = `ga-purchase-${orderId}`;
    try {
      if (localStorage.getItem(key)) return;
      localStorage.setItem(key, "1");
    } catch {}
    loadGa(MEASUREMENT_ID, consent.marketing, false);
    window.gtag?.("event", "purchase", {
      send_to: MEASUREMENT_ID,
      transaction_id: orderId,
      value,
      shipping,
      currency,
      items,
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [consent?.analytics, orderId]);

  return null;
}
