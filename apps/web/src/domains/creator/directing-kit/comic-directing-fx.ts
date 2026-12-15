/**
 * 프로 웹툰 연출 킷 — 컷 밖 돌출 마스킹 · 만화 감정 기호 12종 · 컬러→흑백 출판 망점 프리셋.
 *
 * - 컷 프레임을 돌파하는 전경/말풍선용 `breakoutBounds` 기하 클리핑 규칙 및 SVG `<clipPath>` 생성기
 * - 만화 감정 기호 12종(땀·화남·놀람·반짝임·우울빗금·물음표·느낌표·두근·어지럼·한숨·번뜩·떨림) OKLCH 벡터 카탈로그
 * - 컬러 원화를 흑백 출판 만화 망점(Halftone Screentone)으로 전환하는 토글 프리셋(기존 300DPI 계산기 재사용)
 * - 순수 OKLCH 색상 전용 · 원시 hex/rgb/hsl 0건 · Web Storage 0건
 */

import {
  convertLayerToHalftoneScreentone,
  type CspScreentoneDotShape,
} from "../manga-toolkit/blankcomic-template-cloud-canvas-suite";

export interface RectBounds {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

export type PanelBreakoutMode =
  | "top-pop"
  | "bottom-overlap"
  | "diagonal-slash"
  | "side-bleed"
  | "full-breakout";

export interface PanelBreakoutEdges {
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
  readonly left: number;
}

export interface PanelBreakoutLayerRule {
  readonly role:
    | "panel-backdrop"
    | "clipped-fx"
    | "panel-border"
    | "breakout-subject"
    | "speech-balloon";
  readonly labelKo: string;
  readonly labelEn: string;
  readonly clipMode: "frame-rect" | "breakout-bounds" | "unclipped";
  readonly zOrder: number;
}

export interface PanelBreakoutPlan {
  readonly mode: PanelBreakoutMode;
  readonly frameClipRect: RectBounds;
  readonly subjectBounds: RectBounds;
  readonly breakoutBounds: RectBounds;
  readonly protrusionEdges: PanelBreakoutEdges;
  readonly hasBreakout: boolean;
  readonly maxProtrusionPx: number;
  readonly breakoutUnionPathD: string;
  readonly svgClipDefinition: string;
  readonly layerRules: readonly PanelBreakoutLayerRule[];
}

export interface PanelBreakoutPresetSpec {
  readonly id: PanelBreakoutMode;
  readonly labelKo: string;
  readonly labelEn: string;
  readonly summaryKo: string;
  readonly summaryEn: string;
  readonly defaultProtrusionPx: number;
}

export const PANEL_BREAKOUT_PRESETS: readonly PanelBreakoutPresetSpec[] = Object.freeze([
  Object.freeze({
    id: "top-pop",
    labelKo: "상단 머리·무기 돌출",
    labelEn: "Top Head / Weapon Pop",
    summaryKo: "인물 정수리나 검끝이 컷 윗선을 뚫고 나와 입체감을 높여요.",
    summaryEn: "Head crown or weapon tip breaks through the top panel border.",
    defaultProtrusionPx: 54,
  }),
  Object.freeze({
    id: "bottom-overlap",
    labelKo: "하단 다음 컷 침범",
    labelEn: "Bottom Gutter Overlap",
    summaryKo: "인물 망토·발끝이나 대사 말풍선이 아래 여백으로 이어져 스크롤을 당겨요.",
    summaryEn: "Foreground silhouette or balloon steps across the bottom gutter.",
    defaultProtrusionPx: 62,
  }),
  Object.freeze({
    id: "diagonal-slash",
    labelKo: "사선 검기·팔 뻗기",
    labelEn: "Diagonal Slash Breakout",
    summaryKo: "좌상단에서 우하단으로 대각선 공격 궤적이 컷 양쪽 테두리를 관통해요.",
    summaryEn: "Diagonal strike arc pierces opposite corners of the panel.",
    defaultProtrusionPx: 70,
  }),
  Object.freeze({
    id: "side-bleed",
    labelKo: "좌우 캔버스 관통",
    labelEn: "Horizontal Edge Bleed",
    summaryKo: "효과음이나 돌진 동작이 컷 좌우 경계를 벗어나 화면 끝까지 뻗어요.",
    summaryEn: "Action or SFX bursts past left and right frame borders.",
    defaultProtrusionPx: 48,
  }),
  Object.freeze({
    id: "full-breakout",
    labelKo: "전방위 아웃브레이크",
    labelEn: "Full Omni Breakout",
    summaryKo: "배경만 사각 컷 안에 가두고 전경 캐릭터·오라·말풍선을 전면 해방해요.",
    summaryEn: "Keeps backdrop clipped inside while freeing character, aura, and dialogue.",
    defaultProtrusionPx: 72,
  }),
]);

const clamp = (v: number, min: number, max: number): number =>
  Number.isFinite(v) ? Math.min(max, Math.max(min, v)) : min;

const round1 = (v: number): number => Math.round(v * 10) / 10;

function assertRect(rect: RectBounds, name: string): void {
  if (
    !Number.isFinite(rect.x)
    || !Number.isFinite(rect.y)
    || !Number.isFinite(rect.width)
    || !Number.isFinite(rect.height)
    || rect.width <= 0
    || rect.height <= 0
  ) {
    throw new RangeError(`${name} 좌표와 크기는 유한한 양수여야 해요.`);
  }
}

/** 프리셋 모드와 기준 컷 크기로 기본 돌출 대상(`subject`) 바운딩 박스를 계산한다. */
export function buildPanelBreakoutSubjectPreset(
  frame: RectBounds,
  mode: PanelBreakoutMode,
  protrusionPx?: number,
): RectBounds {
  assertRect(frame, "기준 컷 프레임");
  const preset = PANEL_BREAKOUT_PRESETS.find((item) => item.id === mode) ?? PANEL_BREAKOUT_PRESETS[0]!;
  const bleed = clamp(protrusionPx ?? preset.defaultProtrusionPx, 0, 220);

  switch (mode) {
    case "top-pop":
      return {
        x: round1(frame.x + frame.width * 0.24),
        y: round1(frame.y - bleed),
        width: round1(frame.width * 0.52),
        height: round1(frame.height * 0.84 + bleed),
      };
    case "bottom-overlap":
      return {
        x: round1(frame.x + frame.width * 0.22),
        y: round1(frame.y + frame.height * 0.16),
        width: round1(frame.width * 0.56),
        height: round1(frame.height * 0.84 + bleed),
      };
    case "diagonal-slash":
      return {
        x: round1(frame.x - bleed * 0.65),
        y: round1(frame.y - bleed * 0.55),
        width: round1(frame.width + bleed * 1.3),
        height: round1(frame.height + bleed * 1.1),
      };
    case "side-bleed":
      return {
        x: round1(frame.x - bleed),
        y: round1(frame.y + frame.height * 0.18),
        width: round1(frame.width + bleed * 2),
        height: round1(frame.height * 0.64),
      };
    case "full-breakout":
      return {
        x: round1(frame.x - bleed * 0.8),
        y: round1(frame.y - bleed * 0.9),
        width: round1(frame.width + bleed * 1.6),
        height: round1(frame.height + bleed * 1.7),
      };
  }
}

/**
 * 컷 밖 돌출(Panel Breakout) 클리핑 규칙과 `breakoutBounds`를 계산한다.
 * 배경/집중선은 `frameClipRect`에 가두고, 전경 인물/말풍선은 `breakoutBounds`로 해방한다.
 */
export function computePanelBreakoutRule(options: {
  readonly frame: RectBounds;
  readonly subject?: RectBounds;
  readonly mode?: PanelBreakoutMode;
  readonly protrusionPx?: number;
  readonly canvasWidth?: number;
  readonly canvasHeight?: number;
  readonly clipId?: string;
}): PanelBreakoutPlan {
  assertRect(options.frame, "패널 프레임");
  const mode: PanelBreakoutMode = options.mode ?? "top-pop";
  const canvasW = clamp(options.canvasWidth ?? 800, 320, 4000);
  const canvasH = clamp(options.canvasHeight ?? 1000, 320, 8000);
  const frameClipRect: RectBounds = {
    x: round1(clamp(options.frame.x, 0, canvasW - 1)),
    y: round1(clamp(options.frame.y, 0, canvasH - 1)),
    width: round1(clamp(options.frame.width, 1, canvasW)),
    height: round1(clamp(options.frame.height, 1, canvasH)),
  };

  const rawSubject =
    options.subject ?? buildPanelBreakoutSubjectPreset(frameClipRect, mode, options.protrusionPx);
  assertRect(rawSubject, "돌출 전경 바운딩 박스");

  const sx1 = round1(clamp(rawSubject.x, 0, canvasW));
  const sy1 = round1(clamp(rawSubject.y, 0, canvasH));
  const sx2 = round1(clamp(rawSubject.x + rawSubject.width, sx1 + 1, canvasW));
  const sy2 = round1(clamp(rawSubject.y + rawSubject.height, sy1 + 1, canvasH));
  const subjectBounds: RectBounds = {
    x: sx1,
    y: sy1,
    width: round1(sx2 - sx1),
    height: round1(sy2 - sy1),
  };

  const fx1 = frameClipRect.x;
  const fy1 = frameClipRect.y;
  const fx2 = round1(frameClipRect.x + frameClipRect.width);
  const fy2 = round1(frameClipRect.y + frameClipRect.height);

  const bx1 = round1(Math.min(fx1, sx1));
  const by1 = round1(Math.min(fy1, sy1));
  const bx2 = round1(Math.max(fx2, sx2));
  const by2 = round1(Math.max(fy2, sy2));

  const breakoutBounds: RectBounds = {
    x: bx1,
    y: by1,
    width: round1(bx2 - bx1),
    height: round1(by2 - by1),
  };

  const protrusionEdges: PanelBreakoutEdges = {
    top: round1(Math.max(0, fy1 - sy1)),
    right: round1(Math.max(0, sx2 - fx2)),
    bottom: round1(Math.max(0, sy2 - fy2)),
    left: round1(Math.max(0, fx1 - sx1)),
  };

  const maxProtrusionPx = round1(
    Math.max(protrusionEdges.top, protrusionEdges.right, protrusionEdges.bottom, protrusionEdges.left),
  );
  const hasBreakout = maxProtrusionPx > 0;
  const clipId = (options.clipId ?? "panel-breakout-clip").replace(/[^A-Za-z0-9_-]/gu, "-") || "panel-breakout-clip";

  // SVG evenodd/union path combining the base panel rectangle and the protruding subject box
  const breakoutUnionPathD = [
    `M ${fx1} ${fy1} H ${fx2} V ${fy2} H ${fx1} Z`,
    `M ${sx1} ${sy1} H ${sx2} V ${sy2} H ${sx1} Z`,
  ].join(" ");

  const svgClipDefinition = [
    "<defs>",
    `  <clipPath id="${clipId}-inner">`,
    `    <rect x="${frameClipRect.x}" y="${frameClipRect.y}" width="${frameClipRect.width}" height="${frameClipRect.height}" />`,
    "  </clipPath>",
    `  <clipPath id="${clipId}-breakout">`,
    `    <rect x="${frameClipRect.x}" y="${frameClipRect.y}" width="${frameClipRect.width}" height="${frameClipRect.height}" />`,
    `    <rect x="${subjectBounds.x}" y="${subjectBounds.y}" width="${subjectBounds.width}" height="${subjectBounds.height}" />`,
    "  </clipPath>",
    "</defs>",
  ].join("\n");

  const layerRules: readonly PanelBreakoutLayerRule[] = Object.freeze([
    Object.freeze({
      role: "panel-backdrop",
      labelKo: "배경 · 환경광",
      labelEn: "Backdrop & Environment",
      clipMode: "frame-rect",
      zOrder: 1,
    }),
    Object.freeze({
      role: "clipped-fx",
      labelKo: "집중선 · 스피드라인 (컷 내부 클립)",
      labelEn: "Focus / Speed FX (Frame Clipped)",
      clipMode: "frame-rect",
      zOrder: 2,
    }),
    Object.freeze({
      role: "panel-border",
      labelKo: "컷 테두리 프레임선",
      labelEn: "Panel Border Stroke",
      clipMode: "frame-rect",
      zOrder: 3,
    }),
    Object.freeze({
      role: "breakout-subject",
      labelKo: "컷 밖 돌출 인물 · 소품",
      labelEn: "Breakout Subject / Weapon",
      clipMode: "breakout-bounds",
      zOrder: 4,
    }),
    Object.freeze({
      role: "speech-balloon",
      labelKo: "최상단 말풍선 · 감정 기호",
      labelEn: "Top Speech Balloon & Emotion Symbol",
      clipMode: "unclipped",
      zOrder: 5,
    }),
  ]);

  return {
    mode,
    frameClipRect,
    subjectBounds,
    breakoutBounds,
    protrusionEdges,
    hasBreakout,
    maxProtrusionPx,
    breakoutUnionPathD,
    svgClipDefinition,
    layerRules,
  };
}

export {
  COMIC_EMOTION_SYMBOL_IDS,
  COMIC_EMOTION_SYMBOLS,
  getComicEmotionSymbol,
  resolveComicSymbolAnchor,
  renderComicSymbolSvg,
  type ComicEmotionSymbolId,
  type ComicSymbolCategory,
  type ComicSymbolAnchor,
  type ComicSymbolVectorElement,
  type ComicEmotionSymbolSpec,
} from "./comic-emotion-symbols";

// ---------------------------------------------------------------------------
// 컬러 → 흑백 출판 만화 망점(Halftone Screentone) 토글 프리셋
// ---------------------------------------------------------------------------

export const HALFTONE_PRESET_IDS = [
  "color-original",
  "print-60lpi-dot",
  "deep-45lpi-shadow",
  "flashback-55lpi-line",
  "grain-noise-tone",
] as const;

export type HalftoneScreentonePresetId = (typeof HALFTONE_PRESET_IDS)[number];

export interface HalftoneScreentonePreset {
  readonly id: HalftoneScreentonePresetId;
  readonly enabled: boolean;
  readonly labelKo: string;
  readonly labelEn: string;
  readonly summaryKo: string;
  readonly summaryEn: string;
  readonly lpi: number;
  readonly densityPercent: number;
  readonly angleDeg: number;
  readonly dotShape: CspScreentoneDotShape;
  readonly contrastBoost: number;
}

export interface HalftoneScreentoneSvgSpec {
  readonly preset: HalftoneScreentonePreset;
  readonly dotPitchPxAt300Dpi: number;
  readonly dotRadiusPxAt300Dpi: number;
  readonly patternCellPx: number;
  readonly dotRadiusPreviewPx: number;
  readonly dotOpacity: number;
  readonly inkOklch: string;
  readonly paperOklch: string;
  readonly colorMatrixValues: string;
  readonly svgDefsMarkup: string;
}

export const HALFTONE_SCREENTONE_PRESETS: readonly HalftoneScreentonePreset[] = Object.freeze([
  Object.freeze({
    id: "color-original",
    enabled: false,
    labelKo: "컬러 원화",
    labelEn: "Original Color",
    summaryKo: "망점 없이 웹툰 컬러 팔레트를 그대로 유지해요.",
    summaryEn: "Preserves full-color webtoon palette without screentone.",
    lpi: 60,
    densityPercent: 0,
    angleDeg: 45,
    dotShape: "circle",
    contrastBoost: 1,
  }),
  Object.freeze({
    id: "print-60lpi-dot",
    enabled: true,
    labelKo: "출판 60LPI 원형 망점",
    labelEn: "60LPI Classic Dot",
    summaryKo: "단행본·출판 만화 표준인 60선 45° 원형 망점 톤이에요.",
    summaryEn: "Standard 60 LPI 45-degree circular print manga halftone.",
    lpi: 60,
    densityPercent: 35,
    angleDeg: 45,
    dotShape: "circle",
    contrastBoost: 1.28,
  }),
  Object.freeze({
    id: "deep-45lpi-shadow",
    enabled: true,
    labelKo: "딥 섀도우 45LPI",
    labelEn: "45LPI Deep Shadow",
    summaryKo: "굵고 진한 45선 65% 망점으로 강렬한 흑백 대비를 만들어요.",
    summaryEn: "Coarse 45 LPI 65% density tone for heavy dramatic shadows.",
    lpi: 45,
    densityPercent: 65,
    angleDeg: 45,
    dotShape: "circle",
    contrastBoost: 1.45,
  }),
  Object.freeze({
    id: "flashback-55lpi-line",
    enabled: true,
    labelKo: "회상 사선 라인톤",
    labelEn: "55LPI Diagonal Line",
    summaryKo: "회상·감정선에 자주 쓰는 30° 사선 평행 스크린톤이에요.",
    summaryEn: "30-degree parallel line tone suited for flashbacks and tension.",
    lpi: 55,
    densityPercent: 40,
    angleDeg: 30,
    dotShape: "line",
    contrastBoost: 1.32,
  }),
  Object.freeze({
    id: "grain-noise-tone",
    enabled: true,
    labelKo: "거친 모래 노이즈톤",
    labelEn: "Grain Sand Noise",
    summaryKo: "거친 질감과 불규칙 입자로 공포·거친 액션 분위기를 내요.",
    summaryEn: "Coarse sand-grain stipple for gritty action or horror moods.",
    lpi: 70,
    densityPercent: 25,
    angleDeg: 0,
    dotShape: "noise",
    contrastBoost: 1.38,
  }),
]);

export function getHalftoneScreentonePreset(
  id: HalftoneScreentonePresetId,
): HalftoneScreentonePreset {
  const found = HALFTONE_SCREENTONE_PRESETS.find((item) => item.id === id);
  if (!found) {
    throw new RangeError(`등록되지 않은 망점 스크린톤 프리셋이에요: ${id}`);
  }
  return found;
}

/**
 * 컬러 → 흑백 출판 망점 SVG 필터·패턴 사양을 생성한다.
 * 300DPI 기준 물리 피치/도트 반지름은 `convertLayerToHalftoneScreentone` 계산기를 공유한다.
 */
export function buildHalftoneScreentoneSvgSpec(
  presetId: HalftoneScreentonePresetId,
  overrides?: {
    readonly lpi?: number;
    readonly densityPercent?: number;
    readonly angleDeg?: number;
  },
): HalftoneScreentoneSvgSpec {
  const preset = getHalftoneScreentonePreset(presetId);
  const inkOklch = "oklch(0.16 0.01 70)";
  const paperOklch = "oklch(0.985 0.004 85)";

  if (!preset.enabled) {
    return {
      preset,
      dotPitchPxAt300Dpi: 0,
      dotRadiusPxAt300Dpi: 0,
      patternCellPx: 0,
      dotRadiusPreviewPx: 0,
      dotOpacity: 0,
      inkOklch,
      paperOklch,
      colorMatrixValues: "1 0 0 0 0 0 1 0 0 0 0 0 1 0 0 0 0 0 1 0",
      svgDefsMarkup: "",
    };
  }

  const resolvedDensity = clamp(overrides?.densityPercent ?? preset.densityPercent, 5, 95);
  const resolvedLpi = clamp(overrides?.lpi ?? preset.lpi, 25, 85);
  const resolvedAngle = clamp(overrides?.angleDeg ?? preset.angleDeg, 0, 180);

  const calc = convertLayerToHalftoneScreentone({
    lpi: resolvedLpi,
    densityPercent: resolvedDensity,
    angleDeg: resolvedAngle,
    dotShape: preset.dotShape,
  });

  // Preview pattern cell scaled cleanly for 800x1000 SVG canvas visibility
  const patternCellPx = round1(clamp((90 / calc.lpi) * 8.5, 8, 26));
  const dotRadiusPreviewPx = round1(
    clamp(Math.sqrt((patternCellPx * patternCellPx * (calc.densityPercent / 100)) / Math.PI), 1.2, patternCellPx * 0.48),
  );
  const dotOpacity = round1(clamp(0.18 + (calc.densityPercent / 100) * 0.44, 0.18, 0.65));

  // Rec.709 luminance grayscale matrix for color -> B&W manga conversion
  const colorMatrixValues =
    "0.2126 0.7152 0.0722 0 0 0.2126 0.7152 0.0722 0 0 0.2126 0.7152 0.0722 0 0 0 0 0 1 0";

  const shapeMarkup =
    calc.dotShape === "line"
      ? `    <line x1="0" y1="${round1(patternCellPx / 2)}" x2="${patternCellPx}" y2="${round1(patternCellPx / 2)}" stroke="${inkOklch}" stroke-width="${round1(dotRadiusPreviewPx * 1.35)}" />`
      : calc.dotShape === "noise"
        ? `    <circle cx="${round1(patternCellPx * 0.28)}" cy="${round1(patternCellPx * 0.34)}" r="${round1(dotRadiusPreviewPx * 0.68)}" fill="${inkOklch}" />\n    <circle cx="${round1(patternCellPx * 0.76)}" cy="${round1(patternCellPx * 0.72)}" r="${round1(dotRadiusPreviewPx * 0.56)}" fill="${inkOklch}" />`
        : `    <circle cx="${round1(patternCellPx / 2)}" cy="${round1(patternCellPx / 2)}" r="${dotRadiusPreviewPx}" fill="${inkOklch}" />`;

  const svgDefsMarkup = [
    "<defs>",
    `  <filter id="halftone-mono-filter-${preset.id}">`,
    `    <feColorMatrix type="matrix" values="${colorMatrixValues}" />`,
    "  </filter>",
    `  <pattern id="halftone-tone-pattern-${preset.id}" width="${patternCellPx}" height="${patternCellPx}" patternUnits="userSpaceOnUse" patternTransform="rotate(${calc.angleDeg})">`,
    shapeMarkup,
    "  </pattern>",
    "</defs>",
  ].join("\n");

  return {
    preset: {
      ...preset,
      lpi: calc.lpi,
      densityPercent: calc.densityPercent,
      angleDeg: calc.angleDeg,
    },
    dotPitchPxAt300Dpi: calc.dotPitchPxAt300Dpi,
    dotRadiusPxAt300Dpi: calc.dotRadiusPxAt300Dpi,
    patternCellPx,
    dotRadiusPreviewPx,
    dotOpacity,
    inkOklch,
    paperOklch,
    colorMatrixValues,
    svgDefsMarkup,
  };
}
