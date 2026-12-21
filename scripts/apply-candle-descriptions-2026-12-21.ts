// Replaces one-line stub descriptions of candles (CS + SK) with text built only from facts in the product name, plus the
// scent notes / burn time printed on the Mainstays, Better Homes & Gardens and Candle-lite labels.
//   npx tsx --env-file=.env scripts/apply-candle-descriptions-2026-12-21.ts            dry run, prints samples
//   npx tsx --env-file=.env scripts/apply-candle-descriptions-2026-12-21.ts --apply    write (saves the old texts first)
//   npx tsx --env-file=.env scripts/apply-candle-descriptions-2026-12-21.ts --revert   restore the old texts
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { prisma } from "../src/lib/prisma";

const SNAPSHOT = "ops/snapshots/candle-descriptions-before-2026-12-21.json";
type Pair = [string, string]; // [cs, sk]

const SCENTS: [RegExp, Pair][] = [
  [/cherry blos+om/, ["třešňový květ", "čerešňový kvet"]],
  [/anti tobac?co/, ["proti tabákovému zápachu", "proti tabakovému zápachu"]],
  [/apple\s*-?\s*cinnamon/, ["jablko a skořice", "jablko a škorica"]],
  [/bay leaf & blackberry/, ["bobkový list a ostružina", "bobkový list a černica"]],
  [/blooming jasmine/, ["rozkvetlý jasmín", "rozkvitnutý jazmín"]],
  [/blueberry cheesecake/, ["borůvkový cheesecake", "čučoriedkový cheesecake"]],
  [/cactus flower/, ["květ kaktusu", "kvet kaktusu"]],
  [/chocolate\s*-?\s*cherry/, ["čokoláda a třešeň", "čokoláda a čerešňa"]],
  [/chocolate orange/, ["čokoláda a pomeranč", "čokoláda a pomaranč"]],
  [/cinnamon\s*-\s*cloves/, ["skořice a hřebíček", "škorica a klinčeky"]],
  [/cranberry\s*-\s*bamboo leaves/, ["brusinka a bambusové listy", "brusnica a bambusové listy"]],
  [/cut rose/, ["řezaná růže", "rezaná ruža"]],
  [/floral happiness/, ["květinová směs (Floral Happiness)", "kvetinová zmes (Floral Happiness)"]],
  [/flower garden/, ["květinová zahrada", "kvetinová záhrada"]],
  [/frozen berries/, ["mražené lesní plody", "mrazené lesné plody"]],
  [/(fruits forest|forest fruits)/, ["lesní plody", "lesné plody"]],
  [/gingerbread/, ["perník", "perník"]],
  [/green tea/, ["zelený čaj", "zelený čaj"]],
  [/black tea/, ["černý čaj", "čierny čaj"]],
  [/hibiscus white sage/, ["ibišek a bílá šalvěj", "ibištek a biela šalvia"]],
  [/home sweet home|sweet home/, ["Sweet Home", "Sweet Home"]],
  [/lemongrass\s*-\s*herbs/, ["citronová tráva a byliny", "citrónová tráva a byliny"]],
  [/mulled wine/, ["svařené víno", "varené víno"]],
  [/mystic garden/, ["Mystic Garden", "Mystic Garden"]],
  [/raspberry cloud/, ["malinový obláček (Raspberry Cloud)", "malinový obláčik (Raspberry Cloud)"]],
  [/(rasberry|rasoberry|raspberry) white lavender/, ["malina a bílá levandule", "malina a biela levanduľa"]],
  [/sandalwood/, ["santalové dřevo", "santalové drevo"]],
  [/self care spa/, ["Self Care Spa", "Self Care Spa"]],
  [/spa garden/, ["Spa Garden", "Spa Garden"]],
  [/spring refreshment/, ["jarní svěžest", "jarná sviežosť"]],
  [/strawberry|jahoda/, ["jahoda", "jahoda"]],
  [/vanilla\s*-?\s*amber/, ["vanilka a ambra", "vanilka a ambra"]],
  [/vanilla\s*-?\s*orange/, ["vanilka a pomeranč", "vanilka a pomaranč"]],
  [/vanilla cupcake/, ["vanilkový cupcake", "vanilkový cupcake"]],
  [/vanilla dream/, ["vanilkový sen", "vanilkový sen"]],
  [/vanilla orchid/, ["vanilka a orchidej", "vanilka a orchidea"]],
  [/burbon vanilla/, ["bourbonská vanilka", "bourbonská vanilka"]],
  [/white flower/, ["bílé květy", "biele kvety"]],
  [/winter air/, ["zimní vzduch", "zimný vzduch"]],
  [/winter cookies/, ["zimní sušenky", "zimné sušienky"]],
  [/winter tree/, ["zimní stromek", "zimný stromček"]],
  [/fir tree/, ["jedle", "jedľa"]],
  [/grandma kitchen/, ["babiččina kuchyně", "babičkina kuchyňa"]],
  [/golden touch/, ["Golden Touch", "Golden Touch"]],
  [/coffee|coffe\b/, ["káva", "káva"]],
  [/cinn?amon/, ["skořice", "škorica"]],
  [/lavender/, ["levandule", "levanduľa"]],
  [/lilac/, ["šeřík", "orgován"]],
  [/orange/, ["pomeranč", "pomaranč"]],
  [/lemon/, ["citron", "citrón"]],
  [/cherry/, ["třešeň", "čerešňa"]],
  [/raspberry/, ["malina", "malina"]],
  [/vanilla/, ["vanilka", "vanilka"]],
  [/peony|penony/, ["pivoňka", "pivónia"]],
  [/\brose\b/, ["růže", "ruža"]],
  [/passion/, ["Passion", "Passion"]],
  [/halloween/, ["Halloween", "Halloween"]],
  [/oritental/, ["orientální", "orientálna"]],
  [/relaxation/, ["Relaxation", "Relaxation"]],
  [/\blove\b/, ["Love", "Love"]],
  [/\bfig\b/, ["fík", "figa"]],
  [/opium/, ["Opium", "Opium"]],
  [/\bsea\b/, ["moře", "more"]],
  [/cotton fresh/, ["čerstvá bavlna", "čerstvá bavlna"]],
  [/citronela/, ["citronela", "citronela"]],
];

