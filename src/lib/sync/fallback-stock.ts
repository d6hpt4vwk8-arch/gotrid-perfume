// Second supplier for products we normally buy at Tamda (code prefix TDE-): when Tamda is at 0 but the same EAN is
// in stock at Palacio or Trade Concept, the product stays on sale and `Product.stockFallback` says where to order it
// ("PAL" / "TCN"). Cleared as soon as Tamda has it again or the second supplier runs out.
//
// "Tamda is at 0" is read from the last SupplierStockLog row of the product (what the Tamda sync saw), never from
// `stock`, which this module itself raises.
import { prisma } from "@/lib/prisma";
import { logAdminActivity } from "@/lib/admin/activity-log";
import { notifyStockAlerts } from "@/lib/stock-alerts";
import { loadPalacioFeed } from "@/lib/sync/palacio-stock";
import { loadTcFeed } from "@/lib/sync/trade-concept-stock";

export type FallbackSource = "PAL" | "TCN";

const CAP = 100;
// Do not sell from the second supplier unless the price still leaves at least this much over its cost incl. VAT.
const MIN_MARGIN = 1.15;
// Palacio's export has no price of ours. Bought direct it costs up to ~9 % more than through Tamda (600 ml gels,
// comparison of 2026-11-11), so its cost is estimated from the Tamda cost with this premium.
const PALACIO_PREMIUM = 1.1;

export interface FallbackResult {
  /** Sources whose feed could be read this run; products of an unread source are left as they are. */
  sources: FallbackSource[];
  activated: { code: string; name: string; source: FallbackSource; stock: number }[];
  refreshed: number;
  cleared: { code: string; name: string; source: string }[];
  /** Tamda at 0 and available elsewhere, but the sell price is too low for that supplier's cost. */
  tooCheap: { code: string; name: string; source: FallbackSource; price: number; cost: number }[];
}

export async function applyFallbackStock(dryRun = false): Promise<FallbackResult> {
  const [pal, tc] = await Promise.all([
    loadPalacioFeed().catch((err) => {
      console.error("[fallback-stock] Palacio feed", err);
      return null;
    }),
    loadTcFeed().catch((err) => {
      console.error("[fallback-stock] Trade Concept feed", err);
      return null;
    }),
  ]);
  const result: FallbackResult = { sources: [], activated: [], refreshed: 0, cleared: [], tooCheap: [] };
  if (pal) result.sources.push("PAL");
  if (tc) result.sources.push("TCN");
  if (result.sources.length === 0) return result;

  const eans = [...(pal?.keys() ?? []), ...(tc?.keys() ?? [])];
  const products = await prisma.product.findMany({
    where: { code: { startsWith: "TDE-" }, OR: [{ ean: { in: eans } }, { stockFallback: { not: null } }] },
    include: { supplierStockLogs: { orderBy: { createdAt: "desc" }, take: 1 } },
  });

  for (const product of products) {
    const tamda = product.supplierStockLogs[0]?.supplierStock;
    if (tamda === undefined) continue;
    const current = product.stockFallback;
    // Its feed could not be read this run: keep it (unless Tamda is back, which needs no feed).
    if (current && tamda === 0 && !result.sources.includes(current as FallbackSource)) continue;

    let pick: { source: FallbackSource; stock: number } | null = null;
    if (tamda === 0 && product.ean) {
      const price = Number(product.price);
      const vat = 1 + Number(product.vatRate) / 100;
      const options: { source: FallbackSource; stock: number; cost: number }[] = [];
      const palStock = pal?.get(product.ean) ?? 0;
      if (palStock > 0) options.push({ source: "PAL", stock: palStock, cost: Number(product.purchasePrice) * vat * PALACIO_PREMIUM });
      const tcRow = tc?.get(product.ean);
      if (tcRow && tcRow.stock > 0 && tcRow.price !== null) options.push({ source: "TCN", stock: tcRow.stock, cost: tcRow.price * vat });
      for (const o of options.sort((a, b) => a.cost - b.cost)) {
        if (o.cost > 0 && price >= o.cost * MIN_MARGIN) {
          pick = { source: o.source, stock: Math.min(o.stock, CAP) };
          break;
        }
        result.tooCheap.push({ code: product.code, name: product.name, source: o.source, price, cost: Math.round(o.cost) });
      }
    }

    if (!pick && !current) continue;

    const target = Math.max(pick ? pick.stock : tamda, product.ownStock);
    if (pick) {
      if (current === pick.source && product.stock === target) continue;
      if (current === pick.source) result.refreshed++;
      else result.activated.push({ code: product.code, name: product.name, source: pick.source, stock: target });
    } else {
      result.cleared.push({ code: product.code, name: product.name, source: current! });
    }
    if (dryRun) continue;
    const updated = await prisma.product.update({
      where: { id: product.id },
      // slowerDelivery: the customer is told honestly that this one takes longer.
      data: { stock: target, stockFallback: pick?.source ?? null, slowerDelivery: Boolean(pick) },
    });
    if (product.stock <= 0 && target > 0 && updated.visible) {
      void notifyStockAlerts(updated).catch((err) => console.error(`[fallback-stock] stock-alert notify failed for ${product.code}`, err));
    }
  }

  if (!dryRun && (result.activated.length > 0 || result.cleared.length > 0)) {
    await logAdminActivity({
      action: "product.stock_fallback",
      entityType: "Product",
      detail: `Second supplier: ${result.activated.length} switched on (${result.activated
        .slice(0, 6)
        .map((a) => `${a.code}→${a.source}`)
        .join(", ")}), ${result.cleared.length} switched off`,
    });
  }
  return result;
}
