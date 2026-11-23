import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { INGREDIENT_LABELS, PRODUCT_TYPE_LABELS } from "@/lib/cosmetics-taxonomy";
import { FACET_TAG_GROUPS, tagKey } from "@/lib/facet-tags";

export interface TagFacet {
  slug: string;
  name: string;
  count: number;
}

export interface CosmeticsFacets {
  skinTypes: TagFacet[];
  concerns: TagFacet[];
  /** "Druh produktu" — Product.productType */
  productTypes: TagFacet[];
  /** "Složka" — Product.keyIngredients */
  ingredients: TagFacet[];
  /** Counts for the Vegan / Cruelty-free quick toggles (0 hides the toggle). */
  vegan: number;
  crueltyFree: number;
  /** Filter groups built from Product.facetTags (candle size / wick …) that have at least one product in scope. */
  tagGroups: { key: string; title: string; options: (TagFacet & { tag: string })[] }[];
}

async function getTagGroups(baseWhere: Prisma.ProductWhereInput): Promise<CosmeticsFacets["tagGroups"]> {
  // One cheap probe so the many categories without any tagged product don't pay for the per-option counts.
  const any = await prisma.product.findFirst({
    where: { visible: true, facetTags: { isEmpty: false }, AND: [baseWhere] },
    select: { id: true },
  });
  if (!any) return [];
  const groups: CosmeticsFacets["tagGroups"] = [];
  for (const group of FACET_TAG_GROUPS) {
    const options: (TagFacet & { tag: string })[] = [];
    for (const option of group.options) {
      const tag = tagKey(group.key, option.value);
      const count = await prisma.product.count({
        where: { visible: true, AND: [baseWhere, { facetTags: { has: tag } }] },
      });
      if (count > 0) options.push({ slug: option.value, name: option.name, count, tag });
    }
    if (options.length > 0) groups.push({ key: group.key, title: group.title, options });
  }
  return groups;
}

/**
 * "Typ pleti" and "Účel" facets for products matching the given scope. Tags
 * are set manually by the admin (see product editor) — there's no reliable
 * text signal to auto-tag skin type/concern the way scent notes can be mined
 * from perfume descriptions, so this only surfaces whatever's been tagged so
 * far. Options with zero matches are dropped, so this naturally stays empty
 * outside the cosmetics catalog without needing a category-tree check.
 */
export async function getCosmeticsFacets(
  baseWhere: Prisma.ProductWhereInput,
): Promise<CosmeticsFacets> {
  const [skinTypeRows, concernRows] = await Promise.all([
    prisma.skinType.findMany({ orderBy: { name: "asc" } }),
    prisma.concern.findMany({ orderBy: { name: "asc" } }),
  ]);

  const skinTypes = await Promise.all(
    skinTypeRows.map(async (skinType) => {
      const count = await prisma.product.count({
        where: {
          visible: true,
          ...baseWhere,
          skinTypes: { some: { skinType: { id: skinType.id } } },
        },
      });
      return { slug: skinType.slug, name: skinType.name, count };
    }),
  );

  const concerns = await Promise.all(
    concernRows.map(async (concern) => {
      const count = await prisma.product.count({
        where: {
          visible: true,
          ...baseWhere,
          concerns: { some: { concern: { id: concern.id } } },
        },
      });
      return { slug: concern.slug, name: concern.name, count };
    }),
  );

  const typeGroups = await prisma.product.groupBy({
    by: ["productType"],
    where: { visible: true, productType: { not: null }, AND: [baseWhere] },
    _count: { _all: true },
  });
  const productTypes = Object.entries(PRODUCT_TYPE_LABELS)
    .map(([slug, name]) => ({ slug, name, count: typeGroups.find((g) => g.productType === slug)?._count._all ?? 0 }))
    .filter((f) => f.count > 0);

  const ingredients: TagFacet[] = [];
  for (const [slug, name] of Object.entries(INGREDIENT_LABELS)) {
    const count = await prisma.product.count({
      where: { visible: true, AND: [baseWhere, { keyIngredients: { has: slug } }] },
    });
    if (count > 0) ingredients.push({ slug, name, count });
  }
  ingredients.sort((a, b) => b.count - a.count);

  const [vegan, crueltyFree] = await Promise.all([
    prisma.product.count({ where: { visible: true, isVegan: true, AND: [baseWhere] } }),
    prisma.product.count({ where: { visible: true, isCrueltyFree: true, AND: [baseWhere] } }),
  ]);

  const tagGroups = await getTagGroups(baseWhere);

  return {
    tagGroups,
    skinTypes: skinTypes.filter((f) => f.count > 0),
    concerns: concerns.filter((f) => f.count > 0),
    productTypes,
    ingredients,
    vegan,
    crueltyFree,
  };
}
