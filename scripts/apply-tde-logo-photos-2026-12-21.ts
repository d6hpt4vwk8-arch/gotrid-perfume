// 31 Tamda products carried the Tamda Express logo as their photo. Real photos: Tamda's product pages (added after our
// import) and, for two Candle-lite candles where Tamda shows a wrong jar, candle-lite.com.
//   npx tsx --env-file=.env scripts/apply-tde-logo-photos-2026-12-21.ts --files   write public/uploads + map (no DB change)
//   (commit + push the files)
//   npx tsx --env-file=.env scripts/apply-tde-logo-photos-2026-12-21.ts --db      switch the products to the new photos
//   npx tsx --env-file=.env scripts/apply-tde-logo-photos-2026-12-21.ts --revert  restore the logo file
import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";
import { prisma } from "../src/lib/prisma";

const SRC = "/private/tmp/claude-501/s/785259974163/scratchpad";
const MAP = "ops/snapshots/tde-logo-photos-2026-12-21.json"; // [{ code, imageId, before, after }]
type Row = { code: string; imageId: string; before: string; after: string };

const FROM_MAKER: Record<string, string> = { "TDE-880420": `${SRC}/cl880420.png`, "TDE-880418": `${SRC}/cl880418.png` };

const white = "#ffffff";

const EXTRA = [
  // farmacosmo.it packshot (Tamda's own photo of this bottle is a blank white square)
  { code: "TDE-815553", old: "4d12f290ce5e-0.jpg", make: () => sharp(`${SRC}/img2/tesori/farmacosmo.jpg`).jpeg({ quality: 85 }).toBuffer() },
  // e-menessaptieka.lv packshot of the single 13 ml ampoule, centred on a square
  {
    code: "GVS-11978",
    old: "flat-0c5b3d9c9b.jpg",
    make: async () => {
      const bottle = await sharp(`${SRC}/img2/cp1/menes.png`).resize({ height: 1100 }).png().toBuffer();
      return sharp({ create: { width: 1200, height: 1200, channels: 3, background: white } }).composite([{ input: bottle }]).jpeg({ quality: 85 }).toBuffer();
    },
  },
  // Our 77 Kč item is one sheet: cut the front pouch out of the maker's box-set picture.
  {
    code: "GVS-255811",
    old: "78db9260592c-0.jpg",
    make: async () => {
      const cover = await sharp({ create: { width: 381, height: 21, channels: 3, background: white } }).png().toBuffer();
      const painted = await sharp("public/uploads/products/GVS-255811/78db9260592c-0.jpg").composite([{ input: cover, left: 339, top: 491 }]).png().toBuffer();
      const pouch = await sharp(painted).extract({ left: 339, top: 491, width: 523, height: 729 }).png().toBuffer();
      return sharp({ create: { width: 820, height: 820, channels: 3, background: white } }).composite([{ input: pouch }]).jpeg({ quality: 88 }).toBuffer();
    },
  },
];

async function main() {
  const mode = process.argv[2];
  if (mode === "--files") {
    const list: { code: string }[] = JSON.parse(await readFile(`${SRC}/logo32.json`, "utf8"));
    const rows: Row[] = [];
    for (const { code } of list) {
      const src = FROM_MAKER[code] ?? `${SRC}/tdephotos/${code}.jpg`;
      if (!existsSync(src)) { console.log("no photo:", code); continue; }
      const img = await prisma.productImage.findFirstOrThrow({ where: { product: { code }, url: { endsWith: ".svg" } } });
      const buf = await sharp(await readFile(src)).flatten({ background: "#ffffff" }).resize(1000, 1000, { fit: "inside", withoutEnlargement: true }).jpeg({ quality: 82 }).toBuffer();
      const file = `${createHash("sha1").update(buf).digest("hex").slice(0, 12)}-0.jpg`;
      await mkdir(path.join("public/uploads/products", code), { recursive: true });
      await writeFile(path.join("public/uploads/products", code, file), buf);
      rows.push({ code, imageId: img.id, before: img.url, after: `/uploads/products/${code}/${file}` });
    }
    // Three more images Merchant rejected or that were unusable: blank white, box set shown for a single mask, 33x178.
    for (const e of EXTRA) {
      const img = await prisma.productImage.findFirstOrThrow({ where: { product: { code: e.code }, url: { endsWith: e.old } } });
      const buf = await e.make();
      const file = `${createHash("sha1").update(buf).digest("hex").slice(0, 12)}-0.jpg`;
      await mkdir(path.join("public/uploads/products", e.code), { recursive: true });
      await writeFile(path.join("public/uploads/products", e.code, file), buf);
      rows.push({ code: e.code, imageId: img.id, before: img.url, after: `/uploads/products/${e.code}/${file}` });
    }
    await writeFile(MAP, JSON.stringify(rows, null, 1));
    console.log("files written:", rows.length);
    return;
  }
  if (mode === "--db" || mode === "--revert") {
    const rows: Row[] = JSON.parse(await readFile(MAP, "utf8"));
    for (const r of rows) await prisma.productImage.update({ where: { id: r.imageId }, data: { url: mode === "--db" ? r.after : r.before } });
    console.log(mode, rows.length);
    return;
  }
  console.log("use --files, --db or --revert");
}

main().finally(() => prisma.$disconnect());
