import { prisma } from "@/lib/prisma";
import { isMailboxConfigured } from "@/lib/mail/mailbox";
import { dismissMail, sendMailDraft } from "@/lib/admin/actions/mail";

// Customer mail read from info@ by the mail agent (cron every 30 min, src/lib/mail). Drafted replies wait here for the
// owner's "Odeslat"; the few safe "where is my parcel" answers go out on their own and are listed below as history.
export const dynamic = "force-dynamic";

const CATEGORY_LABEL: Record<string, string> = {
  PARCEL_STATUS: "Kde je zásilka",
  STORNO: "Storno",
  REFUND: "Vrácení peněz",
  COMPLAINT: "Reklamace / stížnost",
  ADDRESS_CHANGE: "Změna údajů",
  OTHER: "Jiné",
};

const fmt = (d: Date) => d.toLocaleString("cs-CZ", { day: "numeric", month: "numeric", hour: "2-digit", minute: "2-digit" });

export default async function AdminMailPage() {
  const [pending, history, errors] = await Promise.all([
    prisma.inboundMail.findMany({ where: { status: "DRAFTED" }, orderBy: { receivedAt: "asc" } }),
    prisma.inboundMail.findMany({ where: { status: { in: ["AUTO_SENT", "SENT", "DISMISSED"] } }, orderBy: { updatedAt: "desc" }, take: 25 }),
    prisma.inboundMail.findMany({ where: { status: "ERROR" }, orderBy: { createdAt: "desc" }, take: 5 }),
  ]);

  return (
    <div className="flex flex-col gap-6">
      <h1 className="text-2xl font-bold text-ink">
        Pošta {pending.length > 0 && <span className="text-base font-normal text-accent-2">({pending.length} čeká na odpověď)</span>}
      </h1>

      {!isMailboxConfigured() && (
        <p className="rounded-sm border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">
          Schránka není připojená: nastavte MAIL_IMAP_USER a MAIL_IMAP_PASSWORD (a MAIL_SMTP_*) ve Vercelu.
        </p>
      )}

      {pending.length === 0 && <p className="text-sm text-accent-2">Nic nečeká na odpověď.</p>}

      {pending.map((m) => (
        <section key={m.id} className="flex flex-col gap-3 rounded-sm border border-line bg-white p-4">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <div>
              <div className="font-semibold text-ink">
                {m.fromName ? `${m.fromName} ` : ""}
                <span className="font-normal text-accent-2">&lt;{m.fromEmail}&gt;</span>
              </div>
              <div className="text-sm text-accent-2">
                {m.subject} · {fmt(m.receivedAt)}
              </div>
            </div>
            <div className="flex flex-wrap gap-2 text-xs">
              {m.category && <span className="rounded-full bg-neutral-100 px-2 py-0.5 text-ink">{CATEGORY_LABEL[m.category] ?? m.category}</span>}
              {m.orderNumber && <span className="rounded-full bg-neutral-100 px-2 py-0.5 text-ink">{m.orderNumber}</span>}
              {/\[DOPLNIT/i.test(m.draftBody ?? "") && (
                <span className="rounded-full bg-amber-100 px-2 py-0.5 font-medium text-amber-800">chybí rozhodnutí</span>
              )}
            </div>
          </div>

          <blockquote className="whitespace-pre-wrap border-l-2 border-line pl-3 text-sm text-accent-2">{m.bodyText || "(prázdná zpráva)"}</blockquote>

          {m.statusNote && <p className="text-xs text-accent-2">Proč ne automaticky: {m.statusNote}</p>}

          <details className="text-xs text-accent-2">
            <summary className="cursor-pointer">Ověřená fakta k objednávce</summary>
            <pre className="mt-2 overflow-x-auto whitespace-pre-wrap">{JSON.stringify(m.facts, null, 1)}</pre>
          </details>

          <form action={sendMailDraft.bind(null, m.id)} className="flex flex-col gap-2">
            <input name="subject" defaultValue={m.draftSubject ?? `Re: ${m.subject}`} className="rounded-sm border border-line px-2 py-1.5 text-sm" />
            <textarea name="body" defaultValue={m.draftBody ?? ""} rows={9} className="rounded-sm border border-line px-2 py-1.5 font-mono text-sm" />
            <div className="flex gap-2">
              <button type="submit" className="rounded-sm bg-ink px-4 py-1.5 text-sm font-medium text-white hover:opacity-90">
                Odeslat
              </button>
            </div>
          </form>
          <form action={dismissMail.bind(null, m.id)}>
            <button type="submit" className="text-sm text-accent-2 underline hover:text-ink">
              Zahodit (neodpovídat)
            </button>
          </form>
        </section>
      ))}

      {errors.length > 0 && (
        <section className="rounded-sm border border-red-200 bg-red-50 p-3 text-sm text-red-900">
          <div className="font-semibold">Zprávy, které se nepodařilo zpracovat</div>
          <ul className="mt-1 list-disc pl-5">
            {errors.map((e) => (
              <li key={e.id}>
                {e.fromEmail}: {e.subject} — {e.statusNote}
              </li>
            ))}
          </ul>
        </section>
      )}

      {history.length > 0 && (
        <section className="overflow-x-auto rounded-sm border border-line bg-white">
          <table className="w-full min-w-[640px] text-sm">
            <thead className="border-b border-line text-left text-xs uppercase text-accent-2">
              <tr>
                <th className="px-3 py-2">Kdy</th>
                <th className="px-3 py-2">Od</th>
                <th className="px-3 py-2">Předmět</th>
                <th className="px-3 py-2">Stav</th>
              </tr>
            </thead>
            <tbody>
              {history.map((m) => (
                <tr key={m.id} className="border-b border-line last:border-0 align-top">
                  <td className="whitespace-nowrap px-3 py-2 text-accent-2">{fmt(m.sentAt ?? m.updatedAt)}</td>
                  <td className="px-3 py-2">{m.fromEmail}</td>
                  <td className="px-3 py-2">{m.subject}</td>
                  <td className="whitespace-nowrap px-3 py-2">
                    {m.status === "AUTO_SENT" ? "Odesláno automaticky" : m.status === "SENT" ? "Odesláno" : "Zahozeno"}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}
    </div>
  );
}
