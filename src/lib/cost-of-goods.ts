import { currentSeller } from "@/lib/business-identity";

/**
 * What a unit of stock really cost us. Product.purchasePrice is stored ex-VAT
 * (suppliers' VAT-inclusive prices are divided by 1.21 on import), but a seller
 * that isn't a VAT payer can't reclaim the VAT it pays on purchases — for us
 * it is a real cost. Once the seller is a VAT payer (vatPayer — having a DIČ
 * is not enough, an income-tax-only registration also gets one) the ex-VAT
 * figure is the right one again.
 */
export function purchaseCost(purchasePrice: number | { toString(): string }, vatRate: number): number {
  const net = Number(purchasePrice);
  return currentSeller().vatPayer ? net : net * (1 + vatRate / 100);
}

/** Share of the selling price assumed as cost when a product has no purchasePrice (0). An estimate, not a real cost. */
export const ESTIMATED_COST_SHARE = 0.5;

type CostProduct = { purchasePrice: unknown; vatRate: unknown; price?: unknown };

/**
 * Cost of one unit for profit figures. A product without a purchasePrice (0 / missing) would show a 100 % margin,
 * so its cost is estimated as ESTIMATED_COST_SHARE of the selling price and flagged `estimated: true` so the admin
 * can tell it apart from a real cost. `fallbackPrice` is used when the product row carries no price (e.g. order lines).
 */
export function unitCost(product: CostProduct, fallbackPrice?: unknown): { cost: number; estimated: boolean } {
  const real = Number(product.purchasePrice);
  if (real > 0) return { cost: purchaseCost(real, Number(product.vatRate)), estimated: false };
  const price = Number(product.price ?? fallbackPrice ?? 0);
  return { cost: price * ESTIMATED_COST_SHARE, estimated: true };
}
