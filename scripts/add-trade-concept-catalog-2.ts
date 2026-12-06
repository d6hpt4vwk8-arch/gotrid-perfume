// Second Trade Concept import (2026-12-04): every candle, diffuser, aroma lamp, incense and scent item of theirs that is
// not in the catalog yet — the owner asked for all of them, including items with a large minimum order (12-64 pcs).
// Not imported: tea, mugs, textiles, kitchenware, gift bags, figurines, display stands, NG Perfumes (dupes, rejected
// 2026-11-21). Same economics as the first import (scripts/add-trade-concept-catalog.ts): price = round(cost x 1.21 x 1.5),
// minimum price 15 Kč, nothing is bought up front (slowerDelivery, supplierMinQty = TC's minimum order), TCN- code prefix.
// Stock is kept in sync by /api/cron/sync-trade-concept. Items TC cannot deliver right now (no stock) are created HIDDEN;
// run --reveal again later: it shows every created item that has stock > 0 by then.
//
//   npx tsx --env-file=.env scripts/add-trade-concept-catalog-2.ts --plan      print what would be created
//   npx tsx --env-file=.env scripts/add-trade-concept-catalog-2.ts --files     download + render photos, no DB change
//   (commit + push the files)
//   npx tsx --env-file=.env scripts/add-trade-concept-catalog-2.ts --db        create the products HIDDEN
//   npx tsx --env-file=.env scripts/add-trade-concept-catalog-2.ts --reveal    make the available created products visible
//   npx tsx --env-file=.env scripts/add-trade-concept-catalog-2.ts --revert    delete the products created by --db
//   npx tsx --env-file=.env scripts/restructure-candle-category.ts --apply     afterwards: sort new candles into sub-categories + filters
import { createHash, randomBytes } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";
import { prisma } from "../src/lib/prisma";
import { slugify } from "../src/lib/slug";

const MAX_EDGE = 1000;
const MARKUP = 1.5;
const VAT_FACTOR = 1.21;
const STOCK_CAP = 100;
const MIN_PRICE = 15;
const MAX_PHOTOS = 4;
const DATA_FILE = "ops/tc-fresh-2.json";
const PLAN_FILE = "ops/snapshots/tc2-plan.json";
const MAP_FILE = "ops/snapshots/tc2-images-map.json";
const CREATED_FILE = "ops/snapshots/tc2-created.json";
const IMG_BASE = "https://b2b.tradeconcept.cz/";

interface Raw {
  n: string; // title
  c: string; // EAN
  m: number | null; // minimum order quantity
  k: number | null; // carton size
  p: number; // cost ex VAT
  s: string; // stock text
  u: string;
  cats: string[];
  desc: string;
  boxes: Record<string, string>;
  imgs: string[];
  brand: string;
}

// Things that do not belong in a perfume / cosmetics / home-fragrance shop, or that are B2B-only bulk items.
const EXCLUDE = /(stojánek na|sítko do pisoáru|bodce na svíčky|stojan na produkty)/i;

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const decode = (s: string) =>
  s.replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&ocirc;/gi, "ô").replace(/&hellip;/g, "…");

function brandOf(r: Raw): string {
  // Generic items (aroma lamps, plain candles ...) carry no brand on the supplier's page: leave the brand empty.
  if (/^ar[ôo]me\b/i.test(r.n)) return "Arôme";
  if (/^home elements/i.test(r.n)) return "Home Elements";
  if (/^8903833/.test(r.c)) return "Song of India"; // EAN prefix of their Indian line (also Organic Goodness incense)
  return "";
}

function cleanName(r: Raw, brand: string): string {
  let n = r.n.replace(/\s+/g, " ").trim().replace(/,\s*$/, "");
  n = n.replace(/^AR[ÔO]ME\b/i, "Arôme").replace(/^HOME ELEMENTS\b/i, "Home Elements");
  if (!brand) n = `${n.charAt(0).toUpperCase()}${n.slice(1)}`;
  else if (!new RegExp(`^${brand.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`, "i").test(n)) n = `${brand} ${n.charAt(0).toLowerCase()}${n.slice(1)}`;
  else {
    // "Arôme Svíčka 120 g, ..." → "Arôme svíčka 120 g, ..." (keep the brand capital, lowercase the product noun)
    const rest = n.slice(brand.length).trim();
    n = /^(Balanced|Tree of life|Vent Stick|Secret garden|Chakra|Lava)\b/.test(rest) ? `${brand} ${rest}` : `${brand} ${rest.charAt(0).toLowerCase()}${rest.slice(1)}`;
  }
  return n.replace(/(?<!\d)\s*,\s*(?!\d)/g, ", ").replace(/\s{2,}/g, " ").replace(/\s+g\b/g, " g").replace(/(\d)g\b/g, "$1 g").replace(/(\d)ml\b/gi, "$1 ml").replace(/(\d)cm\b/gi, "$1 cm");
}

