import { translateBilingualPair } from "@/shared/lib/i18n-bilingual-copy";

import type { CvdMatrixMode, CvdMode } from "../studio-color-vision-model";
import type { StudioToolHintSpec } from "../studio-tool-hints";

/**
 * Rich-coach copy and filter data live behind Studio's optional hint/menu
 * boundaries. Keep this module out of the eager canvas graph: the live canvas
 * only needs the compact filter model in `studio-color-vision-model`.
 */
export const STUDIO_COLOR_VISION_HINTS = {
  none: {
    id: "color-vision:original",
    title: "원본 색상",
    description: "흑백과 색각 시뮬레이션을 끄고 캔버스의 원래 색을 보여 줘요. 어느 모드에서도 원고 데이터는 바뀌지 않아요.",
    preview: "color-vision",
    previewVariant: "original",
    tip: "시뮬레이션으로 문제를 찾은 뒤 원본으로 돌아와 실제 색을 조정하세요.",
  },
  grayscale: {
    id: "color-vision:grayscale",
    title: "흑백 명암 보기",
    description: "색을 뺀 화면으로 밝고 어두운 값이 잘 나뉘는지, 인물과 배경의 명암 대비가 충분한지 확인해요. 원본 색은 그대로 남아요.",
    // 2026-08-08: 단독 `Q` 는 퀵 마스크가 가져갔다(conflict `q-quickmask-vs-grayscale`).
    // 힌트·메뉴 배지·보기 리졸버가 같은 값을 말해야 하므로 여기도 `⌥Q`.
    shortcut: "⌥Q",
    preview: "color-vision",
    previewVariant: "grayscale",
    tip: "중요한 인물과 말풍선이 배경에 묻히지 않는지 먼저 확인하세요.",
  },
  protanopia: {
    id: "color-vision:protanopia",
    title: "1형 적록 색각 보기",
    description: "적색 계열을 구분하기 어려운 1형 적록 색각을 Viénot 단일 행렬로 근사해 색 대비를 점검해요.",
    preview: "color-vision",
    previewVariant: "protanopia",
    tip: "빨강·초록만으로 상태를 구분하지 말고 명도, 패턴, 아이콘을 함께 사용하세요.",
  },
  deuteranopia: {
    id: "color-vision:deuteranopia",
    title: "2형 적록 색각 보기",
    description: "녹색 계열을 구분하기 어려운 2형 적록 색각을 Viénot 단일 행렬로 근사해 색 대비를 점검해요.",
    preview: "color-vision",
    previewVariant: "deuteranopia",
    tip: "대사 강조나 효과음이 색 하나에만 의존하지 않는지 확인하세요.",
  },
  tritanopia: {
    id: "color-vision:tritanopia",
    title: "3형 청황 색각 보기",
    description: "파랑과 노랑 계열을 구분하기 어려운 3형 청황 색각을 단일 행렬로 근사해요. 세 시뮬레이션 가운데 정확도 한계가 가장 커요.",
    preview: "color-vision",
    previewVariant: "tritanopia",
    tip: "최종 접근성 판단에는 대비 검사와 실제 사용자 검토를 함께 사용하세요.",
  },
} as const satisfies Readonly<Record<CvdMode, StudioToolHintSpec>>;

const COLOR_VISION_HINTS_EN: Readonly<Record<CvdMode, { title: string; description: string; tip: string }>> = {
  none: {
    title: "Original colors",
    description: "Turns off grayscale and the color vision simulations and shows the canvas in its real colors. No mode ever changes your manuscript.",
    tip: "Find problems with a simulation, then come back to the original to adjust the real colors.",
  },
  grayscale: {
    title: "Grayscale values",
    description: "Removes color so you can check that light and dark areas separate well and that characters stand out from the background. The original colors stay as they are.",
    tip: "First check that important characters and speech bubbles don't sink into the background.",
  },
  protanopia: {
    title: "Protanopia (red-green)",
    description: "Approximates type 1 red-green color vision, where reds are hard to tell apart, with a single Viénot matrix so you can check color contrast.",
    tip: "Don't rely on red and green alone to show a state. Use brightness, patterns, and icons as well.",
  },
  deuteranopia: {
    title: "Deuteranopia (red-green)",
    description: "Approximates type 2 red-green color vision, where greens are hard to tell apart, with a single Viénot matrix so you can check color contrast.",
    tip: "Check that dialogue emphasis and sound effects don't depend on a single color.",
  },
  tritanopia: {
    title: "Tritanopia (blue-yellow)",
    description: "Approximates type 3 blue-yellow color vision, where blues and yellows are hard to tell apart, with a single matrix. It is the least accurate of the three simulations.",
    tip: "For the final accessibility decision, also use a contrast check and feedback from real readers.",
  },
};

type Say = (ko: string, en: string) => string;
const now: Say = (ko, en) => translateBilingualPair("studio.colorVisionHint", ko, en);

/** 화면 언어에 맞춘 설명. 화면을 그리는 자리는 자기 `bt`를 넘겨야 언어를 바꿨을 때 그 자리도 다시 그린다. */
export function studioColorVisionHint(mode: CvdMode, translate: Say = now): StudioToolHintSpec {
  const hint = STUDIO_COLOR_VISION_HINTS[mode];
  const english = COLOR_VISION_HINTS_EN[mode];
  const say = (field: "title" | "description" | "tip"): string =>
    translate(hint[field], english[field]);
  return { ...hint, title: say("title"), description: say("description"), tip: say("tip") };
}

/**
 * Optional-coach copies of the live filter values. Equality is protected by
 * regression tests so Rollup can keep the coach out of Studio's eager graph
 * without adding a shared static request.
 */
export const STUDIO_COLOR_VISION_COACH_GRAYSCALE_SATURATION = "0";

export const STUDIO_COLOR_VISION_COACH_MATRIX: Readonly<Record<CvdMatrixMode, string>> = {
  protanopia:
    "0.10889,0.89111,-0.00000,0,0 0.10889,0.89111,0.00000,0,0 0.00447,-0.00447,1.00000,0,0 0,0,0,1,0",
  deuteranopia:
    "0.29031,0.70969,-0.00000,0,0 0.29031,0.70969,-0.00000,0,0 -0.02197,0.02197,1.00000,0,0 0,0,0,1,0",
  tritanopia:
    "1.00000,0.15236,-0.15236,0,0 0.00000,0.86717,0.13283,0,0 -0.00000,0.86717,0.13283,0,0 0,0,0,1,0",
};
