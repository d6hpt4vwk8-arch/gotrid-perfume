// Stock sync for products bought directly from Palacio (product code prefix PAL-), matched by EAN.
//
// Source: the XML exports linked in Palacio's B2B portal menu, reachable without login: <SHOPITEM> with <EAN> and
// <STOCK> (pieces in their warehouse). Only stock is synced: the price in the export does not match our wholesale
// price, so purchase and sell prices are left to the owner.
// Palacio goods we buy through Tamda keep their TDE- code and are handled by the Tamda sync.
import { XMLParser } from "fast-xml-parser";
import { prisma } from "@/lib/prisma";
import { logAdminActivity } from "@/lib/admin/activity-log";
import { notifyStockAlerts } from "@/lib/stock-alerts";
import { createSupplierLogRecorder } from "@/lib/sync/supplier-stock-log";

// The two public exports list slightly different items (a Cannabellum serum in stock was only in the second one on
// 2026-11-30), so both are read and the first one wins where both have the product. Prices in them are ignored.
const FEED_URLS = ["https://cml.palacio.cz/feed_cs.xml", "https://cml.palacio.cz/export_cs.xml"];
const CODE_PREFIX = "PAL-";
/** Their stock runs into thousands; showing more than this tells the customer nothing. */
const STOCK_CAP = 100;
// A truncated or broken feed must not zero the products.
const MIN_FEED_PRODUCTS = 150;
const MAX_PLAUSIBLE_UNAVAILABLE_SHARE = 0.4;

export function parsePalacioFeed(xml: string): Map<string, number> {
  const parser = new XMLParser({ parseTagValue: false, isArray: (name) => name === "SHOPITEM" });
  const doc = parser.parse(xml) as { SHOP?: { SHOPITEM?: Record<string, unknown>[] } };
  const out = new Map<string, number>();
  for (const p of doc.SHOP?.SHOPITEM ?? []) {
    const ean = String(p.EAN ?? "").trim();
    const stock = Math.floor(Number(p.STOCK));
    if (!/^\d{8,14}$/.test(ean) || !Number.isFinite(stock)) continue;
    out.set(ean, Math.max(0, Math.min(stock, STOCK_CAP)));
  }
  return out;
}

/** EAN → stock from both exports. Throws when an export fails or looks truncated. */
export async function loadPalacioFeed(): Promise<Map<string, number>> {
  const feed = new Map<string, number>();
  for (const url of FEED_URLS) {
    const res = await fetch(url, { signal: AbortSignal.timeout(60_000) });
    if (!res.ok) throw new Error(`Palacio feed ${url.split("/").pop()}: HTTP ${res.status}`);
    for (const [ean, stock] of parsePalacioFeed(await res.text())) if (!feed.has(ean)) feed.set(ean, stock);
  }
  if (feed.size < MIN_FEED_PRODUCTS) throw new Error(`Palacio feed has only ${feed.size} products (expected over ${MIN_FEED_PRODUCTS})`);
  return feed;
}

export interface PalacioSyncResult {
  feedProducts: number;
  checked: number;
  /** Our PAL- products the feed no longer lists (stock set to 0). */
  missing: { code: string; name: string }[];
  updated: { code: string; name: string; from: number; to: number }[];
  aborted?: string;
}

export async function syncPalacioStock(dryRun = false): Promise<PalacioSyncResult> {
  const feed = await loadPalacioFeed();
  const result: PalacioSyncResult = { feedProducts: feed.size, checked: 0, missing: [], updated: [] };

  const products = await prisma.product.findMany({ where: { code: { startsWith: CODE_PREFIX }, ean: { not: null } } });
  result.checked = products.length;
  const unavailable = products.filter((p) => (feed.get(p.ean!) ?? 0) === 0).length;
  if (products.length >= 20 && unavailable / products.length > MAX_PLAUSIBLE_UNAVAILABLE_SHARE) {
    result.aborted = `${unavailable} of ${products.length} products would be unavailable — nothing written`;
    return result;
  }

  const stockLog = await createSupplierLogRecorder();
  for (const product of products) {
    const listed = feed.get(product.ean!);
    if (listed === undefined) result.missing.push({ code: product.code, name: product.name });
    const supplierStock = listed ?? 0;
    // Our own units stay sellable whatever the supplier says.
    const target = Math.max(supplierStock, product.ownStock);
    stockLog.record(product.id, supplierStock, Number(product.purchasePrice));
    if (target === product.stock) continue;
    result.updated.push({ code: product.code, name: product.name, from: product.stock, to: target });
    if (dryRun) continue;
    const updated = await prisma.product.update({ where: { id: product.id }, data: { stock: target } });
    if (product.stock <= 0 && target > 0 && updated.visible) {
      void notifyStockAlerts(updated).catch((err) => console.error(`[palacio-sync] stock-alert notify failed for ${product.code}`, err));
    }
  }

  if (!dryRun) {
    await stockLog.flush();
    if (result.updated.length > 0) {
      await logAdminActivity({
        action: "product.palacio_sync",
        entityType: "Product",
        detail: `Palacio stock sync: ${result.checked} checked, ${result.updated.length} updated, ${result.missing.length} not in feed`,
      });
    }
  }
  return result;
}
