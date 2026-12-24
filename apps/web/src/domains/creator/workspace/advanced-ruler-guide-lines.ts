/**
 * 평행선·방사선·동심원 자의 안내선을 만든다. 획은 페이지 어디에서나 자에 붙으므로 안내선도 페이지 끝까지 있고, 페이지 밖은 긋지 않는다. 자에
 * 붙이는 계산은 `advanced-ruler-guide-snap.ts`에 있다.
 */

import { concentricRadiusRange, ellipseArcsInCanvas, type StudioConcentricShape, type StudioGuideArc } from "../ruler/studio-guide-arcs";
import { canvasCrossing, isDrawableCanvas, leastGuideGap, spacedGuides, type StudioGuideCanvas } from "../ruler/studio-guide-canvas";
import { guideRayFrom, guideRaysTowardCanvas, type StudioGuideRay } from "../ruler/studio-guide-rays";
import {
  canonicalizeStudioConcentricRuler,
  canonicalizeStudioParallelRuler,
  canonicalizeStudioRadialRuler,
  clamp,
  directionFromAngleDeg,
  finiteNumber,
} from "./advanced-ruler-guide-snap";

export const STUDIO_RADIAL_GUIDE_RAY_COUNT = 12;
/** 이웃한 안내 타원의 짧은 축 쪽 간격은 가이드 간격의 이 비율보다 좁아지지 않는다. */
const MIN_ACROSS_SPACING_SHARE = 0.25;

export interface StudioGuideOptions {
  readonly canvas: StudioGuideCanvas;
}

/** 자의 원점에 가장 가까운 선이 처음 온다. 아주 긴 페이지에서는 가이드 간격의 몇 배로 띄운다. */
export function createStudioParallelGuideSegments(rulerValue: unknown, { canvas }: StudioGuideOptions): readonly StudioGuideRay[] {
  if (!isDrawableCanvas(canvas)) return [];
  const { angleDeg, originX, originY, guideSpacing } = canonicalizeStudioParallelRuler(rulerValue);
  const direction = directionFromAngleDeg(angleDeg);
  /** 원점을 지나는 선에서 수직으로 잰 거리. */
  const offsets = [0, canvas.width].flatMap((x) => [0, canvas.height].map((y) => (y - originY) * direction.x - (x - originX) * direction.y));
  const [low, high] = [Math.min(...offsets), Math.max(...offsets)];
  const lines = spacedGuides(low, high, guideSpacing, leastGuideGap(canvas));
  return (lines.length > 0 ? lines : [(low + high) / 2]).flatMap((offset) => {
    const [x, y] = [originX - direction.y * offset, originY + direction.x * offset];
    const [enter, leave] = canvasCrossing(x, y, direction.x, direction.y, canvas);
    return enter < leave
      ? [{ x1: x + direction.x * enter, y1: y + direction.y * enter, x2: x + direction.x * leave, y2: y + direction.y * leave }]
      : [];
  });
}

/**
 * 중심에 가까운 원이나 타원부터, 하나마다 페이지에 드는 부분들을 돌려준다. 아주 긴 페이지에서는 가이드 간격의 몇 배로 띄운다.
 *
 * 가이드 간격은 긴 축 쪽에서 잰다. 아주 납작한 타원은 짧은 축 쪽 간격이 너무 좁아지므로 전체를 키운다.
 */
export function createStudioConcentricGuideRings(rulerValue: unknown, { canvas }: StudioGuideOptions): readonly (readonly StudioGuideArc[])[] {
  if (!isDrawableCanvas(canvas)) return [];
  const { centerX, centerY, guideSpacing, ellipse } = canonicalizeStudioConcentricRuler(rulerValue);
  const shape: StudioConcentricShape = { ratio: 1, angleDeg: 0, ...ellipse, center: { x: centerX, y: centerY } };
  const spacing = guideSpacing * Math.max(1, MIN_ACROSS_SPACING_SHARE / shape.ratio);
  const [least, most] = concentricRadiusRange(shape, canvas);
  const radii = spacedGuides(least, most, spacing, leastGuideGap(canvas) / shape.ratio).filter((radius) => radius > 0);
  return (radii.length > 0 ? radii : [(least + most) / 2]).map((radius) => ellipseArcsInCanvas(shape, radius, canvas));
}

export interface StudioRadialGuideOptions extends StudioGuideOptions {
  readonly rayCount?: number;
}

/** 중심이 캔버스 안에 있으면 한 바퀴를 고르게 나누고, 밖에 있으면 캔버스를 지나는 선만 긋는다. */
export function createStudioRadialGuideSegments(rulerValue: unknown, { canvas, rayCount }: StudioRadialGuideOptions): readonly StudioGuideRay[] {
  if (!isDrawableCanvas(canvas)) return [];
  const { centerX, centerY } = canonicalizeStudioRadialRuler(rulerValue);
  const count = finiteNumber(rayCount) ? clamp(Math.round(rayCount), 1, 64) : STUDIO_RADIAL_GUIDE_RAY_COUNT;
  const step = (Math.PI * 2) / count;
  return guideRaysTowardCanvas(centerX, centerY, canvas, step)
    ?? Array.from({ length: count }, (_value, index) => guideRayFrom(centerX, centerY, index * step, canvas));
}
