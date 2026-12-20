// Replaces the main photo (sortOrder 0) of products whose image was under 500 px (Google Merchant requires
// >= 500 x 500 from 2027-01-31) with the larger files staged in ops/img-upgrade-2026-12-20 (see manifest.json:
// SPV = same photo on a white 505 px square canvas from the supplier CDN, TDE = Tamda's "detailed" image).
// The old file stays on disk and is only no longer referenced. Run right before pushing: the new files under
// public/uploads must be committed together with this DB change.
//   npx tsx --env-file=.env scripts/apply-img-upgrade-2026-12-20.ts          (dry run)
//   npx tsx --env-file=.env scripts/apply-img-upgrade-2026-12-20.ts --apply
// Revert: ops/img-upgrade-2026-12-20/revert.json holds old url per product (written on --apply).
import { createHash } from "node:crypto";
import { copyFile, mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { prisma } from "../src/lib/prisma";

const APPLY = process.argv.includes("--apply");
const DIR = "ops/img-upgrade-2026-12-20";

async function main() {
  const manifest: Record<string, { file: string; dims: number[]; source: string }> = JSON.parse(
    await readFile(path.join(DIR, "manifest.json"), "utf-8"),
  );
  const codes = Object.keys(manifest);
  const products = await prisma.product.findMany({
    where: { code: { in: codes } },
    select: { id: true, code: true, images: { orderBy: { sortOrder: "asc" }, select: { id: true, url: true, sortOrder: true } } },
  });
  const revert: Record<string, { imageId: string; oldUrl: string }> = {};
  let done = 0;
  let skipped = 0;
  for (const p of products) {
    const first = p.images[0];
    if (!first) { skipped++; continue; }
    const m = manifest[p.code];
    const ext = path.extname(m.file).toLowerCase() || ".jpg";
    const hash = createHash("sha1").update(p.code + "up2612").digest("hex").slice(0, 10);
    const url = `/uploads/products/${p.code}/up-${hash}${ext}`;
    revert[p.code] = { imageId: first.id, oldUrl: first.url };
    done++;
    if (!APPLY) continue;
    await mkdir(path.join("public", "uploads", "products", p.code), { recursive: true });
    await copyFile(m.file, path.join("public", "uploads", "products", p.code, `up-${hash}${ext}`));
    await prisma.productImage.update({ where: { id: first.id }, data: { url } });
  }
  console.log(`${APPLY ? "applied" : "would apply"}: ${done}, skipped (no image row): ${skipped}, not found in DB: ${codes.length - products.length}`);
  if (APPLY) await writeFile(path.join(DIR, "revert.json"), JSON.stringify(revert, null, 1));
}
main().then(() => process.exit(0)).catch((e) => { console.error(e); process.exit(1); });
