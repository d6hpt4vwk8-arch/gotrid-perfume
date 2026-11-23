// Shared rules: which sub-category (and facet tags) a product of "Vonné svíčky" gets.
export type CandleKind = "tycinky" | "vosky" | "dekorativni" | "cajove" | "sady" | "sklo";
export const KIND_META: Record<CandleKind, { slug: string; name: string; sortOrder: number }> = {
  sklo: { slug: "svicky-ve-skle", name: "Vonné svíčky ve skle", sortOrder: 1 },
  sady: { slug: "darkove-sady", name: "Dárkové sady svíček", sortOrder: 2 },
  cajove: { slug: "cajove-a-votivni", name: "Čajové a votivní svíčky", sortOrder: 3 },
  dekorativni: { slug: "dekorativni-svicky", name: "Dekorativní svíčky", sortOrder: 4 },
  tycinky: { slug: "tycinky-a-kadidlo", name: "Vonné tyčinky a kadidlo", sortOrder: 5 },
  vosky: { slug: "vonne-vosky-a-aromalampy", name: "Vonné vosky a aromalampy", sortOrder: 6 },
};
export function candleKind(name: string): CandleKind {
  const n = name;
  if (/svícen|zhasínač|nahřívací|warmer|hasítko|nůžky na knot|držák na svíč|podnos|stojan na svíč|tácek/i.test(n)) return "dekorativni";
  if (/aromalamp|vonný olej|aroma olej|tající vosk|vonný vosk|vonné vosky|voskové kostky|wax melt|vosk v mincích|\bmelt\b|vonné kostky/i.test(n)) return "vosky";
  if (/tyčink|františ|kuželů|vonné kužele|kadidl|palo santo dřev|incense|dhoop|jehlánk|svazek šalvěj/i.test(n) && !/svíč|candle/i.test(n)) return "tycinky";
  if (/čajov|votiv/i.test(n) && !/sada|set\b/i.test(n)) return "cajove";
  if (/rustikální|plovouc|stolní|pilířov|sloupov|válcov|pyramid|dekorativn|bez vůně|s potiskem|stupňovit|kulat[áé] svíč|lucern|figur/i.test(n) && !/dárkov/i.test(n) && !/warmer/i.test(n)) return "dekorativni";
  if (/\bsada\b|\bset\b|dárkov|adventní|kolekce|sada\s/i.test(n)) return "sady";
  return "sklo";
}
export function weightG(name: string): number | null {
  const m = name.match(/(\d{1,4}(?:[.,]\d{1,2})?)\s*(kg|g|gr)\b/i);
  if (!m) return null;
  const v = parseFloat(m[1].replace(",", "."));
  return /kg/i.test(m[2]) ? v * 1000 : v;
}
export function candleTags(name: string, text: string, brand: string | null): string[] {
  const tags: string[] = [];
  const w = weightG(name);
  if (w !== null && w > 0 && w < 3000) tags.push(w < 100 ? "size:mini" : w <= 250 ? "size:small" : w <= 450 ? "size:medium" : "size:large");
  if (/dřevěn\w* knot|wooden wick|woodwick|nature'?s wick/i.test(name + " " + text + " " + (brand ?? ""))) tags.push("wick:wood");
  if (/sójov|soy/i.test(name + " " + text)) tags.push("wax:soy");
  else if (/palmov/i.test(name + " " + text)) tags.push("wax:palm");
  return tags;
}
