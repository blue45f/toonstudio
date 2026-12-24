/**
 * 아바타 조형 목록의 이름과 설명을 id로 읽는 ko/en 사전. 한국어 정본은 각 목록의 `label`·`hint`다.
 * id는 `<목록>.<항목 id>.label`과 `<목록>.<항목 id>.hint`다.
 */
import {
  AVATAR_FORGE_BANG_STYLE_OPTIONS,
  AVATAR_FORGE_FACE_ACCENT_OPTIONS,
  AVATAR_FORGE_FACE_LIMITS,
  AVATAR_FORGE_HAIR_LIMITS,
  AVATAR_FORGE_HAIR_STYLE_OPTIONS,
  AVATAR_FORGE_PRESETS,
  avatarForgeBangStyleOptions,
  type AvatarForgeBangStyle,
  type AvatarForgeFaceAccentId,
  type AvatarForgeFaceParams,
  type AvatarForgeHairStyle,
  type AvatarForgeSemanticFaceMorphId,
} from "./studio-vrm-avatar-forge";
import { STUDIO_VRM_CHARACTER_VARIANTS } from "./studio-vrm-character-variants";
import { defineStudioVrmTexts } from "./studio-vrm-i18n";
import {
  STUDIO_VRM_PROPORTION_LIMITS,
  STUDIO_VRM_PROPORTION_PRESETS,
  type StudioVrmProportionKey,
} from "./studio-vrm-proportion-core";

import type { ShortHairStyle } from "./studio-vrm-short-hair";

type NameEntry = readonly [label: string, hint?: string];

const PRESETS_EN: Readonly<Record<string, NameEntry>> = {
  "natural-short": ["Natural short", "Natural short hair for a contemporary lead"],
  "soft-bob": ["Soft bob", "A round face with a soft bob"],
  "romance-long": ["Romance long", "A long silhouette for romance fantasy panels"],
  "action-pony": ["Action ponytail", "A high ponytail that shows movement clearly"],
  "pop-twin": ["Pop twintails", "Twintails for idol and school stories"],
  "elegant-bun": ["Elegant bun", "A neat updo for historical, office, and medical scenes"],
  "androgynous-crop": ["Androgynous", "A short cut that suits any gender expression"],
  "silver-senior": ["Silver senior", "A silver bob for middle-aged and older characters"],
  "fiery-long": ["Fiery long", "Long, intense red hair"],
  "mint-bob": ["Mint bob", "A cool mint bob"],
  "gold-pony": ["Golden ponytail", "A bright blond ponytail"],
  "ink-twin": ["Ink twintails", "Black twintails"],
  "sakura-bun": ["Cherry blossom bun", "A pink-toned updo"],
  "hero-crop": ["Hero crop", "A neat short cut for action"],
  "wave-diva": ["Wavy diva", "Long hair with loose, flowing waves"],
  "braid-scholar": ["Braided scholar", "A calm look with a single braid"],
  "twin-braid-village": ["Twin braids", "Simple braids on both sides"],
  "hime-noble": ["Hime noble", "A classic hime cut with straight sidelocks"],
  "wolf-rebel": ["Wolf rebel", "A rough, layered wolf cut"],
  "halfup-idol": ["Half-up idol", "A half-up style with one stray strand"],
  "pixie-sport": ["Sporty pixie", "A short, light pixie cut"],
};

const VARIANTS_EN: Readonly<Record<string, readonly [label: string, hint: string, tags: string]>> = {
  "sunny-short": ["Cheerful short cut", "Light brown short hair with short bangs. Suits lively everyday stories.", "Everyday · Bright · Short hair"],
  "hime-elegant": ["Elegant hime cut", "Black hime cut that falls smoothly. For solemn or fantasy heroines.", "Fantasy · Elegant · Black hair"],
  "sporty-ponytail": ["Sporty ponytail", "A high ponytail in fresh blond. Suits sports and school panels.", "School · Sports · Blond"],
  "bookish-twin-braid": ["Calm twin braids", "Braids on both sides with a calm, bookish feel.", "School · Calm · Braids"],
  "idol-twintail": ["Idol twintails", "Pastel pink twintails with a touch of blush. A showy look for stage panels.", "Idol · Pastel · Showy"],
  "street-wolf": ["Street wolf cut", "A heavy wolf cut in ash tones. Suits urban and action stories.", "Urban · Action · Ash"],
  "gentle-bun": ["Neat updo", "Hair twisted up into a clean bun. For mature office workers and teachers.", "Mature · Neat · Updo"],
  "airy-wavy": ["Soft fluffy waves", "Medium hair with soft waves. For healing and romance stories.", "Romance · Healing · Waves"],
};

