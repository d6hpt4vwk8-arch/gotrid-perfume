// Second Palacio import (2026-12-04): everything in Palacio's public XML feed (cml.palacio.cz/feed_cs.xml) that is not
// in our catalog yet — the owner asked for the whole assortment, including items with a minimum order of 6-10 pieces
// that the first import (scripts/add-palacio-catalog.ts, MOQ 1 only) left out.
//
// Same economics as the first import: price = round(cost x 1.21 x 1.4) (40 % markup on cost incl. VAT, we are not a
// VAT payer), the manufacturer's recommended price (DMOC) goes into compareAtPrice when we are 8-50 % below it.
// Nothing is bought up front: a sale is ordered from Palacio with the next regular order, so every item is
// slowerDelivery and carries supplierMinQty = Palacio's minimum order. The PAL- prefix keeps them out of the paid-ads
// feeds; stock is kept in sync by /api/cron/sync-palacio (feed STOCK by EAN, cap 100).
//
// Cost comes from the portal catalogue export (ops/palacio-catalog-2026-11-03.xml, price_cust). Items that are not
// in it (e.g. new products) are skipped until a cost is known. Pet products (ARGO) are not our profile.
//
//   npx tsx --env-file=.env scripts/add-palacio-catalog-2.ts --prepare   build ops/palacio-new-products-2.json from the live feed
//   npx tsx --env-file=.env scripts/add-palacio-catalog-2.ts --plan      print what would be created
//   npx tsx --env-file=.env scripts/add-palacio-catalog-2.ts --files     download + write image files, no DB change
//   (commit + push the files)
//   npx tsx --env-file=.env scripts/add-palacio-catalog-2.ts --db        create the products (visible when they have a photo)
//   npx tsx --env-file=.env scripts/add-palacio-catalog-2.ts --revert    delete the products created by --db
import { randomBytes } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";
import { prisma } from "../src/lib/prisma";
import { slugify } from "../src/lib/slug";

const MAX_EDGE = 1400;
const MARKUP = 1.4;
const VAT_FACTOR = 1.21;
const STOCK_CAP = 100;
const MIN_PRICE = 29;
const DATA_FILE = "ops/palacio-new-products-2.json";
const MAP_FILE = "ops/snapshots/palacio-new2-images-map.json";
const CREATED_FILE = "ops/snapshots/palacio-new2-created.json";
const FEED_URL = "https://cml.palacio.cz/feed_cs.xml";
const CATALOGUE = "ops/palacio-catalog-2026-11-03.xml";

interface Item {
  id: string;
  ean: string;
  title: string;
  desc: string;
  ingredients: string;
  pid: number;
  file: number;
  type: string;
  series: string;
  brand: string;
  cost: number;
  dmoc: number;
  stock: number;
  moq: number;
}

const CATEGORY_BY_TYPE: Record<string, string> = {
  "Sůl do koupele": "kosmetika/telo/sprcha-a-koupel",
  "Pěny do koupele": "kosmetika/telo/sprcha-a-koupel",
  "Pleťové krémy": "kosmetika/plet/pletove-kremy",
  "Pleťová séra": "kosmetika/plet/pletova-sera",
  "Pleťové masky": "kosmetika/plet/pletove-masky",
  "Čistící pěny": "kosmetika/plet/cisteni-pleti",
  "Vlasové šampony": "kosmetika/vlasy/sampony",
  "Vlasové balzámy": "kosmetika/vlasy/kondicionery-a-balzamy",
  "Vlasové masky": "kosmetika/vlasy/vlasove-masky",
  "Masážní gely, balzámy a oleje": "pece-o-zdravi/masazni-gely",
  "Masti": "pece-o-zdravi/ostatni",
  "Vazelíny": "pece-o-zdravi/ostatni",
  "Krémy na nohy": "pece-o-zdravi/ostatni",
  "Mýdla": "kosmetika/telo/mydla",
  "Sprchové gely": "kosmetika/sprchove-gely",
  "Tělová másla": "kosmetika/telo/telova-mleka",
  "Tělová mléka": "kosmetika/telo/telova-mleka",
  "Pasty na zuby": "zuby/zubni-pasty",
  "Krémy, másla a oleje po opalování": "kosmetika/telo/opalovaci-kosmetika",
  "Krémy na opalování": "kosmetika/telo/opalovaci-kosmetika",
  "Krémy na ruce": "kosmetika/telo/krem-na-ruce",
  "Balzám na rty": "kosmetika/plet/pece-o-rty",
  "Dárkové sady": "kosmetika/telo/darkove-sady",
};

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const tag = (s: string, t: string) => {
  const m = s.match(new RegExp(`<${t}>(?:<!\\[CDATA\\[)?([\\s\\S]*?)(?:\\]\\]>)?</${t}>`));
  return m ? m[1].trim() : "";
};

