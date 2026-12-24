/**
 * 의상 · 코디 세트 · 색 프리셋 · 부위 · 소재 이름의 ko/en 사전.
 *
 * 한국어 정본은 데이터 표의 `label` · `name` · `hint`다. 표에 항목을 더하면 아래 영어에도 같은 id를 적는다. 빠지면
 * `studio-vrm-i18n.test.tsx`의 두 언어 짝 검사가 실패한다.
 */
import { defineStudioVrmTexts } from "./studio-vrm-i18n";
import { COSTUME_PRESETS } from "./studio-vrm-poser-catalogs";
import {
  WARDROBE_FABRICS,
  WARDROBE_ITEMS,
  WARDROBE_SETS,
  WARDROBE_SLOT_LABELS,
  type WardrobeFabricId,
  type WardrobeSlot,
} from "./studio-vrm-wardrobe";

const SLOTS_EN: Readonly<Record<WardrobeSlot, string>> = {
  outer: "Outerwear",
  top: "Top",
  bottom: "Bottom",
  shoes: "Shoes",
};

const FABRICS_EN: Readonly<Record<WardrobeFabricId, string>> = {
  cotton: "Cotton",
  jersey: "Jersey",
  knit: "Knit",
  wool: "Wool",
  denim: "Denim",
  satin: "Satin",
  leather: "Leather",
  steel: "Metal",
};

const ITEMS_EN: Readonly<Record<string, readonly [name: string, hint: string]>> = {
  blazer: ["Blazer", "For school and office scenes. Use the color to show a school or team."],
  hoodie: ["Zip-up hoodie", "For casual and street scenes. Has a hood at the back."],
  coat: ["Long coat", "For autumn and detective scenes. Falls to the knees."],
  cardigan: ["Cardigan", "For cozy everyday scenes."],
  armor: ["Plate armor", "For knight and fantasy scenes. The shoulder plates stand out."],
  robe: ["Wizard robe", "For wizard and priest scenes. Has wide sleeves."],
  labcoat: ["Lab coat", "For doctor and researcher scenes. A long white coat with pockets."],
  tshirt: ["T-shirt", "A basic that goes with everything. Short sleeves."],
  shirt: ["Shirt", "Long sleeves and a collar, with a clear button line."],
  sweater: ["Turtleneck", "For winter scenes and bookish characters."],
  sailor: ["Sailor top", "For school and marine scenes. Includes the back collar and ribbon."],
  tank: ["Tank top", "For summer and workout scenes."],
  dress: ["Dress", "Top and skirt in one piece. Best worn without a bottom."],
  scrubs: ["Scrub top", "For doctors, nurses, and paramedics. A short-sleeved V-neck work top."],
  pleated: ["Pleated skirt", "A light cloth-physics skirt that collides with the body. The cloth does not collide with itself yet."],
  longskirt: ["Long skirt", "A long cloth-physics skirt that follows the thighs and calves. The cloth does not collide with itself yet."],
  shorts: ["Shorts", "For summer and active scenes."],
  pants: ["Slim pants", "For formal and everyday scenes."],
  wide: ["Wide pants", "A silhouette that flares at the hem."],
  jeans: ["Jeans", "Casual and versatile, with a rolled hem."],
  scrubpants: ["Scrub pants", "Loose, straight pants for hospital work."],
  sneakers: ["Sneakers", "A casual basic. Use the color as an accent."],
  boots: ["Ankle boots", "For autumn and travel scenes."],
  longboots: ["Tall boots", "Reach to just below the knees."],
  heels: ["High heels", "For dress and party scenes."],
  loafers: ["Loafers", "For school and office scenes."],
  sandals: ["Sandals", "For summer and vacation scenes."],
  clogs: ["Medical clogs", "Light shoes that cover the top of the foot, for hospital and lab work."],
};

const SETS_EN: Readonly<Record<string, string>> = {
  school: "School uniform set",
  knight: "Holy knight set",
  royal: "Royal dress set",
  cyber: "Cyberpunk set",
  gothic: "Gothic set",
  autumn: "Classic coat set",
  marine: "Marine sailor set",
  druid: "Forest robe set",
  casual: "Casual set",
  winter: "Winter knit set",
  office: "Office suit set",
  doctor: "Doctor’s coat set",
  surgeon: "Surgical scrubs set",
  nurse: "Nurse scrubs set",
  paramedic: "Paramedic set",
  idol: "Idol stage set",
  street: "Street hoodie set",
  detective: "Detective coat set",
  athlete: "Workout set",
  mage: "Wizard set",
  summer: "Summer dress set",
  barista: "Barista set",
  formal_evening: "Evening dress set",
  denim: "Casual denim set",
  lab_researcher: "Researcher set",
};

const COSTUMES_EN: Readonly<Record<string, string>> = {
  school: "School look (uniform)",
  knight: "Holy knight (armor)",
  royal: "Imperial court dress",
  cyber: "Cyberpunk",
  gothic: "Gothic lolita",
  autumn: "Classic coat",
  marine: "Marine sailor",
  druid: "Forest elf",
  ninja: "Shadow assassin",
  magical: "Magical girl / boy",
  wizard: "Fantasy wizard",
  murim: "Young martial artist",
  ceo: "Modern tycoon / suit",
  sporty: "Sporty tracksuit",
  explorer: "Snowfield explorer",
  steampunk: "Steampunk",
  angel: "Priest / angel",
  devil: "Demon of the abyss",
  zombie: "Jiangshi / necromancer",
  astronaut: "Astronaut",
  office: "Office suit",
  doctor: "Doctor’s coat",
  surgeon: "Surgical scrubs",
  nurse: "Nurse scrubs",
  paramedic: "Paramedic",
  idol: "Idol stage",
  samurai: "Samurai",
  witch: "Witch",
  pirate: "Pirate",
  hanbok: "Hanbok",
  maid: "Maid",
  butler: "Butler / gentleman",
  superhero: "Superhero",
  qipao: "Qipao",
  street: "Street fashion",
};

const withKind = (kind: string, texts: Readonly<Record<string, string>>) =>
  Object.fromEntries(Object.entries(texts).map(([id, text]) => [`${kind}.${id}`, text]));

/** 이름을 읽는 id는 `slot.` · `fabric.` · `item.` · `hint.` · `set.` · `costume.` 뒤에 데이터의 id를 붙인다. */
export const { useText: useWardrobeNames, textNow: wardrobeNameNow } = defineStudioVrmTexts(
  "studio.vrmWardrobeNames.",
  {
    ...withKind("slot", WARDROBE_SLOT_LABELS),
    ...Object.fromEntries(WARDROBE_FABRICS.map(({ id, label }) => [`fabric.${id}`, label])),
    ...Object.fromEntries(WARDROBE_ITEMS.flatMap(({ id, label, hint }) => [[`item.${id}`, label], [`hint.${id}`, hint]])),
    ...Object.fromEntries(WARDROBE_SETS.map(({ id, label }) => [`set.${id}`, label])),
    ...Object.fromEntries(COSTUME_PRESETS.map(({ id, name }) => [`costume.${id}`, name])),
  },
  {
    ...withKind("slot", SLOTS_EN),
    ...withKind("fabric", FABRICS_EN),
    ...Object.fromEntries(Object.entries(ITEMS_EN).flatMap(([id, [name, hint]]) => [[`item.${id}`, name], [`hint.${id}`, hint]])),
    ...withKind("set", SETS_EN),
    ...withKind("costume", COSTUMES_EN),
  },
);
