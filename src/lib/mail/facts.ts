import { prisma } from "@/lib/prisma";
import { getParcelStatuses, GLS_DELIVERED_STATUS_CODES, GLS_RETURNED_STATUS_CODES } from "@/lib/gls";

/** What we know about the order(s) a customer mail is about — the only ground a reply may stand on. */
export interface OrderFacts {
  number: string;
  customerName: string;
  email: string;
  country: string;
  status: string;
  paymentMethod: string;
  shippingMethod: string;
  pickupPoint: string | null;
  total: number;
  createdAt: string;
  items: string[];
  trackingNumber: string | null;
  refundedAt: string | null;
  /** GLS only: DELIVERED | RETURNED | IN_TRANSIT | UNKNOWN (GLS can refuse to show a parcel to our account). */
  parcelState: "DELIVERED" | "RETURNED" | "IN_TRANSIT" | "UNKNOWN" | null;
  parcelDescription: string | null;
}

const ORDER_NUMBER = /GT\d{6}-\d{4}/gi;

export function extractOrderNumbers(...texts: string[]): string[] {
  const found = new Set<string>();
  for (const t of texts) for (const m of t.matchAll(ORDER_NUMBER)) found.add(m[0].toUpperCase());
  return [...found];
}

async function parcelState(parcelNumber: string): Promise<Pick<OrderFacts, "parcelState" | "parcelDescription">> {
  try {
    const status = (await getParcelStatuses([parcelNumber])).get(parcelNumber);
    if (!status) return { parcelState: "UNKNOWN", parcelDescription: null };
    if (GLS_DELIVERED_STATUS_CODES.includes(status.statusCode)) return { parcelState: "DELIVERED", parcelDescription: status.statusDescription };
    if (GLS_RETURNED_STATUS_CODES.includes(status.statusCode)) return { parcelState: "RETURNED", parcelDescription: status.statusDescription };
    return { parcelState: "IN_TRANSIT", parcelDescription: status.statusDescription };
  } catch {
    // "[5] Access denied for this parcel ID" or the rate limit: not knowing is fine, it only blocks auto-sending.
    return { parcelState: "UNKNOWN", parcelDescription: null };
  }
}

/** Orders named in the mail (by number); when none is named, the sender's most recent orders. */
export async function loadOrderFacts(orderNumbers: string[], fromEmail: string): Promise<OrderFacts[]> {
  const orders = await prisma.order.findMany({
    where: orderNumbers.length > 0 ? { number: { in: orderNumbers } } : { email: { equals: fromEmail, mode: "insensitive" } },
    orderBy: { createdAt: "desc" },
    take: 3,
    include: { items: { select: { name: true, qty: true } } },
  });
  const out: OrderFacts[] = [];
  for (const o of orders) {
    const parcel = o.glsParcelNumber ? await parcelState(o.glsParcelNumber) : { parcelState: null, parcelDescription: null };
    out.push({
      number: o.number,
      customerName: `${o.firstName} ${o.lastName}`.trim(),
      email: o.email,
      country: o.shippingCountry,
      status: o.status,
      paymentMethod: o.paymentMethod,
      shippingMethod: o.shippingMethod,
      pickupPoint: o.pickupPointName,
      total: Number(o.total),
      createdAt: o.createdAt.toISOString().slice(0, 10),
      items: o.items.slice(0, 8).map((i) => `${i.qty}× ${i.name.slice(0, 60)}`),
      trackingNumber: o.trackingNumber,
      refundedAt: o.refundedAt ? o.refundedAt.toISOString().slice(0, 10) : null,
      ...parcel,
    });
  }
  return out;
}
