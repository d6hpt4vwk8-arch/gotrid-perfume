// Fills Product.facetTags "type:*" (spray / refill / gel / diffuser / wc / closet) for everything under Domácnost, so the
// category can be filtered by type without moving any product between categories (category URLs stay as they are for SEO).
//   npx tsx --env-file=.env scripts/tag-home-fragrance-types.ts --plan | --apply | --revert <snapshot>
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { prisma } from "../src/lib/prisma";
import { homeType } from "../ops/candles/home-type";

async function rows() {
  const all = await prisma.category.findMany({ where: { fullSlug: { startsWith: "domacnost" } }, select: { id: true } });
  const ps = await prisma.product.findMany({
    where: { categories: { some: { categoryId: { in: all.map((a) => a.id) } } } },
    select: { id: true, name: true, facetTags: true, categories: { select: { category: { select: { fullSlug: true } } } } },
  });
  return ps.map((p) => ({ ...p, type: homeType(p.name, p.categories.map((c) => c.category.fullSlug)) }));
}

async function main() {
  const flag = process.argv[2];
  if (flag === "--revert") {
    const snap: { id: string; tags: string[] }[] = JSON.parse(await readFile(process.argv[3], "utf8"));
    for (const s of snap) await prisma.product.update({ where: { id: s.id }, data: { facetTags: s.tags } });
    console.log(`reverted ${snap.length}`);
    return;
  }
  const rs = await rows();
  const counts: Record<string, number> = {};
  rs.forEach((r) => (counts[r.type ?? "none"] = (counts[r.type ?? "none"] ?? 0) + 1));
  console.log(counts, rs.length);
  if (flag !== "--apply") return;
  await mkdir("ops/snapshots", { recursive: true });
  const file = `ops/snapshots/home-types-${Date.now()}.json`;
  await writeFile(file, JSON.stringify(rs.map((r) => ({ id: r.id, tags: r.facetTags }))));
  for (const r of rs) {
    const keep = r.facetTags.filter((t) => !t.startsWith("type:"));
    await prisma.product.update({ where: { id: r.id }, data: { facetTags: r.type ? [...keep, `type:${r.type}`] : keep } });
  }
  console.log(`tagged ${rs.length}; snapshot ${file}`);
}
main().finally(() => prisma.$disconnect());
