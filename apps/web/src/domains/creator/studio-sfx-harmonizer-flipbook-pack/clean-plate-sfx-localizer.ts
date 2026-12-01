/**
 * Clean-Plate 비파괴 효과음(SFX) 레이어 및 호장(arc-length) 3차 베지어 다국어 치환 엔진.
 *
 * - 원고 픽셀을 단 1px도 변경하지 않고(`cleanPlatePreserved: true`, `artworkPixelsMutated: 0`)
 *   독립 벡터·브러시 레이어로 효과음을 보관한다.
 * - 실제 누적 전진 폭 기반 중앙 정렬 배치, 변환(rotate·skewX·stroke) 4꼭짓점 AABB,
 *   연속 글리프 중심 선분·유니온 박스 충돌 회피, 전역 최소 비용 탐색을 수행한다.
 */

import {
  clampFinite,
  computeHorizontalGlyphRotationDeg,
  computeTransformedGlyphAabb,
  computeUnionBounds,
  computeVerticalGlyphRotationDeg,
  isRectValid,
  normalizeReadingTrajectory,
  rectContainedIn,
  rectsOverlap,
  sampleCubicBezierPath,
  segmentIntersectsRect,
  type BezierPathSample,
  type CubicBezierTrajectory,
  type Point2D,
  type Rect2D,
} from "./sfx-bezier-geometry";
import {
  SFX_LOCALE_METADATA,
  SFX_MULTILINGUAL_LEXICON,
  isCanonicalKoreanSfxToken,
  isSupportedSfxLocale,
  splitSfxGraphemes,
  type CanonicalKoreanSfxToken,
  type SfxBrushStyle,
  type SfxWritingOrientation,
  type SupportedSfxLocale,
} from "./sfx-lexicon-catalog";

export {
  CANONICAL_KOREAN_SFX_TOKENS,
  SFX_BRUSH_STYLES,
  SFX_LOCALE_METADATA,
  SFX_MULTILINGUAL_LEXICON,
  SUPPORTED_SFX_LOCALES,
  isCanonicalKoreanSfxToken,
  isSupportedSfxLocale,
  splitSfxGraphemes,
} from "./sfx-lexicon-catalog";
export type {
  CanonicalKoreanSfxToken,
  SfxBrushStyle,
  SfxLexiconEntry,
  SfxLocaleMetadata,
  SfxWritingOrientation,
  SupportedSfxLocale,
} from "./sfx-lexicon-catalog";
export {
  computeHorizontalGlyphRotationDeg,
  computeTransformedGlyphAabb,
  computeVerticalGlyphRotationDeg,
  normalizeReadingTrajectory,
  sampleCubicBezierPath,
  segmentIntersectsRect,
  wrapAngle180,
} from "./sfx-bezier-geometry";
export type {
  BezierPathSample,
  CubicBezierTrajectory,
  Point2D,
  Rect2D,
  SampledBezierPathResult,
} from "./sfx-bezier-geometry";

export interface OklchColorToken {
  readonly l: number;
  readonly c: number;
  readonly h: number;
  readonly alpha?: number;
}

export interface CleanPlateSfxLayer {
  readonly id: string;
  readonly cleanPlateRefId: string;
  readonly canonicalTokenKo: CanonicalKoreanSfxToken;
  readonly trajectory: CubicBezierTrajectory;
  readonly slantDeg: number;
  readonly brushStyle: SfxBrushStyle;
  readonly fillColorOklch: OklchColorToken;
  readonly outlineColorOklch: OklchColorToken;
  readonly baseFontSizePx: number;
  readonly strokeWidthPx: number;
  readonly safeBox: Rect2D;
  readonly cleanPlatePreserved: true;
  readonly artworkPixelsMutated: 0;
}

export interface LocalizedSfxGlyphPlacement {
  readonly index: number;
  readonly glyph: string;
  readonly x: number;
  readonly y: number;
  readonly rotationDeg: number;
  readonly slantDeg: number;
  readonly fontSizePx: number;
  readonly bounds: Rect2D;
  readonly arcFraction: number;
}

