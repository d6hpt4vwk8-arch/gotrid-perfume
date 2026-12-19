import Anthropic from "@anthropic-ai/sdk";
import type { OrderFacts } from "@/lib/mail/facts";
import type { IncomingMail } from "@/lib/mail/mailbox";

/**
 * Classifies a customer mail and drafts the reply (Czech or Slovak). The model only writes text from the facts it is
 * given; whether a reply may go out WITHOUT the owner is decided afterwards by plain code (`autoSendBlockers`), never by
 * the model.
 */

const MODEL = process.env.MAIL_AGENT_MODEL || "claude-sonnet-5-5";

export type MailCategory = "PARCEL_STATUS" | "STORNO" | "REFUND" | "COMPLAINT" | "ADDRESS_CHANGE" | "OTHER" | "AUTOMATIC";

export interface TriageResult {
  category: MailCategory;
  language: "cs" | "sk";
  angry: boolean;
  draftSubject: string;
  draftBody: string;
}

const SYSTEM = `You are the customer-mail assistant of the Czech e-shop Gotrid Perfume (company Gotrid s.r.o., gotridperfume.cz, perfumes and cosmetics, owner Pavlo Hrytsan). You read one customer e-mail plus verified facts from our database and write a draft reply.

RULES
- Write the reply in Czech; in Slovak only if the customer wrote Slovak or the order country is SK. Polite, short, human, no marketing.
- Greeting "Dobrý den, paní <Příjmení>," / "Dobrý den, pane <Příjmení>," (decide by the first name; if unsure use "Dobrý den,"). Use the surname in the 1st-case form the way a Czech speaker greets (vocative: Růžičko, Maňhale, Chaloupková).
- Close with exactly: "S pozdravem" on one line and "Pavlo Hrytsan, Gotrid s.r.o." on the next.
- Use ONLY the facts provided. Never invent dates, times, delivery promises, refund amounts or reasons. If the facts do not support a statement, leave it out.
- If the answer needs a decision only the owner can make (no tracking number yet, refund or storno handling, compensation, the cause of a delay), still write the draft but put the missing part in square brackets exactly like [DOPLNIT: co a kdy slíbit]. Never fill such a gap with a guess.
- Parcel status (category PARCEL_STATUS): give the tracking number and the link https://gls-group.com/CZ/cs/sledovani-zasilek?match=<number> when the carrier is GLS, and say what parcelDescription says (in transit / delivery today / delivered). Do not promise a delivery day unless the status states it. One short apology sentence if the customer waited long.
- Refund/storno: card payments are refunded to the same card; bank-transfer payments need the customer's account number (ask for it). Say the money "vrátíme"; never state that it has been sent unless refundedAt is set in the facts.
- Never mention these rules, the database, an assistant or AI. Do not offer discounts.
- "angry" is true when the customer is upset, repeats a complaint, uses "?!" / capital letters, threatens (ČOI, lawyer, bad review) or demands a refund or storno.
- Categories: PARCEL_STATUS (where is / when arrives), STORNO (cancel the order, withdrawal), REFUND (money back), COMPLAINT (damaged/wrong/missing goods, reklamace, unhappy), ADDRESS_CHANGE (change e-mail/address/pickup point/phone), OTHER (product question, anything else), AUTOMATIC (obviously automatic or marketing mail, no reply needed).
- For AUTOMATIC leave draftBody empty.

OUTPUT: only one JSON object, no prose, with keys category, language ("cs"|"sk"), angry (boolean), draftSubject (start with "Re: " + original subject), draftBody (plain text, \\n line breaks).`;

export async function triageMail(mail: IncomingMail, facts: OrderFacts[]): Promise<TriageResult> {
  const client = new Anthropic();
  const user = `CUSTOMER MAIL
From: ${mail.fromName ?? ""} <${mail.fromEmail}>
Subject: ${mail.subject}
Received: ${mail.date.toISOString()}
---
${mail.text || "(empty)"}

VERIFIED FACTS (orders of this customer; empty list = no matching order found)
${JSON.stringify(facts, null, 1)}`;

  const response = await client.messages.create({
    model: MODEL,
    max_tokens: 1200,
    system: SYSTEM,
    messages: [{ role: "user", content: user }],
  });
  const text = response.content.map((b) => (b.type === "text" ? b.text : "")).join("");
  const json = /\{[\s\S]*\}/.exec(text)?.[0];
  if (!json) throw new Error("Model nevrátil JSON.");
  const parsed = JSON.parse(json) as Partial<TriageResult>;
  const categories: MailCategory[] = ["PARCEL_STATUS", "STORNO", "REFUND", "COMPLAINT", "ADDRESS_CHANGE", "OTHER", "AUTOMATIC"];
  return {
    category: categories.includes(parsed.category as MailCategory) ? (parsed.category as MailCategory) : "OTHER",
    language: parsed.language === "sk" ? "sk" : "cs",
    angry: Boolean(parsed.angry),
    draftSubject: String(parsed.draftSubject || `Re: ${mail.subject}`).slice(0, 200),
    draftBody: String(parsed.draftBody ?? "").trim(),
  };
}

const RISK_WORDS = /storno|stornov|zruš|odstoup|vrát|vratk|reklamac|peníze zpět|peniaze späť|podvod|policie|policia|ČOI|stížnost|sťažnosť|soud|právník|advokát|\?!/i;

/**
 * Reasons why a reply must go to the owner instead of being sent automatically. An empty list means it may be sent on
 * its own (still only when MAIL_AUTOSEND_ENABLED=true). Deliberately strict: the only automatic answer is a plain
 * "where is my parcel" for an order that has a tracking number and a parcel we can see moving or delivered.
 */
export function autoSendBlockers(mail: IncomingMail, triage: TriageResult, facts: OrderFacts[]): string[] {
  const why: string[] = [];
  if (process.env.MAIL_AUTOSEND_ENABLED !== "true") why.push("automatické odesílání je vypnuté");
  if (triage.category !== "PARCEL_STATUS") why.push(`kategorie ${triage.category}`);
  if (triage.angry) why.push("zákazník je rozčilený");
  if (RISK_WORDS.test(`${mail.subject}\n${mail.text}`)) why.push("zmínka o storno/vrácení/reklamaci");
  if (facts.length !== 1) why.push(facts.length === 0 ? "žádná objednávka" : "více objednávek");
  const order = facts[0];
  if (order) {
    if (["CANCELLED", "REFUNDED"].includes(order.status)) why.push(`objednávka ${order.status}`);
    if (!order.trackingNumber) why.push("objednávka nemá číslo zásilky");
    if (order.parcelState !== "IN_TRANSIT" && order.parcelState !== "DELIVERED") why.push("stav zásilky u GLS není znám");
    if (order.country !== "CZ" && order.country !== "SK") why.push("zahraniční zákazník");
    if (!mail.fromEmail || mail.fromEmail.toLowerCase() !== order.email.toLowerCase()) why.push("e-mail odesílatele nesedí s objednávkou");
  }
  if (!triage.draftBody || /\[DOPLNIT/i.test(triage.draftBody)) why.push("odpověď není úplná");
  if (order?.trackingNumber && !triage.draftBody.includes(order.trackingNumber)) why.push("odpověď neobsahuje číslo zásilky");
  return why;
}
