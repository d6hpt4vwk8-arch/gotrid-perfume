import Link from "next/link";
import { prisma } from "@/lib/prisma";
import { undoPurchaseBatch } from "@/lib/admin/actions/purchasing";
import { getSupplierOrders } from "@/lib/purchasing/tamda-list";
import { SUPPLIERS, isSupplierKey, type SupplierKey } from "@/lib/purchasing/suppliers";
import { SupplierOrderPicker } from "@/components/admin/tamda-order-picker";

// Orders waiting for goods, one tab per supplier. The owner ticks what he wants to buy now. Tamda gets a CSV
// (EAN,Quantity for "Objednávka z CSV"); for Palacio and Arôme the list is copied or filled into their cart at order time.
// After ordering he marks the orders so nothing is bought twice.
export const dynamic = "force-dynamic";

export default async function AdminPurchasePage({ searchParams }: { searchParams: Promise<{ dodavatel?: string }> }) {
  const { dodavatel } = await searchParams;
  const supplier: SupplierKey = isSupplierKey(dodavatel) ? dodavatel : "tamda";
  const { label } = SUPPLIERS[supplier];
  const orders = await getSupplierOrders(supplier);
  const batches = await prisma.orderItem.groupBy({
    by: ["purchaseBatch"],
    where: { purchaseBatch: { startsWith: `${supplier}-` }, purchasedAt: { gte: new Date(Date.now() - 21 * 24 * 3600 * 1000) } },
    _count: { _all: true },
    _max: { purchasedAt: true },
    orderBy: { _max: { purchasedAt: "desc" } },
    take: 6,
  });

  return (
    <div className="flex flex-col gap-5">
      <h1 className="text-2xl font-bold text-ink">Nákup zboží</h1>
      <nav className="flex gap-2 text-sm">
        {(Object.keys(SUPPLIERS) as SupplierKey[]).map((k) => (
          <Link
            key={k}
            href={`/admin/nakup-tamda?dodavatel=${k}`}
            className={`rounded-sm border px-3 py-1 ${k === supplier ? "border-ink bg-ink text-white" : "border-line bg-white text-ink"}`}
          >
            {SUPPLIERS[k].label}
          </Link>
        ))}
      </nav>
      {supplier === "tamda" ? (
        <ol className="list-decimal pl-5 text-xs text-accent-2">
          <li>Zaškrtněte objednávky, které chcete nakoupit teď, a klikněte na «Vytvořit CSV pro vybrané».</li>
          <li>Nahrajte CSV na tamdaexpress.eu → Objednávka z CSV. Tamda u každého EAN ukáže min. a max. množství, zkontrolujte řádky s min. větším než 1.</li>
          <li>Objednejte u Tamdy a teprve potom klikněte na «Označit vybrané jako objednáno».</li>
        </ol>
      ) : (
        <ol className="list-decimal pl-5 text-xs text-accent-2">
          <li>Seznam se tu jen sbírá a nevyprší. Košík u dodavatele plňte až ve chvíli, kdy objednáváte.</li>
          <li>Zaškrtněte objednávky a zkopírujte seznam, podle něj naplňte košík dodavatele.</li>
          <li>Po odeslání objednávky klikněte na «Označit vybrané jako objednáno».</li>
        </ol>
      )}

      {orders.length === 0 ? (
        <p className="text-sm text-accent-2">{label}: nic k nákupu. Všechny čekající objednávky jsou kryté vlastním skladem nebo už objednané.</p>
      ) : (
        <SupplierOrderPicker key={supplier} supplier={supplier} orders={orders} />
      )}

      {batches.length > 0 && (
        <section className="flex flex-col gap-2 text-sm">
          <h2 className="font-semibold text-ink">Naposledy označeno jako objednáno</h2>
          {batches.map((b) => (
            <form key={b.purchaseBatch} action={undoPurchaseBatch.bind(null, b.purchaseBatch!)} className="flex flex-wrap items-center gap-3">
              <span className="text-accent-2">
                {b._max.purchasedAt?.toLocaleString("cs-CZ", { day: "numeric", month: "numeric", hour: "2-digit", minute: "2-digit" })} · {b._count._all} řádků
              </span>
              <button type="submit" className="text-xs underline hover:text-ink">Vrátit zpět</button>
            </form>
          ))}
        </section>
      )}
    </div>
  );
}
