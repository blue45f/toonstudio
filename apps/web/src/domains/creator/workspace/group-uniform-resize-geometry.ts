import { SHAPE_PARAM_RANGES } from "../brush/studio-stroke-shapes";

import type { BubbleTailSpec } from "../lettering/studio-bubble-path";
import type { El } from "../studio-element-model";

export interface StudioGroupUniformResizeBounds {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

export type StudioGroupUniformResizeStrokeWidthPolicy = "preserve" | "scale";

export const UNIFORM_SCALE_RELATIVE_EPSILON = 1e-6;
export const IDENTITY_RELATIVE_EPSILON = 1e-9;
export const DEFAULT_BUBBLE_FONT_SIZE = 24;
export const DEFAULT_BUBBLE_TAIL_HEIGHT = 30;

export function unchanged(items: readonly El[]): El[] {
  return [...items];
}

export function finite(value: number): boolean {
  return Number.isFinite(value);
}

export function finiteNonNegative(value: number): boolean {
  return finite(value) && value >= 0;
}

export function finitePositive(value: number): boolean {
  return finite(value) && value > 0;
}

export function finiteOptional(value: number | undefined): boolean {
  return value === undefined || finite(value);
}

export function finiteOptionalNonNegative(value: number | undefined): boolean {
  return value === undefined || finiteNonNegative(value);
}

export function finiteOptionalPositive(value: number | undefined): boolean {
  return value === undefined || finitePositive(value);
}

export function finiteEvenPoints(
  points: readonly number[] | undefined,
  minimumLength: number
): points is readonly number[] {
  return (
    points !== undefined &&
    points.length >= minimumLength &&
    points.length % 2 === 0 &&
    points.every(finite)
  );
}

export function validOptionalPoints(
  points: readonly number[] | undefined,
  minimumLength: number
): boolean {
  return points === undefined || finiteEvenPoints(points, minimumLength);
}

export function validBounds(
  bounds: StudioGroupUniformResizeBounds,
  requirePositiveSize: boolean
): boolean {
  return (
    finite(bounds.x) &&
    finite(bounds.y) &&
    (requirePositiveSize ? finitePositive(bounds.width) : finiteNonNegative(bounds.width)) &&
    (requirePositiveSize ? finitePositive(bounds.height) : finiteNonNegative(bounds.height))
  );
}

export function nearlyEqual(a: number, b: number, relativeEpsilon: number): boolean {
  return Math.abs(a - b) <= relativeEpsilon * Math.max(1, Math.abs(a), Math.abs(b));
}

export function validBoxGeometry(item: {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}): boolean {
  return (
    finite(item.x) &&
    finite(item.y) &&
    finiteNonNegative(item.width) &&
    finiteNonNegative(item.height)
  );
}

export function validExtraTail(tail: BubbleTailSpec): boolean {
  return (
    finite(tail.ratio) &&
    finiteNonNegative(tail.length) &&
    finiteNonNegative(tail.base) &&
    finiteOptional(tail.bend)
  );
}

export function validDrawShapeParams(
  shapeParams: Extract<El, { type: "draw" }>["shapeParams"]
): boolean {
  return (
    shapeParams === undefined ||
    (finitePositive(shapeParams.starPoints) &&
      finiteNonNegative(shapeParams.starInnerRatio) &&
      finitePositive(shapeParams.polygonSides) &&
      finiteNonNegative(shapeParams.cornerRadius))
  );
}

export function validDrawSymmetry(
  symmetry: Extract<El, { type: "draw" }>["symmetry"]
): boolean {
  return (
    symmetry === undefined ||
    (finite(symmetry.centerX) &&
      finite(symmetry.centerY) &&
      finiteOptionalNonNegative(symmetry.radialCount))
  );
}

export function scaleFinite(value: number, scale: number): number | null {
  const next = value * scale;
  return finite(next) ? next : null;
}

export function scaleOptionalFinite(
  value: number | undefined,
  scale: number
): number | undefined | null {
  if (value === undefined) return undefined;
  return scaleFinite(value, scale);
}

export function scaleFiniteForStrokePolicy(
  value: number,
  scale: number,
  policy: StudioGroupUniformResizeStrokeWidthPolicy
): number | null {
  return policy === "scale" ? scaleFinite(value, scale) : value;
}

export function scaleOptionalFiniteForStrokePolicy(
  value: number | undefined,
  scale: number,
  policy: StudioGroupUniformResizeStrokeWidthPolicy
): number | undefined | null {
  if (value === undefined) return undefined;
  return scaleFiniteForStrokePolicy(value, scale, policy);
}

/**
 * `translate(target) . rotate(theta) . scale . translate(-source)` applied to one document point.
 */
export function transformPosition(
  x: number,
  y: number,
  source: StudioGroupUniformResizeBounds,
  target: StudioGroupUniformResizeBounds,
  scale: number,
  cos = 1,
  sin = 0
): { x: number; y: number } | null {
  const u = (x - source.x) * scale;
  const v = (y - source.y) * scale;
  const nextX = target.x + u * cos - v * sin;
  const nextY = target.y + u * sin + v * cos;
  return finite(nextX) && finite(nextY) ? { x: nextX, y: nextY } : null;
}

/** The stored angle a rotated member should carry, wrapped so repeated gestures cannot drift it. */
export function composeRotation(rotation: number, rotationDeg: number): number | null {
  if (rotationDeg === 0) return rotation;
  const sum = rotation + rotationDeg;
  if (!finite(sum)) return null;
  const wrapped = ((((sum + 180) % 360) + 360) % 360) - 180;
  return wrapped === -180 ? 180 : wrapped;
}

export function scalePointArray(points: readonly number[], scale: number): number[] | null {
  const next = points.map((value) => value * scale);
  return next.every(finite) ? next : null;
}

export function transformDocumentPointArray(
  points: readonly number[],
  source: StudioGroupUniformResizeBounds,
  target: StudioGroupUniformResizeBounds,
  scale: number
): number[] | null {
  const next = points.map((value, index) =>
    index % 2 === 0
      ? target.x + (value - source.x) * scale
      : target.y + (value - source.y) * scale
  );
  return next.every(finite) ? next : null;
}

export function transformDrawSymmetry(
  symmetry: Extract<El, { type: "draw" }>["symmetry"],
  source: StudioGroupUniformResizeBounds,
  target: StudioGroupUniformResizeBounds,
  scale: number
): Extract<El, { type: "draw" }>["symmetry"] | null {
  if (symmetry === undefined) return undefined;
  const center = transformPosition(
    symmetry.centerX,
    symmetry.centerY,
    source,
    target,
    scale
  );
  return center
    ? {
        ...symmetry,
        centerX: center.x,
        centerY: center.y,
      }
    : null;
}

export function scaleDrawShapeParams(
  shapeParams: Extract<El, { type: "draw" }>["shapeParams"],
  scale: number
): Extract<El, { type: "draw" }>["shapeParams"] | null {
  if (shapeParams === undefined) return undefined;
  const scaled = scaleFinite(shapeParams.cornerRadius, scale);
  if (scaled === null) return null;
  const cornerRadius = Math.min(
    SHAPE_PARAM_RANGES.cornerRadius.max,
    Math.max(SHAPE_PARAM_RANGES.cornerRadius.min, scaled)
  );
  return cornerRadius === shapeParams.cornerRadius
    ? shapeParams
    : { ...shapeParams, cornerRadius };
}
