import { NextRequest, NextResponse } from "next/server";
import { runMailAgent } from "@/lib/mail/run";

// Customer-mail agent, every 30 minutes (see vercel.json): reads info@ over IMAP, drafts replies, auto-answers only the
// safe "where is my parcel" mails and parks the rest on /admin/posta. Does nothing until MAIL_IMAP_USER /
// MAIL_IMAP_PASSWORD are set; sends on its own only with MAIL_AUTOSEND_ENABLED=true.
export const dynamic = "force-dynamic";
export const maxDuration = 120;

export async function GET(req: NextRequest) {
  const secret = process.env.CRON_SECRET;
  if (!secret || req.headers.get("authorization") !== `Bearer ${secret}`) {
    return NextResponse.json({ error: "Neautorizováno." }, { status: 401 });
  }
  return NextResponse.json(await runMailAgent());
}