export type SfxLocalizationErrorCode =
  | "UNSUPPORTED_LOCALE"
  | "EMPTY_OR_UNKNOWN_TOKEN"
  | "INVALID_SAMPLE_COUNT"
  | "INVALID_TRAJECTORY"
  | "TRAJECTORY_TOO_SHORT"
  | "INVALID_SAFE_BOX"
  | "INVALID_LAYER_METRICS"
  | "SAFE_BOX_COLLISION_UNRESOLVABLE";

export interface LocalizedSfxResult {
  readonly ok: boolean;
  readonly locale: SupportedSfxLocale | string;
  readonly sourceTokenKo: string;
  readonly localizedText: string;
  readonly orientation: SfxWritingOrientation;
  readonly brushStyle: SfxBrushStyle;
  readonly fillColorCss: string;
  readonly outlineColorCss: string;
  readonly cleanPlatePreserved: true;
  readonly artworkPixelsMutated: 0;
  readonly totalArcLengthPx: number;
  readonly effectiveFontSizePx: number;
  readonly scaleFactorApplied: number;
  readonly obstacleAvoidanceApplied: boolean;
  readonly obstacleOffset: { readonly dx: number; readonly dy: number };
  readonly obstacleOverlapsRemaining: number;
  readonly safeBoxContained: boolean;
  readonly bounds: Rect2D;
  readonly glyphs: readonly LocalizedSfxGlyphPlacement[];
  readonly errorCode?: SfxLocalizationErrorCode;
  readonly messageKo: string;
}

export interface LocalizeCleanPlateSfxOptions {
  readonly layer: CleanPlateSfxLayer;
  readonly targetLocale: string;
  readonly obstacleRects?: readonly Rect2D[];
  readonly customLocalizedText?: string;
}

export const MIN_READABLE_SFX_FONT_PX = 12;
export const MAX_SFX_GLYPH_COUNT = 256;
const OBSTACLE_CLEARANCE_PX = 4;

function normalizeDeg(deg: number): number {
  const wrapped = deg % 360;
  return wrapped < 0 ? wrapped + 360 : wrapped;
}

export function formatOklchToken(token: OklchColorToken): string {
  const l = clampFinite(token.l, 0, 1, 0.5);
  const c = clampFinite(token.c, 0, 0.4, 0.1);
  const h = normalizeDeg(clampFinite(token.h, -3600, 3600, 42));
  const base = `${l.toFixed(3)} ${c.toFixed(3)} ${h.toFixed(1)}`;
  if (token.alpha !== undefined && Number.isFinite(token.alpha) && token.alpha < 1) {
    return `oklch(${base} / ${clampFinite(token.alpha, 0, 1, 1).toFixed(2)})`;
  }
  return `oklch(${base})`;
}

function computeCenteredArcFractions(
  glyphCount: number,
  glyphAdvancePx: number,
  totalArcLengthPx: number,
): readonly number[] {
  if (glyphCount <= 1) return [0.5];
  const rawSpanFraction = ((glyphCount - 1) * glyphAdvancePx) / Math.max(1e-3, totalArcLengthPx);
  const spanFraction = Math.min(0.84, Math.max(0.04, rawSpanFraction));
  const startFraction = 0.5 - spanFraction / 2;
  return Array.from({ length: glyphCount }, (_, idx) =>
    Number((startFraction + (idx / (glyphCount - 1)) * spanFraction).toFixed(5)),
  );
}