// Printed on the labels of these exact items.
const LABEL_NOTES: Record<string, { name: string; notes: Pair }> = {
  "TDE-880715": { name: "Cedar & Fig", notes: ["divoký fík, dubový mech, modrý cedr", "divá figa, dubový mach, modrý céder"] },
  "TDE-880723": { name: "Frosty Sorbet Pops", notes: ["pomeranč, citrusy, ovoce", "pomaranč, citrusy, ovocie"] },
  "TDE-880732": { name: "Juicy Watermelon", notes: ["vodní meloun, sladký meloun cantaloupe, medový meloun", "červený melón, sladký melón cantaloupe, medový melón"] },
  "TDE-880727": { name: "Lilac Breeze", notes: ["květ šeříku, jablko, fialka", "kvet orgovánu, jablko, fialka"] },
  "TDE-880722": { name: "Marshmallow Pumpkin Treats", notes: ["dýňové koření, marshmallow, vanilka", "tekvicové korenie, marshmallow, vanilka"] },
  "TDE-880714": { name: "Pink Fig & Spruce", notes: ["růžový fík, červený pomeranč, cesmína, pepř, nové koření, muškátový oříšek, bříza, smrk", "ružová figa, červený pomaranč, cezmína, čierne korenie, nové korenie, muškátový orech, breza, smrek"] },
  "TDE-880724": { name: "Frosted Pumpkin Cupcakes", notes: ["dýňové koření, vanilka, máslový krém", "tekvicové korenie, vanilka, maslový krém"] },
  "TDE-880729": { name: "Pumpkin Spice", notes: ["dýně, muškátový oříšek, skořice", "tekvica, muškátový orech, škorica"] },
  "TDE-880726": { name: "Spun Pumpkin Sugar", notes: ["javor, skořice, hřebíček", "javor, škorica, klinčeky"] },
  "TDE-880716": { name: "Backyard Bonfire", notes: ["kardamom, černý vetiver, bourbonská vanilka", "kardamóm, čierny vetiver, bourbonská vanilka"] },
};

