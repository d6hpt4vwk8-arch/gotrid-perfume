import type { Prisma } from "@prisma/client";

// Old "Typ" URLs used category leaf slugs (kept working, see perfume-structure-facets.server.ts).
const LEGACY_CONCENTRATION: Record<string, string> = {
  "parfemovane-vody": "parfemovana-voda",
  "toaletni-vody": "toaletni-voda",
  "parfemovane-oleje": "parfemovy-olej",
};

export type SortOption = "newest" | "price-asc" | "price-desc" | "bestsellers";

export interface CategoryFilterParams {
  brand?: string | string[];
  scent?: string | string[];
  gender?: string | string[];
  concentration?: string | string[];
  occasion?: string | string[];
  kind?: string | string[];
  ingredient?: string | string[];
  tag?: string | string[];
  vegan?: string;
  cf?: string;
  skinType?: string | string[];
  concern?: string | string[];
  priceMin?: string;
  priceMax?: string;
  sale?: string;
  sort?: string;
  page?: string;
}

export interface ParsedFilters {
  brandSlugs: string[];
  scentSlugs: string[];
  genderSlugs: string[];
  concentrationSlugs: string[];
  occasionSlugs: string[];
  kindSlugs: string[];
  ingredientSlugs: string[];
  tagSlugs: string[];
  veganOnly: boolean;
  crueltyFreeOnly: boolean;
  skinTypeSlugs: string[];
  concernSlugs: string[];
  priceMin: number | null;
  priceMax: number | null;
  saleOnly: boolean;
  sort: SortOption;
  page: number;
}

const SORT_OPTIONS: SortOption[] = ["newest", "price-asc", "price-desc", "bestsellers"];

function toArray(value: string | string[] | undefined): string[] {
  return Array.isArray(value) ? value : value ? [value] : [];
}

export function parseFilterParams(params: CategoryFilterParams): ParsedFilters {
  const priceMin = params.priceMin ? Number(params.priceMin) : null;
  const priceMax = params.priceMax ? Number(params.priceMax) : null;

  const sort = SORT_OPTIONS.includes(params.sort as SortOption)
    ? (params.sort as SortOption)
    : "newest";

  return {
    brandSlugs: toArray(params.brand),
    scentSlugs: toArray(params.scent),
    genderSlugs: toArray(params.gender),
    concentrationSlugs: toArray(params.concentration).map((c) => LEGACY_CONCENTRATION[c] ?? c),
    occasionSlugs: toArray(params.occasion),
    kindSlugs: toArray(params.kind),
    ingredientSlugs: toArray(params.ingredient),
    tagSlugs: toArray(params.tag),
    veganOnly: params.vegan === "1",
    crueltyFreeOnly: params.cf === "1",
    skinTypeSlugs: toArray(params.skinType),
    concernSlugs: toArray(params.concern),
    priceMin: priceMin !== null && Number.isFinite(priceMin) ? priceMin : null,
    priceMax: priceMax !== null && Number.isFinite(priceMax) ? priceMax : null,
    saleOnly: params.sale === "1",
    sort,
    page: Math.max(1, Number(params.page) || 1),
  };
}

/**
 * Builds the final product where-clause from a base scope (a category
 * subtree, a search-text match, or anything else) plus the parsed filter
 * selections. Kept generic over the scope so the same filter pipeline works
 * for both `/kategorie/[...slug]` and `/hledat`.
 *
 * `perfumeCategoryIds` is the resolved gender leaf-category
 * scope from `resolvePerfumeFilterCategoryIds` (null when the filter is
 * not active) — passed in rather than derived here since resolving it requires a
 * DB round trip.
 */
/**
 * Same-fragrance-different-size products (scripts/group-product-variants.ts)
 * only get one grid card — the rest are reachable via its size selector on
 * the product page, not as their own listing entries.
 */
export const primaryVariantWhere: Prisma.ProductWhereInput = {
  OR: [{ variantGroupKey: null }, { isPrimaryVariant: true }],
};