function buildGlyphPlacements(params: {
  readonly graphemes: readonly string[];
  readonly samples: readonly BezierPathSample[];
  readonly fontSizePx: number;
  readonly aspectRatio: number;
  readonly widthScale: number;
  readonly strokeWidthPx: number;
  readonly orientation: SfxWritingOrientation;
  readonly slantDeg: number;
  readonly dx: number;
  readonly dy: number;
  readonly scale: number;
  readonly pivot: Point2D;
}): readonly LocalizedSfxGlyphPlacement[] {
  const {
    graphemes,
    samples,
    fontSizePx,
    aspectRatio,
    widthScale,
    strokeWidthPx,
    orientation,
    slantDeg,
    dx,
    dy,
    scale,
    pivot,
  } = params;
  const scaledFont = Number((fontSizePx * scale).toFixed(2));
  const glyphW = scaledFont * aspectRatio * widthScale;
  const glyphH = scaledFont;
  const scaledStroke = strokeWidthPx * scale;

  return graphemes.map((glyph, index) => {
    const sample = samples[index] ?? samples[samples.length - 1];
    const x = Number((pivot.x + (sample.x - pivot.x) * scale + dx).toFixed(2));
    const y = Number((pivot.y + (sample.y - pivot.y) * scale + dy).toFixed(2));
    const rotationDeg =
      orientation === "vertical"
        ? computeVerticalGlyphRotationDeg(sample.tangentDeg)
        : computeHorizontalGlyphRotationDeg(sample.tangentDeg);
    const bounds = computeTransformedGlyphAabb({
      cx: x,
      cy: y,
      width: glyphW,
      height: glyphH,
      rotationDeg,
      slantDeg,
      strokeWidthPx: scaledStroke,
    });
    return {
      index,
      glyph,
      x,
      y,
      rotationDeg,
      slantDeg: Number(slantDeg.toFixed(2)),
      fontSizePx: scaledFont,
      bounds,
      arcFraction: sample.arcFraction,
    };
  });
}

function countObstacleOverlaps(
  glyphs: readonly LocalizedSfxGlyphPlacement[],
  unionBounds: Rect2D,
  obstacles: readonly Rect2D[],
): number {
  if (obstacles.length === 0 || glyphs.length === 0) return 0;
  let overlaps = 0;

  for (const glyph of glyphs) {
    if (obstacles.some((obstacle) => rectsOverlap(glyph.bounds, obstacle, OBSTACLE_CLEARANCE_PX))) {
      overlaps += 1;
    }
  }

  for (let i = 1; i < glyphs.length; i += 1) {
    const prev = glyphs[i - 1];
    const curr = glyphs[i];
    if (
      obstacles.some((obstacle) =>
        segmentIntersectsRect(prev, curr, obstacle, OBSTACLE_CLEARANCE_PX),
      )
    ) {
      overlaps += 1;
    }
  }

  if (
    overlaps === 0 &&
    obstacles.some((obstacle) => rectsOverlap(unionBounds, obstacle, OBSTACLE_CLEARANCE_PX))
  ) {
    overlaps += 1;
  }

  return overlaps;
}

function hasSevereSelfOverlap(
  glyphs: readonly LocalizedSfxGlyphPlacement[],
  orientation: SfxWritingOrientation,
  aspectRatio: number,
  widthScale: number,
): boolean {
  if (glyphs.length < 2) return false;
  const minClearFactor = orientation === "vertical" ? 0.62 : Math.min(0.85, aspectRatio * widthScale) * 0.62;
  for (let i = 0; i < glyphs.length; i += 1) {
    for (let j = i + 1; j < glyphs.length; j += 1) {
      const a = glyphs[i];
      const b = glyphs[j];
      const dist = Math.hypot(b.x - a.x, b.y - a.y);
      const minAllowed = Math.min(a.fontSizePx, b.fontSizePx) * minClearFactor;
      if (dist < minAllowed) return true;
    }
  }
  return false;
}

function buildFailResult(
  locale: string,
  layer: CleanPlateSfxLayer,
  errorCode: SfxLocalizationErrorCode,
  messageKo: string,
): LocalizedSfxResult {
  return {
    ok: false,
    locale,
    sourceTokenKo: layer.canonicalTokenKo,
    localizedText: "",
    orientation: "horizontal",
    brushStyle: layer.brushStyle,
    fillColorCss: formatOklchToken(layer.fillColorOklch),
    outlineColorCss: formatOklchToken(layer.outlineColorOklch),
    cleanPlatePreserved: true,
    artworkPixelsMutated: 0,
    totalArcLengthPx: 0,
    effectiveFontSizePx: 0,
    scaleFactorApplied: 1,
    obstacleAvoidanceApplied: false,
    obstacleOffset: { dx: 0, dy: 0 },
    obstacleOverlapsRemaining: 0,
    safeBoxContained: false,
    bounds: { x: 0, y: 0, width: 0, height: 0 },
    glyphs: [],
    errorCode,
    messageKo,
  };
}

