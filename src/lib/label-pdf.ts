import { degrees, PDFDocument } from "pdf-lib";

const MM = 72 / 25.4;
// The owner's thermal roll: 100 × 150 mm (4 × 6"), portrait.
const PAGE_W = 100 * MM;
const PAGE_H = 150 * MM;
const PADDING = 2 * MM;
const MAX_UPSCALE = 1.25;

// GLS's "Connect" label is a 148 × 97 mm *landscape* page. Printed on a 100 × 150 mm portrait roll it has to be
// rotated by the browser/driver, and because it is a couple of mm bigger than the roll's printable area the
// browser's "100 %" scale pushes the overflow onto a second, blank label. Re-draw every GLS label onto an exact
// 100 × 150 mm portrait page (landscape sources rotated, scaled to fit with a small margin) so the page size
// equals the paper and nothing is left to rotate, scale or spill. The stored original is never touched.
export async function fitLabelTo100x150(pdf: Buffer | Uint8Array): Promise<Uint8Array> {
  const src = await PDFDocument.load(pdf, { ignoreEncryption: true });
  const out = await PDFDocument.create();
  for (const srcPage of src.getPages()) {
    const emb = await out.embedPage(srcPage);
    const landscape = emb.width > emb.height;
    const rw = landscape ? emb.height : emb.width; // size after rotation
    const rh = landscape ? emb.width : emb.height;
    const scale = Math.min((PAGE_W - 2 * PADDING) / rw, (PAGE_H - 2 * PADDING) / rh, MAX_UPSCALE);
    const page = out.addPage([PAGE_W, PAGE_H]);
    if (landscape) {
      // Rotated 90° counter-clockwise about (x, y): the embedded page then spans x-h*s..x and y..y+w*s.
      page.drawPage(emb, {
        x: (PAGE_W + rw * scale) / 2,
        y: (PAGE_H - rh * scale) / 2,
        xScale: scale,
        yScale: scale,
        rotate: degrees(90),
      });
    } else {
      page.drawPage(emb, {
        x: (PAGE_W - rw * scale) / 2,
        y: (PAGE_H - rh * scale) / 2,
        xScale: scale,
        yScale: scale,
      });
    }
  }
  return out.save();
}