function category(name: string): string | null {
  const n = name.toLowerCase();
  if (/osvěžovač vzduchu 8 ml/.test(n)) return "vune-do-auta";
  if (/pytlíčky vonné|sáčky vonné/.test(n)) return "domacnost/osvezovace-vzduchu/vune-do-skrine";
  if (/difuz|zvlhčovač|náhradní tyčinky|aromalamp|stromek na čajovou svíčku/.test(n)) return "aroma-difuzery";
  if (/tyčink|kadidlo/.test(n)) return "vonne-svicky";
  if (/svíč|svíc|františk/.test(n)) return "vonne-svicky";
  return null;
}

function params(r: Raw): { label: string; value: string }[] {
  const t = (r.boxes.detail_parametry || "").replace(/\s+/g, " ");
  const labels = [
    "Rozměry zboží d x š x v cm", "Rozměry kartonu v x š x h cm", "Váha zboží - čistá bez balení kg", "Váha kartonu (celková) kg",
    "Objem (ml)", "Typ Balení", "Název vůně", "ks/display-vnitřní balení", "Typ Vzoru/Designu", "Obecný název", "Počet kusů v kartonu",
    "Hmotnost", "Objem", "Vůně", "Barva", "Materiál", "Doba hoření",
  ].sort((a, b) => b.length - a.length);
  const re = new RegExp(`(${labels.map((l) => l.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|")})`, "g");
  const parts = t.split(re).map((s) => s.trim());
  const map = new Map<string, string>();
  for (let i = 1; i < parts.length; i += 2) if (!map.has(parts[i])) map.set(parts[i], (parts[i + 1] ?? "").trim());
  const out: { label: string; value: string }[] = [];
  const dims = map.get("Rozměry zboží d x š x v cm");
  if (dims) out.push({ label: "Rozměry", value: /cm/i.test(dims) ? dims : `${dims} cm` });
  const vol = map.get("Objem (ml)");
  if (vol) out.push({ label: "Objem", value: /ml/i.test(vol) ? vol : `${vol} ml` });
  const scent = map.get("Název vůně") || map.get("Vůně");
  if (scent && scent.length < 60) out.push({ label: "Vůně", value: scent });
  const burn = /hodin|hod\b/i.test(r.desc) ? "" : (map.get("Doba hoření") ?? "").replace(/\D/g, "");
  if (burn) out.push({ label: "Doba hoření", value: `${burn} hod` });
  const mat = map.get("Materiál");
  if (mat && mat.length < 60) out.push({ label: "Materiál", value: mat.replace(/\+/g, ", ").replace(/\s+/g, " ") });
  return out;
}

function describe(r: Raw, brand: string, name: string): string | null {
  // keep their copy (it is good), strip markup down to p / ul / li / strong, drop empties
  const m = r.desc.match(/<div class="detail_content"[^>]*>([\s\S]*?)<\/div>\s*$/i);
  let html = (m ? m[1] : r.desc) || "";
  html = html
    .replace(/<(?!\/?(p|ul|ol|li|strong|b|em|i|br)\b)[^>]+>/gi, "")
    .replace(/<(\/?)b>/gi, "<$1strong>")
    .replace(/<p[^>]*>/gi, "<p>")
    .replace(/<li[^>]*>/gi, "<li>")
    .replace(/<strong[^>]*>/gi, "<strong>")
    .replace(/&nbsp;/g, " ")
    .replace(/\s+/g, " ")
    .replace(/<p>\s*<\/p>/g, "")
    .replace(/<p>\s*(<br\s*\/?>)?\s*<\/p>/g, "")
    .trim();
  if (!html) html = `<p>${esc(name)}.</p>`;
  // "Tip na použití:" style paragraphs the supplier writes are fine; remove carton / B2B-only lines
  html = html.replace(/<li>[^<]*(karton|display|paleta|distribu)[^<]*<\/li>/gi, "").replace(/<ul>\s*<\/ul>/g, "");
  const ps = params(r);
  const specs = [...(brand ? [{ label: "Značka", value: brand }] : []), ...ps].map((p) => `<li><strong>${esc(p.label)}:</strong> ${esc(decode(p.value))}</li>`).join("");
  return `${decode(html)}<p><strong>Parametry</strong></p><ul>${specs}</ul>`;
}