/**
 * 비파괴 효과음 레이어를 목표 언어로 치환하고 호장 베지어 궤적 재배치 및 말풍선 회피를 수행한다.
 */
export function localizeCleanPlateSfxLayer(options: LocalizeCleanPlateSfxOptions): LocalizedSfxResult {
  const { layer, targetLocale } = options;

  if (!isSupportedSfxLocale(targetLocale)) {
    return buildFailResult(targetLocale, layer, "UNSUPPORTED_LOCALE", `지원하지 않는 효과음 로캘입니다: ${targetLocale}`);
  }
  if (!isCanonicalKoreanSfxToken(layer.canonicalTokenKo)) {
    return buildFailResult(targetLocale, layer, "EMPTY_OR_UNKNOWN_TOKEN", "등록되지 않았거나 비어 있는 기준 한국어 효과음 토큰입니다.");
  }
  if (
    !Number.isFinite(layer.slantDeg) ||
    !Number.isFinite(layer.baseFontSizePx) ||
    layer.baseFontSizePx < 8 ||
    layer.baseFontSizePx > 240 ||
    !Number.isFinite(layer.strokeWidthPx) ||
    layer.strokeWidthPx < 0
  ) {
    return buildFailResult(targetLocale, layer, "INVALID_LAYER_METRICS", "효과음 크기·기울기·외곽선 수치가 유효 범위를 벗어났습니다.");
  }
  if (!isRectValid(layer.safeBox)) {
    return buildFailResult(targetLocale, layer, "INVALID_SAFE_BOX", "효과음 안전 영역(safeBox)의 좌표 또는 크기가 유효하지 않습니다.");
  }

  const lexiconEntry = SFX_MULTILINGUAL_LEXICON[layer.canonicalTokenKo][targetLocale];
  const localeMeta = SFX_LOCALE_METADATA[targetLocale];
  const rawLocalizedText =
    options.customLocalizedText !== undefined ? options.customLocalizedText.trim() : lexiconEntry.text;
  const graphemes = splitSfxGraphemes(rawLocalizedText, targetLocale);

  if (graphemes.length === 0) {
    return buildFailResult(targetLocale, layer, "EMPTY_OR_UNKNOWN_TOKEN", "치환할 효과음 문자열이 비어 있습니다.");
  }
  if (graphemes.length > MAX_SFX_GLYPH_COUNT) {
    return buildFailResult(
      targetLocale,
      layer,
      "INVALID_SAMPLE_COUNT",
      `효과음 글리프 수(${graphemes.length}자)가 최대 허용치(${MAX_SFX_GLYPH_COUNT}자)를 초과했습니다.`,
    );
  }

  const normalizedTrajectory = normalizeReadingTrajectory(layer.trajectory, lexiconEntry.orientation);
  const probe = sampleCubicBezierPath(normalizedTrajectory, 1);
  if (!probe.ok) {
    return buildFailResult(targetLocale, layer, "INVALID_TRAJECTORY", "베지어 궤적 좌표가 유한하지 않거나 길이가 0에 가깝습니다.");
  }

  const usableSpan = probe.totalArcLength * 0.84;
  const glyphAdvanceFactor =
    lexiconEntry.orientation === "vertical"
      ? 1.0 + lexiconEntry.letterSpacingEm
      : localeMeta.glyphAspectRatio * lexiconEntry.widthScale + lexiconEntry.letterSpacingEm;
  const maxFittingFontSize = usableSpan / Math.max(1, graphemes.length * glyphAdvanceFactor);

  if (maxFittingFontSize < MIN_READABLE_SFX_FONT_PX) {
    return {
      ...buildFailResult(
        targetLocale,
        layer,
        "TRAJECTORY_TOO_SHORT",
        `효과음 궤적 길이(${probe.totalArcLength}px)가 ${graphemes.length}글자를 최소 가독 크기(${MIN_READABLE_SFX_FONT_PX}px)로 배치하기에 너무 짧습니다.`,
      ),
      localizedText: rawLocalizedText,
      orientation: lexiconEntry.orientation,
      totalArcLengthPx: probe.totalArcLength,
    };
  }

  const effectiveFontSizePx = Number(
    Math.min(
      layer.baseFontSizePx * lexiconEntry.visualWeight,
      maxFittingFontSize,
      layer.baseFontSizePx * 1.15,
    ).toFixed(2),
  );
  const glyphAdvancePx = effectiveFontSizePx * glyphAdvanceFactor;
  const centeredFractions = computeCenteredArcFractions(
    graphemes.length,
    glyphAdvancePx,
    probe.totalArcLength,
  );
  const sampled = sampleCubicBezierPath(normalizedTrajectory, graphemes.length, {
    arcFractions: centeredFractions,
  });
  if (!sampled.ok) {
    return buildFailResult(targetLocale, layer, "INVALID_TRAJECTORY", "베지어 궤적 샘플링에 실패했습니다.");
  }

  const validObstacles = (options.obstacleRects ?? []).filter(isRectValid);
  const clampedSlant = clampFinite(layer.slantDeg, -35, 35, -10);
  const midSample = sampled.samples[Math.floor(sampled.samples.length / 2)];
  const pivot: Point2D = { x: midSample.x, y: midSample.y };

  let chosenGlyphs = buildGlyphPlacements({
    graphemes,
    samples: sampled.samples,
    fontSizePx: effectiveFontSizePx,
    aspectRatio: localeMeta.glyphAspectRatio,
    widthScale: lexiconEntry.widthScale,
    strokeWidthPx: layer.strokeWidthPx,
    orientation: lexiconEntry.orientation,
    slantDeg: clampedSlant,
    dx: 0,
    dy: 0,
    scale: 1,
    pivot,
  });
  let chosenBounds = computeUnionBounds(chosenGlyphs.map((g) => g.bounds));
  let chosenOffset = { dx: 0, dy: 0 };
  let chosenScale = 1;
  let chosenOverlaps = countObstacleOverlaps(chosenGlyphs, chosenBounds, validObstacles);
  let chosenContained = rectContainedIn(chosenBounds, layer.safeBox);
  let obstacleAvoidanceApplied = false;

  const initialSelfOverlap = hasSevereSelfOverlap(
    chosenGlyphs,
    lexiconEntry.orientation,
    localeMeta.glyphAspectRatio,
    lexiconEntry.widthScale,
  );

  if (chosenOverlaps > 0 || !chosenContained || initialSelfOverlap) {
    const scales = [1, 0.9, 0.8, 0.7, 0.6];
    const stepDistances = [0, 14, 28, 44, 64, 88, 116, 148];
    const dirs: readonly Point2D[] = [
      { x: midSample.normalX, y: midSample.normalY },
      { x: -midSample.normalX, y: -midSample.normalY },
      { x: 0, y: -1 },
      { x: 0, y: 1 },
      { x: -1, y: 0 },
      { x: 1, y: 0 },
      { x: -0.707, y: -0.707 },
      { x: 0.707, y: -0.707 },
      { x: -0.707, y: 0.707 },
      { x: 0.707, y: 0.707 },
    ];

    let bestCost = Number.POSITIVE_INFINITY;
    let foundClean = false;

    for (const scale of scales) {
      if (effectiveFontSizePx * scale < MIN_READABLE_SFX_FONT_PX) continue;
      for (const dist of stepDistances) {
        const candidateDirs = dist === 0 ? [{ x: 0, y: 0 }] : dirs;
        for (const dir of candidateDirs) {
          const dx = Number((dir.x * dist).toFixed(2));
          const dy = Number((dir.y * dist).toFixed(2));
          const candidate = buildGlyphPlacements({
            graphemes,
            samples: sampled.samples,
            fontSizePx: effectiveFontSizePx,
            aspectRatio: localeMeta.glyphAspectRatio,
            widthScale: lexiconEntry.widthScale,
            strokeWidthPx: layer.strokeWidthPx,
            orientation: lexiconEntry.orientation,
            slantDeg: clampedSlant,
            dx,
            dy,
            scale,
            pivot,
          });
          const bounds = computeUnionBounds(candidate.map((g) => g.bounds));
          if (!rectContainedIn(bounds, layer.safeBox)) continue;
          if (countObstacleOverlaps(candidate, bounds, validObstacles) > 0) continue;
          if (
            hasSevereSelfOverlap(
              candidate,
              lexiconEntry.orientation,
              localeMeta.glyphAspectRatio,
              lexiconEntry.widthScale,
            )
          ) {
            continue;
          }

          const cost = dx * dx + dy * dy + (1 - scale) * 4000;
          if (cost < bestCost) {
            bestCost = cost;
            chosenGlyphs = candidate;
            chosenBounds = bounds;
            chosenOffset = { dx, dy };
            chosenScale = scale;
            chosenOverlaps = 0;
            chosenContained = true;
            obstacleAvoidanceApplied = dx !== 0 || dy !== 0 || scale !== 1;
            foundClean = true;
          }
        }
      }
    }

    if (!foundClean) {
      return {
        ...buildFailResult(
          targetLocale,
          layer,
          "SAFE_BOX_COLLISION_UNRESOLVABLE",
          "안전 영역 안에서 말풍선·글리프와 겹치지 않는 효과음 위치를 찾지 못했습니다.",
        ),
        localizedText: rawLocalizedText,
        orientation: lexiconEntry.orientation,
        totalArcLengthPx: sampled.totalArcLength,
        effectiveFontSizePx,
        obstacleOverlapsRemaining: chosenOverlaps,
        safeBoxContained: chosenContained,
        bounds: chosenBounds,
        glyphs: chosenGlyphs,
      };
    }
  }

  return {
    ok: true,
    locale: targetLocale,
    sourceTokenKo: layer.canonicalTokenKo,
    localizedText: rawLocalizedText,
    orientation: lexiconEntry.orientation,
    brushStyle: layer.brushStyle,
    fillColorCss: formatOklchToken(layer.fillColorOklch),
    outlineColorCss: formatOklchToken(layer.outlineColorOklch),
    cleanPlatePreserved: true,
    artworkPixelsMutated: 0,
    totalArcLengthPx: sampled.totalArcLength,
    effectiveFontSizePx: Number((effectiveFontSizePx * chosenScale).toFixed(2)),
    scaleFactorApplied: chosenScale,
    obstacleAvoidanceApplied,
    obstacleOffset: chosenOffset,
    obstacleOverlapsRemaining: chosenOverlaps,
    safeBoxContained: chosenContained,
    bounds: chosenBounds,
    glyphs: chosenGlyphs,
    messageKo: obstacleAvoidanceApplied
      ? `${localeMeta.koreanLabel} 궤적 치환 완료 · 말풍선 충돌 자동 회피됨 (원본 그림 손상 0px)`
      : `${localeMeta.koreanLabel} 궤적 치환 완료 (원본 그림 손상 0px)`,
  };
}

