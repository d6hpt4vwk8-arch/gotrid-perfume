// Splits the flat "Vonné svíčky" category (candles, incense, wax melts, tea lights, gift sets, accessories all mixed) into
// sub-categories and fills Product.facetTags (candle size / wooden wick) for the new filters.
//   npx tsx --env-file=.env scripts/restructure-candle-category.ts --plan            counts + samples, no DB change
//   npx tsx --env-file=.env scripts/restructure-candle-category.ts --apply           create categories, move products, set tags
//   npx tsx --env-file=.env scripts/restructure-candle-category.ts --revert <snap>   put everything back
// Products are MOVED from the parent to their sub-category (the parent page shows all descendants, and the feeds use the
// deepest category, which marketplaces prefer). Re-run --apply after importing new candles: only products still linked
// directly to the parent are touched.
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { prisma } from "../src/lib/prisma";
import { candleKind, candleTags, KIND_META, type CandleKind } from "../ops/candles/classify";

const PARENT = "vonne-svicky";
const SIZED: CandleKind[] = ["sklo", "dekorativni", "cajove"];

async function load() {
  const parent = await prisma.category.findUnique({ where: { fullSlug: PARENT }, select: { id: true } });
  if (!parent) throw new Error("Parent category missing");
  const products = await prisma.product.findMany({
    where: { categories: { some: { categoryId: parent.id } } },
    select: { id: true, code: true, name: true, description: true, facetTags: true, brand: { select: { name: true } } },
  });
  return { parent, products };
}

function plan(products: Awaited<ReturnType<typeof load>>["products"]) {
  return products.map((p) => {
    const kind = candleKind(p.name);
    const text = (p.description ?? "").replace(/<[^>]+>/g, " ");
    const tags = candleTags(p.name, text, p.brand?.name ?? null).filter((t) => SIZED.includes(kind) || !t.startsWith("size:"));
    return { ...p, kind, tags };
  });
}

async function main() {
  const flag = process.argv[2];
  if (flag === "--revert") return revert(process.argv[3]);
  const { parent, products } = await load();
  const rows = plan(products);
  const counts: Record<string, number> = {};
  const tagCounts: Record<string, number> = {};
  for (const r of rows) {
    counts[r.kind] = (counts[r.kind] ?? 0) + 1;
    for (const t of r.tags) tagCounts[t] = (tagCounts[t] ?? 0) + 1;
  }
  console.log(counts, tagCounts, `${rows.length} products`);
  if (flag !== "--apply") {
    for (const kind of Object.keys(KIND_META) as CandleKind[]) {
      console.log(`== ${kind}`);
      rows.filter((r) => r.kind === kind).filter((_, i, a) => i % Math.max(1, Math.ceil(a.length / 6)) === 0).slice(0, 6).forEach((r) => console.log("  ", r.name.slice(0, 90)));
    }
    return;
  }

  const created: string[] = [];
  const catId = new Map<CandleKind, string>();
  for (const [kind, meta] of Object.entries(KIND_META) as [CandleKind, (typeof KIND_META)[CandleKind]][]) {
    const fullSlug = `${PARENT}/${meta.slug}`;
    const existing = await prisma.category.findUnique({ where: { fullSlug }, select: { id: true } });
    if (existing) catId.set(kind, existing.id);
    else {
      const c = await prisma.category.create({
        data: { name: meta.name, slug: meta.slug, fullSlug, parentId: parent.id, sortOrder: meta.sortOrder },
        select: { id: true },
      });
      created.push(c.id);
      catId.set(kind, c.id);
    }
  }

  const snapshot = {
    parentId: parent.id,
    createdCategoryIds: created,
    products: rows.map((r) => ({ id: r.id, oldTags: r.facetTags })),
  };
  await mkdir("ops/snapshots", { recursive: true });
  const file = `ops/snapshots/candles-restructure-${Date.now()}.json`;
  await writeFile(file, JSON.stringify(snapshot));

  for (const r of rows) {
    await prisma.$transaction([
      prisma.productCategory.deleteMany({ where: { productId: r.id, categoryId: parent.id } }),
      prisma.productCategory.createMany({ data: [{ productId: r.id, categoryId: catId.get(r.kind)! }], skipDuplicates: true }),
      prisma.product.update({ where: { id: r.id }, data: { facetTags: r.tags } }),
    ]);
  }
  console.log(`moved ${rows.length} products, created ${created.length} categories; snapshot ${file}`);
}

async function revert(file: string | undefined) {
  if (!file) throw new Error("pass a snapshot file");
  const snap: { parentId: string; createdCategoryIds: string[]; products: { id: string; oldTags: string[] }[] } = JSON.parse(await readFile(file, "utf8"));
  for (const p of snap.products) {
    await prisma.productCategory.createMany({ data: [{ productId: p.id, categoryId: snap.parentId }], skipDuplicates: true });
    await prisma.product.update({ where: { id: p.id }, data: { facetTags: p.oldTags } });
  }
  // Deleting a category cascades its product links.
  await prisma.category.deleteMany({ where: { id: { in: snap.createdCategoryIds } } });
  console.log(`reverted ${snap.products.length} products, removed ${snap.createdCategoryIds.length} categories`);
}

main().finally(() => prisma.$disconnect());
