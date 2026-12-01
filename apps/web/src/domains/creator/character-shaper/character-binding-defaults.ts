/**
 * Character Shaper 바인딩의 고정값 — 색 이름표와 모델이 없을 때의 빈 스냅숏.
 * `useCharacterShaperBinding.ts` 의 크기 래칫 안에서 새 커밋 경로를 넣으려고 분리했다(값은 그대로다).
 */
import type { CharacterHostSnapshot, CharacterRecipe } from "./character-shaper-contract";

export const CHARACTER_SHAPER_COLOR_LABELS: Readonly<Record<keyof CharacterRecipe["colors"], string>> = {
  skin: "피부",
  hairBase: "머리 기본색",
  hairTip: "머리 끝 색",
  iris: "눈동자",
  top: "상의",
  bottom: "하의",
  shoes: "신발",
};

export const CHARACTER_SHAPER_EMPTY_SNAPSHOT: CharacterHostSnapshot = {
  forgeFace: { headWidth: 1, headHeight: 1, headDepth: 1, cheekVolume: 0.35, chinLength: 1 },
  semanticMorphs: {},
  hairStyle: "none",
  hairBangStyle: "full",
  hairReplaceOriginal: false,
  hairBaseColor: "#2b2320",
  hairTipColor: "#4a3b33",
  proportionPresetId: null,
  bodyPresetId: "balanced",
  wardrobe: {},
  propIds: [],
  activePoseId: null,
  activeExpressionId: null,
  expressionWeights: {},
  customColors: {},
  irisColor: null,
  handSide: "both",
  lastHandPoseType: null,
};
