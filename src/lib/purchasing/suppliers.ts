/**
 * Suppliers on the purchase page (/admin/nakup-tamda). The waiting list is built from our own orders, so it never expires;
 * the supplier's cart is filled only when the order is big enough. Plain data, safe to import in client components.
 */
export const SUPPLIERS = {
  tamda: { label: "Tamda", prefix: "TDE-", fallback: null, minOrder: null, freeShippingFrom: 5000, pricesWithVat: true },
  // Minimum 1 500 Kč is what Palacio's order form shows. Their free-shipping limit is not confirmed yet.
  palacio: { label: "Palacio", prefix: "PAL-", fallback: "PAL", minOrder: 1500, freeShippingFrom: null, pricesWithVat: false },
  // Trade Concept minimum from the owner's meeting with them (11/2026).
  arome: { label: "Arôme", prefix: "TCN-", fallback: "TCN", minOrder: 3000, freeShippingFrom: null, pricesWithVat: false },
} as const;

export type SupplierKey = keyof typeof SUPPLIERS;

export const isSupplierKey = (v: unknown): v is SupplierKey => typeof v === "string" && Object.hasOwn(SUPPLIERS, v);
