import { attachReviewRatings } from "@/lib/review-stats.server";
import { MANUFACTURER_REFERENCE_PRICE_BRANDS } from "@/lib/reference-price";
import Image from "next/image";
import { Link } from "@/i18n/navigation";
import { prisma } from "@/lib/prisma";
import { getCategoryNavTree } from "@/lib/categories.server";
import { primaryVariantWhere } from "@/lib/product-filters";
import { ProductCard } from "@/components/product-card";
import { HomeHero } from "@/components/home-hero";
import { PerfumeAdviceBlock } from "@/components/perfume-advice-block";
import { getHeurekaShopReviews } from "@/lib/heureka-reviews";
import { getSettings } from "@/lib/settings.server";
import type { Metadata } from "next";
import { jsonLdScript } from "@/lib/json-ld";
import { absoluteUrl, localeAlternates, ogMeta } from "@/lib/seo";
import { getCurrentLocale, getTr } from "@/i18n/tr.server";
import { translateCategoryTree } from "@/lib/sk-terms";
import { skScope } from "@/lib/sk-visibility";
import { CONTACT, currentSeller } from "@/lib/business-identity";
import { BRAND_PROFILE_URLS } from "@/components/social-links";

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const { locale } = await params;
  const sk = locale === "sk";
  const title = sk ? "Gotrid Perfume — originálna značková parfumeria" : "Gotrid Perfume — originální značková parfumerie";
  const description = sk
    ? "Originálna značková parfuméria, kozmetika a starostlivosť za poctivú cenu, bez maloobchodnej prirážky."
    : "Originální brandová parfumerie, kosmetika a péče za poctivou cenu, bez maloobchodní přirážky.";
  return { ...baseMetadata, alternates: localeAlternates(locale, "/"), ...ogMeta({ title, description, path: sk ? "/sk" : "/", locale }) };
}

const baseMetadata: Metadata = {
  // Seznam Webmaster ownership check for https://www.gotridperfume.cz (account
  // info@gotridperfume.cz, 2026-10-11). Must stay on the homepage's <head>.
  other: { "seznam-wmt": "Y4eAroD0xsuK0otZXiQh94Hso5ArylCI" },
};

// Top-level categories that already have an icon in public/categories/.
const CATEGORY_ICON_SLUGS = new Set([
  "nisove-parfemy",
  "parfemy",
  "kosmetika",
  "zuby",
  "aroma-difuzery",
  "vonne-svicky",
  "vune-do-auta",
  "domacnost",
  "pece-o-zdravi",
  "vyprodej",
]);

// K-beauty brands carried in the catalog — used to curate the homepage's
// "Korejská kosmetika" section (no dedicated category exists for this yet).
const KOREAN_COSMETICS_BRANDS = [
  "Cosrx", "Esthetic House", "Dr. Althea", "Missha", "SKIN1004", "Beauty Of Joseon",
  "VT Cosmetics", "VVBETTER", "APLB", "Medicube", "Some By Mi", "Haruharu Wonder",
  "Dr.Jart+", "Round Lab", "Celimax", "Lavon", "Holika Holika", "ITOXX", "Biodance",
  "Pyunkang Yul", "AXIS-Y", "Purito", "Abib", "Medi-Peel", "Mixsoon", "Numbuzin",
  "TIRTIR", "K-SECRET", "Isntree", "Polatam", "Dear, Klairs", "Coxir", "Barulab",
  "DAENG GI MEO RI", "Frudia", "Inkee", "Banila Co", "rom&nd", "TOCOBO", "Laneige",
  "Naturia", "d'Alba", "MEDIPEEL+", "Hyggee", "Torriden", "MEDIBLANC", "Hanskin",
  "Sioris", "I’m From",
];