const HAIR_EN: Readonly<Record<AvatarForgeHairStyle, NameEntry>> = {
  none: ["No hair", "Turns off the added hair parts."],
  short: ["Short", "A light short cut"],
  bob: ["Bob", "A chin-length bob"],
  long: ["Long", "Long hair that falls down the back"],
  ponytail: ["Ponytail", "An active style tied at the back"],
  twintail: ["Twintails", "Hair tied on both sides"],
  bun: ["Bun", "Hair put up neatly in a bun"],
  wavy: ["Wavy long", "Long hair with loose, flowing waves"],
  braid: ["Braid", "A single braid down the back"],
  "twin-braid": ["Twin braids", "Braids down both sides"],
  hime: ["Hime cut", "Straight sidelocks and long straight hair"],
  wolf: ["Wolf cut", "Layers that are short on top and long at the back"],
  "half-up": ["Half-up", "The top is tied and the rest falls loose"],
  pixie: ["Pixie", "A short, lively cut"],
  comma: ["Comma part", "A part with one side of the bangs curling in above the brow"],
  crop: ["Crop", "A short front line, lightly trimmed above the ears"],
  quiff: ["Quiff", "A cut that shows the forehead with the top swept back"],
};

const BANGS_EN: Readonly<Record<AvatarForgeBangStyle, NameEntry>> = {
  full: ["Full bangs", "Basic three-lock bangs that cover the forehead"],
  split: ["Center part", "Bangs parted in the middle and swept to both sides"],
  "side-swept": ["Side-swept bangs", "Long, asymmetric bangs swept to one side"],
  curtain: ["Curtain bangs", "Long curtain bangs that frame the face"],
  blunt: ["Blunt bangs", "Bangs cut in a straight line"],
  none: ["No bangs", "Hair swept back from the forehead"],
};

const SHORT_BANGS_EN: Readonly<Record<ShortHairStyle, string>> = {
  comma: "Comma bangs",
  crop: "Short blunt bangs",
  quiff: "Swept-up bangs",
};

const ACCENTS_EN: Readonly<Record<AvatarForgeFaceAccentId, NameEntry>> = {
  blush: ["Blush", "Adds soft color to the cheeks."],
  freckles: ["Freckles", "Adds small dots around the nose and cheeks."],
  "beauty-mark": ["Beauty mark", "Adds a small accent to the face."],
};

const FACE_LIMITS_EN: Readonly<Record<keyof AvatarForgeFaceParams, NameEntry>> = {
  headWidth: ["Face width"],
  headHeight: ["Face length"],
  headDepth: ["Face depth"],
  cheekVolume: ["Fullness"],
  chinLength: ["Chin length"],
};

const HAIR_LIMITS_EN: Readonly<Record<keyof typeof AVATAR_FORGE_HAIR_LIMITS, NameEntry>> = {
  volume: ["Overall volume"],
  length: ["Length"],
  strandWidth: ["Strand thickness"],
  fringe: ["Bangs"],
  curl: ["Curl"],
  shine: ["Shine"],
  wave: ["Wave"],
  ahoge: ["Stray strand"],
  tailHeight: ["Tie height"],
};

const PROPORTIONS_EN: Readonly<Record<StudioVrmProportionKey, NameEntry>> = {
  overallHeight: ["Overall height", "Scales all joint spacing. The head-to-body ratio stays the same."],
  headBodyRatio: ["Head-to-body ratio (head size)", "Higher values make the head larger and the figure fewer heads tall."],
  armLength: ["Arm length", "Upper arm + forearm"],
  legLength: ["Leg length", "Thigh + shin"],
  torsoLength: ["Torso length", "Pelvis to base of neck"],
  shoulderWidth: ["Shoulder width", "Left and right collarbone offset"],
  handScale: ["Hand size", "Scales evenly, fingers included"],
  footScale: ["Foot size", "Scales evenly, toes included"],
  neckLength: ["Neck length", "Neck to head joint"],
};

