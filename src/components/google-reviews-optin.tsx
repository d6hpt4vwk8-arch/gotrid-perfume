"use client";

import { useEffect } from "react";
import { useConsent } from "@/lib/consent-context";

const MERCHANT_ID = 5907167670;

declare global {
  interface Window {
    renderGoogleReviewsOptIn?: () => void;
    ___gcfg?: { lang: string };
    gapi?: { load: (name: string, cb: () => void) => void; surveyoptin?: { render: (data: Record<string, unknown>) => void } };
  }
}

/**
 * Google Customer Reviews: asks the buyer on the order confirmation page whether Google may e-mail one survey after
 * delivery (Google sends it only to those who agree). The e-mail address is handed to Google's script, so it loads only
 * with marketing consent, once per browser and only for a fresh order.
 */
export function GoogleReviewsOptIn({
  orderId,
  email,
  country,
  deliveryDate,
  gtins,
  createdAt,
}: {
  orderId: string;
  email: string;
  country: string;
  /** YYYY-MM-DD */
  deliveryDate: string;
  gtins: string[];
  createdAt: string;
}) {
  const { consent } = useConsent();

  useEffect(() => {
    if (!consent?.marketing) return;
    if (Date.now() - new Date(createdAt).getTime() > 3 * 60 * 60 * 1000) return;
    const key = `google-reviews-${orderId}`;
    try {
      if (localStorage.getItem(key)) return;
      localStorage.setItem(key, "1");
    } catch {}
    window.renderGoogleReviewsOptIn = () => {
      window.gapi?.load("surveyoptin", () => {
        window.gapi?.surveyoptin?.render({
          merchant_id: MERCHANT_ID,
          order_id: orderId,
          email,
          delivery_country: country,
          estimated_delivery_date: deliveryDate,
          ...(gtins.length > 0 && { products: gtins.map((gtin) => ({ gtin })) }),
        });
      });
    };
    // Czech on both storefronts: Slovak is not among the module's languages, and without this Google follows the
    // browser language (an English browser got an English dialog).
    window.___gcfg = { lang: "cs" };
    const script = document.createElement("script");
    script.src = "https://apis.google.com/js/platform.js?onload=renderGoogleReviewsOptIn";
    script.async = true;
    document.head.appendChild(script);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [consent?.marketing, orderId]);

  return null;
}
