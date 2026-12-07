import { NextRequest, NextResponse } from "next/server";
import { ADMIN_COOKIE_NAME, verifySessionToken } from "@/lib/admin-auth";
import { tamdaCsvForOrderIds } from "@/lib/purchasing/tamda-list";

export const dynamic = "force-dynamic";

// CSV for Tamda's "Objednávka z CSV" (EAN,Quantity) for the orders ticked in the order list (POST ids=<orderId>,<orderId>).
// A short summary travels in the X-Tamda-Info header (URL-encoded JSON) so the page can tell what was left out.
export async function POST(req: NextRequest) {
  if (!(await verifySessionToken(req.cookies.get(ADMIN_COOKIE_NAME)?.value))) {
    return NextResponse.json({ error: "Neautorizováno." }, { status: 401 });
  }
  const form = await req.formData();
  const ids = String(form.get("ids") ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean)
    .slice(0, 100);
  if (ids.length === 0) return NextResponse.json({ error: "Nejsou vybrané žádné objednávky." }, { status: 400 });
  const r = await tamdaCsvForOrderIds(ids);
  const info = { orders: r.orders, products: r.products, skippedNoEan: r.skippedNoEan, otherSupplier: r.otherSupplier };
  return new NextResponse(r.csv, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="tamda-objednavka-${new Date().toISOString().slice(0, 10)}.csv"`,
      "X-Tamda-Info": encodeURIComponent(JSON.stringify(info)),
    },
  });
}
