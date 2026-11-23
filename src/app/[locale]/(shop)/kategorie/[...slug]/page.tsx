import Image from "next/image";
import { Link } from "@/i18n/navigation";
import { notFound } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { findCategoryByFullSlug, getCategoryBreadcrumb } from "@/lib/categories.server";
import { sanitizeDescription } from "@/lib/sanitize-description";
import { Breadcrumbs } from "@/components/breadcrumbs";
import { getDescendantCategoryIds } from "@/lib/category-descendants.server";
import { getAvailableBrands } from "@/lib/category-brands.server";
import { findProductsPage } from "@/lib/product-listing.server";
import { getScentFamilyFacets } from "@/lib/category-scent-facets.server";
import { getCosmeticsFacets } from "@/lib/category-cosmetics-facets.server";
import {
  getPerfumeStructureFacets,
  resolvePerfumeFilterCategoryIds,
} from "@/lib/perfume-structure-facets.server";
import {
  buildProductWhere,
  parseFilterParams,
  primaryVariantWhere,
  type CategoryFilterParams,
} from "@/lib/product-filters";
import { ProductGridLoadMore } from "@/components/product-grid-load-more";
import { attachColorSwatches } from "@/lib/color-swatches.server";
import { attachReviewRatings } from "@/lib/review-stats.server";
import { CategoryFilters } from "@/components/category-filters";
import { CategoryBanner } from "@/components/category-banner";
import { WhatsappAdviceButton } from "@/components/whatsapp-advice-button";
import { CATEGORY_CONTENT } from "@/lib/category-content";
import { CategoryHero } from "@/components/category-hero";
import { KbeautyAdvisor } from "@/components/kbeauty-advisor";
import { KBEAUTY_FULL_SLUG, getKbeautyAdvisorConcerns } from "@/lib/kbeauty-advisor.server";
import { getCategoryBannerTiles } from "@/lib/category-banner.server";
import { Pagination } from "@/components/pagination";
import { getSettings } from "@/lib/settings.server";
import type { Metadata } from "next";
import { jsonLdScript } from "@/lib/json-ld";
import { breadcrumbJsonLd, collectionJsonLd, htmlToPlainText, localeAlternates, localePath, ogMeta, truncateAtWord } from "@/lib/seo";
import { getListingStats, listingDescription, listingTitle } from "@/lib/listing-seo.server";
import { getCurrentLocale, getTr } from "@/i18n/tr.server";
import { categoryNameSk } from "@/lib/sk-terms";
import { CATEGORY_CONTENT_SK, CATEGORY_DESCRIPTION_SK } from "@/lib/category-content-sk";
import { skScope } from "@/lib/sk-visibility";

const PAGE_SIZE = 24;

// Everything except page/sort is a filter combination — thousands of near-duplicate
// URLs for the same listing, so those are kept out of the index and point back
// to the clean category URL. Plain pagination (?page=N) stays indexable.
const NON_FILTER_PARAMS = new Set(["page", "sort"]);

export async function generateMetadata({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string[]; locale: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}): Promise<Metadata> {
  const { slug, locale } = await params;
  const isSk = locale === "sk";
  const query = await searchParams;
  const fullSlug = slug.join("/");
  const category = await findCategoryByFullSlug(fullSlug);
  if (!category) return {};

  const categoryIds = await getDescendantCategoryIds(category.id);
  const stats = await getListingStats(
    skScope({ categories: { some: { categoryId: { in: categoryIds } } } }, isSk),
  );
  const productCount = stats.count;

  const categoryName = isSk ? categoryNameSk(category.name) : category.name;
  const intro = htmlToPlainText(isSk ? CATEGORY_DESCRIPTION_SK[fullSlug] : category.description);
  const description = await listingDescription({
    name: categoryName,
    stats,
    isSk,
    lead: intro ? truncateAtWord(intro, 110) : undefined,
  });
  const title = await listingTitle({ name: categoryName, stats, isSk });

  const isFiltered = Object.keys(query).some((k) => !NON_FILTER_PARAMS.has(k) && query[k] !== undefined);
  const pageNumber = Math.max(1, Number(Array.isArray(query.page) ? query.page[0] : query.page) || 1);
  const basePath = `/kategorie/${fullSlug}`;

  const canonicalPath = localePath(locale, !isFiltered && pageNumber > 1 ? `${basePath}?page=${pageNumber}` : basePath);
  return {
    title,
    description,
    alternates: {
      ...localeAlternates(locale, basePath),
      canonical: canonicalPath,
    },
    ...ogMeta({ title, description, path: canonicalPath, locale, image: category.bannerImage }),
    // Filtered views and empty categories (e.g. a hidden branch whose products were
    // all switched off) stay out of the index.
    ...(isFiltered || productCount === 0 ? { robots: { index: false, follow: true } } : {}),
  };
}

