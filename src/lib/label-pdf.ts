import { PDFArray, PDFDocument, PDFName, PDFRef, degrees } from "pdf-lib";

const MM = 72 / 25.4;
// The owner's thermal roll: 100 × 150 mm (4 × 6"), portrait.
const PAGE_W = 100 * MM;
const PAGE_H = 150 * MM;
const PADDING = 2 * MM;
const MAX_UPSCALE = 1.25;

// GLS's "Connect" label is a 148 × 97 mm *landscape* page. Printed on a 100 × 150 mm portrait roll it has to be
// rotated by the browser/driver, and because it is a couple of mm bigger than the roll's printable area the
// browser's "100 %" scale pushes the overflow onto a second, blank label. Re-draw every label onto an exact
// 100 × 150 mm portrait page (landscape sources rotated, scaled to fit with a small margin) so the page size
// equals the paper and nothing is left to rotate, scale or spill. The stored original is never touched.
//
// The page content is NOT decoded or re-embedded (pdf-lib's embedPage choked with "Invalid header in flate stream"
// on about half of the stored GLS labels). Instead the original page is copied as is and its content stream is wrapped
// in a transformation matrix (rotate + scale + move), with the page box set to 100 × 150 mm. If anything at all goes
// wrong, the original PDF is returned unchanged, so a label can always be printed.
export async function fitLabelTo100x150(pdf: Buffer | Uint8Array): Promise<Uint8Array> {
  try {
    return await transform(pdf);
  } catch (err) {
    console.error("[label-pdf] could not fit label to 100x150, returning the original", err);
    return pdf instanceof Uint8Array ? pdf : new Uint8Array(pdf);
  }
}

async function transform(pdf: Buffer | Uint8Array): Promise<Uint8Array> {
  const src = await PDFDocument.load(pdf, { ignoreEncryption: true });
  const out = await PDFDocument.create();
  const pages = await out.copyPages(src, src.getPageIndices());

  for (const page of pages) {
    if (page.getRotation().angle % 360 !== 0) throw new Error("rotated source page");
    const box = page.getMediaBox();
    const w = box.width;
    const h = box.height;
    const landscape = w > h;
    const rw = landscape ? h : w; // size after rotation
    const rh = landscape ? w : h;
    const scale = Math.min((PAGE_W - 2 * PADDING) / rw, (PAGE_H - 2 * PADDING) / rh, MAX_UPSCALE);

    // x' = a·u + c·v + e, y' = b·u + d·v + f, where (u, v) is the point relative to the source box origin.
    const matrix = landscape
      ? // rotated 90° counter-clockwise, then centred
        [0, scale, -scale, 0, (PAGE_W + rw * scale) / 2, (PAGE_H - w * scale) / 2]
      : [scale, 0, 0, scale, (PAGE_W - w * scale) / 2, (PAGE_H - h * scale) / 2];
    const n = (x: number) => x.toFixed(4);
    const prefix = `q ${matrix.map(n).join(" ")} cm 1 0 0 1 ${n(-box.x)} ${n(-box.y)} cm\n`;

    wrapContent(out, page.node, prefix, "\nQ\n");
    page.setMediaBox(0, 0, PAGE_W, PAGE_H);
    page.setCropBox(0, 0, PAGE_W, PAGE_H);
    page.setRotation(degrees(0));
    out.addPage(page);
  }
  return out.save();
}

/** Puts `prefix` before and `suffix` after the page's existing content streams without decoding them. */
function wrapContent(doc: PDFDocument, leaf: ReturnType<PDFDocument["getPages"]>[number]["node"], prefix: string, suffix: string) {
  const ctx = doc.context;
  const raw = (text: string): PDFRef => ctx.register(ctx.stream(text));
  const existing = leaf.get(PDFName.of("Contents"));
  const refs: PDFRef[] = [];
  const resolved = existing instanceof PDFRef ? ctx.lookup(existing) : existing;
  if (resolved instanceof PDFArray) {
    for (let i = 0; i < resolved.size(); i++) {
      const item = resolved.get(i);
      if (item instanceof PDFRef) refs.push(item);
      else throw new Error("inline content stream");
    }
  } else if (existing instanceof PDFRef) {
    refs.push(existing);
  } else if (existing !== undefined) {
    throw new Error("unexpected Contents");
  }
  leaf.set(PDFName.of("Contents"), ctx.obj([raw(prefix), ...refs, raw(suffix)]));
}