const PROPORTION_PRESETS_EN: Readonly<Record<string, NameEntry>> = {
  "realistic-8": ["8 heads · Realistic", "True-to-life proportions. The baseline for realistic drama and stories for mature readers"],
  "webtoon-7": ["7 heads · Webtoon", "Standard proportions for a vertical-scroll webtoon lead"],
  "shonen-6": ["6 heads · Shonen", "Sturdy proportions that make action easy to read"],
  "cartoon-5": ["5 heads · Cartoon", "Rounded proportions for comedy"],
  "mini-4": ["4 heads · Mini", "Mini characters and merchandise art"],
  "sd-chibi-3": ["3 heads · SD chibi", "SD chibi. Gag panels and stickers"],
  "runway-9": ["9 heads · Runway", "Exaggerated tall proportions for fashion and fantasy"],
};

/** 얼굴 모양 항목은 모델을 검사해야 목록이 나오므로 두 언어를 함께 적는다. */
const FACE_MORPHS: Readonly<Record<AvatarForgeSemanticFaceMorphId, Readonly<{ ko: NameEntry; en: NameEntry }>>> = {
  eyeSize: {
    ko: ["눈 크기", "모델 고유 shape key를 우선 사용하고, 없으면 눈 랜드마크 주변 메시를 부드럽게 조형해요."],
    en: ["Eye size", "Uses the model’s shape keys first, or gently sculpts the mesh around the eyes."],
  },
  eyeSpacing: {
    ko: ["눈 간격", "전용 morph가 없으면 양 눈 랜드마크를 기준으로 좌우 영역을 대칭 이동해요."],
    en: ["Eye spacing", "Without a matching morph, moves both eye areas symmetrically."],
  },
  eyeTilt: {
    ko: ["눈꼬리", "표정 morph는 제외하고 고정 눈매 morph 또는 적응형 외안각 조형만 사용해요."],
    en: ["Eye corners", "Uses only eye-shape morphs or outer-corner sculpting, never expression morphs."],
  },
  irisSize: {
    ko: ["홍채 크기", "홍채 전용 morph 또는 분리된 iris/pupil 메시가 확인된 모델에서 조절해요."],
    en: ["Iris size", "For models with an iris morph or separate iris/pupil meshes."],
  },
  noseHeight: {
    ko: ["코 높이", "코 위치 전용 morph를 우선하고, 없으면 얼굴 기준점 주변을 제한 범위에서 이동해요."],
    en: ["Nose height", "Uses a nose position morph first, or moves the area within a limited range."],
  },
  noseWidth: {
    ko: ["코 너비", "코 폭 shape key 또는 대칭 공간 마스크를 사용해요."],
    en: ["Nose width", "Uses a nose width shape key or a symmetric mask."],
  },
  mouthWidth: {
    ko: ["입 너비", "미소·발음 expression을 건드리지 않고 입 폭 전용 morph 또는 입 주변 메시만 조형해요."],
    en: ["Mouth width", "Sculpts only the mouth width, leaving smile and speech expressions as they are."],
  },
  lipFullness: {
    ko: ["입술 볼륨", "입술 두께 shape key 또는 입 주변의 깊이·높이 마스크를 사용해요."],
    en: ["Lip fullness", "Uses a lip thickness shape key or a depth and height mask around the mouth."],
  },
  earSize: {
    ko: ["귀 크기", "귀 전용 morph가 없으면 머리 기준 양측 귀 영역만 제한적으로 조형해요."],
    en: ["Ear size", "Without an ear morph, sculpts only the ear areas within a limited range."],
  },
};

type OptionEntry = Readonly<{ id: string; label: string; hint?: string }>;

const nameTexts = (group: string, id: string, [label, hint]: NameEntry) => [
  [`${group}.${id}.label`, label] as const,
  ...(hint === undefined ? [] : [[`${group}.${id}.hint`, hint] as const]),
];
const optionTexts = (group: string, options: readonly OptionEntry[]) =>
  options.flatMap(({ id, label, hint }) => nameTexts(group, id, [label, hint]));
const limitTexts = (group: string, limits: Readonly<Record<string, Readonly<{ label: string; hint?: string }>>>) =>
  Object.entries(limits).flatMap(([id, { label, hint }]) => nameTexts(group, id, [label, hint]));
const englishTexts = (group: string, entries: Readonly<Record<string, NameEntry>>) =>
  Object.entries(entries).flatMap(([id, entry]) => nameTexts(group, id, entry));

/** 짧은 커트가 기본 앞머리 칩에 자기 이름을 덮어쓴 항목. */
const shortBang = (style: ShortHairStyle) =>
  avatarForgeBangStyleOptions(style).find((option) => !AVATAR_FORGE_BANG_STYLE_OPTIONS.includes(option));

