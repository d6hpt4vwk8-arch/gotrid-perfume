// Filter groups built from Product.facetTags ("group:value"). Labels are Czech; the storefront translates them with tr().
export interface FacetTagGroup {
  key: string;
  title: string;
  options: { value: string; name: string }[];
}

export const FACET_TAG_GROUPS: FacetTagGroup[] = [
  {
    key: "type",
    title: "Typ osvěžovače",
    options: [
      { value: "spray", name: "Spreje" },
      { value: "refill", name: "Náplně a elektrické osvěžovače" },
      { value: "gel", name: "Gelové a pevné osvěžovače" },
      { value: "diffuser", name: "Difuzéry a vonné tyčinky" },
      { value: "wc", name: "Osvěžovače na WC" },
      { value: "closet", name: "Vůně do skříně a prádla" },
    ],
  },
  {
    key: "size",
    title: "Velikost svíčky",
    options: [
      { value: "mini", name: "Mini (do 100 g)" },
      { value: "small", name: "Malá (100–250 g)" },
      { value: "medium", name: "Střední (250–450 g)" },
      { value: "large", name: "Velká (nad 450 g)" },
    ],
  },
  {
    key: "wick",
    title: "Knot",
    options: [{ value: "wood", name: "Dřevěný knot" }],
  },
];

export const tagKey = (group: string, value: string) => `${group}:${value}`;