// "TYPES" is a comma-separated list, but some type names contain commas themselves ("Masážní gely, balzámy a oleje"),
// so match the known names (longest first) instead of splitting.
const TYPE_KEYS = Object.keys(CATEGORY_BY_TYPE).sort((a, b) => b.length - a.length);
function categoryOf(types: string): string | null {
  for (const k of TYPE_KEYS) if (types.includes(k)) return CATEGORY_BY_TYPE[k];
  return null;
}

// Display boxes and other B2B-only bulk packs do not belong in the shop.
const EXCLUDE = /(displej|display)/i;

function cleanName(title: string): string {
  return title
    .replace(/^palacio\b/i, "Palacio")
    .replace(/^cannabellum\b/i, "Cannabellum")
    .replace(/(\d)\s*(ml|g|kg|l)\b/gi, "$1 $2")
    .replace(/\s{2,}/g, " ")
    .trim();
}

function cleanHtml(html: string, fallback: string): string {
  let h = html
    .replace(/<h[1-6][^>]*>([\s\S]*?)<\/h[1-6]>/gi, "<p><strong>$1</strong></p>")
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
  if (!h) h = `<p>${esc(fallback)}</p>`;
  return h;
}

async function prepare() {
  const feed = await (await fetch(FEED_URL, { signal: AbortSignal.timeout(60_000) })).text();
  const cat = await readFile(CATALOGUE, "utf8");
  const cost = new Map<string, { cost: number; dmoc: number; moq: number }>();
  for (const m of cat.matchAll(/<product id="\d+"[\s\S]*?<\/product>/g)) {
    const b = m[0];
    const dm = b.match(/<dmoc[^>]*>([\d.]+)</);
    cost.set(tag(b, "ean"), { cost: Number(tag(b, "price_cust")), dmoc: dm ? Number(dm[1]) : 0, moq: Number(tag(b, "order_min")) || 1 });
  }
  const items: Item[] = [];
  const skipped: string[] = [];
  const ean = (s: string) => tag(s, "EAN");
  const existing = await prisma.product.findMany({ where: { OR: [{ code: { startsWith: "PAL-" } }, { code: { startsWith: "TDE-" } }] }, select: { code: true, ean: true } });
  const have = new Set<string>();
  for (const p of existing) {
    if (p.ean) have.add(p.ean);
    if (p.code.startsWith("PAL-")) have.add(p.code);
  }
  for (const m of feed.matchAll(/<SHOPITEM>([\s\S]*?)<\/SHOPITEM>/g)) {
    const s = m[1];
    const id = tag(s, "ITEM_ID");
    const e = ean(s);
    const title = tag(s, "PRODUCTNAME");
    if (have.has(e) || have.has(`PAL-${id.replace(/^PAL/, "")}`)) continue;
    const brand = tag(s, "MANUFACTURER");
    const stock = Number(tag(s, "STOCK")) || 0;
    const c = cost.get(e);
    if (EXCLUDE.test(title)) { skipped.push(`displej: ${title}`); continue; }
    if (/^argo$/i.test(brand) || /psy|pro psy|tlapky/i.test(title)) { skipped.push(`zvířata: ${title}`); continue; }
    if (!c || !c.cost) { skipped.push(`bez nákladové ceny: ${title}`); continue; }
    if (stock <= 0) { skipped.push(`není skladem u Palacio: ${title}`); continue; }
    const img = tag(s, "IMGURL").match(/product\/(\d+)\/file\/(\d+)/);
    if (!img) { skipped.push(`bez fotky: ${title}`); continue; }
    items.push({
      id,
      ean: e,
      title,
      desc: tag(s, "DESCRIPTION_LONG") || tag(s, "DESCRIPTION"),
      ingredients: tag(s, "INGREDIENTS"),
      pid: Number(img[1]),
      file: Number(img[2]),
      type: tag(s, "TYPES"),
      series: tag(s, "SERIE_NAME"),
      brand,
      cost: c.cost,
      dmoc: c.dmoc,
      stock,
      moq: c.moq,
    });
  }
  await writeFile(DATA_FILE, JSON.stringify(items, null, 1));
  console.log(`${items.length} items written to ${DATA_FILE}; skipped ${skipped.length}`);
  for (const s of skipped) console.log("  skip", s);
}

