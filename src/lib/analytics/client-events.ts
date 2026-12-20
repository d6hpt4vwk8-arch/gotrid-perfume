import { exVat, semTrack } from "@/lib/sem";

declare global {
  interface Window {
    fbq?: (...args: unknown[]) => void;
    glami?: (...args: unknown[]) => void;
  }
}

function randomEventId(): string {
  return typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID()
    : `${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

async function relayToCapi(
  eventName: "ViewContent" | "AddToCart" | "InitiateCheckout",
  eventId: string,
  customData: Record<string, unknown>,
) {
  try {
    await fetch("/api/analytics/capi", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        eventName,
        eventId,
        eventSourceUrl: window.location.href,
        customData,
      }),
    });
  } catch {
    // best-effort — never block the UI on analytics delivery
  }
}

/** Fires a Pixel + server CAPI event pair sharing one event_id for Meta's deduplication. */
function trackEvent(eventName: "ViewContent" | "AddToCart" | "InitiateCheckout", customData: Record<string, unknown>) {
  const eventId = randomEventId();
  window.fbq?.("track", eventName, customData, { eventID: eventId });
  void relayToCapi(eventName, eventId, customData);
}

// GLAMI Pixel (glami.cz/info/pixel-implementace/) wants its own shape —
// item_ids as an array matching the feed's <ITEM_ID>, no content_name — so
// this can't just reuse customData from trackEvent above. Callers already
// gate on consent.marketing before calling trackViewContent/trackAddToCart
// (see product-view-tracker.tsx / add-to-cart-button.tsx), and GlamiPixel
// itself no-ops until that consent is granted, so no separate check needed
// here — window.glami is simply undefined until then.
function trackGlami(eventName: "ViewContent" | "AddToCart", data: Record<string, unknown>) {
  // glami.sk wants EUR: GlamiPixel records the shop's currency and CZK→EUR rate when it creates the pixel.
  const meta = typeof window !== "undefined" ? window.glamiMeta : undefined;
  const money =
    meta?.currency === "EUR" && typeof data.value === "number"
      ? { currency: "EUR", value: Math.round((data.value / meta.czkPerEur) * 100) / 100 }
      : {};
  window.glami?.("track", eventName, { consent: 1, ...data, ...money });
}

// Both Meta's catalog (google-shopping-rss.ts's <g:id>) and GLAMI's feed
// (glami.xml's <ITEM_ID>) key products by `code`, not the database `id` —
// content_ids/item_ids here must match that or the catalog can never
// resolve the event to a product (confirmed live: GLAMI's dashboard showed
// these as "nespárované produkty", unmatched to any feed item).
// Seznam Event Measurement (src/lib/sem.ts): value ex VAT, item unit_price incl. VAT, CZK only. Like GLAMI it is a
// no-op until SemPixel has loaded the script, which only happens after marketing consent.
function trackSem(
  eventName: "ViewContent" | "AddToCart",
  product: { code: string; name: string; price: number },
  qty: number,
) {
  semTrack(eventName, {
    content_type: "product",
    currency: "CZK",
    value: exVat(product.price * qty),
    contents: [{ id: product.code, content_name: product.name, quantity: qty, unit_price: product.price }],
  });
}

export function trackViewContent(product: { code: string; name: string; price: number }) {
  trackEvent("ViewContent", {
    content_ids: [product.code],
    content_name: product.name,
    content_type: "product",
    currency: "CZK",
    value: product.price,
  });
  trackGlami("ViewContent", {
    content_type: "product",
    item_ids: [product.code],
    currency: "CZK",
    value: product.price,
  });
  trackSem("ViewContent", product, 1);
}

export function trackAddToCart(product: { code: string; name: string; price: number; qty: number }) {
  trackEvent("AddToCart", {
    content_ids: [product.code],
    content_name: product.name,
    content_type: "product",
    currency: "CZK",
    value: product.price * product.qty,
  });
  trackGlami("AddToCart", {
    item_ids: [product.code],
    currency: "CZK",
    value: product.price * product.qty,
  });
  trackSem("AddToCart", product, product.qty);
}

/** Meta InitiateCheckout (Pixel + CAPI pair): the checkout page was opened with a non-empty cart. */
export function trackInitiateCheckout(cart: { value: number; numItems: number }) {
  trackEvent("InitiateCheckout", {
    currency: "CZK",
    value: cart.value,
    num_items: cart.numItems,
  });
}
