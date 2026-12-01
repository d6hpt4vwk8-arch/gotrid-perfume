import { prisma } from "@/lib/prisma";
import { logAdminActivity } from "@/lib/admin/activity-log";
import { SITE_URL } from "@/lib/site";
import { EMAIL_FROM, OWNER_EMAIL, getResendClient, isEmailConfigured } from "@/lib/email/resend";
import { isMailboxConfigured, readInbox, sendReply } from "@/lib/mail/mailbox";
import { extractOrderNumbers, loadOrderFacts } from "@/lib/mail/facts";
import { autoSendBlockers, triageMail } from "@/lib/mail/triage";

/**
 * One pass of the mail agent (cron every 30 min): read new mail in info@, check the facts, let Claude draft a reply,
 * send the few safe ones on its own (see autoSendBlockers) and park the rest on /admin/posta for the owner.
 */

const MAX_MAILS_PER_RUN = 8;

export interface MailAgentResult {
  configured: boolean;
  read: number;
  ignored: number;
  autoSent: number;
  drafted: number;
  errors: number;
}

async function notifyOwner(drafted: number, autoSent: number): Promise<void> {
  if (!isEmailConfigured()) return;
  const parts: string[] = [];
  if (drafted > 0) parts.push(`${drafted} odpovědí čeká na schválení`);
  if (autoSent > 0) parts.push(`${autoSent} odpovědí odešlo automaticky`);
  try {
    await getResendClient().emails.send({
      from: EMAIL_FROM,
      to: OWNER_EMAIL,
      subject: `Pošta: ${parts.join(", ")}`,
      html: `<p>${parts.join("<br>")}</p><p><a href="${SITE_URL}/admin/posta">Otevřít poštu v administraci</a></p>`,
    });
  } catch (err) {
    console.error("[mail-agent] failed to send owner digest", err);
  }
}

export async function runMailAgent(): Promise<MailAgentResult> {
  const result: MailAgentResult = { configured: isMailboxConfigured(), read: 0, ignored: 0, autoSent: 0, drafted: 0, errors: 0 };
  if (!result.configured) return result;

  const recent = await prisma.inboundMail.findMany({
    where: { createdAt: { gt: new Date(Date.now() - 10 * 24 * 3600 * 1000) } },
    select: { messageId: true },
  });
  const known = new Set(recent.map((r) => r.messageId));

  let inbox: Awaited<ReturnType<typeof readInbox>>;
  try {
    inbox = await readInbox(known, MAX_MAILS_PER_RUN);
  } catch (err) {
    console.error("[mail-agent] IMAP failed", err);
    result.errors++;
    return result;
  }
  result.read = inbox.mails.length;

  for (const mail of inbox.mails) {
    const base = {
      messageId: mail.messageId,
      fromEmail: mail.fromEmail,
      fromName: mail.fromName,
      subject: mail.subject.slice(0, 300),
      bodyText: mail.text,
      receivedAt: mail.date,
      inReplyTo: mail.inReplyTo,
      references: mail.references,
    };
    try {
      if (mail.automatic) {
        await prisma.inboundMail.create({ data: { ...base, category: "AUTOMATIC", status: "IGNORED", statusNote: "automatická/hromadná pošta" } });
        result.ignored++;
        continue;
      }
      if (inbox.answered.has(mail.messageId)) {
        await prisma.inboundMail.create({ data: { ...base, status: "IGNORED", statusNote: "už odpovězeno ručně" } });
        result.ignored++;
        continue;
      }

      const orderNumbers = extractOrderNumbers(mail.subject, mail.text);
      const facts = await loadOrderFacts(orderNumbers, mail.fromEmail);
      if (facts.length === 0) {
        // Suppliers, carriers, ads and strangers: no order number and no order under this address. Not sent to the
        // model (saves money); the owner still sees them in the mailbox itself.
        await prisma.inboundMail.create({ data: { ...base, status: "IGNORED", statusNote: "není od zákazníka (žádná objednávka)" } });
        result.ignored++;
        continue;
      }
      const triage = await triageMail(mail, facts);

      if (triage.category === "AUTOMATIC") {
        await prisma.inboundMail.create({ data: { ...base, category: "AUTOMATIC", language: triage.language, status: "IGNORED", statusNote: "bez odpovědi" } });
        result.ignored++;
        continue;
      }

      const blockers = autoSendBlockers(mail, triage, facts);
      const common = {
        ...base,
        orderNumber: facts[0]?.number ?? orderNumbers[0] ?? null,
        category: triage.category,
        language: triage.language,
        facts: JSON.parse(JSON.stringify(facts)),
        draftSubject: triage.draftSubject,
        draftBody: triage.draftBody,
      };

      if (blockers.length === 0) {
        const sentId = await sendReply({
          to: mail.fromEmail,
          subject: triage.draftSubject,
          text: triage.draftBody,
          inReplyTo: mail.messageId,
          references: mail.references,
        });
        await prisma.inboundMail.create({ data: { ...common, status: "AUTO_SENT", sentAt: new Date(), statusNote: sentId } });
        await logAdminActivity({
          action: "mail.auto_sent",
          entityType: "InboundMail",
          detail: `${mail.fromEmail}: ${triage.draftSubject} (${common.orderNumber ?? "bez objednávky"})`,
        });
        result.autoSent++;
      } else {
        await prisma.inboundMail.create({ data: { ...common, status: "DRAFTED", statusNote: blockers.join("; ") } });
        result.drafted++;
      }
    } catch (err) {
      console.error("[mail-agent] failed on message", mail.messageId, err);
      result.errors++;
      // Record it so a poisoned message does not block every later run; the owner sees it on /admin/posta.
      await prisma.inboundMail
        .create({ data: { ...base, status: "ERROR", statusNote: String(err).slice(0, 300) } })
        .catch(() => undefined);
    }
  }

  if (result.drafted > 0 || result.autoSent > 0) await notifyOwner(result.drafted, result.autoSent);
  return result;
}
