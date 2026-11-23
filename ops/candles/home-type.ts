// "type:*" facet tag for the air-freshener / home-fragrance products in Domácnost. Name first, the old category as fallback.
export const HOME_TYPES: { value: string; name: string }[] = [
  { value: "spray", name: "Spreje" },
  { value: "refill", name: "Náplně a elektrické osvěžovače" },
  { value: "gel", name: "Gelové a pevné osvěžovače" },
  { value: "diffuser", name: "Difuzéry a vonné tyčinky" },
  { value: "wc", name: "Osvěžovače na WC" },
  { value: "closet", name: "Vůně do skříně a prádla" },
];
export function homeType(name: string, categorySlugs: string[]): string | null {
  const n = name;
  const inCat = (s: string) => categorySlugs.some((c) => c.endsWith("/" + s));
  if (/difuz|diffus|tyčink|vonné jehl/i.test(n)) return "diffuser";
  if (/\bwc\b|toalet|pisoár|urinal|záchod/i.test(n)) return "wc";
  if (/gelový|gel fresh|\bgel\b|pevný|solid/i.test(n)) return "gel";
  if (/skříně|sáčk|sachet|jíl|scented cards|laundry|prací|aviváž/i.test(n)) return "closet";
  if (/náplň|naplň|refill|electric|plug|elektr/i.test(n)) return "refill";
  if (inCat("pro-wc")) return "wc";
  if (inCat("naplne")) return "refill";
  if (inCat("vune-do-skrine")) return "closet";
  if (inCat("sprej") || /sprej|spray|aerosol|osvěžovač/i.test(n)) return "spray";
  return null;
}