export function createDemoCleanPlateSfxLayer(
  canonicalTokenKo: CanonicalKoreanSfxToken = "쿵!",
): CleanPlateSfxLayer {
  const isWhisper = canonicalTokenKo === "스윽" || canonicalTokenKo === "휘익";
  const isElectric = canonicalTokenKo === "번쩍" || canonicalTokenKo === "찰칵";
  const brushStyle: SfxBrushStyle = isWhisper
    ? "whisper-hand"
    : isElectric
      ? "electric-jagged"
      : canonicalTokenKo === "두근"
        ? "ink-brush"
        : "impact-block";

  return {
    id: `sfx-cleanplate-${canonicalTokenKo}`,
    cleanPlateRefId: "cleanplate-cut-01-artwork-immutable",
    canonicalTokenKo,
    trajectory: {
      p0: { x: 64, y: 146 },
      p1: { x: 162, y: 84 },
      p2: { x: 274, y: 90 },
      p3: { x: 374, y: 132 },
    },
    slantDeg: isWhisper ? -14 : -8,
    brushStyle,
    fillColorOklch: isElectric ? { l: 0.78, c: 0.16, h: 86 } : { l: 0.64, c: 0.19, h: 36 },
    outlineColorOklch: { l: 0.18, c: 0.02, h: 66 },
    baseFontSizePx: 34,
    strokeWidthPx: 3.2,
    safeBox: { x: 16, y: 14, width: 428, height: 196 },
    cleanPlatePreserved: true,
    artworkPixelsMutated: 0,
  };
}
