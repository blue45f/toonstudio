import {
  AVATAR_FORGE_HAIR_STYLE_RECIPES,
  AVATAR_FORGE_VERSION,
  DEFAULT_AVATAR_FORGE_STATE,
  sanitizeAvatarForgeState,
  type AvatarForgeHairParams,
} from "../../vrm/studio-vrm-avatar-forge";
import { mergeAvatarForgeHair } from "../../vrm/studio-vrm-hair-sections";
import { isUntintedOriginalHair } from "./character-sculpt-custom-quality";

import type { CharacterOriginalHairColors } from "./character-sculpt-contract";

type Cut = Required<Pick<AvatarForgeHairParams, "frontPart" | "sidePart" | "backPart" | "bangStyle">>
  & Pick<Partial<AvatarForgeHairParams>, "length" | "volume" | "wave" | "fringe" | "tailHeight" | "curl">
  & { style: Exclude<AvatarForgeHairParams["style"], "none"> };
type Palette = Pick<AvatarForgeHairParams, "baseColor" | "tipColor" | "shadowColor" | "shine" | "frontTint"
  | "sideTint" | "backTint" | "accentMode" | "accentColor" | "gradientPosition" | "gradientSoftness">;

export interface HairCombination {
  readonly id: string;
  readonly ko: string;
  readonly en: string;
  readonly cut: Cut;
  readonly palette: Palette;
}

/** 카드와 인스펙터가 같은 커트와 채색을 쓰도록 세 부위 모두 명시한다. */
export const HAIR_COMBINATIONS: readonly HairCombination[] = [
  {
    id: "bob", ko: "시스루 단발", en: "Airy bob",
    cut: { style: "bob", frontPart: "front-see-through", sidePart: "side-tucked", backPart: "back-bob",
      bangStyle: "full", length: 0.92, fringe: 0.62 },
    palette: { baseColor: "#52343c", tipColor: "#aa6159", shadowColor: "#331e2c", shine: 0.44,
      frontTint: "#683b41", gradientPosition: 0.68, gradientSoftness: 0.7 },
  },
  {
    id: "crop", ko: "가르마 숏컷", en: "Split crop",
    cut: { style: "pixie", frontPart: "front-m-bang", sidePart: "side-short-burn", backPart: "back-short",
      bangStyle: "split", fringe: 0.64, volume: 0.96 },
    palette: { baseColor: "#252638", tipColor: "#58617e", shadowColor: "#151629", shine: 0.34,
      sideTint: "#1f2234", gradientPosition: 0.75, gradientSoftness: 0.84 },
  },
  {
    id: "wave", ko: "커튼 웨이브", en: "Soft waves",
    cut: { style: "wavy", frontPart: "front-curtain", sidePart: "side-wave", backPart: "back-long-wave",
      bangStyle: "curtain", length: 1.26, curl: 0.25, wave: 0.46 },
    palette: { baseColor: "#704932", tipColor: "#dda165", shadowColor: "#4c2730", shine: 0.51,
      backTint: "#5b3429", gradientPosition: 0.49, gradientSoftness: 0.93 },
  },
  {
    id: "pony", ko: "하이 포니", en: "High pony",
    cut: { style: "ponytail", frontPart: "front-side-swept", sidePart: "side-layered", backPart: "back-high-ponytail",
      bangStyle: "side-swept", length: 1.12, tailHeight: 0.52 },
    palette: { baseColor: "#372841", tipColor: "#a976a6", shadowColor: "#241b35", shine: 0.47,
      accentMode: "inner", accentColor: "#cb8fc0", gradientPosition: 0.7, gradientSoftness: 0.68 },
  },
  {
    id: "wolf", ko: "투톤 울프", en: "Wolf cut",
    cut: { style: "wolf", frontPart: "front-asym-bang", sidePart: "side-layered", backPart: "back-wolf",
      bangStyle: "side-swept", length: 1.04, fringe: 0.58 },
    palette: { baseColor: "#293343", tipColor: "#81a8b6", shadowColor: "#192531", shine: 0.46,
      sideTint: "#456682", gradientPosition: 0.62, gradientSoftness: 0.38 },
  },
  {
    id: "bun", ko: "낮은 올림머리", en: "Low bun",
    cut: { style: "bun", frontPart: "front-center-part", sidePart: "side-tucked", backPart: "back-low-bun",
      bangStyle: "split", tailHeight: 0.78, fringe: 0.55 },
    palette: { baseColor: "#5a5359", tipColor: "#c5a8a3", shadowColor: "#383445", shine: 0.48,
      frontTint: "#72616a", gradientPosition: 0.55, gradientSoftness: 0.91 },
  },
];