export default async function HomePage() {
  const seller = currentSeller();
  const [tr, locale] = await Promise.all([getTr(), getCurrentLocale()]);
  const isSk = locale === "sk";
  const [rawCategories, rawSaleProducts, rawKoreanCosmetics, rawArabicPerfumes, latestReviews, settings] =
    await Promise.all([
      getCategoryNavTree(),
      prisma.product.findMany({
        where: skScope(
          {
            visible: true,
            ...primaryVariantWhere,
            compareAtPrice: { not: null },
            stock: { gt: 0 },
            // Palacio's crossed-out price is the manufacturer's, not a real sale — keep it out of the sale strip.
            NOT: { brand: { name: { in: MANUFACTURER_REFERENCE_PRICE_BRANDS } } },
          },
          isSk,
        ),
        orderBy: [{ ownStock: "desc" }, { priority: "desc" }, { createdAt: "desc" }],
        take: 12,
        include: { brand: true, images: { orderBy: { sortOrder: "asc" }, take: 1 } },
      }),
      prisma.product.findMany({
        where: skScope({
          visible: true,
          ...primaryVariantWhere,
          brand: { name: { in: KOREAN_COSMETICS_BRANDS } },
          stock: { gt: 0 },
          // Curated as "featured Korean cosmetics" by brand alone — a
          // damaged-packaging batch belongs only in Výprodej (see
          // isDefective in schema.prisma), not showcased here.
          isDefective: false,
        }, isSk),
        orderBy: [{ ownStock: "desc" }, { priority: "desc" }, { createdAt: "desc" }],
        take: 12,
        include: { brand: true, images: { orderBy: { sortOrder: "asc" }, take: 1 } },
      }),
      prisma.product.findMany({
        where: skScope({
          visible: true,
          ...primaryVariantWhere,
          categories: { some: { category: { fullSlug: "parfemy/arabske-parfemy" } } },
          stock: { gt: 0 },
        }, isSk),
        orderBy: [{ ownStock: "desc" }, { priority: "desc" }, { createdAt: "desc" }],
        take: 12,
        include: { brand: true, images: { orderBy: { sortOrder: "asc" }, take: 1 } },
      }),
      getHeurekaShopReviews(6),
      getSettings(),
    ]);
  const categories = isSk ? translateCategoryTree(rawCategories) : rawCategories;
  const [saleProducts, koreanCosmetics, arabicPerfumes] = await Promise.all([
    attachReviewRatings(rawSaleProducts),
    attachReviewRatings(rawKoreanCosmetics),
    attachReviewRatings(rawArabicPerfumes),
  ]);

  return (
    // w-full matters here, not decorative: <body> is flex-col, so <main>
    // should stretch to its width automatically — but with the 2-slide
    // hero (a gift coupon active), that stretch wasn't reliable in
    // practice. Something deep in the carousel's percentage-based sizing
    // ends up ambiguous during layout, and without an explicit width here
    // to anchor against, the browser fell back to sizing <main> off its
    // widest content (an unwrapped heading) instead of the viewport —
    // pushing the whole homepage ~120px wider than the screen on a phone
    // and silently clipping the right edge of every section.
    <main data-wide className="mx-auto flex w-full max-w-(--page-max) flex-1 flex-col gap-12 px-4 py-10 xl:px-8">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{
          __html: jsonLdScript([
            {
              "@context": "https://schema.org",
              "@type": "Organization",
              name: "Gotrid Perfume",
              legalName: seller.legalName,
              url: absoluteUrl("/"),
              logo: absoluteUrl("/logo.svg"),
              email: CONTACT.email,
              telephone: CONTACT.phone,
              sameAs: BRAND_PROFILE_URLS,
              identifier: { "@type": "PropertyValue", propertyID: "IČO", value: seller.ico },
              ...(seller.dic ? { taxID: seller.dic } : {}),
              address: {
                "@type": "PostalAddress",
                streetAddress: seller.street,
                addressLocality: seller.city,
                addressCountry: "CZ",
              },
            },
            {
              "@context": "https://schema.org",
              "@type": "WebSite",
              name: "Gotrid Perfume",
              url: absoluteUrl("/"),
              inLanguage: locale,
              potentialAction: {
                "@type": "SearchAction",
                target: `${absoluteUrl("/hledat")}?q={search_term_string}`,
                "query-input": "required name=search_term_string",
              },
            },
          ]),
        }}
      />
      <HomeHero />

      <section>
        <h2 className="mb-5 text-center text-lg font-semibold">{tr("Kategorie")}</h2>
        {/* One 3D icon per top-level category (public/categories/<fullSlug>.jpg); a category without
            an icon yet falls back to a plain text tile. */}
        <div className="flex flex-wrap justify-center gap-x-4 gap-y-5">
          {categories
            .filter((c) => !c.hidden)
            .map((category) => (
              <Link
                key={category.id}
                href={`/kategorie/${category.fullSlug}`}
                className="group flex w-[calc((100%-1rem)/2)] flex-col items-center gap-2 text-center sm:w-[calc((100%-4rem)/5)] xl:w-[calc((100%-8rem)/9)]"
              >
                {CATEGORY_ICON_SLUGS.has(category.fullSlug) ? (
                  <span className="relative block aspect-square w-full overflow-hidden rounded-[18%] bg-ink transition duration-300 group-hover:-translate-y-0.5 group-hover:shadow-lg">
                    <Image
                      src={`/categories/${category.fullSlug}.jpg`}
                      alt=""
                      fill
                      sizes="(min-width: 768px) 18vw, 30vw"
                      className="object-cover transition-transform duration-300 group-hover:scale-105"
                    />
                  </span>
                ) : (
                  <span className="flex aspect-square w-full items-center justify-center rounded-[18%] border border-line text-xs text-accent-2">
                    {category.name}
                  </span>
                )}
                <span className="text-xs font-medium text-ink group-hover:underline sm:text-sm">
                  {category.name}
                </span>
              </Link>
            ))}
        </div>
      </section>

      <PerfumeAdviceBlock />

      {koreanCosmetics.length > 0 && (
        <section>
          <h2 className="mb-4 text-lg font-semibold">{tr("Korejská kosmetika")}</h2>
          <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-6">
            {koreanCosmetics.map((product) => (
              <ProductCard key={product.slug} product={product} freeShippingThreshold={settings.freeShippingThreshold} />
            ))}
          </div>
        </section>
      )}

      {arabicPerfumes.length > 0 && (
        <section>
          <h2 className="mb-4 text-lg font-semibold">{tr("Arabské parfémy")}</h2>
          <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-6">
            {arabicPerfumes.map((product) => (
              <ProductCard key={product.slug} product={product} freeShippingThreshold={settings.freeShippingThreshold} />
            ))}
          </div>
        </section>
      )}

      {saleProducts.length > 0 && (
        <section>
          <h2 className="mb-4 text-lg font-semibold">{tr("Výprodej")}</h2>
          <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-6">
            {saleProducts.map((product) => (
              <ProductCard key={product.slug} product={product} freeShippingThreshold={settings.freeShippingThreshold} />
            ))}
          </div>
        </section>
      )}

      {!isSk && latestReviews.length > 0 && (
        <section>
          <h2 className="mb-4 text-lg font-semibold">{tr("Poslední recenze")}</h2>
          <div className="grid gap-4 sm:grid-cols-2 md:grid-cols-3">
            {latestReviews.map((review) => (
              <div
                key={review.id}
                className="flex flex-col gap-1 rounded-lg border border-neutral-200 p-4 text-sm"
              >
                <span className="font-medium">
                  {"★".repeat(review.rating)}
                  {"☆".repeat(5 - review.rating)}
                </span>
                <p className="text-neutral-600 line-clamp-3">{review.text}</p>
              </div>
            ))}
          </div>
        </section>
      )}
    </main>
  );
}
