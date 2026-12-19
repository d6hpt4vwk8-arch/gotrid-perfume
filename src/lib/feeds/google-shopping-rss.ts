import type { FeedProduct } from "./get-feed-products";
import { cdata, escapeXml, isValidEan, stripHtml } from "./xml";
import { czkToEur } from "@/lib/format";
import { SEO_URL } from "@/lib/site";

/**
 * One offer per GTIN: the same product is sometimes imported twice (Tamda and SP Venture) with slightly
 * different prices, and Google then sees two items claiming one identity. Keep the one that is in stock,
 * then the cheaper one. Items without a valid GTIN are never merged.
 */
export function dedupeByGtin(products: FeedProduct[]): FeedProduct[] {
  const best = new Map<string, FeedProduct>();
  for (const p of products) {
    if (!p.ean || !isValidEan(p.ean)) continue;
    const current = best.get(p.ean);
    if (!current) {
      best.set(p.ean, p);
      continue;
    }
    const better =
      (p.stock > 0) !== (current.stock > 0) ? p.stock > 0 : p.price !== current.price ? p.price < current.price : p.code < current.code;
    if (better) best.set(p.ean, p);
  }
  return products.filter((p) => !p.ean || !isValidEan(p.ean) || best.get(p.ean) === p);
}


/**
 * Google product taxonomy (English path) from our own category breadcrumb. Only set where the mapping is certain —
 * a wrong category is worse than none, Google then derives one itself.
 */
export function googleProductCategory(p: Pick<FeedProduct, "categoryBreadcrumb" | "isPerfume">): string | null {
  const b = p.categoryBreadcrumb ?? "";
  if (p.isPerfume || /^Parfémy/i.test(b)) return "Health & Beauty > Personal Care > Cosmetics > Perfume & Cologne";
  if (/Korejská kosmetika|Pleť/i.test(b)) return "Health & Beauty > Personal Care > Cosmetics > Skin Care";
  if (/Dekorativní kosmetika/i.test(b)) return "Health & Beauty > Personal Care > Cosmetics > Makeup";
  if (/\bVlasy\b/i.test(b)) return "Health & Beauty > Personal Care > Hair Care";
  return null;
}

/**
 * RSS 2.0 + g: namespace feed — the shared format accepted by both Google
 * Merchant Center and Meta Commerce Manager (Meta explicitly supports the
 * Google Shopping XML schema as a catalog feed source).
 */
export function buildGoogleShoppingRss(products: FeedProduct[]): string {
  // SEO_URL = the canonical www host: feed links must not go through the apex → www 308.
  const items = dedupeByGtin(products)
    .map((p) => {
      const url = `${SEO_URL}/produkt/${p.slug}`;
      const image = p.images[0] ? `${SEO_URL}${p.images[0]}` : null;
      const extraImages = p.images.slice(1, 11).map((img) => `${SEO_URL}${img}`);
      const category = googleProductCategory(p);

      return `    <item>
      <g:id>${escapeXml(p.code)}</g:id>
      <title>${escapeXml(p.name)}</title>
      <description>${cdata(p.description)}</description>
      <link>${escapeXml(url)}</link>
      ${image ? `<g:image_link>${escapeXml(image)}</g:image_link>` : ""}
${extraImages.map((img) => `      <g:additional_image_link>${escapeXml(img)}</g:additional_image_link>`).join("\n")}
      <g:availability>${p.stock > 0 ? "in stock" : "out of stock"}</g:availability>
      <g:price>${p.price.toFixed(2)} CZK</g:price>
      <g:condition>new</g:condition>
      ${p.brandName ? `<g:brand>${escapeXml(p.brandName)}</g:brand>` : ""}
      ${p.ean && isValidEan(p.ean) ? `<g:gtin>${escapeXml(p.ean)}</g:gtin>` : ""}
      ${category ? `<g:google_product_category>${escapeXml(category)}</g:google_product_category>` : ""}
      ${p.categoryBreadcrumb ? `<g:product_type>${escapeXml(p.categoryBreadcrumb)}</g:product_type>` : ""}
      <g:identifier_exists>${p.ean && isValidEan(p.ean) ? "true" : "false"}</g:identifier_exists>
    </item>`;
    })
    .join("\n");

  return `<?xml version="1.0"?>
<rss version="2.0" xmlns:g="http://base.google.com/ns/1.0">
  <channel>
    <title>Gotrid Perfume</title>
    <link>${SEO_URL}</link>
    <description>Originální značková parfumerie, kosmetika a péče.</description>
${items}
  </channel>
</rss>`;
}


/**
 * Slovak counterpart for a separate Merchant Center source (feed label SK, language sk, EUR): Slovak title and
 * description, EUR price from Settings.czkToEurRate, links to the /sk storefront. Only products that already have a
 * Slovak name and description are listed. Shipping stays in the Merchant Center settings (SK in EUR), not in the feed.
 */
export function buildGoogleShoppingRssSk(products: FeedProduct[], czkPerEur: number): string {
  const items = dedupeByGtin(products)
    .filter((p) => p.nameSk && p.descriptionSk)
    .map((p) => {
      const url = `${SEO_URL}/sk/produkt/${p.slug}`;
      const image = p.images[0] ? `${SEO_URL}${p.images[0]}` : null;
      const extraImages = p.images.slice(1, 11).map((img) => `${SEO_URL}${img}`);
      const category = googleProductCategory(p);
      const priceEur = czkToEur(p.price, czkPerEur);
      return `    <item>
      <g:id>${escapeXml(p.code)}</g:id>
      <title>${escapeXml(p.nameSk!)}</title>
      <description>${cdata(stripHtml(p.descriptionSk!))}</description>
      <link>${escapeXml(url)}</link>
      ${image ? `<g:image_link>${escapeXml(image)}</g:image_link>` : ""}
${extraImages.map((img) => `      <g:additional_image_link>${escapeXml(img)}</g:additional_image_link>`).join("\n")}
      <g:availability>${p.stock > 0 ? "in stock" : "out of stock"}</g:availability>
      <g:price>${priceEur.toFixed(2)} EUR</g:price>
      <g:condition>new</g:condition>
      ${p.brandName ? `<g:brand>${escapeXml(p.brandName)}</g:brand>` : ""}
      ${p.ean && isValidEan(p.ean) ? `<g:gtin>${escapeXml(p.ean)}</g:gtin>` : ""}
      ${category ? `<g:google_product_category>${escapeXml(category)}</g:google_product_category>` : ""}
      <g:identifier_exists>${p.ean && isValidEan(p.ean) ? "true" : "false"}</g:identifier_exists>
    </item>`;
    })
    .join("\n");

  return `<?xml version="1.0"?>
<rss version="2.0" xmlns:g="http://base.google.com/ns/1.0">
  <channel>
    <title>Gotrid Perfume</title>
    <link>${SEO_URL}/sk</link>
    <description>Originálna parfumeria, kozmetika a starostlivosť.</description>
${items}
  </channel>
</rss>`;
}
