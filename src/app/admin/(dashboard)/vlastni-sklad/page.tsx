import Link from "next/link";
import { prisma } from "@/lib/prisma";
import { formatPrice } from "@/lib/format";
import { unitCost } from "@/lib/cost-of-goods";
import { OwnStockQuickInput } from "@/components/admin/own-stock-quick-input";

const VELOCITY_WINDOW_DAYS = 60;

export default async function OwnStockPage() {
  const since = new Date(Date.now() - VELOCITY_WINDOW_DAYS * 24 * 60 * 60 * 1000);

  const [products, soldRows] = await Promise.all([
    prisma.product.findMany({
      where: { ownStock: { gt: 0 } },
      select: {
        id: true,
        name: true,
        slug: true,
        ean: true,
        ownStock: true,
        stock: true,
        purchasePrice: true,
        vatRate: true,
        price: true,
        brand: { select: { name: true } },
      },
    }),
    prisma.orderItem.groupBy({
      by: ["productId"],
      where: {
        order: { createdAt: { gte: since }, status: { notIn: ["CANCELLED"] } },
        productId: { not: null },
      },
      _sum: { qty: true },
    }),
  ]);

  const soldByProductId = new Map(soldRows.map((r) => [r.productId, r._sum.qty ?? 0]));

  // Days of runway at the current 60-day sales pace — the whole point of
  // this page: surface what's about to run out first, not just list
  // everything alphabetically. No recent sales at all means "unknown", not
  // "infinite" — sorts last rather than implying it's safe.
  const rows = products
    .map((p) => {
      const sold60d = soldByProductId.get(p.id) ?? 0;
      const dailyVelocity = sold60d / VELOCITY_WINDOW_DAYS;
      const daysRemaining = dailyVelocity > 0 ? p.ownStock / dailyVelocity : null;
      // Same cost as the profit figures: purchase price incl. VAT while we are not a VAT payer; a missing one is
      // estimated as 50 % of the selling price and flagged.
      const { cost, estimated } = unitCost(p);
      const stockValue = cost * p.ownStock;
      return { ...p, sold60d, daysRemaining, stockValue, unitCostValue: cost, estimated };
    })
    .sort((a, b) => {
      if (a.daysRemaining === null && b.daysRemaining === null) return b.ownStock - a.ownStock;
      if (a.daysRemaining === null) return 1;
      if (b.daysRemaining === null) return -1;
      return a.daysRemaining - b.daysRemaining;
    });

  // What's actually tied up in own-stock goods at cost — not the same as
  // their retail value, and not `stock` (dropship, never paid for yet).
  const totalStockValue = rows.reduce((sum, p) => sum + p.stockValue, 0);
  const estimatedValue = rows.reduce((sum, p) => sum + (p.estimated ? p.stockValue : 0), 0);
  const estimatedCount = rows.filter((p) => p.estimated).length;

  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-bold text-ink">Vlastní sklad ({rows.length})</h1>
        <div className="text-right">
          <div className="text-xs uppercase text-accent-2">Zamrzlé peníze ve skladu</div>
          <div className="text-2xl font-bold text-ink">{formatPrice(totalStockValue)}</div>
          {estimatedCount > 0 && (
            <div className="text-xs font-semibold text-amber-800">
              z toho odhad {formatPrice(estimatedValue)} ({estimatedCount} položek bez nákupní ceny, 50 % z prodejní)
            </div>
          )}
        </div>
      </div>
      <p className="text-sm text-accent-2">
        Produkty, které fyzicky máme u sebe (pole „Vlastní sklad“ na kartě produktu) — na
        rozdíl od „Sklad“, které jen odráží dostupnost u dodavatele. Tyto produkty se zároveň
        zobrazují přednostně na webu (hlavní stránka, kategorie, podobné produkty, košík).
        Součet vpravo nahoře je nákupní cena × počet kusů přes všechny tyto produkty — kolik
        peněz je reálně vázáno v tom, co už máme koupené a ležící u sebe. Nákupní cena je s DPH (jako v zisku objednávek); kde chybí, počítá se odhad 50 % z prodejní ceny (žlutě).
      </p>

      <div className="overflow-x-auto rounded-sm border border-line bg-white">
        <table className="w-full min-w-[900px] text-sm">
          <thead className="border-b border-line bg-white text-left text-xs uppercase text-accent-2">
            <tr>
              <th className="px-3 py-2">Produkt</th>
              <th className="px-3 py-2">EAN</th>
              <th className="px-3 py-2">Vlastní sklad</th>
              <th className="px-3 py-2">Sklad (dodavatel)</th>
              <th className="px-3 py-2">Prodáno za {VELOCITY_WINDOW_DAYS} dní</th>
              <th className="px-3 py-2">Vydrží</th>
              <th className="px-3 py-2">Nákupní cena</th>
              <th className="px-3 py-2">Hodnota skladem</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((p) => (
              <tr key={p.id} className="border-b border-line last:border-0 hover:bg-white">
                <td className="px-3 py-2">
                  <Link href={`/admin/produkty/${p.id}`} className="font-medium hover:underline">
                    {p.name}
                  </Link>
                  {p.brand && <div className="text-xs text-accent-2">{p.brand.name}</div>}
                </td>
                <td className="px-3 py-2 font-mono text-xs text-accent-2">{p.ean ?? "—"}</td>
                <td className="px-3 py-2">
                  <OwnStockQuickInput productId={p.id} initialValue={p.ownStock} />
                </td>
                <td className="px-3 py-2 text-accent-2">{p.stock} ks</td>
                <td className="px-3 py-2">{p.sold60d} ks</td>
                <td className="px-3 py-2">
                  {p.daysRemaining === null ? (
                    <span className="text-accent-2">bez nedávného prodeje</span>
                  ) : p.daysRemaining <= 14 ? (
                    <span className="font-medium text-red-600">
                      ~{Math.round(p.daysRemaining)} dní — brzy dojde
                    </span>
                  ) : (
                    <span>~{Math.round(p.daysRemaining)} dní</span>
                  )}
                </td>
                <td className={`px-3 py-2 ${p.estimated ? "text-amber-800" : ""}`}>
                  {p.estimated ? "~" : ""}
                  {formatPrice(p.unitCostValue)}
                  {p.estimated && <div className="text-xs">odhad</div>}
                </td>
                <td className={`px-3 py-2 font-medium ${p.estimated ? "text-amber-800" : ""}`}>
                  {p.estimated ? "~" : ""}
                  {formatPrice(p.stockValue)}
                </td>
              </tr>
            ))}
            {rows.length === 0 && (
              <tr>
                <td colSpan={8} className="px-3 py-6 text-center text-accent-2">
                  Zatím žádný produkt nemá vyplněný vlastní sklad. Nastavte ho na kartě
                  produktu (pole „Vlastní sklad (ks)“).
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
