"use client";

import { useEffect } from "react";
import { usePathname } from "next/navigation";
import { useConsent } from "@/lib/consent-context";

// Public site ID of the Srovnáme.cz tracking pixel (their snippet embeds it in every page; not a secret).
export const SROVNAME_PIXEL_ID = process.env.NEXT_PUBLIC_SROVNAME_PIXEL_ID || "f2c404248eb0771b153422a852f03df9";

declare global {
  interface Window {
    srovname?: ((...args: unknown[]) => void) & { queue?: unknown[]; process?: (...args: unknown[]) => void };
  }
}

let pixelLoaded = false;

/** Official Srovnáme.cz init snippet (srovnamepixel.js loaded async, calls queued until it is ready). */
export function loadSrovnamePixel() {
  if (pixelLoaded || typeof window === "undefined") return;
  pixelLoaded = true;
  /* eslint-disable */
  (function (e: any, n: any, t: any, a: any, s?: any, o?: any, r?: any) {
    if (!e[a]) {
      s = e[a] = function () {
        s.process ? s.process.apply(s, arguments) : s.queue.push(arguments);
      } as any;
      s.queue = [];
      o = n.createElement(t);
      o.async = 1;
      o.src = "https://tracking.srovname.cz/srovnamepixel.js";
      o.dataset.srv9 = "1";
      r = n.getElementsByTagName(t)[0];
      r.parentNode.insertBefore(o, r);
    }
  })(window, document, "script", "srovname");
  /* eslint-enable */
  window.srovname?.("init", SROVNAME_PIXEL_ID);
}

/**
 * Srovnáme.cz tracking pixel (srovname.cz/muj-obchod/tracking-pixel). Loads only after marketing consent, same gate as
 * GlamiPixel/SklikPixel, and not on the order page: SrovnameConversion initialises it there and sends the Purchase event.
 */
export function SrovnamePixel() {
  const { consent } = useConsent();
  const pathname = usePathname();
  const isOrderPage = pathname?.startsWith("/objednavka");

  useEffect(() => {
    if (consent?.marketing && !isOrderPage) loadSrovnamePixel();
  }, [consent?.marketing, isOrderPage]);

  return null;
}