function build(r: Raw) {
  const brand = brandOf(r);
  const name = cleanName(r, brand);
  const price = Math.round(r.p * VAT_FACTOR * MARKUP);
  const stockNum = Number((r.s.match(/(\d+)/) ?? [])[1] ?? 0);
  return {
    code: `TCN-${r.c}`,
    ean: r.c,
    name,
    brand,
    category: category(name),
    cost: r.p,
    price,
    // Items without an EAN are not covered by the stock sync (feed is keyed by EAN): keep their stock small.
    stock: stockNum >= (r.m ?? 1) ? Math.min(stockNum, /^\d{8,14}$/.test(r.c) ? STOCK_CAP : 5) : 0,
    minQty: r.m,
    description: describe(r, brand, name),
    imgs: r.imgs,
  };
}

async function load(): Promise<Raw[]> {
  return JSON.parse(await readFile(DATA_FILE, "utf8"));
}

function selected(raw: Raw[]) {
  const out: ReturnType<typeof build>[] = [];
  const skipped: { why: string; name: string }[] = [];
  for (const r of raw) {
    if (EXCLUDE.test(r.n)) { skipped.push({ why: "mimo profil", name: r.n }); continue; }
    const b = build(r);
    if (!b.category) { skipped.push({ why: "bez kategorie", name: r.n }); continue; }
    if (b.price < MIN_PRICE) { skipped.push({ why: `cena ${b.price} Kč`, name: r.n }); continue; }
    out.push(b);
  }
  return { out, skipped };
}

async function plan() {
  const { out, skipped } = selected(await load());
  const byCat: Record<string, number> = {};
  for (const b of out) byCat[b.category!] = (byCat[b.category!] ?? 0) + 1;
  await mkdir("ops/snapshots", { recursive: true });
  await writeFile(PLAN_FILE, JSON.stringify(out, null, 1));
  for (const b of out) console.log([b.code, b.brand, b.category, b.cost, "->", b.price, `min ${b.minQty ?? "-"}`, `${b.imgs.length} photos`, b.name.slice(0, 70)].join(" | "));
  console.log("\nSKIPPED");
  for (const s of skipped) console.log(`  ${s.why}: ${s.name}`);
  console.log(`\n${out.length} to create, ${skipped.length} skipped`, byCat);
  const noDesc = out.filter((b) => !b.description).length;
  console.log(`without description: ${noDesc}; total photos ${out.reduce((s, b) => s + Math.min(b.imgs.length, MAX_PHOTOS), 0)}`);
}

async function render(buf: Buffer): Promise<Buffer> {
  // fill the card with the pack: trim the white margin, then re-centre on a square with ~6 % air; lifestyle photos stay as they are
  const flat = sharp(buf).flatten({ background: "#ffffff" });
  const meta = await sharp(buf).metadata();
  const trimmed = await flat.trim({ background: "#ffffff", threshold: 14 }).toBuffer({ resolveWithObject: true });
  const trimmedAreaRatio = (trimmed.info.width * trimmed.info.height) / ((meta.width ?? 1) * (meta.height ?? 1));
  if (trimmedAreaRatio > 0.92) {
    // nothing to trim → a scene photo (full bleed): just fit it
    return sharp(buf).flatten({ background: "#ffffff" }).resize(MAX_EDGE, MAX_EDGE, { fit: "inside", withoutEnlargement: true }).jpeg({ quality: 76 }).toBuffer();
  }
  const side = Math.round(Math.max(trimmed.info.width, trimmed.info.height) * 1.12);
  return sharp(trimmed.data)
    .extend({
      top: Math.floor((side - trimmed.info.height) / 2),
      bottom: Math.ceil((side - trimmed.info.height) / 2),
      left: Math.floor((side - trimmed.info.width) / 2),
      right: Math.ceil((side - trimmed.info.width) / 2),
      background: "#ffffff",
    })
    .resize(MAX_EDGE, MAX_EDGE, { fit: "inside", withoutEnlargement: true })
    .jpeg({ quality: 76 })
    .toBuffer();
}

