/**
 * Clean-Plate 비파괴 효과음(SFX) 레이어 및 호장(arc-length) 3차 베지어 다국어 치환 엔진.
 *
 * - 원고 픽셀을 단 1px도 변경하지 않고(`cleanPlatePreserved: true`, `artworkPixelsMutated: 0`)
 *   독립 벡터·브러시 레이어로 효과음을 보관한다.
 * - 호장 매개변수화 3차 베지어 샘플링으로 5개 언어 글리프를 균등 재배치하며,
 *   인접 말풍선 장애물 사각형을 자동 회피하고 해결 불가 조건은 fail-closed로 거부한다.
 */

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

export interface Point2D {
  readonly x: number;
  readonly y: number;
}

export interface Rect2D {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

export interface CubicBezierTrajectory {
  readonly p0: Point2D;
  readonly p1: Point2D;
  readonly p2: Point2D;
  readonly p3: Point2D;
}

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

export interface BezierPathSample {
  readonly index: number;
  readonly arcFraction: number;
  readonly t: number;
  readonly x: number;
  readonly y: number;
  readonly tangentDeg: number;
  readonly normalX: number;
  readonly normalY: number;
}

export interface SampledBezierPathResult {
  readonly ok: boolean;
  readonly totalArcLength: number;
  readonly samples: readonly BezierPathSample[];
  readonly errorCode?: "INVALID_TRAJECTORY" | "INVALID_SAMPLE_COUNT";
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
  | "INVALID_TRAJECTORY"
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

const ARC_LUT_STEPS = 128;
const MIN_CURVE_LENGTH_PX = 1e-3;
const OBSTACLE_CLEARANCE_PX = 4;

function clampFinite(value: number, min: number, max: number, fallback: number): number {
  if (!Number.isFinite(value)) return fallback;
  return Math.min(max, Math.max(min, value));
}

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

function isPointFinite(point: Point2D | null | undefined): point is Point2D {
  return Boolean(point && Number.isFinite(point.x) && Number.isFinite(point.y));
}

function isRectValid(rect: Rect2D | null | undefined): rect is Rect2D {
  return Boolean(
    rect &&
      Number.isFinite(rect.x) &&
      Number.isFinite(rect.y) &&
      Number.isFinite(rect.width) &&
      Number.isFinite(rect.height) &&
      rect.width > 0 &&
      rect.height > 0,
  );
}

function evalCubicPoint(tr: CubicBezierTrajectory, t: number): Point2D {
  const u = 1 - t;
  const u2 = u * u;
  const t2 = t * t;
  const b0 = u2 * u;
  const b1 = 3 * u2 * t;
  const b2 = 3 * u * t2;
  const b3 = t2 * t;
  return {
    x: b0 * tr.p0.x + b1 * tr.p1.x + b2 * tr.p2.x + b3 * tr.p3.x,
    y: b0 * tr.p0.y + b1 * tr.p1.y + b2 * tr.p2.y + b3 * tr.p3.y,
  };
}

function evalCubicDerivative(tr: CubicBezierTrajectory, t: number): Point2D {
  const u = 1 - t;
  return {
    x: 3 * u * u * (tr.p1.x - tr.p0.x) + 6 * u * t * (tr.p2.x - tr.p1.x) + 3 * t * t * (tr.p3.x - tr.p2.x),
    y: 3 * u * u * (tr.p1.y - tr.p0.y) + 6 * u * t * (tr.p2.y - tr.p1.y) + 3 * t * t * (tr.p3.y - tr.p2.y),
  };
}

/**
 * 3차 베지어 궤적을 호장(arc-length) 기준으로 균등 매개변수화해 지정 개수만큼 샘플링한다.
 */
export function sampleCubicBezierPath(
  trajectory: CubicBezierTrajectory,
  sampleCount: number,
  options?: { readonly marginFraction?: number },
): SampledBezierPathResult {
  if (
    !isPointFinite(trajectory.p0) ||
    !isPointFinite(trajectory.p1) ||
    !isPointFinite(trajectory.p2) ||
    !isPointFinite(trajectory.p3)
  ) {
    return { ok: false, totalArcLength: 0, samples: [], errorCode: "INVALID_TRAJECTORY" };
  }
  if (!Number.isInteger(sampleCount) || sampleCount < 1 || sampleCount > 256) {
    return { ok: false, totalArcLength: 0, samples: [], errorCode: "INVALID_SAMPLE_COUNT" };
  }

  const cumulative = new Float64Array(ARC_LUT_STEPS + 1);
  let prev = evalCubicPoint(trajectory, 0);
  for (let i = 1; i <= ARC_LUT_STEPS; i += 1) {
    const pt = evalCubicPoint(trajectory, i / ARC_LUT_STEPS);
    cumulative[i] = cumulative[i - 1] + Math.hypot(pt.x - prev.x, pt.y - prev.y);
    prev = pt;
  }

  const totalArcLength = cumulative[ARC_LUT_STEPS];
  if (!Number.isFinite(totalArcLength) || totalArcLength < MIN_CURVE_LENGTH_PX) {
    return { ok: false, totalArcLength: 0, samples: [], errorCode: "INVALID_TRAJECTORY" };
  }

  const margin = clampFinite(options?.marginFraction ?? (sampleCount === 1 ? 0.5 : 0.08), 0, 0.45, 0.08);
  const samples: BezierPathSample[] = [];

  for (let index = 0; index < sampleCount; index += 1) {
    const arcFraction =
      sampleCount === 1 ? 0.5 : margin + (index / (sampleCount - 1)) * (1 - margin * 2);
    const targetDist = arcFraction * totalArcLength;

    let lo = 0;
    let hi = ARC_LUT_STEPS;
    while (lo < hi) {
      const mid = (lo + hi) >>> 1;
      if (cumulative[mid] < targetDist) lo = mid + 1;
      else hi = mid;
    }

    const segIdx = Math.max(1, lo);
    const span = cumulative[segIdx] - cumulative[segIdx - 1];
    const localAlpha = span > 1e-9 ? (targetDist - cumulative[segIdx - 1]) / span : 0;
    const t = Math.min(1, Math.max(0, (segIdx - 1 + localAlpha) / ARC_LUT_STEPS));

    const pt = evalCubicPoint(trajectory, t);
    let deriv = evalCubicDerivative(trajectory, t);
    let len = Math.hypot(deriv.x, deriv.y);
    if (len < 1e-6) {
      deriv = { x: trajectory.p3.x - trajectory.p0.x, y: trajectory.p3.y - trajectory.p0.y };
      len = Math.max(1e-6, Math.hypot(deriv.x, deriv.y));
    }

    samples.push({
      index,
      arcFraction: Number(arcFraction.toFixed(4)),
      t: Number(t.toFixed(5)),
      x: Number(pt.x.toFixed(2)),
      y: Number(pt.y.toFixed(2)),
      tangentDeg: Number(((Math.atan2(deriv.y, deriv.x) * 180) / Math.PI).toFixed(2)),
      normalX: Number((-deriv.y / len).toFixed(4)),
      normalY: Number((deriv.x / len).toFixed(4)),
    });
  }

  return { ok: true, totalArcLength: Number(totalArcLength.toFixed(2)), samples };
}

function rectsOverlap(a: Rect2D, b: Rect2D, clearancePx: number): boolean {
  return (
    a.x < b.x + b.width + clearancePx &&
    a.x + a.width + clearancePx > b.x &&
    a.y < b.y + b.height + clearancePx &&
    a.y + a.height + clearancePx > b.y
  );
}

function rectContainedIn(inner: Rect2D, outer: Rect2D): boolean {
  return (
    inner.x >= outer.x - 0.5 &&
    inner.y >= outer.y - 0.5 &&
    inner.x + inner.width <= outer.x + outer.width + 0.5 &&
    inner.y + inner.height <= outer.y + outer.height + 0.5
  );
}

function computeUnionBounds(rects: readonly Rect2D[]): Rect2D {
  if (rects.length === 0) return { x: 0, y: 0, width: 0, height: 0 };
  let minX = Number.POSITIVE_INFINITY;
  let minY = Number.POSITIVE_INFINITY;
  let maxX = Number.NEGATIVE_INFINITY;
  let maxY = Number.NEGATIVE_INFINITY;
  for (const r of rects) {
    if (r.x < minX) minX = r.x;
    if (r.y < minY) minY = r.y;
    if (r.x + r.width > maxX) maxX = r.x + r.width;
    if (r.y + r.height > maxY) maxY = r.y + r.height;
  }
  return {
    x: Number(minX.toFixed(2)),
    y: Number(minY.toFixed(2)),
    width: Number(Math.max(0, maxX - minX).toFixed(2)),
    height: Number(Math.max(0, maxY - minY).toFixed(2)),
  };
}

function buildGlyphPlacements(params: {
  readonly graphemes: readonly string[];
  readonly samples: readonly BezierPathSample[];
  readonly fontSizePx: number;
  readonly aspectRatio: number;
  readonly orientation: SfxWritingOrientation;
  readonly slantDeg: number;
  readonly dx: number;
  readonly dy: number;
  readonly scale: number;
  readonly pivot: Point2D;
}): readonly LocalizedSfxGlyphPlacement[] {
  const { graphemes, samples, fontSizePx, aspectRatio, orientation, slantDeg, dx, dy, scale, pivot } = params;
  const scaledFont = Number((fontSizePx * scale).toFixed(2));
  const glyphW = scaledFont * aspectRatio;
  const glyphH = scaledFont;

  return graphemes.map((glyph, index) => {
    const sample = samples[index] ?? samples[samples.length - 1];
    const x = Number((pivot.x + (sample.x - pivot.x) * scale + dx).toFixed(2));
    const y = Number((pivot.y + (sample.y - pivot.y) * scale + dy).toFixed(2));
    const rawRotation =
      orientation === "vertical"
        ? sample.tangentDeg * 0.25
        : Math.max(-45, Math.min(45, sample.tangentDeg));
    return {
      index,
      glyph,
      x,
      y,
      rotationDeg: Number(rawRotation.toFixed(2)),
      slantDeg: Number(slantDeg.toFixed(2)),
      fontSizePx: scaledFont,
      bounds: {
        x: Number((x - glyphW / 2).toFixed(2)),
        y: Number((y - glyphH / 2).toFixed(2)),
        width: Number(glyphW.toFixed(2)),
        height: Number(glyphH.toFixed(2)),
      },
      arcFraction: sample.arcFraction,
    };
  });
}

function countObstacleOverlaps(
  glyphs: readonly LocalizedSfxGlyphPlacement[],
  obstacles: readonly Rect2D[],
): number {
  let count = 0;
  for (const glyph of glyphs) {
    if (obstacles.some((obstacle) => rectsOverlap(glyph.bounds, obstacle, OBSTACLE_CLEARANCE_PX))) {
      count += 1;
    }
  }
  return count;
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
  const graphemes = splitSfxGraphemes(rawLocalizedText);
  if (graphemes.length === 0) {
    return buildFailResult(targetLocale, layer, "EMPTY_OR_UNKNOWN_TOKEN", "치환할 효과음 문자열이 비어 있습니다.");
  }

  const sampled = sampleCubicBezierPath(layer.trajectory, graphemes.length);
  if (!sampled.ok) {
    return buildFailResult(targetLocale, layer, "INVALID_TRAJECTORY", "베지어 궤적 좌표가 유한하지 않거나 길이가 0에 가깝습니다.");
  }

  const validObstacles = (options.obstacleRects ?? []).filter(isRectValid);
  const clampedSlant = clampFinite(layer.slantDeg, -35, 35, -10);
  const usableSpan = sampled.totalArcLength * 0.84;
  const glyphAdvanceFactor =
    localeMeta.glyphAspectRatio * lexiconEntry.widthScale + lexiconEntry.letterSpacingEm;
  const maxFittingFontSize = usableSpan / Math.max(1, graphemes.length * glyphAdvanceFactor);
  const effectiveFontSizePx = Number(
    Math.max(12, Math.min(layer.baseFontSizePx * lexiconEntry.visualWeight, maxFittingFontSize, layer.baseFontSizePx * 1.15)).toFixed(2),
  );

  const midSample = sampled.samples[Math.floor(sampled.samples.length / 2)];
  const pivot: Point2D = { x: midSample.x, y: midSample.y };

  let chosenGlyphs = buildGlyphPlacements({
    graphemes,
    samples: sampled.samples,
    fontSizePx: effectiveFontSizePx,
    aspectRatio: localeMeta.glyphAspectRatio,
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
  let chosenOverlaps = countObstacleOverlaps(chosenGlyphs, validObstacles);
  let chosenContained = rectContainedIn(chosenBounds, layer.safeBox);
  let obstacleAvoidanceApplied = false;

  if (chosenOverlaps > 0 || !chosenContained) {
    const scales = [1, 0.9, 0.8, 0.7];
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

    let bestDistSq = Number.POSITIVE_INFINITY;
    let foundClean = false;

    for (const scale of scales) {
      for (const dist of stepDistances) {
        for (const dir of dirs) {
          const dx = Number((dir.x * dist).toFixed(2));
          const dy = Number((dir.y * dist).toFixed(2));
          const candidate = buildGlyphPlacements({
            graphemes,
            samples: sampled.samples,
            fontSizePx: effectiveFontSizePx,
            aspectRatio: localeMeta.glyphAspectRatio,
            orientation: lexiconEntry.orientation,
            slantDeg: clampedSlant,
            dx,
            dy,
            scale,
            pivot,
          });
          const bounds = computeUnionBounds(candidate.map((g) => g.bounds));
          if (!rectContainedIn(bounds, layer.safeBox)) continue;
          if (countObstacleOverlaps(candidate, validObstacles) > 0) continue;

          const scoreDistSq = dx * dx + dy * dy + (1 - scale) * 4000;
          if (scoreDistSq < bestDistSq) {
            bestDistSq = scoreDistSq;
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
        if (foundClean) break;
      }
      if (foundClean) break;
    }

    if (!foundClean) {
      return {
        ...buildFailResult(targetLocale, layer, "SAFE_BOX_COLLISION_UNRESOLVABLE", "안전 영역 안에서 말풍선과 겹치지 않는 효과음 위치를 찾지 못했습니다."),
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
