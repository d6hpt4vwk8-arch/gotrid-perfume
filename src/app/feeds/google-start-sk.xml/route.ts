import { NextResponse } from "next/server";
import { getFeedProducts } from "@/lib/feeds/get-feed-products";
import { isGoogleStartWave } from "@/lib/feeds/google-start-wave";
import { buildGoogleShoppingRssSk } from "@/lib/feeds/google-shopping-rss";
import { getSettings } from "@/lib/settings.server";

// Slovak start feed for a separate Merchant Center source (feed label SK, language sk, EUR). Same product selection
// and exclusions as google-start.xml (recalled barcodes, hemp, adult, luxury), restricted to products that already
// have a Slovak name and description. Never mix it with the CZK feed in one source.
export const dynamic = "force-dynamic";

export async function GET() {
  const settings = await getSettings();
  const products = (await getFeedProducts()).filter((p) => isGoogleStartWave(p) && p.nameSk && p.descriptionSk);
  return new NextResponse(buildGoogleShoppingRssSk(products, settings.czkToEurRate), {
    headers: {
      "Content-Type": "application/xml; charset=utf-8",
      "Cache-Control": "public, s-maxage=3600, stale-while-revalidate=600",
    },
  });
}
