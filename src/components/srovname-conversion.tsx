"use client";

import { useEffect } from "react";
import { useConsent } from "@/lib/consent-context";
import { loadSrovnamePixel } from "@/components/srovname-pixel";

/**
 * Purchase event for Srovnáme.cz. `value` is the order total ex VAT after discount (their rule: all amounts without VAT),
 * `transaction_id` the order number. Rendered on the order confirmation page only, once per browser and only for a fresh
 * order (a confirmation page reopened from the e-mail must not report a second sale), same guard as GlamiConversion.
 */
export function SrovnameConversion({
  orderId,
  value,
  items,
  createdAt,
}: {
  orderId: string;
  value: number;
  items: { id: string; name: string; quantity: number; price: number }[];
  createdAt: string;
}) {
  const { consent } = useConsent();

  useEffect(() => {
    if (!consent?.marketing) return;
    if (Date.now() - new Date(createdAt).getTime() > 3 * 60 * 60 * 1000) return;
    const key = `srovname-purchase-${orderId}`;
    try {
      if (localStorage.getItem(key)) return;
      localStorage.setItem(key, "1");
    } catch {}
    loadSrovnamePixel();
    window.srovname?.("event", "purchase", {
      value,
      currency: "CZK",
      transaction_id: orderId,
      items,
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [consent?.marketing, orderId, createdAt]);

  return null;
}
