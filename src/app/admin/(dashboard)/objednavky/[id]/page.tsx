import { supplierTag } from "@/lib/admin/supplier-tag";
import Link from "next/link";
import { notFound } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { formatPrice, formatEurAmount } from "@/lib/format";
import { getSettings } from "@/lib/settings.server";
import { SHIPPING_LABELS, PAYMENT_LABELS, getShippingCost } from "@/lib/shipping";
import { getPaymentFee } from "@/lib/payment-fee";
import { unitCost } from "@/lib/cost-of-goods";
import { ShippingIcon } from "@/components/shipping-icons";
import { ORDER_STATUS_LABELS } from "@/lib/orders/status-labels";
import { emailInvoice, updateOrderStatus } from "@/lib/admin/actions/orders";
import { getCustomerReputationMap } from "@/lib/customer-reputation";

export default async function AdminOrderDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const order = await prisma.order.findUnique({
    where: { id },
    include: {
      customer: true,
      items: {
        include: { product: { include: { images: { take: 1, orderBy: { sortOrder: "asc" } } } } },
      },
    },
  });
  if (!order) notFound();
  const reputation = (await getCustomerReputationMap([order.email])).get(order.email);
  const awaitingPayment = order.paymentMethod === "CARD" && order.status === "NEW";

  const settings = await getSettings();
  // Cost of goods (VAT included while we are not a VAT payer, see cost-of-goods.ts) uses each product's *current* purchasePrice — OrderItem
  // doesn't snapshot it at sale time, so this is only exact when that price
  // hasn't changed since. A gift item and one with no matched product (a
  // deleted/renamed SKU) both cost us nothing to source here — as good as
  // this can do without a real historical cost record.
  let estimatedCost = 0; // part of costOfGoods that is a 50 %-of-price guess because the product has no purchasePrice
  const costOfGoods = order.items.reduce((sum, item) => {
    if (item.isGift || !item.product) return sum;
    const { cost, estimated } = unitCost(item.product, item.unitPrice);
    if (estimated) estimatedCost += cost * item.qty;
    return sum + cost * item.qty;
  }, 0);
  // Own-stock share of the goods on this order (gifts excluded): units and value at the selling price.
  const ownStockLines = order.items
    .filter((i) => !i.isGift)
    .reduce(
      (acc, i) => {
        const own = Math.min(i.ownStockTaken, i.qty);
        const price = Number(i.unitPrice);
        return {
          units: acc.units + own,
          totalUnits: acc.totalUnits + i.qty,
          revenue: acc.revenue + own * price,
          totalRevenue: acc.totalRevenue + i.qty * price,
        };
      },
      { units: 0, totalUnits: 0, revenue: 0, totalRevenue: 0 },
    );
  const shippingCost = getShippingCost(order.shippingMethod, settings, order.shippingCountry, order.paymentMethod);
  const paymentFee = getPaymentFee(order.paymentMethod, Number(order.total), order.shippingCountry, settings);
  const netProfit = Number(order.total) - costOfGoods - shippingCost - paymentFee;

  return (
    <div className="flex max-w-3xl flex-col gap-6">
      {awaitingPayment && (
        <div className="rounded-sm border border-red-300 bg-red-50 p-4 text-sm font-medium text-red-800">
          ⚠ Platba kartou zatím nebyla potvrzena. Nevyřizujte a neodesílejte tuto objednávku,
          dokud stav nezmění na „Zaplacená“ — pokud zákazník platbu nedokončí, objednávka se do
          2 hodin automaticky zruší a sklad se uvolní.
        </div>
      )}
      {order.giftSticker && (
        <div className="rounded-sm border border-pink-300 bg-pink-50 p-4 text-sm text-pink-900">
          <span className="block font-semibold">🎁 Dárek: nalepit štítek s přáním na obal</span>
          <p className="mt-1 whitespace-pre-wrap">
            {order.customerNote ? `Text z poznámky: ${order.customerNote}` : "Zákazník nenapsal text přání, napište mu před odesláním."}
          </p>
        </div>
      )}
      {order.customerNote && (
        <div className="rounded-sm border border-amber-300 bg-amber-50 p-4 text-sm text-amber-900">
          <span className="block font-semibold">📝 Poznámka zákazníka</span>
          <p className="mt-1 whitespace-pre-wrap">{order.customerNote}</p>
        </div>
      )}
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-bold text-ink">Objednávka {order.number}</h1>
        <div className="flex items-center gap-4">
          {(order.shippingMethod === "ZASILKOVNA" || order.shippingMethod === "ZASILKOVNA_HD") && (
            <a
              href={`/api/admin/orders/${order.id}/label`}
              target="_blank"
              rel="noreferrer"
              className="text-sm font-medium underline"
            >
              Štítek Zásilkovna (PDF)
            </a>
          )}
          {order.shippingMethod === "BALIKOVNA" && (
            <a
              href={`/api/admin/orders/${order.id}/balikovna-label`}
              target="_blank"
              rel="noreferrer"
              className="text-sm font-medium underline"
            >
              Štítek Balíkovna (PDF)
            </a>
          )}
          {(order.shippingMethod === "GLS" || order.shippingMethod === "GLS_MISTO") && (
            <a
              href={`/api/admin/orders/${order.id}/gls-label`}
              target="_blank"
              rel="noreferrer"
              className="text-sm font-medium underline"
            >
              Štítek GLS (PDF)
            </a>
          )}
          <a
            href={`/api/orders/${order.number}/faktura`}
            target="_blank"
            rel="noreferrer"
            className="text-sm font-medium underline"
          >
            Faktura (PDF)
          </a>
          <form action={emailInvoice.bind(null, order.id)}>
            <button type="submit" className="text-sm font-medium underline">
              Poslat fakturu e-mailem
            </button>
          </form>
          {order.status === "REFUNDED" && (
            <a
              href={`/api/admin/orders/${order.id}/dobropis`}
              target="_blank"
              rel="noreferrer"
              className="text-sm font-medium text-red-700 underline"
            >
              Dobropis (PDF)
            </a>
          )}
        </div>
      </div>

      <div className="grid grid-cols-2 gap-6 rounded-sm border border-line bg-white p-4 text-sm">
        <div className="flex flex-col gap-1">
          <span className="text-xs font-semibold uppercase text-accent-2">Zákazník</span>
          <span>
            {order.firstName} {order.lastName}
            {reputation?.risk && (
              <span title="Má zrušenou/vrácenou objednávku" className="ml-1.5">
                😠
              </span>
            )}
            {reputation?.repeat && (
              <span title="Stálý zákazník (2+ objednávky)" className="ml-1.5">
                😊
              </span>
            )}
          </span>
          <span>{order.email}</span>
          <span>{order.phone}</span>
          {order.companyName && (
            <span className="mt-1 text-xs text-accent-2">
              Na firmu: {order.companyName}, IČO {order.ico}
              {order.dic ? `, DIČ ${order.dic}` : ""}
            </span>
          )}
          {order.trafficSource && (
            <span className="text-xs text-accent-2">Zdroj: {order.trafficSource}</span>
          )}
        </div>
        <div className="flex flex-col gap-1">
          <span className="text-xs font-semibold uppercase text-accent-2">Doprava a platba</span>
          <span className="flex items-center gap-2">
            <ShippingIcon method={order.shippingMethod} />
            {SHIPPING_LABELS[order.shippingMethod]}
          </span>
          <span>{PAYMENT_LABELS[order.paymentMethod]}</span>
          {order.pickupPointId && (
            <span>Výdejní místo: {order.pickupPointName ?? order.pickupPointId}</span>
          )}
          {order.shippingStreet && (
            <span>
              {order.shippingStreet}, {order.shippingPostalCode} {order.shippingCity}
            </span>
          )}
        </div>
      </div>

      <div className="rounded-sm border border-line bg-white p-4">
        <span className="mb-2 block text-xs font-semibold uppercase text-accent-2">
          Položky
        </span>
        <ul className="flex flex-col divide-y divide-line text-sm">
          {order.items.map((item) => {
            const image = item.product?.images[0];
            const thumb = image ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={image.url}
                alt=""
                className="h-12 w-12 shrink-0 rounded-sm border border-line object-cover"
              />
            ) : (
              <div className="h-12 w-12 shrink-0 rounded-sm border border-line bg-line/30" />
            );
            const details = (
              <span className="flex flex-col">
                <span>
                  {item.name}
                  {item.isGift && <span className="font-semibold text-ok"> — DÁREK</span>} × {item.qty}
                </span>
                {(() => {
                  const tag = item.isGift ? null : supplierTag(item.product?.code, item.product?.stockFallback);
                  if (!tag) return null;
                  return (
                    <span className="mt-0.5 flex items-center gap-1.5 text-xs">
                      <span title={tag.name} className={`rounded px-1.5 py-0.5 font-semibold ${tag.className}`}>
                        {tag.abbr}
                      </span>
                      <span className="text-accent-2">{tag.name}</span>
                      {item.purchasedAt && <span className="text-green-800">✓ objednáno</span>}
                    </span>
                  );
                })()}
                {item.ean && <span className="text-xs text-accent-2">EAN: {item.ean}</span>}
                {!item.isGift && item.ownStockTaken > 0 && (
                  <span className="mt-0.5 text-xs font-medium text-green-800">
                    🏠 Z vlastního skladu: {Math.min(item.ownStockTaken, item.qty)} z {item.qty} ks
                    {item.ownStockTaken < item.qty && ` · ${item.qty - item.ownStockTaken} ks od dodavatele`}
                  </span>
                )}
              </span>
            );
            return (
              <li key={item.id} className="flex items-center justify-between gap-3 py-2">
                {item.productId ? (
                  <Link
                    href={`/admin/produkty/${item.productId}`}
                    target="_blank"
                    className="flex min-w-0 flex-1 items-center gap-3 hover:underline"
                  >
                    {thumb}
                    {details}
                  </Link>
                ) : (
                  <span className="flex min-w-0 flex-1 items-center gap-3">
                    {thumb}
                    {details}
                  </span>
                )}
                <span className="shrink-0">{formatPrice(Number(item.unitPrice) * item.qty)}</span>
              </li>
            );
          })}
        </ul>
        {ownStockLines.units > 0 && (
          <div className="mt-2 rounded-sm bg-green-50 px-3 py-2 text-xs text-green-900">
            🏠 Vlastní sklad: {ownStockLines.units} z {ownStockLines.totalUnits} ks · zboží za {formatPrice(ownStockLines.revenue)} z{" "}
            {formatPrice(ownStockLines.totalRevenue)} ({Math.round((ownStockLines.revenue / (ownStockLines.totalRevenue || 1)) * 100)} % hodnoty zboží)
          </div>
        )}
        <div className="mt-3 flex flex-col gap-1 border-t border-line pt-3 text-sm">
          <div className="flex justify-between text-accent-2">
            <span>Doprava</span>
            <span>{formatPrice(order.shippingPrice)}</span>
          </div>
          {Number(order.codSurcharge) > 0 && (
            <div className="flex justify-between text-accent-2">
              <span>Příplatek za dobírku</span>
              <span>{formatPrice(order.codSurcharge)}</span>
            </div>
          )}
          {Number(order.discountAmount) > 0 && (
            <div className="flex justify-between text-green-700">
              <span>Sleva {order.couponCode && `(${order.couponCode})`}</span>
              <span>−{formatPrice(order.discountAmount)}</span>
            </div>
          )}
          <div className="flex justify-between font-semibold">
            <span>Celkem</span>
            <span>{formatPrice(order.total)}</span>
          </div>
          {order.chargedCurrency === "EUR" && order.chargedAmount && (
            <div className="flex justify-between text-accent-2">
              <span>Klientovi naúčtováno (online platba)</span>
              <span>{formatEurAmount(order.chargedAmount)}</span>
            </div>
          )}
        </div>
      </div>

      <div className="rounded-sm border border-line bg-white p-4">
        <span className="mb-2 block text-xs font-semibold uppercase text-accent-2">
          Čistý zisk
        </span>
        <div className="flex flex-col gap-1 text-sm">
          <div className="flex justify-between">
            <span>Tržba (celkem od zákazníka)</span>
            <span>{formatPrice(order.total)}</span>
          </div>
          <div className="flex justify-between text-accent-2">
            <span>
              Náklady na zboží (nákup s DPH)
              {estimatedCost > 0 && (
                <span className="ml-2 rounded-sm bg-amber-100 px-1.5 py-0.5 text-xs font-semibold text-amber-800">
                  z toho odhad {formatPrice(estimatedCost)} (50 % ceny, chybí nákupní cena)
                </span>
              )}
            </span>
            <span>−{formatPrice(costOfGoods)}</span>
          </div>
          <div className="flex justify-between text-accent-2">
            <span>Skutečné náklady na dopravu ({SHIPPING_LABELS[order.shippingMethod]})</span>
            <span>−{formatPrice(shippingCost)}</span>
          </div>
          {paymentFee > 0 && (
            <div className="flex justify-between text-accent-2">
              <span>Poplatek platební brány (karta)</span>
              <span>−{formatPrice(paymentFee)}</span>
            </div>
          )}
          <div className="mt-1 flex justify-between border-t border-line pt-1 font-semibold">
            <span>Čistý zisk</span>
            <span className={netProfit >= 0 ? "text-ok" : "text-red-600"}>
              {formatPrice(netProfit)}
            </span>
          </div>
        </div>
        <p className="mt-2 text-xs text-accent-2">
          Poplatek za platbu kartou se počítá z Nastavení (% + pevná částka, zvlášť CZ a SK). Náklady na zboží počítány z aktuální nákupní ceny
          produktu (ne z ceny v době objednávky).
        </p>
      </div>

      <div className="rounded-sm border border-line bg-white p-4">
        <span className="mb-2 block text-xs font-semibold uppercase text-accent-2">Stav</span>
        <form action={updateOrderStatus.bind(null, order.id)} className="flex flex-wrap items-center gap-3">
          <select
            name="status"
            defaultValue={order.status}
            className="rounded-sm border border-line px-3 py-2 text-sm"
          >
            {Object.entries(ORDER_STATUS_LABELS).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
          <input
            name="trackingNumber"
            placeholder="Sledovací číslo zásilky"
            defaultValue={order.trackingNumber ?? ""}
            className="rounded-sm border border-line px-3 py-2 text-sm"
          />
          {(order.shippingMethod === "ZASILKOVNA" ||
            order.shippingMethod === "ZASILKOVNA_HD" ||
            order.shippingMethod === "GLS" ||
            order.shippingMethod === "GLS_MISTO") && (
            <label className="flex items-center gap-2 text-sm text-accent-2">
              Váha (kg)
              <input
                name="weight"
                type="number"
                step="0.1"
                min="0.1"
                defaultValue={order.weight.toString()}
                className="w-20 rounded-sm border border-line px-3 py-2 text-sm"
              />
            </label>
          )}
          <button
            type="submit"
            className="rounded-sm bg-ink px-4 py-2 text-sm font-medium text-white hover:bg-accent"
          >
            Uložit
          </button>
        </form>
        {order.packetaId && (
          <p className="mt-3 text-xs text-accent-2">Packeta ID zásilky: {order.packetaId}</p>
        )}
        {order.balikovnaParcelCode && (
          <p className="mt-3 text-xs text-accent-2">Balíkovna kód zásilky: {order.balikovnaParcelCode}</p>
        )}
        {order.glsParcelNumber && (
          <p className="mt-3 text-xs text-accent-2">GLS ID zásilky: {order.glsParcelNumber}</p>
        )}
      </div>
    </div>
  );
}