const COLORS: [RegExp, Pair][] = [
  [/bílá a šedá/, ["bílá a šedá", "biela a sivá"]],
  [/bíl[ýá] - (modrý)/, ["bílá a modrá", "biela a modrá"]],
  [/bíl[ýá] (- zlutý|- žlutý|\+ žlutý)/, ["bílá a žlutá", "biela a žltá"]],
  [/bílý \+ stříbrný/, ["bílá a stříbrná", "biela a strieborná"]],
  [/ecru \+ zlatý/, ["krémová a zlatá", "krémová a zlatá"]],
  [/ecru - červený/, ["krémová a červená", "krémová a červená"]],
  [/slonová kost|\bivory\b/, ["slonová kost", "slonovinová"]],
  [/cappuccino/, ["cappuccino", "cappuccino"]],
  [/bíl[ýáé](?![a-zá-ž])|\bwhite$| white 1ks/, ["bílá", "biela"]],
  [/červen[ýá]|czerwony| red( mix| 1ks|$)/, ["červená", "červená"]],
  [/\b(ercu|ecru|ecu)\b|krémový/, ["krémová", "krémová"]],
  [/šed[ýá]| grey /, ["šedá", "sivá"]],
  [/zelen[ýá](?! čaj)/, ["zelená", "zelená"]],
  [/žlut[ýá]| yellow/, ["žlutá", "žltá"]],
  [/fialový/, ["fialová", "fialová"]],
  [/růžový|pink blush/, ["růžová", "ružová"]],
  [/\bblue\b/, ["modrá", "modrá"]],
  [/bordo/, ["bordó", "bordová"]],
  [/černý(?! čaj)/, ["černá", "čierna"]],
  [/stříbrný| silver /, ["stříbrná", "strieborná"]],
  [/zlatá| gold /, ["zlatá", "zlatá"]],
  [/coffee$/, ["kávová", "kávová"]],
  [/\bnude\b/, ["nude", "nude"]],
];

type Kind = "tea" | "maxi" | "figure" | "tree" | "flower" | "disc" | "pillar" | "lantern" | "set" | "candle";
function kindOf(n: string): Kind {
  if (/maxi/.test(n) && /(čajové|tea lights)/.test(n)) return "maxi";
  if (/čajov|tea lights/.test(n)) return "tea";
  if (/aromalampa/.test(n)) return "set";
  if (/lampion/.test(n)) return "lantern";
  if (/stromeček|choinka|royal tree|wonderland tree/.test(n)) return "tree";
  if (/(květ|růže|velvet rose|buket)/.test(n) && /(lilie|růže|velvet|buket)/.test(n)) return "flower";
  if (/figur|christmas angel|snowman|sněhulák/.test(n)) return "figure";
  if (/\bdisk\b/.test(n)) return "disc";
  if (/válec|sloupové|glamorous/.test(n)) return "pillar";
  return "candle";
}

const KIND_TEXT: Record<Kind, { type: Pair; use: Pair }> = {
  tea: { type: ["čajové svíčky", "čajové sviečky"], use: ["Do aromalampy, lucerny nebo svícnu a pro příjemné světlo na stole.", "Do aromalampy, lampáša alebo svietnika a na príjemné svetlo na stole."] },
  maxi: { type: ["velké (maxi) čajové svíčky", "veľké (maxi) čajové sviečky"], use: ["Do lucerny nebo svícnu; jsou větší než běžné čajové svíčky.", "Do lampáša alebo svietnika; sú väčšie ako bežné čajové sviečky."] },
  figure: { type: ["dekorativní svíčka ve tvaru figurky", "dekoratívna sviečka v tvare figúrky"], use: ["Ozdoba stolu nebo police, zejména v zimě a o Vánocích, a milý drobný dárek.", "Ozdoba stola alebo poličky, najmä v zime a na Vianoce, a milý drobný darček."] },
  tree: { type: ["dekorativní svíčka ve tvaru stromečku", "dekoratívna sviečka v tvare stromčeka"], use: ["Vánoční dekorace na stůl nebo polici a drobný dárek.", "Vianočná dekorácia na stôl alebo poličku a drobný darček."] },
  flower: { type: ["dekorativní svíčka ve tvaru květu", "dekoratívna sviečka v tvare kvetu"], use: ["Ozdoba stolu a dárek k narozeninám nebo svátku.", "Ozdoba stola a darček k narodeninám alebo meninám."] },
  disc: { type: ["svíčka ve tvaru disku", "sviečka v tvare disku"], use: ["Na svícen nebo tác jako součást dekorace stolu.", "Na svietnik alebo tácku ako súčasť dekorácie stola."] },
  pillar: { type: ["sloupové svíčky", "stĺpové sviečky"], use: ["Na svícen, tác nebo do adventní a stolní dekorace.", "Na svietnik, tácku alebo do adventnej a stolovej dekorácie."] },
  lantern: { type: ["dekorativní lampion", "dekoratívny lampáš"], use: ["Dekorace na stůl nebo polici.", "Dekorácia na stôl alebo poličku."] },
  set: { type: ["dárková sada s aromalampou, svíčkou a voskem", "darčeková súprava s aromalampou, sviečkou a voskom"], use: ["Hotový dárek pro ty, kdo mají rádi vonný domov.", "Hotový darček pre tých, ktorí majú radi voňavý domov."] },
  candle: { type: ["svíčka", "sviečka"], use: ["Zpříjemní večer doma a hodí se i jako drobný dárek.", "Spríjemní večer doma a hodí sa aj ako drobný darček."] },
};

