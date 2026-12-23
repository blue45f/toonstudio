/** 평행선·방사선·동심원 자의 안내선을 만든다. 자에 붙이는 계산은 `advanced-ruler-guide-snap.ts`에 있다. */

import { guideRaysTowardCanvas, type StudioGuideCanvas } from "../ruler/studio-guide-rays";
import {
  canonicalizeStudioConcentricRuler,
  canonicalizeStudioParallelRuler,
  canonicalizeStudioRadialRuler,
  clamp,
  directionFromAngleDeg,
  finiteNumber,
  STUDIO_GUIDE_RULER_MAX_COORDINATE,
} from "./advanced-ruler-guide-snap";

export interface StudioGuideSegment {
  readonly x1: number;
  readonly y1: number;
  readonly x2: number;
  readonly y2: number;
}
/** Half-length of a rendered guide line/ray; the stage canvas clips any overshoot. */
export const STUDIO_GUIDE_RULER_DEFAULT_EXTENT = 1_600;
export const STUDIO_PARALLEL_MAX_GUIDE_LINES_PER_SIDE = 16;
export const STUDIO_CONCENTRIC_MAX_GUIDE_CIRCLES = 12;
export const STUDIO_RADIAL_GUIDE_RAY_COUNT = 12;

export interface StudioParallelGuideOptions {
  readonly halfLength?: number;
  readonly maxLinesPerSide?: number;
}

/**
 * Deterministic display-only guide lines around the authored origin. The center line is first so
 * renderers can emphasize it; siblings alternate outward at `guideSpacing` multiples.
 */
export function createStudioParallelGuideSegments(
  rulerValue: unknown,
  options: StudioParallelGuideOptions = {}
): readonly StudioGuideSegment[] {
  const ruler = canonicalizeStudioParallelRuler(rulerValue);
  const halfLength = finiteNumber(options.halfLength) && options.halfLength > 0
    ? Math.min(options.halfLength, STUDIO_GUIDE_RULER_MAX_COORDINATE)
    : STUDIO_GUIDE_RULER_DEFAULT_EXTENT;
  const maxPerSide = finiteNumber(options.maxLinesPerSide)
    ? clamp(Math.round(options.maxLinesPerSide), 0, STUDIO_PARALLEL_MAX_GUIDE_LINES_PER_SIDE)
    : STUDIO_PARALLEL_MAX_GUIDE_LINES_PER_SIDE;
  const direction = directionFromAngleDeg(ruler.angleDeg);
  const normal = { x: -direction.y, y: direction.x };
  const perSide = Math.min(maxPerSide, Math.floor(halfLength / ruler.guideSpacing));
  const segments: StudioGuideSegment[] = [];
  const push = (offset: number): void => {
    const centerX = ruler.originX + normal.x * offset;
    const centerY = ruler.originY + normal.y * offset;
    segments.push(Object.freeze({
      x1: centerX - direction.x * halfLength,
      y1: centerY - direction.y * halfLength,
      x2: centerX + direction.x * halfLength,
      y2: centerY + direction.y * halfLength,
    }));
  };
  push(0);
  for (let index = 1; index <= perSide; index += 1) {
    push(-index * ruler.guideSpacing);
    push(index * ruler.guideSpacing);
  }
  return Object.freeze(segments);
}

export interface StudioConcentricGuideOptions {
  readonly maxRadius?: number;
  readonly maxCircles?: number;
}

/** Deterministic display-only circle radii: ascending `guideSpacing` multiples, bounded. */
export function createStudioConcentricGuideRadii(
  rulerValue: unknown,
  options: StudioConcentricGuideOptions = {}
): readonly number[] {
  const ruler = canonicalizeStudioConcentricRuler(rulerValue);
  const maxRadius = finiteNumber(options.maxRadius) && options.maxRadius > 0
    ? Math.min(options.maxRadius, STUDIO_GUIDE_RULER_MAX_COORDINATE)
    : STUDIO_GUIDE_RULER_DEFAULT_EXTENT;
  const maxCircles = finiteNumber(options.maxCircles)
    ? clamp(Math.round(options.maxCircles), 0, STUDIO_CONCENTRIC_MAX_GUIDE_CIRCLES)
    : STUDIO_CONCENTRIC_MAX_GUIDE_CIRCLES;
  const radii: number[] = [];
  for (let index = 1; index <= maxCircles; index += 1) {
    const radius = index * ruler.guideSpacing;
    if (radius > maxRadius) break;
    radii.push(radius);
  }
  return Object.freeze(radii);
}

export interface StudioRadialGuideOptions {
  readonly length?: number;
  readonly rayCount?: number;
  /** 있으면, 중심이 캔버스 밖에 있을 때 캔버스를 지나는 선만 긋는다. */
  readonly canvas?: StudioGuideCanvas;
}

/** Deterministic display-only rays from the authored center, evenly spaced over a full turn. */
export function createStudioRadialGuideSegments(
  rulerValue: unknown,
  options: StudioRadialGuideOptions = {}
): readonly StudioGuideSegment[] {
  const ruler = canonicalizeStudioRadialRuler(rulerValue);
  const length = finiteNumber(options.length) && options.length > 0
    ? Math.min(options.length, STUDIO_GUIDE_RULER_MAX_COORDINATE)
    : STUDIO_GUIDE_RULER_DEFAULT_EXTENT;
  const rayCount = finiteNumber(options.rayCount)
    ? clamp(Math.round(options.rayCount), 1, 64)
    : STUDIO_RADIAL_GUIDE_RAY_COUNT;
  const outside = options.canvas === undefined
    ? null
    : guideRaysTowardCanvas(ruler.centerX, ruler.centerY, options.canvas, (Math.PI * 2) / rayCount);
  if (outside !== null) return outside;
  const segments: StudioGuideSegment[] = [];
  for (let index = 0; index < rayCount; index += 1) {
    const angle = (index / rayCount) * Math.PI * 2;
    segments.push(Object.freeze({
      x1: ruler.centerX,
      y1: ruler.centerY,
      x2: ruler.centerX + Math.cos(angle) * length,
      y2: ruler.centerY + Math.sin(angle) * length,
    }));
  }
  return Object.freeze(segments);
}
