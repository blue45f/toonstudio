import type { MagicResizePreset } from "./workspace/magic-resize";

export type StudioWebtoonCanvasPresetId =
  | "webtoon-vertical"
  | "webtoon-naver"
  | "webtoon-kakao"
  | "webtoon-canvas"
  | "webtoon-standard";

export type StudioWebtoonWidthStandardId = "naver" | "kakao" | "canvas" | "hires";

export interface StudioWebtoonCanvasPreset {
  readonly id: StudioWebtoonCanvasPresetId;
  readonly guideId: StudioWebtoonWidthStandardId;
  readonly guideLabelKo: string;
  readonly labelKo: string;
  readonly labelEn: string;
  readonly width: number;
  readonly height: number;
}

/**
 * Canonical webtoon platform targets for project creation, guides, export planning and explicit
 * current-document resize. Several presets may share one width standard (the 800×12800
 * standard long strip uses the same 800px canvas width as WEBTOON Canvas); guides and
 * submission options dedupe by guideId, so keep guideLabelKo identical within a guideId.
 */
export const STUDIO_WEBTOON_CANVAS_PRESETS: readonly StudioWebtoonCanvasPreset[] = Object.freeze([
  {
    id: "webtoon-vertical",
    guideId: "hires",
    guideLabelKo: "고화질 작업",
    labelKo: "범용·고화질 세로 웹툰 · 1080 × 8000px",
    labelEn: "Universal high-resolution vertical · 1080 × 8000px",
    width: 1080,
    height: 8000,
  },
  {
    id: "webtoon-naver",
    guideId: "naver",
    guideLabelKo: "네이버",
    labelKo: "네이버 연재형 · 690 × 8000px",
    labelEn: "Naver publishing canvas · 690 × 8000px",
    width: 690,
    height: 8000,
  },
  {
    id: "webtoon-kakao",
    guideId: "kakao",
    guideLabelKo: "카카오",
    labelKo: "카카오 연재형 · 720 × 8000px",
    labelEn: "Kakao publishing canvas · 720 × 8000px",
    width: 720,
    height: 8000,
  },
  {
    id: "webtoon-canvas",
    guideId: "canvas",
    guideLabelKo: "웹툰 캔버스",
    labelKo: "WEBTOON Canvas형 · 800 × 8000px",
    labelEn: "WEBTOON Canvas · 800 × 8000px",
    width: 800,
    height: 8000,
  },
  {
    id: "webtoon-standard",
    guideId: "canvas",
    guideLabelKo: "웹툰 캔버스",
    labelKo: "표준 세로 웹툰 · 800 × 12800px",
    labelEn: "Standard vertical webtoon · 800 × 12800px",
    width: 800,
    height: 12800,
  },
]);

export function findStudioWebtoonCanvasPreset(
  id: StudioWebtoonCanvasPresetId,
): StudioWebtoonCanvasPreset | undefined {
  return STUDIO_WEBTOON_CANVAS_PRESETS.find((preset) => preset.id === id);
}

/** Convert an exact platform target into the fixed-width editor's aspect resize preset. */
export function studioWebtoonCanvasMagicResizePreset(
  preset: StudioWebtoonCanvasPreset,
): MagicResizePreset {
  return {
    id: preset.id,
    label: preset.labelKo,
    hint: `${preset.width} × ${preset.height}px 플랫폼 비율로 현재 캔버스를 바꿉니다.`,
    aspectW: preset.width,
    aspectH: preset.height,
  };
}

/** Resolve a platform id directly for menu/command handlers; registry drift fails loudly. */
export function studioWebtoonCanvasMagicResizePresetForId(
  id: StudioWebtoonCanvasPresetId,
): MagicResizePreset {
  const preset = findStudioWebtoonCanvasPreset(id);
  if (!preset) throw new Error(`Unknown webtoon canvas preset: ${id}`);
  return studioWebtoonCanvasMagicResizePreset(preset);
}
