import { ImapFlow } from "imapflow";
import { simpleParser } from "mailparser";
import nodemailer from "nodemailer";
import MailComposer from "nodemailer/lib/mail-composer";

/**
 * Access to the shop's official mailbox (info@gotridperfume.cz, Zoner/Zmail) for the mail agent: read the inbox over
 * IMAP, send replies over SMTP and file them into "Odeslané" so they look like the owner's own mail.
 *
 * Env: MAIL_IMAP_HOST (default imap.zoner.com), MAIL_IMAP_PORT (993), MAIL_IMAP_USER, MAIL_IMAP_PASSWORD,
 *      MAIL_SMTP_HOST (default smtp.zoner.com), MAIL_SMTP_PORT (465), MAIL_SMTP_USER, MAIL_SMTP_PASSWORD.
 */

export const LOOKBACK_DAYS = 4;
const OWN_ADDRESSES = ["info@gotridperfume.cz", "objednavky@gotridperfume.cz"];

export function isMailboxConfigured(): boolean {
  return Boolean(process.env.MAIL_IMAP_USER && process.env.MAIL_IMAP_PASSWORD);
}

function newImapClient(): ImapFlow {
  return new ImapFlow({
    host: process.env.MAIL_IMAP_HOST || "imap.zoner.com",
    port: Number(process.env.MAIL_IMAP_PORT || 993),
    secure: true,
    auth: { user: process.env.MAIL_IMAP_USER!, pass: process.env.MAIL_IMAP_PASSWORD! },
    logger: false,
  });
}

export interface IncomingMail {
  messageId: string;
  fromEmail: string;
  fromName: string | null;
  subject: string;
  text: string;
  date: Date;
  inReplyTo: string | null;
  references: string | null;
  /** Mailing lists, auto-replies and our own addresses: never answered by the agent. */
  automatic: boolean;
}

// Quoted history starts at one of these markers; the customer's own words are everything before it.
const QUOTE_MARKERS = [
  /\n\s*Dne [^\n]{0,80}napsal/i,
  /\n\s*On [^\n]{0,80}wrote:/i,
  /\n\s*-{3,}\s*Původní e-?mail\s*-{3,}/i,
  /\n\s*-{3,}\s*Original Message/i,
  /\n\s*Od:\s/,
  /\n\s*>/,
];

export function stripQuoted(text: string): string {
  let cut = text.length;
  for (const marker of QUOTE_MARKERS) {
    const m = marker.exec(text);
    if (m && m.index < cut) cut = m.index;
  }
  return text.slice(0, cut).replace(/\r/g, "").replace(/\n{3,}/g, "\n\n").trim().slice(0, 2000);
}

const stripBrackets = (id: string | undefined | null) => (id ?? "").trim();

/** Message-IDs we have already replied to (from the Sent folder), so hand-written replies are never answered twice. */
export async function readAnsweredIds(client: ImapFlow, sentFolder: string, since: Date): Promise<Set<string>> {
  const answered = new Set<string>();
  const lock = await client.getMailboxLock(sentFolder);
  try {
    const uids = (await client.search({ since }, { uid: true })) || [];
    if (uids.length === 0) return answered;
    for await (const msg of client.fetch(uids, { uid: true, envelope: true }, { uid: true })) {
      const irt = stripBrackets(msg.envelope?.inReplyTo);
      if (irt) answered.add(irt);
    }
  } finally {
    lock.release();
  }
  return answered;
}

async function findSentFolder(client: ImapFlow): Promise<string> {
  const boxes = await client.list();
  return boxes.find((b) => b.specialUse === "\\Sent")?.path ?? "Sent";
}

/**
 * Reads the inbox: returns every message of the last LOOKBACK_DAYS whose Message-ID is not in `known`, oldest first,
 * plus the set of Message-IDs already answered from the Sent folder.
 */
