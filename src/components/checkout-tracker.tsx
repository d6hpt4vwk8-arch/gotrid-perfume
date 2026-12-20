"use client";

import { useEffect, useRef } from "react";
import { useConsent } from "@/lib/consent-context";
import { useCart } from "@/lib/cart-context";
import { trackInitiateCheckout } from "@/lib/analytics/client-events";

/** Fires Meta InitiateCheckout once per checkout visit, after marketing consent and once the stored cart is loaded. */
export function CheckoutTracker() {
  const { consent } = useConsent();
  const { items, hydrated, total, itemCount } = useCart();
  const fired = useRef(false);

  useEffect(() => {
    if (fired.current || !consent?.marketing || !hydrated || items.length === 0) return;
    fired.current = true;
    trackInitiateCheckout({ value: total, numItems: itemCount });
  }, [consent?.marketing, hydrated, items.length, total, itemCount]);

  return null;
}
