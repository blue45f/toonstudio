/** 색상 창이 다른 표에서 빌려 오는 말의 영어 짝. 한국어는 추천 팔레트·색상 조화·색역·색약 표와 저장소 오류에서 온다. */
import type { SpectralBlendPreviewResult } from "../canvas-chrome/studio-spectral-blend-preview";
import type { HarmonyMode, HarmonyPalette } from "../studio-color-harmony-engine";
import type { StudioPalette } from "./color-palettes";
import type { GamutMask } from "./gamut-mask";
import type { ColorVisionSoftProofMeta, ColorVisionSoftProofMode, PaletteLuminanceContrastAudit } from "./oklch-colorblind-softproof";

import { formatI18nTemplate } from "@/shared/lib/i18n-bilingual-copy";

type Bilingual = (ko: string, en: string) => string;
type Copy = readonly [label: string, description: string];

const PALETTES_EN: Readonly<Record<string, Copy>> = {
  "skin-natural": ["Skin tones", "Skin colors and shadows in one row, from light to dark."],
  "hair-natural": ["Natural hair", "Base and highlight colors for black, brown, and blond hair."],
  "hair-vivid": ["Vivid hair", "Dyed hair that makes a fantasy or school lead stand out."],
  "sky-hours": ["Sky through the day", "Background sky colors in order, from dawn to deep night."],
  "nature-green": ["Nature greens", "Leaves, grass, and woods, from bright buds to deep shade."],
  "pastel-mood": ["Pastel mood", "Soft colors for calm everyday scenes and balloon backgrounds."],
  "neon-cyber": ["Neon city", "A cyberpunk night city. Lay neon lights over the dark base."],
  "vintage-sepia": ["Vintage sepia", "Warm browns that tie together memories and old photos."],
  "mono-ink": ["Mono ink", "Gray steps for ink and black-and-white pages."],
  "romance-pink": ["Romance pink", "Blush, petals, and soft overlays for fluttering scenes."],
  "autumn-fall": ["Autumn leaves", "Fall backgrounds and clothes, from pale straw to deep red-brown."],
  "dark-fantasy": ["Dark fantasy", "Muted purple to teal for magic circles, curses, and villains."],
};
const HARMONIES_EN: Readonly<Record<HarmonyMode, Copy>> = {
  complementary: ["Complementary", "The opposite color, 180° away. A strong contrast that draws the eye."],
  analogous: ["Analogous", "Neighboring colors 30° apart, for calm and even backgrounds."],
  triadic: ["Triadic", "Three colors 120° apart, for lively but balanced main colors."],
  "split-complementary": ["Split", "The two colors beside the opposite one. Strong, but less harsh."],
  tetradic: ["Tetradic", "Four colors 90° apart, for rich fantasy or festival scenes."],
  monochromatic: ["Mono", "One hue at different saturation and brightness, for a unified look."],
};
const GAMUTS_EN: Readonly<Record<string, string>> = {
  "warm-sunlight": "Warm sunlight", "cool-night": "Cool night", "pastel-soft": "Pastel", "vivid-pop": "Vivid pop",
};
const VISION_EN: Readonly<Record<ColorVisionSoftProofMode, string>> = {
  none: "Original", protanopia: "Red-weak", deuteranopia: "Green-weak", tritanopia: "Blue-yellow weak",
};

export function paletteInLanguage(bt: Bilingual, palette: StudioPalette): StudioPalette {
  const english = PALETTES_EN[palette.id];
  return english === undefined ? palette : { ...palette, label: bt(palette.label, english[0]), tip: bt(palette.tip, english[1]) };
}

/** 이름 뒤의 영어 괄호는 한국어 이름에만 붙어 있다. */
export function harmonyInLanguage(bt: Bilingual, harmony: HarmonyPalette): HarmonyPalette {
  return { ...harmony, label: bt(harmony.label, HARMONIES_EN[harmony.mode][0]), description: bt(harmony.description, HARMONIES_EN[harmony.mode][1]) };
}

export function gamutName(bt: Bilingual, { id, label }: GamutMask): string {
  return bt(label, GAMUTS_EN[id] ?? label);
}

export function colorVisionName(bt: Bilingual, { id, shortLabelKo }: ColorVisionSoftProofMeta): string {
  return bt(shortLabelKo, VISION_EN[id]);
}

/** 색 묶음의 대비 주의. 한국어 문장은 검사 결과에 들어 있고, 영어는 같은 결과로 다시 적는다. */
export function contrastWarning(audit: PaletteLuminanceContrastAudit, korean: boolean): string | null {
  if (korean || audit.warningKo === null) return audit.warningKo;
  const hard = Object.values(audit.cvdAudits).filter(({ passesDistinguishability }) => !passesDistinguishability).map(({ mode }) => VISION_EN[mode]);
  return hard.length > 0
    ? formatI18nTemplate("neighboring tones look alike with {modes} vision, so make their brightness differ more", { modes: hard.join(", ") })
    : formatI18nTemplate("the tones are close in brightness (smallest gap {gap}), so more contrast reads better in black and white", { gap: audit.minOklchDeltaL });
}

/** 물감 섞임이 보통 섞임과 어떻게 다른지. 한국어 문장과 같은 기준으로 나눈다. */
export function paintMixSummary(preview: SpectralBlendPreviewResult, korean: boolean): string {
  if (korean) return preview.summaryKo;
  const { spectralHueDeg: hue, spectralChroma, srgbChroma, chromaDeltaPct: gain } = preview;
  if (gain >= 15 && hue >= 105 && hue <= 175 && spectralChroma > 0.06) return `Keeps the green · ${gain}% richer than a plain mix`;
  if (gain >= 10) return `Keeps the color rich · ${gain}% more vivid than a plain mix`;
  return spectralChroma <= 0.025 && srgbChroma <= 0.025 ? "Stays an even, neutral gray" : "How the two paints would mix";
}

const PALETTE_ERRORS_EN: readonly (readonly [korean: RegExp, english: string])[] = [
  [/^유효한 색이 하나도 없어요/u, "None of these are valid colors. Use codes such as #ff8800."],
  [/^팔레트 하나에는 최대 (\d+)색만/u, "A palette can hold up to {limit} colors."],
  [/^팔레트 이름은 (\d+)자를/u, "A palette name can be up to {limit} characters long."],
  [/^팔레트 라이브러리는 (\d+)개를/u, "You can keep up to {limit} palettes. Delete one first."],
  [/^빈 파일이에요/u, "The file is empty."],
  [/^GIMP 팔레트\(\.gpl\) 파일이 아니에요/u, "This isn't a GIMP palette (.gpl) file."],
  [/^팔레트에서 읽을 수 있는 색이/u, "The file has no readable colors."],
];

/** 팔레트 저장소가 던지는 오류를 화면 언어로 적는다. 짝이 없는 저장소 내부 오류는 할 일로 바꾼다. */
export function paletteErrorText(cause: unknown, korean: boolean): string {
  const message = cause instanceof Error ? cause.message : String(cause);
  if (korean || !/[가-힣]/u.test(message)) return message;
  for (const [pattern, english] of PALETTE_ERRORS_EN) {
    const match = pattern.exec(message);
    if (match) return formatI18nTemplate(english, { limit: match[1] ?? "" });
  }
  return "This device couldn't save the palette. Try again in a moment.";
}
