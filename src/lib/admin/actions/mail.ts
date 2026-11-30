"use server";

import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { requireAdmin } from "@/lib/admin/require-admin";
import { logAdminActivity } from "@/lib/admin/activity-log";
import { sendReply } from "@/lib/mail/mailbox";

/** Owner approved (and possibly edited) a drafted reply: send it from info@ and mark it SENT. */
export async function sendMailDraft(id: string, formData: FormData) {
  await requireAdmin();
  const subject = String(formData.get("subject") ?? "").trim();
  const body = String(formData.get("body") ?? "").trim();
  if (!subject || !body) throw new Error("Předmět i text odpovědi musí být vyplněné.");
  if (/\[DOPLNIT/i.test(body)) throw new Error("V textu zbývá nedoplněné místo [DOPLNIT …].");

  // Claim the row first so a double click cannot send the reply twice.
  const claimed = await prisma.inboundMail.updateMany({ where: { id, status: "DRAFTED" }, data: { status: "SENDING" } });
  if (claimed.count === 0) throw new Error("Tato odpověď už byla vyřízena.");
  const mail = await prisma.inboundMail.findUniqueOrThrow({ where: { id } });
  try {
    const sentId = await sendReply({ to: mail.fromEmail, subject, text: body, inReplyTo: mail.messageId, references: mail.references });
    await prisma.inboundMail.update({
      where: { id },
      data: { status: "SENT", sentAt: new Date(), draftSubject: subject, draftBody: body, statusNote: sentId },
    });
    await logAdminActivity({ action: "mail.sent", entityType: "InboundMail", entityId: id, detail: `${mail.fromEmail}: ${subject}` });
  } catch (err) {
    await prisma.inboundMail.update({ where: { id }, data: { status: "DRAFTED", statusNote: `Odeslání selhalo: ${String(err).slice(0, 200)}` } });
    throw err;
  }
  revalidatePath("/admin/posta");
}

export async function dismissMail(id: string) {
  await requireAdmin();
  await prisma.inboundMail.updateMany({ where: { id, status: "DRAFTED" }, data: { status: "DISMISSED" } });
  await logAdminActivity({ action: "mail.dismissed", entityType: "InboundMail", entityId: id });
  revalidatePath("/admin/posta");
}