const BRANDS = ["Yankee Candle", "Nature's Wick by WoodWick", "WoodWick", "Wood Wick", "Bispol", "Bartek", "Walmart", "Tea Lights", "Tesori d'Oriente", "Air wick", "Arôme", "Admit", "Solo", "Life", "Glade", "CL"];
const BRAND_LABEL: Record<string, string> = { CL: "Candle-lite", "Wood Wick": "WoodWick", "Tea Lights": "", "Air wick": "Air Wick", "Nature's Wick by WoodWick": "WoodWick" };

const num = (s: string) => s.replace(".", ",");

const OVERRIDE: Record<string, Pair> = {
  "TDE-350252": ["jablečný sad a cejlonská skořice", "jablkový sad a cejlónska škorica"],
  "TDE-350258": ["pomeranč a vonná tyčinka", "pomaranč a voňavá tyčinka"],
};

// The scent name as the maker writes it, taken from the product name.
function scentName(name: string, brand: string, kind: Kind): string | undefined {
  const named = ["Yankee Candle", "WoodWick", "Wood Wick", "Nature's Wick by WoodWick", "Tesori d'Oriente", "Glade", "CL"].includes(brand);
  const bartekJar = brand === "Bartek" && kind === "candle" && /115\s*g/i.test(name);
  if (!(named || bartekJar) || kind === "set") return undefined;
  let t = name.slice(brand.length)
    .replace(/Wood Wick|Tumbler|Sklo velké\/|vonná|svíčk[ay]|signature|Signature|s dřevěným knotem|střední|velk[áéý]|Value|3 knoty/gi, " ")
    .replace(/\d+(?:[.,]\d+)?\s*g(?![a-z])/gi, " ")
    .replace(/\s+/g, " ").trim();
  if (!t) return undefined;
  if (t === t.toLowerCase()) t = t.replace(/(^|\s)([a-z])/g, (_, a, b) => a + b.toUpperCase());
  return t;
}

