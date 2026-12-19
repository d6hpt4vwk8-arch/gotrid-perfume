"use client";

import { useMemo, useState, useTransition } from "react";
import { markSupplierOrdered } from "@/lib/admin/actions/purchasing";
import { SUPPLIERS, type SupplierKey } from "@/lib/purchasing/suppliers";

export interface PickerLine {
  itemId: string;
  productId: string;
  ean: string | null;
  name: string;
  qty: number;
  minQty: number | null;
  unitCost: number;
  warnings: string[];
}
export interface PickerOrder {
  number: string;
  customer: string;
  createdAt: string;
  shipping: string;
  payment: string;
  lines: PickerLine[];
  otherSupplierLines: number;
}

const money = (n: number) => `${Math.round(n).toLocaleString("cs-CZ")} Kč`;

export function SupplierOrderPicker({ supplier, orders }: { supplier: SupplierKey; orders: PickerOrder[] }) {
  const { label, minOrder, freeShippingFrom, pricesWithVat } = SUPPLIERS[supplier];
  const vat = pricesWithVat ? "s DPH" : "bez DPH";
  const [copied, setCopied] = useState(false);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [pending, start] = useTransition();

  const chosen = useMemo(() => orders.filter((o) => selected.has(o.number)), [orders, selected]);
  const summary = useMemo(() => {
    const byProduct = new Map<string, { ean: string | null; name: string; qty: number; minQty: number | null; unitCost: number }>();
    for (const o of chosen)
      for (const l of o.lines) {
        const cur = byProduct.get(l.productId);
        if (cur) cur.qty += l.qty;
        else byProduct.set(l.productId, { name: l.name, qty: l.qty, minQty: l.minQty, unitCost: l.unitCost, ean: l.ean });
      }
    let units = 0;
    let total = 0;
    let noEan = 0;
    let surplusCost = 0;
    const list: string[] = [];
    const raised: { name: string; qty: number; min: number; surplus: number }[] = [];
    for (const v of byProduct.values()) {
      // The supplier raises a quantity below its minimum to the minimum — the CSV and the copied list carry that value.
      const orderQty = Math.max(v.qty, v.minQty ?? 1);
      units += orderQty;
      total += orderQty * v.unitCost;
      if (!v.ean) noEan++;
      surplusCost += (orderQty - v.qty) * v.unitCost;
      list.push(`${v.ean ?? "bez EAN"};${orderQty};${v.name}`);
      if (orderQty > v.qty) raised.push({ name: v.name, qty: v.qty, min: orderQty, surplus: orderQty - v.qty });
    }
    return { products: byProduct.size, units, total, noEan, raised, surplusCost, list: list.join("\n") };
  }, [chosen]);

  const toggle = (n: string) =>
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(n)) next.delete(n);
      else next.add(n);
      return next;
    });
  const csvHref = `/api/admin/nakup-tamda/csv?orders=${encodeURIComponent([...selected].join(","))}`;
  const goal = freeShippingFrom ?? minOrder ?? 0;
  const pct = goal ? Math.min(100, Math.round((summary.total / goal) * 100)) : 0;

  return (
    <div className="flex flex-col gap-4">
      <section className="sticky top-0 z-10 flex flex-col gap-2 rounded-sm border border-line bg-white p-4 shadow-sm">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <div className="text-lg font-semibold text-ink">
            {chosen.length} objednávek · {summary.products} produktů · {summary.units} ks · {money(summary.total)} {vat}
          </div>
          <div className="flex gap-3 text-xs">
            <button type="button" className="underline" onClick={() => setSelected(new Set(orders.map((o) => o.number)))}>
              Vybrat vše
            </button>
            <button type="button" className="underline" onClick={() => setSelected(new Set())}>
              Zrušit výběr
            </button>
          </div>
        </div>
        <div>
          <div className="h-2 w-full overflow-hidden rounded-full bg-neutral-100">
            <div className="h-full bg-ink" style={{ width: `${pct}%` }} />
          </div>
          <div className="mt-1 text-xs text-accent-2">
            {minOrder !== null && (summary.total >= minOrder ? `Minimum ${money(minOrder)} splněno. ` : `Do minimální objednávky ${money(minOrder)} zbývá ${money(minOrder - summary.total)}. `)}
            {freeShippingFrom === null
              ? "Hranice dopravy zdarma zatím není ověřená."
              : summary.total >= freeShippingFrom
                ? `Nad ${money(freeShippingFrom)}: doprava zdarma.`
                : `Do dopravy zdarma zbývá ${money(freeShippingFrom - summary.total)}.`}
          </div>
        </div>
        {summary.raised.length > 0 && (
          <div className="rounded-sm border border-amber-300 bg-amber-50 p-2 text-sm text-amber-900">
            <div className="font-medium">
              {label} má minimum: objedná se víc, než kolik je v objednávkách (navíc za {money(summary.surplusCost)})
            </div>
            <ul className="mt-1 list-disc pl-5 text-xs">
              {summary.raised.map((r) => (
                <li key={r.name}>
                  {r.name}: potřeba {r.qty}, min. {r.min}, objednáte {r.min}, <b>navíc {r.surplus}</b> (půjdou na vlastní sklad)
                </li>
              ))}
            </ul>
          </div>
        )}
        {summary.noEan > 0 && <p className="text-sm text-amber-800">{summary.noEan} produktů nemá EAN, objednejte je ručně.</p>}
        <div className="flex flex-wrap items-center gap-3">
          {supplier !== "tamda" ? (
            <button
              type="button"
              disabled={chosen.length === 0}
              className="rounded-sm bg-ink px-4 py-1.5 text-sm font-medium text-white hover:opacity-90 disabled:bg-neutral-200 disabled:text-neutral-500"
              onClick={async () => {
                try {
                  await navigator.clipboard.writeText(summary.list);
                  setCopied(true);
                  setTimeout(() => setCopied(false), 2000);
                } catch {
                  window.prompt("Zkopírujte seznam:", summary.list);
                }
              }}
            >
              {copied ? "Zkopírováno" : "Kopírovat seznam (EAN;ks;název)"}
            </button>
          ) : chosen.length > 0 ? (
            <a href={csvHref} className="rounded-sm bg-ink px-4 py-1.5 text-sm font-medium text-white hover:opacity-90">
              Vytvořit CSV pro vybrané
            </a>
          ) : (
            <span className="rounded-sm bg-neutral-200 px-4 py-1.5 text-sm font-medium text-neutral-500">Vytvořit CSV pro vybrané</span>
          )}
          <button
            type="button"
            disabled={chosen.length === 0 || pending}
            className="rounded-sm border border-ink px-4 py-1.5 text-sm font-medium text-ink disabled:opacity-40"
            onClick={() => {
              if (!window.confirm(`Označit ${chosen.length} objednávek jako objednané (${label})? Zmizí ze seznamu.`)) return;
              start(async () => {
                await markSupplierOrdered(supplier, [...selected]);
                setSelected(new Set());
              });
            }}
          >
            {pending ? "Ukládám…" : "Označit vybrané jako objednáno"}
          </button>
        </div>
      </section>

      <div className="flex flex-col gap-2">
        {orders.map((o) => {
          const on = selected.has(o.number);
          const sub = o.lines.reduce((s, l) => s + l.qty * l.unitCost, 0);
          return (
            <label key={o.number} className={`flex cursor-pointer gap-3 rounded-sm border p-3 ${on ? "border-ink bg-neutral-50" : "border-line bg-white"}`}>
              <input type="checkbox" checked={on} onChange={() => toggle(o.number)} className="mt-1 h-4 w-4 shrink-0" />
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <div className="font-semibold text-ink">
                    {o.number} <span className="font-normal text-accent-2">· {o.customer} · {new Date(o.createdAt).toLocaleDateString("cs-CZ", { day: "numeric", month: "numeric" })}</span>
                  </div>
                  <div className="text-sm text-accent-2">{money(sub)}</div>
                </div>
                <div className="text-xs text-accent-2">
                  {o.shipping} · {o.payment === "CASH_ON_DELIVERY" ? "dobírka" : o.payment === "CARD" ? "karta" : "převod"}
                  {o.otherSupplierLines > 0 && <span className="text-amber-800"> · + {o.otherSupplierLines} ř. od jiných dodavatelů</span>}
                </div>
                <ul className="mt-1 text-sm">
                  {o.lines.map((l) => (
                    <li key={l.itemId} className="flex justify-between gap-3">
                      <span className="min-w-0 truncate">
                        <b>{l.qty}×</b> {l.name}
                        {l.minQty !== null && l.minQty > l.qty && <span className="text-xs text-amber-800"> · min. {l.minQty}</span>}
                        {l.warnings.map((w) => (
                          <span key={w} className="text-xs text-amber-800"> · {w}</span>
                        ))}
                      </span>
                      <span className="shrink-0 text-xs text-accent-2">{l.ean ?? "–"}</span>
                    </li>
                  ))}
                </ul>
              </div>
            </label>
          );
        })}
      </div>
    </div>
  );
}