export default async function CategoryPage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string[] }>;
  searchParams: Promise<CategoryFilterParams>;
}) {
  const { slug } = await params;
  const rawParams = await searchParams;
  const fullSlug = slug.join("/");
  const [tr, locale] = await Promise.all([getTr(), getCurrentLocale()]);
  const isSk = locale === "sk";
  const catName = (name: string) => (isSk ? categoryNameSk(name) : name);

  const category = await findCategoryByFullSlug(fullSlug);
  if (!category) notFound();
  if (category.hidden) {
    // A hidden category with nothing live in it (e.g. Niche after its products were
    // switched off) is a dead end — 404 it instead of serving an empty listing.
    const liveIds = await getDescendantCategoryIds(category.id);
    const liveCount = await prisma.product.count({
      where: skScope({ visible: true, stock: { gt: 0 }, categories: { some: { categoryId: { in: liveIds } } } }, isSk),
    });
    if (liveCount === 0) notFound();
  }

  const [categoryIds, categoryBreadcrumb] = await Promise.all([
    getDescendantCategoryIds(category.id),
    getCategoryBreadcrumb(fullSlug),
  ]);
  const filters = parseFilterParams(rawParams);
  const baseWhere = skScope({ categories: { some: { categoryId: { in: categoryIds } } } }, isSk);
  const perfumeCategoryIds = await resolvePerfumeFilterCategoryIds(filters.genderSlugs);
  const where = buildProductWhere(baseWhere, filters, perfumeCategoryIds);

  const [rawProducts, total, brands, scentFacets, structureFacets, cosmeticsFacets, rawTopProducts, settings] =
    await Promise.all([
      findProductsPage({ where, sort: filters.sort, page: filters.page, pageSize: PAGE_SIZE }),
      prisma.product.count({ where }),
      getAvailableBrands(baseWhere),
      getScentFamilyFacets(baseWhere),
      getPerfumeStructureFacets(baseWhere),
      getCosmeticsFacets(baseWhere),
      // Independent of the visitor's active filter selections — always
      // reflects the category itself. Ties (e.g. everything at 0 sales for a
      // freshly-added category) fall through to priority, so this doubles as
      // the "nothing sold yet" fallback without extra branching.
      prisma.product.findMany({
        where: { visible: true, AND: [baseWhere, primaryVariantWhere] },
        orderBy: [{ salesCount: "desc" }, { priority: "desc" }, { createdAt: "desc" }],
        take: 4,
        include: { brand: true, images: { orderBy: { sortOrder: "asc" }, take: 1 } },
      }),
      getSettings(),
    ]);

  // A category whose only child is itself a branch (Domácnost → Osvěžovače vzduchu → …) shows that branch's children, so
  // the shopper sees the real sub-categories instead of a single chip. URLs are untouched.
  const onlyChildBranch =
    category.children.length === 1
      ? await prisma.category.findMany({ where: { parentId: category.children[0].id, hidden: false }, orderBy: { sortOrder: "asc" } })
      : [];
  const shownChildren = onlyChildBranch.length > 0 ? onlyChildBranch : category.children;
  const bannerTiles = shownChildren.length > 0 ? await getCategoryBannerTiles(shownChildren) : [];
  const showBanner = bannerTiles.length >= 2;
  const bannerTotal = showBanner
    ? await prisma.product.count({
        where: { visible: true, stock: { gt: 0 }, AND: [baseWhere, primaryVariantWhere] },
      })
    : 0;

  const [products, topProducts] = await Promise.all([
    attachColorSwatches(rawProducts).then(attachReviewRatings),
    attachColorSwatches(rawTopProducts).then(attachReviewRatings),
  ]);

  const totalPages = Math.ceil(total / PAGE_SIZE);
  // Prose (intro, FAQ, category description) exists only in Czech unless a
  // Slovak version is registered in category-content-sk.ts — on /sk we show
  // the Slovak text or nothing, never Czech paragraphs on a Slovak page.
  const content = isSk ? CATEGORY_CONTENT_SK[fullSlug] : CATEGORY_CONTENT[fullSlug];
  const categoryDescription = isSk ? (CATEGORY_DESCRIPTION_SK[fullSlug] ?? null) : category.description;
  const showHero = !!content?.hero && !categoryDescription && !!content.intro;

  const paginationQuery = new URLSearchParams();
  filters.brandSlugs.forEach((b) => paginationQuery.append("brand", b));
  filters.scentSlugs.forEach((s) => paginationQuery.append("scent", s));
  filters.genderSlugs.forEach((g) => paginationQuery.append("gender", g));
  filters.concentrationSlugs.forEach((c) => paginationQuery.append("concentration", c));
  filters.occasionSlugs.forEach((o) => paginationQuery.append("occasion", o));
  filters.kindSlugs.forEach((k) => paginationQuery.append("kind", k));
  filters.ingredientSlugs.forEach((i) => paginationQuery.append("ingredient", i));
  filters.tagSlugs.forEach((t) => paginationQuery.append("tag", t));
  if (filters.veganOnly) paginationQuery.set("vegan", "1");
  if (filters.crueltyFreeOnly) paginationQuery.set("cf", "1");
  filters.skinTypeSlugs.forEach((s) => paginationQuery.append("skinType", s));
  filters.concernSlugs.forEach((c) => paginationQuery.append("concern", c));
  if (filters.priceMin !== null) paginationQuery.set("priceMin", String(filters.priceMin));
  if (filters.priceMax !== null) paginationQuery.set("priceMax", String(filters.priceMax));
  if (filters.saleOnly) paginationQuery.set("sale", "1");
  if (filters.sort !== "newest") paginationQuery.set("sort", filters.sort);

  const showAdvisor = fullSlug === KBEAUTY_FULL_SLUG && filters.page === 1 && paginationQuery.toString() === "";
  const advisorConcerns = showAdvisor ? await getKbeautyAdvisorConcerns(categoryIds, isSk) : [];

  return (
    <main data-wide className="mx-auto flex max-w-(--page-max) flex-1 flex-col gap-6 px-4 py-10 xl:px-8">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{
          __html: jsonLdScript(
            breadcrumbJsonLd(
              categoryBreadcrumb.map((c) => ({ name: catName(c.name), path: localePath(locale, `/kategorie/${c.fullSlug}`) })),
              { home: tr("Domů"), homePath: localePath(locale, "/") },
            ),
          ),
        }}
      />
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{
          __html: jsonLdScript(
            collectionJsonLd({
              name: catName(category.name),
              path: localePath(locale, `/kategorie/${fullSlug}`),
              items: products.map((p) => {
                const sk = isSk && !!p.nameSk;
                return { name: sk ? p.nameSk! : p.name, path: localePath(sk ? "sk" : "cs", `/produkt/${p.slug}`) };
              }),
            }),
          ),
        }}
      />
      <Breadcrumbs
        items={categoryBreadcrumb.map((c, i) => ({
          name: catName(c.name),
          href: i < categoryBreadcrumb.length - 1 ? `/kategorie/${c.fullSlug}` : undefined,
        }))}
      />

      {showHero ? (
        <CategoryHero
          title={catName(category.name)}
          paragraphs={content!.intro!}
          image={content!.hero!.image}
          alt={content!.hero!.alt}
        />
      ) : showBanner ? (
        <CategoryBanner name={catName(category.name)} total={bannerTotal} tiles={bannerTiles} />
      ) : (
        <h1 className="text-2xl font-bold text-ink">{catName(category.name)}</h1>
      )}

      {categoryDescription && (
        <section className="flex flex-col gap-6 border-b border-line pb-6 sm:flex-row sm:items-center">
          {category.bannerImage && (
            <div className="relative aspect-[4/3] w-full shrink-0 overflow-hidden rounded-sm bg-line/60 sm:w-72">
              <Image src={category.bannerImage} alt={catName(category.name)} fill sizes="288px" className="object-cover" />
            </div>
          )}
          <div
            className="prose prose-neutral max-w-none text-sm leading-relaxed text-ink/80 [&_a]:font-semibold [&_a]:text-ink [&_a]:underline [&_p]:mb-3 [&_p:last-child]:mb-0"
            dangerouslySetInnerHTML={{ __html: isSk ? sanitizeDescription(categoryDescription).replaceAll('href="/', 'href="/sk/') : sanitizeDescription(categoryDescription) }}
          />
        </section>
      )}

      {!showHero && !categoryDescription && content?.intro && (
        <section className="flex flex-col gap-3 border-b border-line pb-6 text-sm leading-relaxed text-ink/80">
          {content.intro.map((paragraph) => (
            <p key={paragraph}>{paragraph}</p>
          ))}
        </section>
      )}

      {shownChildren.length > 0 && !showBanner && (
        <div className="flex flex-wrap gap-2">
          {shownChildren.map((child) => (
            <Link
              key={child.id}
              href={`/kategorie/${child.fullSlug}`}
              className="rounded-full border border-line px-3 py-1 text-sm text-ink hover:border-accent hover:text-accent"
            >
              {catName(child.name)}
            </Link>
          ))}
        </div>
      )}

      {!isSk && (fullSlug.startsWith("parfemy") || fullSlug.startsWith("nisove-parfemy")) && (
        <Link
          href="/magazin/jak-vybrat-parfem"
          className="flex w-fit items-center gap-2 rounded-sm border border-line px-3 py-2 text-sm text-ink hover:border-accent hover:text-accent"
        >
          Nevíte, který parfém vybrat? Poradíme →
        </Link>
      )}

      {showAdvisor && advisorConcerns.length > 0 && (
        <KbeautyAdvisor concerns={advisorConcerns} freeShippingThreshold={settings.freeShippingThreshold} />
      )}

      <div className="flex flex-col gap-6 sm:flex-row">
        <CategoryFilters
          brands={brands}
          scentFamilies={scentFacets}
          structure={structureFacets}
          cosmetics={cosmeticsFacets}
          topProducts={topProducts}
        />

        <div className="flex flex-1 flex-col gap-6">
          {products.length === 0 ? (
            <p className="text-sm text-accent-2">
              {tr("V této kategorii jsme s vybranými filtry nic nenašli.")}
            </p>
          ) : (
            <ProductGridLoadMore
              // Forces a remount whenever the category, filters, or page
              // number changes — without this, ProductGridLoadMore's
              // useState(initialProducts) only runs on first mount, so
              // clicking a numbered Pagination link (a real navigation, but
              // to the same component instance) left it stuck showing
              // whichever page it happened to load first.
              key={`${fullSlug}-${filters.page}-${paginationQuery.toString()}`}
              initialProducts={products}
              totalPages={totalPages}
              currentPage={filters.page}
              fetchUrl={`/api/category-products/${fullSlug}?${paginationQuery.toString()}${isSk ? "&lang=sk" : ""}`}
              freeShippingThreshold={settings.freeShippingThreshold}
            />
          )}

          <Pagination
            totalPages={totalPages}
            currentPage={filters.page}
            basePath={`/kategorie/${fullSlug}`}
            queryString={paginationQuery.toString()}
          />
        </div>
      </div>

      {content?.faq && content.faq.length > 0 && (
        <section className="mt-6 flex flex-col gap-4 border-t border-line pt-8">
          <h2 className="text-lg font-bold text-ink">{content.faqTitle ?? tr("Časté otázky")}</h2>
          <div className="flex flex-col divide-y divide-line border-y border-line">
            {content.faq.map((item) => (
              <details key={item.q} className="group py-3">
                <summary className="flex cursor-pointer list-none items-center justify-between gap-4 text-sm font-semibold text-ink">
                  {item.q}
                  <span className="text-ink transition group-open:rotate-180">⌄</span>
                </summary>
                <p className="mt-2 max-w-3xl text-sm leading-relaxed text-ink/80">{item.a}</p>
                {item.list && (
                  <ul className="mt-2 max-w-3xl list-disc pl-5 text-sm leading-relaxed text-ink/80">
                    {item.list.map((line) => (
                      <li key={line}>{line}</li>
                    ))}
                  </ul>
                )}
                {item.note && <p className="mt-2 max-w-3xl text-sm leading-relaxed text-ink/80">{item.note}</p>}
                {item.link && (
                  <Link href={item.link.href} className="mt-2 inline-block text-sm font-semibold text-ink underline">
                    {item.link.label}
                  </Link>
                )}
              </details>
            ))}
          </div>
          {content.whatsappMessage && (
            <div className="flex flex-col gap-2">
              <p className="text-sm text-ink/80">{tr("Nevybrali jste? Poradíme osobně.")}</p>
              <WhatsappAdviceButton message={content.whatsappMessage} label={tr("Poradit na WhatsAppu")} />
            </div>
          )}
        </section>
      )}
    </main>
  );
}