function build(code: string, name: string): { cs: string; sk: string } {
  const n = name.toLowerCase();
  let kind = kindOf(n);
  const brandRaw = BRANDS.find((b) => name.startsWith(b)) ?? "";
  let brand = BRAND_LABEL[brandRaw] ?? brandRaw;
  const label = LABEL_NOTES[code];
  if (label) brand = code === "TDE-880714" ? "Better Homes & Gardens" : "Mainstays";
  // Plain-word lines get a translated scent; named lines (Yankee, WoodWick, Bartek jars…) keep the maker's own scent name.
  const decorative = ["figure", "tree", "flower", "pillar", "lantern", "set", "disc"].includes(kind);
  const ownName = scentName(name, brandRaw, kind);
  const scent = label
    ? undefined
    : OVERRIDE[code] ?? (ownName
      ? ([ownName, ownName] as Pair)
      : ["Bispol", "Tea Lights", "Life", "Solo", ""].includes(brandRaw) || (brandRaw === "Bartek" && /lavender|cherry blos|coffee|green tea/.test(n) && decorative)
        ? (decorative && !/lavender|cherry blos|coffee|green tea/.test(n) ? undefined : SCENTS.find(([re]) => re.test(n))?.[1])
        : undefined);
  const color = ["tea", "maxi", "candle", "set"].includes(kind) && !/metalic|válec/.test(n) ? undefined : COLORS.find(([re]) => re.test(n))?.[1];

  const weight = [...n.matchAll(/(\d+(?:[.,]\d+)?)\s*g\b/g)].map((m) => m[1]);
  const volumeSet = n.match(/(\d+)\s*x\s*(\d+)\s*g\b/);
  const count = n.match(/(\d+)\s*ks\b/)?.[1] ?? n.match(/@\s*(\d+)/)?.[1];
  const dim = n.match(/\b(\d{2,3}x\d{2,3})\b/)?.[1]?.replace("x", " × ");
  const dimSlash = n.match(/\b(\d{2})\/(\d{2,3})(?![-\d])/);
  const graded = n.match(/\b(\d{2})\/(\d{2}(?:-\d{2,3}){2,})/);
  const height = !dim && !dimSlash && !graded ? n.match(/(\d{2,3})\s*mm\b/)?.[1] ?? n.match(/(?:figurka|angel|disk|xmas|gnom)\s+(\d{2,3})\b/)?.[1] ?? n.match(/(\d{2})\s*cm\b/)?.[1] : undefined;
  const heightUnit = /\d\s*cm\b/.test(n) ? "cm" : "mm";

  const rows: Pair[] = [];
  if (label) rows.push([`Vůně: ${label.name}`, `Vôňa: ${label.name}`], [`Tóny vůně: ${label.notes[0]}`, `Tóny vône: ${label.notes[1]}`]);
  else if (scent) rows.push([`Vůně: ${scent[0]}`, `Vôňa: ${scent[1]}`]);
  if (color) rows.push([`Barva: ${color[0]}`, `Farba: ${color[1]}`]);
  if (count && !volumeSet) rows.push([`Počet kusů v balení: ${count}`, `Počet kusov v balení: ${count}`]);
  if (volumeSet) rows.push([`Balení: ${volumeSet[1]} × ${volumeSet[2]} g`, `Balenie: ${volumeSet[1]} × ${volumeSet[2]} g`]);
  else if (weight.length) rows.push([`Hmotnost: ${num(weight[weight.length - 1])} g`, `Hmotnosť: ${num(weight[weight.length - 1])} g`]);
  if (graded) {
    const hs = graded[2].split("-").join(", ");
    rows.push([`Průměr ${graded[1]} mm, výšky ${hs} mm`, `Priemer ${graded[1]} mm, výšky ${hs} mm`]);
  } else if (dim) rows.push([`Rozměr: ${dim} mm`, `Rozmer: ${dim} mm`]);
  else if (dimSlash) rows.push([`Rozměr: ${dimSlash[1]} × ${dimSlash[2]} mm`, `Rozmer: ${dimSlash[1]} × ${dimSlash[2]} mm`]);
  else if (height) rows.push([`Velikost: ${height} ${heightUnit}`, `Veľkosť: ${height} ${heightUnit}`]);
  if (/diod/.test(n)) rows.push(["S LED diodou", "S LED diódou"]);
  if (/metalic/.test(n)) rows.push(["Metalická povrchová úprava", "Metalická povrchová úprava"]);
  if (/woodwick|wood wick/.test(n)) rows.push(["Dřevěný knot, který při hoření jemně praská", "Drevený knôt, ktorý pri horení jemne praská"]);
  if (/3 knoty/.test(n)) rows.push(["3 knoty", "3 knôty"]);
  if (["TDE-880416", "TDE-880417", "TDE-880418", "TDE-880419", "TDE-880420", "TDE-880421"].includes(code)) rows.push(["3 knoty, sklenice s kosočtvercovým brusem", "3 knôty, pohár s kosoštvorcovým brúsením"]);
  if (["TDE-880416", "TDE-880417", "TDE-880419", "TDE-880421"].includes(code)) rows.push(["Doba hoření: až 40 hodin", "Doba horenia: až 40 hodín"]);
  if (/signature/.test(n)) rows.push(["Řada Yankee Candle Signature", "Rad Yankee Candle Signature"]);

  if (kind === "candle" && /válec/.test(n)) kind = "pillar";
  const t = KIND_TEXT[kind];
  const scented = !!(label || scent) || /vonn|yankee|woodwick|wood wick|walmart|^cl |tesori/.test(n);
  let type: Pair = t.type;
  if (kind === "candle" && scented) type = ["vonná svíčka", "vonná sviečka"];
  if (kind === "pillar" && /válec/.test(n) && (!count || count === "1")) type = ["sloupová svíčka", "stĺpová sviečka"];
  if ((kind === "tea" || kind === "maxi") && (scent || /vonné/.test(n))) type = [`vonné ${t.type[0]}`, `voňavé ${t.type[1]}`];
  const brandText = brand ? ` ${brand}` : "";
  const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;");
  const html = (i: 0 | 1, title: string) => {
    const cap = type[i][0].toUpperCase() + type[i].slice(1);
    const intro = `${cap}${brandText}${label ? ` s vůní ${label.name}` : ""}.`;
    const introSk = `${cap}${brandText}${label ? ` s vôňou ${label.name}` : ""}.`;
    const safety = i === 0
      ? "Zapalujte na rovném nehořlavém podkladu, nenechávejte bez dozoru a mimo dosah dětí a zvířat."
      : "Zapaľujte na rovnom nehorľavom podklade, nenechávajte bez dozoru a mimo dosahu detí a zvierat.";
    return `<p>${esc(i === 0 ? intro : introSk)} ${esc(t.use[i])}</p>` +
      (rows.length ? `<ul>${rows.map((r) => `<li>${esc(r[i])}</li>`).join("")}</ul>` : "") +
      `<p>${safety}</p>`;
  };
  return { cs: html(0, name), sk: html(1, name) };
}