function build(item: Item) {
  const isCannabellum = /^cannabellum/i.test(item.title) || /cannabellum/i.test(item.brand);
  const name = cleanName(item.title);
  const code = `PAL-${item.id.replace(/^PAL/, "")}`;
  const price = Math.round(item.cost * VAT_FACTOR * MARKUP);
  const discount = item.dmoc ? 1 - price / item.dmoc : 0;
  return {
    code,
    name,
    brand: isCannabellum ? "Cannabellum" : "Palacio",
    category: categoryOf(item.type),
    purchasePrice: item.cost,
    price,
    compareAtPrice: discount >= 0.08 && discount <= 0.5 ? item.dmoc : null,
    description: cleanHtml(item.desc, name),
    ingredients: item.ingredients || null,
    stock: Math.min(item.stock, STOCK_CAP),
    ean: item.ean,
    moq: item.moq,
  };
}

async function load(): Promise<Item[]> {
  return JSON.parse(await readFile(DATA_FILE, "utf8"));
}

async function plan() {
  const items = await load();
  let cost = 0;
  let n = 0;
  const bad: string[] = [];
  for (const it of items) {
    const b = build(it);
    if (!b.category) { bad.push(`${b.code} (${it.type}) ${b.name}`); continue; }
    if (b.price < MIN_PRICE) { bad.push(`${b.code} price ${b.price} ${b.name}`); continue; }
    cost += b.purchasePrice;
    n++;
    console.log([b.code, b.brand, b.category, b.purchasePrice, "->", b.price, b.compareAtPrice ?? "-", `moq ${b.moq}`, `stock ${b.stock}`, b.name.slice(0, 60)].join(" | "));
  }
  console.log(`${n} items, one of each at cost ${cost.toFixed(0)} Kč ex VAT`);
  for (const b of bad) console.log("  NOT CREATED:", b);
}

async function render(buf: Buffer): Promise<Buffer> {
  const flat = sharp(buf).flatten({ background: "#ffffff" });
  const trimmed = await flat.trim({ background: "#ffffff", threshold: 12 }).toBuffer({ resolveWithObject: true });
  const side = Math.round(Math.max(trimmed.info.width, trimmed.info.height) * 1.1);
  return sharp(trimmed.data)
    .extend({
      top: Math.floor((side - trimmed.info.height) / 2),
      bottom: Math.ceil((side - trimmed.info.height) / 2),
      left: Math.floor((side - trimmed.info.width) / 2),
      right: Math.ceil((side - trimmed.info.width) / 2),
      background: "#ffffff",
    })
    .resize(MAX_EDGE, MAX_EDGE, { fit: "inside", withoutEnlargement: true })
    .jpeg({ quality: 88 })
    .toBuffer();
}

