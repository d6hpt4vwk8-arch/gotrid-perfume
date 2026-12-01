/**
 * Which supplier a product comes from, read from the product code prefix. Used in the admin order list and order
 * detail so the owner sees at a glance where each order has to be bought. Gifts and unknown codes give null / "?".
 */
export interface SupplierTag {
  abbr: string;
  name: string;
  /** Tailwind classes for the chip. */
  className: string;
}

const TAGS: { test: (code: string) => boolean; tag: SupplierTag }[] = [
  { test: (c) => c.startsWith("TDE-"), tag: { abbr: "TDE", name: "Tamda Express", className: "bg-amber-100 text-amber-900" } },
  { test: (c) => c.startsWith("SPV"), tag: { abbr: "SPV", name: "SP Venture", className: "bg-rose-100 text-rose-900" } },
  { test: (c) => c.startsWith("PAL-"), tag: { abbr: "PAL", name: "Palacio", className: "bg-violet-100 text-violet-900" } },
  { test: (c) => c.startsWith("TCN-"), tag: { abbr: "TC", name: "Trade Concept", className: "bg-teal-100 text-teal-900" } },
  { test: (c) => c.startsWith("PWH-"), tag: { abbr: "PWH", name: "perfumes-wholesale.eu", className: "bg-blue-100 text-blue-900" } },
  { test: (c) => c.startsWith("ROM-"), tag: { abbr: "ROM", name: "Romscent", className: "bg-fuchsia-100 text-fuchsia-900" } },
  { test: (c) => c.startsWith("GVS-"), tag: { abbr: "GVS", name: "GVS (K-beauty)", className: "bg-pink-100 text-pink-900" } },
  { test: (c) => c.startsWith("CRD-"), tag: { abbr: "CRD", name: "starší katalog (CRD)", className: "bg-stone-200 text-stone-800" } },
];

const UNKNOWN: SupplierTag = { abbr: "?", name: "dodavatel nezjištěn (starší kód)", className: "bg-stone-200 text-stone-800" };

/** `fallback` = Product.stockFallback: Tamda is out, the line has to be bought from that supplier instead. */
export function supplierTag(code: string | null | undefined, fallback?: string | null): SupplierTag | null {
  if (!code) return UNKNOWN;
  if (fallback) {
    const second = TAGS.find((t) => t.test(`${fallback}-`))?.tag;
    if (second) return { ...second, name: `${second.name} (u Tamdy 0)` };
  }
  if (code.startsWith("GIFT-")) return null;
  return TAGS.find((t) => t.test(code))?.tag ?? UNKNOWN;
}
