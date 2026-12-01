import { NextRequest, NextResponse } from "next/server";
import { applyFallbackStock } from "@/lib/sync/fallback-stock";
import { syncTradeConceptStock } from "@/lib/sync/trade-concept-stock";

// Vercel Cron (see vercel.json), authorised with `Authorization: Bearer $CRON_SECRET`.
export const maxDuration = 300;

export async function GET(req: NextRequest) {
  const secret = process.env.CRON_SECRET;
  if (!secret || req.headers.get("authorization") !== `Bearer ${secret}`) {
    return NextResponse.json({ error: "Neautorizováno." }, { status: 401 });
  }
  const r = await syncTradeConceptStock();
  const fallback = await applyFallbackStock();
  return NextResponse.json({
    ...r,
    updated: r.updated.length,
    priceRaised: r.priceRaised.length,
    fallback: { activated: fallback.activated.length, cleared: fallback.cleared.length },
  });
}