export function buildProductWhere(
  baseWhere: Prisma.ProductWhereInput,
  filters: ParsedFilters,
  perfumeCategoryIds?: string[] | null,
): Prisma.ProductWhereInput {
  // Sold-out products are excluded from every storefront listing by
  // default (not just an opt-in filter) — a customer browsing a category
  // shouldn't keep running into "Vyprodáno" cards, and hiding them costs
  // nothing extra since `stock` is already indexed/queried on every listing.
  // They come back automatically the moment supplier stock syncs restore
  // `stock > 0` — nothing to toggle back manually.
  const and: Prisma.ProductWhereInput[] = [baseWhere, primaryVariantWhere, { stock: { gt: 0 } }];

  if (filters.brandSlugs.length > 0) {
    and.push({ brand: { slug: { in: filters.brandSlugs } } });
  }

  if (filters.priceMin !== null || filters.priceMax !== null) {
    and.push({
      price: {
        ...(filters.priceMin !== null && { gte: filters.priceMin }),
        ...(filters.priceMax !== null && { lte: filters.priceMax }),
      },
    });
  }

  if (filters.saleOnly) {
    and.push({ compareAtPrice: { not: null } });
  }

  if (filters.scentSlugs.length > 0) {
    and.push({ scentFamilies: { some: { scentFamily: { slug: { in: filters.scentSlugs } } } } });
  }

  if (filters.skinTypeSlugs.length > 0) {
    and.push({ skinTypes: { some: { skinType: { slug: { in: filters.skinTypeSlugs } } } } });
  }

  if (filters.concernSlugs.length > 0) {
    and.push({ concerns: { some: { concern: { slug: { in: filters.concernSlugs } } } } });
  }

  if (filters.concentrationSlugs.length > 0) {
    and.push({ concentration: { in: filters.concentrationSlugs } });
  }

  if (filters.kindSlugs.length > 0) {
    and.push({ productType: { in: filters.kindSlugs } });
  }

  if (filters.ingredientSlugs.length > 0) {
    and.push({ keyIngredients: { hasSome: filters.ingredientSlugs } });
  }

  // facetTags ("group:value"): OR within one group, AND between groups.
  if (filters.tagSlugs.length > 0) {
    const byGroup = new Map<string, string[]>();
    for (const t of filters.tagSlugs) {
      const group = t.split(":")[0];
      byGroup.set(group, [...(byGroup.get(group) ?? []), t]);
    }
    for (const tags of byGroup.values()) and.push({ facetTags: { hasSome: tags } });
  }

  if (filters.veganOnly) and.push({ isVegan: true });
  if (filters.crueltyFreeOnly) and.push({ isCrueltyFree: true });

  if (filters.occasionSlugs.length > 0) {
    and.push({ occasions: { hasSome: filters.occasionSlugs } });
  }

  if (perfumeCategoryIds) {
    and.push({ categories: { some: { categoryId: { in: perfumeCategoryIds } } } });
  }

  return { visible: true, AND: and };
}

export function buildOrderBy(sort: SortOption): Prisma.ProductOrderByWithRelationInput[] {
  switch (sort) {
    case "price-asc":
      return [{ price: "asc" }];
    case "price-desc":
      return [{ price: "desc" }];
    case "bestsellers":
      return [{ salesCount: "desc" }, { createdAt: "desc" }];
    case "newest":
    default:
      // Genuinely in-hand stock (ownStock) leads even manually pinned
      // picks — selling through what we've actually bought and are
      // holding matters more than a curated pick that still has to be
      // drop-shipped fresh. Manually pinned picks (priority) come next,
      // same as before; the tie-break used to be createdAt (so the rest
      // of the category was effectively random from a shopper's
      // perspective) — salesCount surfaces real demand there instead,
      // without turning the whole category into a duplicate of the
      // dedicated "Nejprodávanější" sort, since curated picks still
      // occupy the top slots.
      return [{ ownStock: "desc" }, { priority: "desc" }, { salesCount: "desc" }];
  }
}
