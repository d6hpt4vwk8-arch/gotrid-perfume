import { prisma } from "@/lib/prisma";
import { SUPPLIERS, type SupplierKey } from "@/lib/purchasing/suppliers";

/**
 * Orders that still need goods from one supplier (see suppliers.ts for the code prefixes): paid or in-processing orders, plus
 * cash-on-delivery orders that are still NEW, without a tracking number. Per order, the lines Tamda has to supply:
 * quantity minus what was taken from our own stock, skipping lines already marked as ordered. A TDE- product sold from a
 * second supplier (stockFallback) belongs to that supplier. The owner picks orders on /admin/nakup-tamda.
 */

export interface TamdaOrderLine {
  itemId: string;
  productId: string;
  ean: string | null;
  name: string;
  qty: number;
  /** Tamda's minimum order quantity for this product (null = none known / 1). */
  minQty: number | null;
  /** Cost per unit, with or without VAT as the supplier shows it (SUPPLIERS[key].pricesWithVat). */
  unitCost: number;
  warnings: string[];
}

export interface TamdaOrder {
  number: string;
  customer: string;
  createdAt: string;
  status: string;
  shipping: string;
  payment: string;
  lines: TamdaOrderLine[];
  /** Lines of this order that come from other suppliers (so a half-covered order is visible). */
  otherSupplierLines: number;
}

export const getTamdaOrders = (only?: string[]) => getSupplierOrders("tamda", only);

export async function getSupplierOrders(key: SupplierKey, only?: string[]): Promise<TamdaOrder[]> {
  const supplier = SUPPLIERS[key];
  const orders = await prisma.order.findMany({
    where: {
      ...(only ? { number: { in: only } } : {}),
      trackingNumber: null,
      OR: [{ status: { in: ["PAID", "PROCESSING"] } }, { status: "NEW", paymentMethod: "CASH_ON_DELIVERY" }],
    },
    orderBy: { createdAt: "asc" },
    select: {
      number: true,
      lastName: true,
      createdAt: true,
      status: true,
      shippingMethod: true,
      paymentMethod: true,
      items: {
        where: { isGift: false },
        select: {
          id: true,
          qty: true,
          ownStockTaken: true,
          purchasedAt: true,
          product: { select: { id: true, code: true, ean: true, name: true, purchasePrice: true, vatRate: true, supplierMinQty: true, stockFallback: true } },
        },
      },
    },
  });

  const out: TamdaOrder[] = [];
  for (const o of orders) {
    const lines: TamdaOrderLine[] = [];
    let other = 0;
    for (const it of o.items) {
      const p = it.product;
      const need = it.qty - Math.min(it.ownStockTaken, it.qty);
      if (!p || need <= 0) continue;
      // A product whose main supplier is out is ordered from the fallback supplier, not by its code prefix.
      const mine = p.stockFallback ? p.stockFallback === supplier.fallback : p.code.startsWith(supplier.prefix);
      if (!mine) {
        if (!it.purchasedAt) other++;
        continue;
      }
      if (it.purchasedAt) continue;
      const warnings: string[] = [];
      if (!p.ean) warnings.push("chybí EAN, nejde do CSV");
      if (Number(p.purchasePrice) <= 0) warnings.push("není nákupní cena");
      // purchasePrice of a fallback product is still Tamda's; the second supplier is estimated at +10 % (as in fallback-stock).
      const cost = Number(p.purchasePrice) * (p.stockFallback ? 1.1 : 1);
      if (p.stockFallback) warnings.push("cena je odhad");
      lines.push({
        itemId: it.id,
        productId: p.id,
        ean: p.ean,
        name: p.name,
        qty: need,
        minQty: p.supplierMinQty,
        unitCost: Math.round(cost * (supplier.pricesWithVat ? 1 + p.vatRate / 100 : 1) * 100) / 100,
        warnings,
      });
    }
    if (lines.length === 0) continue;
    out.push({
      number: o.number,
      customer: o.lastName,
      createdAt: o.createdAt.toISOString(),
      status: o.status,
      shipping: o.shippingMethod,
      payment: o.paymentMethod,
      lines,
      otherSupplierLines: other,
    });
  }
  return out;
}

/**
 * One row per product across the given orders — what goes into Tamda's cart. Tamda raises a quantity below its minimum
 * to the minimum, so `orderQty` is already that value and `surplus` is the extra units that will land in our own stock.
 */
export function aggregateLines(orders: TamdaOrder[]) {
  const byProduct = new Map<string, { ean: string | null; name: string; qty: number; minQty: number | null; unitCost: number }>();
  for (const o of orders) {
    for (const l of o.lines) {
      const cur = byProduct.get(l.productId);
      if (cur) cur.qty += l.qty;
      else byProduct.set(l.productId, { ean: l.ean, name: l.name, qty: l.qty, minQty: l.minQty, unitCost: l.unitCost });
    }
  }
  return [...byProduct.values()].map((l) => {
    const orderQty = Math.max(l.qty, l.minQty ?? 1);
    return { ...l, orderQty, surplus: orderQty - l.qty };
  });
}

/** The CSV Tamda's "Objednávka z CSV" page takes: header + one "EAN,Quantity" row per product (quantity already raised to the minimum). */
export function tamdaCsv(orders: TamdaOrder[]): string {
  const rows = aggregateLines(orders)
    .filter((l) => l.ean)
    .map((l) => `${l.ean},${l.orderQty}`);
  return `EAN,Quantity\n${rows.join("\n")}\n`;
}

/**
 * Tamda CSV for orders ticked in the order list (by order id). No status / tracking / "already ordered" filter: the owner
 * picks the orders himself and deletes what he does not need in Tamda's cart. Lines of other suppliers, own-stock lines
 * and products currently sold from a fallback supplier are left out; lines without EAN are reported in `skipped`.
 */
export async function tamdaCsvForOrderIds(ids: string[]) {
  const orders = await prisma.order.findMany({
    where: { id: { in: ids } },
    select: {
      number: true,
      items: {
        where: { isGift: false },
        select: {
          qty: true,
          ownStockTaken: true,
          product: { select: { id: true, code: true, ean: true, name: true, supplierMinQty: true, stockFallback: true } },
        },
      },
    },
  });
  const byProduct = new Map<string, { ean: string | null; name: string; qty: number; minQty: number | null }>();
  const otherSupplier: string[] = [];
  for (const o of orders) {
    for (const it of o.items) {
      const p = it.product;
      const need = it.qty - Math.min(it.ownStockTaken, it.qty);
      if (!p || need <= 0) continue;
      if (!p.code.startsWith("TDE-") || p.stockFallback) {
        otherSupplier.push(`${o.number}: ${p ? p.name : "?"}`);
        continue;
      }
      const cur = byProduct.get(p.id);
      if (cur) cur.qty += need;
      else byProduct.set(p.id, { ean: p.ean, name: p.name, qty: need, minQty: p.supplierMinQty });
    }
  }
  const rows = [...byProduct.values()].map((l) => ({ ...l, orderQty: Math.max(l.qty, l.minQty ?? 1) }));
  const withEan = rows.filter((r) => r.ean);
  return {
    csv: `EAN,Quantity\n${withEan.map((r) => `${r.ean},${r.orderQty}`).join("\n")}\n`,
    orders: orders.length,
    products: withEan.length,
    skippedNoEan: rows.filter((r) => !r.ean).map((r) => r.name),
    otherSupplier,
  };
}