/** 원본 헤어는 사용자 염색을 먼저 보고, 자동으로 샘플링한 색도 없으면 유지 모드를 열지 않는다. */
export function currentHairPalette(
  hair: AvatarForgeHairParams,
  original: CharacterOriginalHairColors | null | undefined,
  custom: string | null | undefined,
  selectedTip?: string | null,
): Palette | null {
  const {
    baseColor, tipColor, shadowColor, shine, frontTint, sideTint, backTint,
    accentMode, accentColor, gradientPosition, gradientSoftness,
  } = hair;
  const colors = { baseColor, tipColor, shadowColor, shine, frontTint, sideTint, backTint,
    accentMode, accentColor, gradientPosition, gradientSoftness };
  if (hair.style !== "none" || hair.replaceOriginal) return colors;
  if (custom || selectedTip) return {
    ...colors, baseColor: custom ?? original?.baseColor ?? baseColor,
    tipColor: selectedTip ?? custom ?? tipColor,
  };
  if (!isUntintedOriginalHair(hair)) return colors;
  return original ? { ...colors, baseColor: original.baseColor, tipColor: original.tipColor } : null;
}

/** 스타일 전환 때 남을 수 있는 이전 브릿지와 부분색을 지워 카드의 실제 색을 적용한다. */
export function hairCombinationPlan(combination: HairCombination, keep?: Palette) {
  const { cut, palette } = combination;
  const patch: AvatarForgeHairParams = {
    ...DEFAULT_AVATAR_FORGE_STATE.hair, ...AVATAR_FORGE_HAIR_STYLE_RECIPES[cut.style], ...cut, replaceOriginal: true,
    frontTint: undefined, sideTint: undefined, backTint: undefined, shadowColor: undefined,
    accentMode: undefined, accentColor: undefined, gradientPosition: undefined, gradientSoftness: undefined,
    ...(keep ?? palette),
  };
  const preview = sanitizeAvatarForgeState({ version: AVATAR_FORGE_VERSION, hair: patch }).hair;
  return { patch, preview };
}

/** 앞머리 파츠를 바꾸면 폭이 초기화되므로, 현재 폭은 명시하고 바탕 커트와 옆가닥은 건드리지 않는다. */
export function fringeCombinationPlan({ cut }: HairCombination, hair: AvatarForgeHairParams) {
  const patch = {
    frontPart: cut.frontPart,
    frontStrandWidth: hair.frontStrandWidth,
    fringe: cut.fringe ?? AVATAR_FORGE_HAIR_STYLE_RECIPES[cut.style].fringe ?? DEFAULT_AVATAR_FORGE_STATE.hair.fringe,
  };
  return { patch, preview: mergeAvatarForgeHair(hair, patch) };
}

/** 기준 커트를 지금 색으로 비교하고 다시 쓴다. 원본 노출과 움직임은 현재 설정을 유지한다. */
export function rememberedHairPlan(before: AvatarForgeHairParams, hair: AvatarForgeHairParams, fringeOnly: boolean) {
  const { style, frontPart, sidePart, backPart, frontStrandWidth, sideStrandWidth, backStrandWidth,
    sideLength, backLength, bangStyle, volume, length, strandWidth, fringe, curl, wave, ahoge, tailHeight } = before;
  // 기본 앞머리는 바탕 커트에 따라 옆가닥까지 바뀌므로, 바탕이 달라졌다면 치수만 가져온다.
  const fitOnly = fringeOnly && !frontPart && bangStyle !== hair.bangStyle;
  const patch = fringeOnly ? {
    ...(fitOnly ? {} : { frontPart }), frontStrandWidth, fringe,
  } : {
    style, frontPart, sidePart, backPart, frontStrandWidth, sideStrandWidth, backStrandWidth,
    sideLength, backLength, bangStyle, volume, length, strandWidth, fringe, curl, wave, ahoge, tailHeight,
    frontTint: hair.frontTint, sideTint: hair.sideTint, backTint: hair.backTint,
  };
  return { patch, fitOnly, preview: mergeAvatarForgeHair(hair, patch) };
}