const plain = (h: string | null) => (h ?? "").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();

async function main() {
  if (process.argv.includes("--revert")) {
    const snap: { id: string; description: string | null; descriptionSk: string | null }[] = JSON.parse(readFileSync(SNAPSHOT, "utf8"));
    for (const s of snap) await prisma.product.update({ where: { id: s.id }, data: { description: s.description, descriptionSk: s.descriptionSk } });
    console.log("restored", snap.length);
    return;
  }
  const all = await prisma.product.findMany({
    where: { visible: true, name: { contains: "svíčk", mode: "insensitive" } },
    select: { id: true, code: true, name: true, description: true, descriptionSk: true },
    orderBy: { name: "asc" },
  });
  const yankee = await prisma.product.findMany({
    where: { visible: true, name: { startsWith: "Yankee" } },
    select: { id: true, code: true, name: true, description: true, descriptionSk: true },
  });
  const seen = new Set<string>();
  const stubs = [...all, ...yankee].filter((p) => {
    if (seen.has(p.id)) return false;
    seen.add(p.id);
    if (!/svíčk/i.test(p.name) || /svícen|zapalova|stojan/i.test(p.name)) return false;
    const d = plain(p.description);
    return /svíčka značky|svíčky značky/.test(d) || d.length < 220;
  });
  console.log("stubs:", stubs.length);

  if (!process.argv.includes("--apply")) {
    const out = stubs.map((p) => ({ code: p.code, name: p.name, ...build(p.code, p.name) }));
    writeFileSync("/private/tmp/claude-501/s/785259974163/scratchpad/candle-preview.json", JSON.stringify(out));
    for (let i = 0; i < out.length; i += 23) console.log(out[i].code, out[i].name, "\n   ", plain(out[i].cs.replace(/<\/li>/g, "; ")).replace(/ Zapalujte.*/, ""));
    return;
  }
  if (!existsSync(SNAPSHOT)) writeFileSync(SNAPSHOT, JSON.stringify(stubs.map((p) => ({ id: p.id, code: p.code, description: p.description, descriptionSk: p.descriptionSk }))));
  for (const p of stubs) {
    const d = build(p.code, p.name);
    await prisma.product.update({ where: { id: p.id }, data: { description: d.cs, descriptionSk: d.sk } });
  }
  console.log("updated", stubs.length);
}

main().finally(() => prisma.$disconnect());