/** 앞머리 칩의 이름 id. 짧은 커트가 이름을 덮어쓴 칩은 그 커트의 이름을 읽는다. */
export function avatarForgeBangNameId(style: AvatarForgeHairStyle, bang: AvatarForgeBangStyle): string {
  const option = avatarForgeBangStyleOptions(style).find((candidate) => candidate.id === bang);
  return option && !AVATAR_FORGE_BANG_STYLE_OPTIONS.includes(option) ? `bang.${style}` : `bang.${bang}`;
}

const ko: Readonly<Record<string, string>> = {
  preview: "{face}, {hair}, {bangs}, {body} 스타일 미리보기",
  "faceShape.longOval": "긴 계란형",
  "faceShape.round": "둥근형",
  "faceShape.sharp": "샤프형",
  "faceShape.full": "볼륨형",
  "faceShape.shortChin": "짧은 턱",
  "faceShape.balanced": "균형형",
  "bodyShape.wideShoulders": "넓은 어깨",
  "bodyShape.longLine": "롱라인",
  "bodyShape.compact": "컴팩트",
  "bodyShape.balanced": "균형 체형",
  ...Object.fromEntries([
    ...optionTexts("preset", AVATAR_FORGE_PRESETS),
    ...STUDIO_VRM_CHARACTER_VARIANTS.flatMap(({ id, label, description, tags }) => [
      ...nameTexts("variant", id, [label, description]),
      [`variant.${id}.tags`, tags.join(" · ")] as const,
    ]),
    ...optionTexts("hair", AVATAR_FORGE_HAIR_STYLE_OPTIONS),
    ...optionTexts("bang", AVATAR_FORGE_BANG_STYLE_OPTIONS),
    ...(Object.keys(SHORT_BANGS_EN) as ShortHairStyle[]).flatMap((style) => {
      const option = shortBang(style);
      return option ? nameTexts("bang", style, [option.label, option.hint]) : [];
    }),
    ...optionTexts("accent", AVATAR_FORGE_FACE_ACCENT_OPTIONS),
    ...limitTexts("faceLimit", AVATAR_FORGE_FACE_LIMITS),
    ...limitTexts("hairLimit", AVATAR_FORGE_HAIR_LIMITS),
    ...limitTexts("proportion", STUDIO_VRM_PROPORTION_LIMITS),
    ...optionTexts("proportionPreset", STUDIO_VRM_PROPORTION_PRESETS),
    ...Object.entries(FACE_MORPHS).flatMap(([id, morph]) => nameTexts("faceMorph", id, morph.ko)),
  ]),
};

const en: Readonly<Record<string, string>> = {
  preview: "Style preview: {face}, {hair}, {bangs}, {body}",
  "faceShape.longOval": "Long oval face",
  "faceShape.round": "Round face",
  "faceShape.sharp": "Sharp face",
  "faceShape.full": "Full face",
  "faceShape.shortChin": "Short chin",
  "faceShape.balanced": "Balanced face",
  "bodyShape.wideShoulders": "Wide shoulders",
  "bodyShape.longLine": "Long-line body",
  "bodyShape.compact": "Compact body",
  "bodyShape.balanced": "Balanced body",
  ...Object.fromEntries([
    ...englishTexts("preset", PRESETS_EN),
    ...Object.entries(VARIANTS_EN).flatMap(([id, [label, hint, tags]]) => [
      ...nameTexts("variant", id, [label, hint]),
      [`variant.${id}.tags`, tags] as const,
    ]),
    ...englishTexts("hair", HAIR_EN),
    ...englishTexts("bang", BANGS_EN),
    ...(Object.keys(SHORT_BANGS_EN) as ShortHairStyle[])
      .flatMap((style) => nameTexts("bang", style, [SHORT_BANGS_EN[style], HAIR_EN[style][1]])),
    ...englishTexts("accent", ACCENTS_EN),
    ...englishTexts("faceLimit", FACE_LIMITS_EN),
    ...englishTexts("hairLimit", HAIR_LIMITS_EN),
    ...englishTexts("proportion", PROPORTIONS_EN),
    ...englishTexts("proportionPreset", PROPORTION_PRESETS_EN),
    ...Object.entries(FACE_MORPHS).flatMap(([id, morph]) => nameTexts("faceMorph", id, morph.en)),
  ]),
};

export const { useText: useAvatarForgeNames, textNow: avatarForgeNameNow } =
  defineStudioVrmTexts("studio.vrmAvatarForgeNames.", ko, en);
