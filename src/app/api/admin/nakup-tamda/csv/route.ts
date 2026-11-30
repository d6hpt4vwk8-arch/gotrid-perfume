import { NextRequest, NextResponse } from "next/server";
import { ADMIN_COOKIE_NAME, verifySessionToken } from "@/lib/admin-auth";
import { getTamdaOrders, tamdaCsv } from "@/lib/purchasing/tamda-list";

export const dynamic = "force-dynamic";

// CSV for Tamda's "Objednávka z CSV" page (EAN,Quantity) for the orders given in ?orders=GT…,GT… . Admin only.
export async function GET(req: NextRequest) {
  if (!(await verifySessionToken(req.cookies.get(ADMIN_COOKIE_NAME)?.value))) {
    return NextResponse.json({ error: "Neautorizováno." }, { status: 401 });
  }
  const numbers = (req.nextUrl.searchParams.get("orders") ?? "").split(",").map((n) => n.trim()).filter(Boolean);
  if (numbers.length === 0) return NextResponse.json({ error: "Nejsou vybrané žádné objednávky." }, { status: 400 });
  const orders = await getTamdaOrders(numbers);
  return new NextResponse(tamdaCsv(orders), {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="tamda-objednavka-${new Date().toISOString().slice(0, 10)}.csv"`,
    },
  });
}