export async function readInbox(known: Set<string>, limit: number): Promise<{ mails: IncomingMail[]; answered: Set<string> }> {
  const client = newImapClient();
  await client.connect();
  try {
    const since = new Date(Date.now() - LOOKBACK_DAYS * 24 * 3600 * 1000);
    const answered = await readAnsweredIds(client, await findSentFolder(client), since);

    const mails: IncomingMail[] = [];
    const lock = await client.getMailboxLock("INBOX");
    try {
      const uids = (await client.search({ since }, { uid: true })) || [];
      const fresh: number[] = [];
      if (uids.length > 0) {
        for await (const msg of client.fetch(uids, { uid: true, envelope: true }, { uid: true })) {
          const id = stripBrackets(msg.envelope?.messageId);
          if (id && !known.has(id)) fresh.push(msg.uid);
        }
      }
      for (const uid of fresh.slice(0, limit)) {
        const msg = await client.fetchOne(String(uid), { uid: true, source: true }, { uid: true });
        if (!msg || !msg.source) continue;
        const parsed = await simpleParser(msg.source);
        const messageId = stripBrackets(parsed.messageId);
        if (!messageId) continue;
        const from = parsed.from?.value?.[0];
        const fromEmail = (from?.address ?? "").toLowerCase();
        const autoSubmitted = String(parsed.headers.get("auto-submitted") ?? "").toLowerCase();
        const automatic =
          !fromEmail ||
          OWN_ADDRESSES.includes(fromEmail) ||
          /no-?reply|mailer-daemon|postmaster|bounce/i.test(fromEmail) ||
          parsed.headers.has("list-unsubscribe") ||
          (autoSubmitted !== "" && autoSubmitted !== "no");
        mails.push({
          messageId,
          fromEmail,
          fromName: from?.name || null,
          subject: parsed.subject ?? "",
          text: stripQuoted(parsed.text ?? ""),
          date: parsed.date ?? new Date(),
          inReplyTo: stripBrackets(parsed.inReplyTo) || null,
          references: Array.isArray(parsed.references) ? parsed.references.join(" ") : (parsed.references ?? null),
          automatic,
        });
      }
    } finally {
      lock.release();
    }
    mails.sort((a, b) => a.date.getTime() - b.date.getTime());
    return { mails, answered };
  } finally {
    await client.logout().catch(() => undefined);
  }
}

export interface OutgoingReply {
  to: string;
  subject: string;
  text: string;
  inReplyTo: string;
  references: string | null;
}

/** Sends the reply from info@ over SMTP and files a copy into the Sent folder. Returns the new Message-ID. */
export async function sendReply(reply: OutgoingReply): Promise<string> {
  const user = process.env.MAIL_SMTP_USER;
  const pass = process.env.MAIL_SMTP_PASSWORD;
  if (!user || !pass) throw new Error("MAIL_SMTP_USER / MAIL_SMTP_PASSWORD nejsou nastaveny.");
  const port = Number(process.env.MAIL_SMTP_PORT || 465);
  const transport = nodemailer.createTransport({
    host: process.env.MAIL_SMTP_HOST || "smtp.zoner.com",
    port,
    secure: port === 465,
    auth: { user, pass },
  });

  const mail = {
    from: { name: "Gotrid Perfume", address: "info@gotridperfume.cz" },
    to: reply.to,
    subject: reply.subject,
    text: reply.text,
    inReplyTo: reply.inReplyTo,
    references: [reply.references, reply.inReplyTo].filter(Boolean).join(" "),
  };
  const raw = await new MailComposer(mail).compile().build();
  const info = await transport.sendMail({ envelope: { from: "info@gotridperfume.cz", to: [reply.to] }, raw });

  try {
    const client = newImapClient();
    await client.connect();
    try {
      await client.append(await findSentFolder(client), raw, ["\\Seen"]);
    } finally {
      await client.logout().catch(() => undefined);
    }
  } catch (err) {
    console.error("[mail-agent] reply sent but could not be filed into Sent", err);
  }
  return String(info.messageId ?? "");
}
