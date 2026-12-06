// Stock, wholesale price and minimum quantity sync for Trade Concept (product code prefix TCN-).
//
// Source: the personal XML feed from the B2B account (menu "Můj XML feed"): one <product> per item with <ean>,
// <availability> (pieces; 100 means "plenty"), <price> (ex VAT, our price), <vat> and <min_amount>. The feed URL
// carries a private token, so it lives only in the TC_FEED_URL env var — never in code or logs.
import { XMLParser } from "fast-xml-parser";
import { prisma } from "@/lib/prisma";
import { logAdminActivity } from "@/lib/admin/activity-log";
import { notifyStockAlerts } from "@/lib/stock-alerts";
import { createSupplierLogRecorder } from "@/lib/sync/supplier-stock-log";

const CODE_PREFIX = "TCN-";
// The owner's markup for this supplier (2026-11-23): 50 % on cost incl. VAT. Applied only when the wholesale price
// RISES, so prices the owner lowered by hand are not overwritten by a quiet day.
const MARKUP = 1.5;
// A truncated or broken feed must not zero the catalogue.
const MIN_FEED_PRODUCTS = 1000;
const MAX_PLAUSIBLE_UNAVAILABLE_SHARE = 0.4;

export interface TcFeedRow {
  stock: number;
  /** Our wholesale price ex VAT; null when the feed has none. */
  price: number | null;
  minQty: number;
}

export function parseTcFeed(xml: string): Map<string, TcFeedRow> {
  const parser = new XMLParser({ parseTagValue: false, isArray: (name) => name === "product" });
  const doc = parser.parse(xml) as { products?: { product?: Record<string, unknown>[] } };
  const out = new Map<string, TcFeedRow>();
  for (const p of doc.products?.product ?? []) {
    const ean = String(p.ean ?? "").trim();
    if (!/^\d{8,14}$/.test(ean)) continue;
    const price = Number(String(p.price ?? "").replace(",", "."));
    const stock = Math.floor(Number(p.availability));
    const minQty = Math.max(1, Math.round(Number(p.min_amount) || 1));
    if (!Number.isFinite(stock)) continue;
    // Less on the shelf than the minimum we are allowed to order = we cannot buy it.
    out.set(ean, { stock: stock >= minQty ? stock : 0, price: Number.isFinite(price) && price > 0 ? price : null, minQty });
  }
  return out;
}

/** The parsed feed, or null when TC_FEED_URL is not set. Throws when the request fails or the feed looks truncated. */
export async function loadTcFeed(): Promise<Map<string, TcFeedRow> | null> {
  const url = process.env.TC_FEED_URL;
  if (!url) return null;
  // Errors must not echo the URL (it contains the account token).
  const res = await fetch(url, { signal: AbortSignal.timeout(120_000) }).catch(() => {
    throw new Error("Trade Concept feed: request failed");
  });
  if (!res.ok) throw new Error(`Trade Concept feed: HTTP ${res.status}`);
  const feed = parseTcFeed(await res.text());
  if (feed.size < MIN_FEED_PRODUCTS) throw new Error(`Trade Concept feed has only ${feed.size} products (expected over ${MIN_FEED_PRODUCTS})`);
  return feed;
}

export interface TcSyncResult {
  configured: boolean;
  feedProducts: number;
  checked: number;
  /** Our TCN- products the feed no longer lists (stock set to 0). */
  missing: number;
  updated: { code: string; name: string; from: number; to: number }[];
  purchaseUpdated: number;
  priceRaised: { code: string; name: string; from: number; to: number }[];
  aborted?: string;
}

export async function syncTradeConceptStock(dryRun = false): Promise<TcSyncResult> {
  const result: TcSyncResult = { configured: false, feedProducts: 0, checked: 0, missing: 0, updated: [], purchaseUpdated: 0, priceRaised: [] };
  const feed = await loadTcFeed();
  if (!feed) return result;
  result.configured = true;
  result.feedProducts = feed.size;

  const eanOf = (p: { ean: string | null; code: string }) => p.ean ?? p.code.slice(CODE_PREFIX.length);
  // The feed is keyed by EAN. Items Trade Concept sells under an internal code without an EAN (some candles, aroma lamps)
  // cannot be matched, so the sync leaves them alone instead of treating them as "gone from the feed".
  const products = (await prisma.product.findMany({ where: { code: { startsWith: CODE_PREFIX } } })).filter((p) => /^\d{8,14}$/.test(eanOf(p)));
  result.checked = products.length;
  const unavailable = products.filter((p) => (feed.get(eanOf(p))?.stock ?? 0) === 0).length;
  if (products.length >= 50 && unavailable / products.length > MAX_PLAUSIBLE_UNAVAILABLE_SHARE) {
    result.aborted = `${unavailable} of ${products.length} products would be unavailable — nothing written`;
    return result;
  }

  const stockLog = await createSupplierLogRecorder();

  for (const product of products) {
    const row = feed.get(eanOf(product));
    if (!row) result.missing++;
    const supplierStock = row?.stock ?? 0;
    const oldPurchase = Number(product.purchasePrice);
    const newPurchase = row?.price ?? null;
    const purchaseChanged = newPurchase !== null && Math.abs(newPurchase - oldPurchase) > oldPurchase * 0.01;
    const vatFactor = 1 + Number(product.vatRate) / 100;
    const floor = purchaseChanged && newPurchase! > oldPurchase ? Math.round(newPurchase! * vatFactor * MARKUP) : 0;
    // Units we hold ourselves were bought at their own cost and are priced by hand.
    const raise = floor > 0 && product.ownStock === 0 && Number(product.price) < floor;
    const newMin = row ? (row.minQty > 1 ? row.minQty : null) : product.supplierMinQty;
    const minChanged = newMin !== product.supplierMinQty;
    // Our own units stay sellable whatever the supplier says.
    const target = Math.max(supplierStock, product.ownStock);
    const stockChanged = target !== product.stock;

    stockLog.record(product.id, supplierStock, purchaseChanged ? newPurchase! : oldPurchase);
    if (stockChanged) result.updated.push({ code: product.code, name: product.name, from: product.stock, to: target });
    if (purchaseChanged) result.purchaseUpdated++;
    if (raise) result.priceRaised.push({ code: product.code, name: product.name, from: Number(product.price), to: floor });
    if (dryRun || (!stockChanged && !purchaseChanged && !raise && !minChanged)) continue;

    const updated = await prisma.product.update({
      where: { id: product.id },
      data: {
        ...(stockChanged ? { stock: target } : {}),
        ...(purchaseChanged ? { purchasePrice: newPurchase! } : {}),
        ...(minChanged ? { supplierMinQty: newMin } : {}),
        ...(raise
          ? { price: floor, ...(product.compareAtPrice !== null && Number(product.compareAtPrice) <= floor ? { compareAtPrice: null } : {}) }
          : {}),
      },
    });
    if (stockChanged && product.stock <= 0 && target > 0 && updated.visible) {
      void notifyStockAlerts(updated).catch((err) => console.error(`[tc-sync] stock-alert notify failed for ${product.code}`, err));
    }
  }

  if (!dryRun) {
    await stockLog.flush();
    if (result.updated.length > 0 || result.purchaseUpdated > 0) {
      await logAdminActivity({
        action: "product.tradeconcept_sync",
        entityType: "Product",
        detail: `Trade Concept sync: ${result.checked} checked, ${result.updated.length} stock updated, ${result.missing} not in feed, ${result.purchaseUpdated} purchase prices refreshed, ${result.priceRaised.length} sell prices raised to cost × ${MARKUP}`,
      });
    }
  }
  return result;
}