async function files() {
  const items = (await load()).filter((it) => build(it).category && build(it).price >= MIN_PRICE);
  await mkdir("ops/snapshots", { recursive: true });
  const map: Record<string, string[]> = {};
  for (const it of items) {
    const { code } = build(it);
    const dir = path.join(process.cwd(), "public", "uploads", "products", encodeURIComponent(code));
    await mkdir(dir, { recursive: true });
    const res = await fetch(`https://cml.palacio.cz/product/${it.pid}/file/${it.file}/w1200`, { signal: AbortSignal.timeout(60_000) });
    if (!res.ok || !(res.headers.get("content-type") ?? "").startsWith("image")) {
      console.log(`  [error] ${code}: HTTP ${res.status}`);
      continue;
    }
    const name = `${randomBytes(6).toString("hex")}-p0.jpg`;
    await writeFile(path.join(dir, name), await render(Buffer.from(await res.arrayBuffer())));
    map[code] = [`/uploads/products/${encodeURIComponent(code)}/${name}`];
  }
  await writeFile(MAP_FILE, JSON.stringify(map, null, 1));
  console.log(`${Object.keys(map).length}/${items.length} main photos written`);
}

async function uniqueSlug(base: string): Promise<string> {
  let slug = base;
  for (let i = 2; await prisma.product.findUnique({ where: { slug }, select: { id: true } }); i++) slug = `${base}-${i}`;
  return slug;
}

async function db() {
  const items = await load();
  const map: Record<string, string[]> = JSON.parse(await readFile(MAP_FILE, "utf8"));
  const brands = new Map<string, string>();
  for (const name of ["Palacio", "Cannabellum"]) {
    const b = await prisma.brand.upsert({ where: { slug: slugify(name) }, update: {}, create: { name, slug: slugify(name) } });
    brands.set(name, b.id);
  }
  const created: string[] = [];
  for (const it of items) {
    const b = build(it);
    if (!b.category || b.price < MIN_PRICE) continue;
    if (await prisma.product.findUnique({ where: { code: b.code }, select: { id: true } })) {
      console.log(`  skip ${b.code} (exists)`);
      continue;
    }
    if (await prisma.product.findFirst({ where: { ean: b.ean, visible: true }, select: { code: true } })) {
      console.log(`  skip ${b.code} (EAN already in catalog)`);
      continue;
    }
    const category = await prisma.category.findUnique({ where: { fullSlug: b.category }, select: { id: true } });
    if (!category) throw new Error(`category ${b.category} missing`);
    const images = map[b.code] ?? [];
    await prisma.product.create({
      data: {
        code: b.code,
        name: b.name,
        slug: await uniqueSlug(slugify(b.name)),
        ean: b.ean,
        brandId: brands.get(b.brand)!,
        purchasePrice: b.purchasePrice,
        price: b.price,
        compareAtPrice: b.compareAtPrice,
        vatRate: 21,
        description: b.description,
        ingredients: b.ingredients,
        stock: b.stock,
        supplierMinQty: b.moq > 1 ? b.moq : null,
        slowerDelivery: true,
        visible: images.length > 0,
        images: { create: images.map((url, i) => ({ url, sortOrder: i })) },
        categories: { create: [{ categoryId: category.id }] },
      },
    });
    created.push(b.code);
  }
  await writeFile(CREATED_FILE, JSON.stringify(created, null, 1));
  console.log(`created ${created.length}`);
}

async function revert() {
  const codes: string[] = JSON.parse(await readFile(CREATED_FILE, "utf8"));
  const res = await prisma.product.deleteMany({ where: { code: { in: codes }, orderItems: { none: {} } } });
  console.log(`deleted ${res.count} of ${codes.length} (products with orders are kept)`);
}

const mode = process.argv.includes("--prepare")
  ? prepare
  : process.argv.includes("--plan")
    ? plan
    : process.argv.includes("--files")
      ? files
      : process.argv.includes("--db")
        ? db
        : process.argv.includes("--revert")
          ? revert
          : null;
if (!mode) {
  console.error("Usage: --prepare | --plan | --files | --db | --revert");
  process.exit(1);
}
mode()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error(err);
    process.exit(1);
  });