async function files() {
  const { out } = selected(await load());
  await mkdir("ops/snapshots", { recursive: true });
  const map: Record<string, string[]> = {};
  let photos = 0;
  for (const b of out) {
    const dir = path.join(process.cwd(), "public", "uploads", "products", encodeURIComponent(b.code));
    await mkdir(dir, { recursive: true });
    const seen = new Set<string>();
    const urls: string[] = [];
    let idx = 0;
    for (const rel of b.imgs.slice(0, MAX_PHOTOS + 4)) {
      if (urls.length >= MAX_PHOTOS) break;
      if (/newsletter|difuzer_all|all_cakty|icons|logo/i.test(rel)) continue;
      try {
        const res = await fetch(IMG_BASE + rel.replace(/^\//, ""), { signal: AbortSignal.timeout(60_000) });
        if (!res.ok || !(res.headers.get("content-type") ?? "").startsWith("image")) continue;
        const raw = Buffer.from(await res.arrayBuffer());
        const hash = createHash("md5").update(raw).digest("hex");
        if (seen.has(hash)) continue;
        seen.add(hash);
        const meta = await sharp(raw).metadata();
        if ((meta.width ?? 0) < 400) continue;
        const name = `${randomBytes(6).toString("hex")}-p${idx}.jpg`;
        await writeFile(path.join(dir, name), await render(raw));
        urls.push(`/uploads/products/${encodeURIComponent(b.code)}/${name}`);
        idx++;
        photos++;
      } catch (err) {
        console.log(`  [error] ${b.code} ${rel}: ${(err as Error).message}`);
      }
    }
    if (urls.length) map[b.code] = urls;
    else console.log(`  [no photo] ${b.code} ${b.name}`);
  }
  await writeFile(MAP_FILE, JSON.stringify(map, null, 1));
  console.log(`${Object.keys(map).length}/${out.length} products with photos, ${photos} files`);
}

async function uniqueSlug(base: string): Promise<string> {
  let slug = base;
  for (let i = 2; await prisma.product.findUnique({ where: { slug }, select: { id: true } }); i++) slug = `${base}-${i}`;
  return slug;
}

async function db() {
  const { out } = selected(await load());
  const map: Record<string, string[]> = JSON.parse(await readFile(MAP_FILE, "utf8"));
  const brands = new Map<string, string>();
  for (const name of new Set(out.map((b) => b.brand).filter(Boolean))) {
    const b = await prisma.brand.upsert({ where: { slug: slugify(name) }, update: {}, create: { name, slug: slugify(name) } });
    brands.set(name, b.id);
  }
  const created: string[] = [];
  for (const b of out) {
    if (await prisma.product.findUnique({ where: { code: b.code }, select: { id: true } })) { console.log(`  skip ${b.code} (exists)`); continue; }
    if (await prisma.product.findFirst({ where: { ean: b.ean }, select: { code: true } })) { console.log(`  skip ${b.code} (EAN already in catalog)`); continue; }
    const images = map[b.code] ?? [];
    if (!images.length) { console.log(`  skip ${b.code} (no photos)`); continue; }
    const category = await prisma.category.findUnique({ where: { fullSlug: b.category! }, select: { id: true } });
    if (!category) throw new Error(`category ${b.category} missing`);
    await prisma.product.create({
      data: {
        code: b.code,
        name: b.name,
        slug: await uniqueSlug(slugify(b.name)),
        ean: /^\d{8,14}$/.test(b.ean) ? b.ean : null,
        brandId: b.brand ? brands.get(b.brand)! : null,
        purchasePrice: b.cost,
        price: b.price,
        vatRate: 21,
        description: b.description,
        stock: b.stock,
        supplierMinQty: b.minQty && b.minQty > 1 ? b.minQty : null,
        slowerDelivery: true,
        visible: false,
        images: { create: images.map((url, i) => ({ url, sortOrder: i })) },
        categories: { create: [{ categoryId: category.id }] },
      },
    });
    created.push(b.code);
  }
  await writeFile(CREATED_FILE, JSON.stringify(created, null, 1));
  console.log(`created ${created.length} (hidden)`);
}

async function reveal() {
  const created: string[] = JSON.parse(await readFile(CREATED_FILE, "utf8"));
  const r = await prisma.product.updateMany({ where: { code: { in: created }, stock: { gt: 0 }, images: { some: {} } }, data: { visible: true } });
  console.log(`visible: ${r.count}`);
}

async function revert() {
  const created: string[] = JSON.parse(await readFile(CREATED_FILE, "utf8"));
  const r = await prisma.product.deleteMany({ where: { code: { in: created } } });
  console.log(`deleted ${r.count}`);
}

async function main() {
  const flag = process.argv[2];
  if (flag === "--plan") await plan();
  else if (flag === "--files") await files();
  else if (flag === "--db") await db();
  else if (flag === "--reveal") await reveal();
  else if (flag === "--revert") await revert();
  else console.log("use --plan | --files | --db | --reveal | --revert");
}

main().then(() => prisma.$disconnect());
