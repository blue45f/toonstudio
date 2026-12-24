/** 마른 재료의 알갱이를 GPU에 올릴 실수 배열로 꾸린다. 알갱이는 `studio-dry-media-grain-stroke-plan.ts`가 만든다. */

import type { StudioDryMediaAnisotropicMarkShapeV1 } from "./studio-dry-media-anisotropic-grain";
import {
  STUDIO_DRY_MEDIA_ANISOTROPIC_GRAIN_LIMITS_V1,
  STUDIO_DRY_MEDIA_ANISOTROPIC_GRAIN_VERSION_V1,
  type StudioDryMediaAnisotropicMarkV1,
} from "./studio-dry-media-grain-stroke-plan";

export const DEFAULT_STUDIO_DRY_MEDIA_PACKED_BYTE_BUDGET_V1 = 64 * 1024 * 1024;

/**
 * Interleaved upload layout for WebGPU/WebGL. Canvas and SVG should consume the mark objects
 * directly; GPU renderers can upload this buffer without depending on the dynamic-brush UI model.
 */
export const STUDIO_DRY_MEDIA_PACKED_MARK_FLOAT_STRIDE_V1 = 16;

export const STUDIO_DRY_MEDIA_PACKED_MARK_OFFSETS_V1 = Object.freeze({
  x: 0,
  y: 1,
  halfLength: 2,
  halfThickness: 3,
  angleRadians: 4,
  alpha: 5,
  opacity: 6,
  flow: 7,
  hardness: 8,
  edgeRoughness: 9,
  grainFrequency: 10,
  grainPhase: 11,
  superellipseExponent: 12,
  shapeCode: 13,
  stationIndex: 14,
  laneIndex: 15,
});

const MARK_SHAPE_CODES: Readonly<
  Record<StudioDryMediaAnisotropicMarkShapeV1, number>
> = Object.freeze({
  "wax-ribbon": 0,
  "carbon-fiber": 1,
  "mineral-flake": 2,
  "soft-pigment-fiber": 3,
});

export type StudioDryMediaPackedMarksResultV1 =
  | Readonly<{
      readonly ok: true;
      readonly version: typeof STUDIO_DRY_MEDIA_ANISOTROPIC_GRAIN_VERSION_V1;
      readonly stride: typeof STUDIO_DRY_MEDIA_PACKED_MARK_FLOAT_STRIDE_V1;
      readonly markCount: number;
      readonly values: Float32Array;
    }>
  | Readonly<{
      readonly ok: false;
      readonly reason: "invalid-mark" | "buffer-budget";
    }>;

function markIsValid(mark: StudioDryMediaAnisotropicMarkV1): boolean {
  return typeof mark === "object"
    && mark !== null
    && mark.version === STUDIO_DRY_MEDIA_ANISOTROPIC_GRAIN_VERSION_V1
    && Object.hasOwn(MARK_SHAPE_CODES, mark.shape)
    && Number.isSafeInteger(mark.stationIndex)
    && mark.stationIndex >= 0
    && Number.isSafeInteger(mark.laneIndex)
    && mark.laneIndex >= 0
    && [
      mark.x,
      mark.y,
      mark.halfLength,
      mark.halfThickness,
      mark.angleRadians,
      mark.alpha,
      mark.opacity,
      mark.flow,
      mark.hardness,
      mark.edgeRoughness,
      mark.grainFrequency,
      mark.grainPhase,
      mark.superellipseExponent,
    ].every(Number.isFinite)
    && mark.halfLength > 0
    && mark.halfThickness > 0
    && mark.alpha >= 0
    && mark.alpha <= 1
    && mark.opacity >= 0
    && mark.opacity <= 1
    && mark.flow >= 0
    && mark.flow <= 1;
}

function markShapeCode(shape: StudioDryMediaAnisotropicMarkShapeV1): number {
  switch (shape) {
    case "wax-ribbon":
      return 0;
    case "carbon-fiber":
      return 1;
    case "mineral-flake":
      return 2;
    case "soft-pigment-fiber":
      return 3;
  }
}

export function packStudioDryMediaAnisotropicMarksV1(
  marks: readonly StudioDryMediaAnisotropicMarkV1[],
  maximumBytes = DEFAULT_STUDIO_DRY_MEDIA_PACKED_BYTE_BUDGET_V1,
): StudioDryMediaPackedMarksResultV1 {
  if (
    !Array.isArray(marks)
    || !Number.isSafeInteger(maximumBytes)
    || maximumBytes < STUDIO_DRY_MEDIA_ANISOTROPIC_GRAIN_LIMITS_V1.packedBytes.min
    || maximumBytes > STUDIO_DRY_MEDIA_ANISOTROPIC_GRAIN_LIMITS_V1.packedBytes.max
  ) return Object.freeze({ ok: false, reason: "buffer-budget" });
  const floatCount = marks.length * STUDIO_DRY_MEDIA_PACKED_MARK_FLOAT_STRIDE_V1;
  const byteLength = floatCount * Float32Array.BYTES_PER_ELEMENT;
  if (
    !Number.isSafeInteger(floatCount)
    || byteLength > maximumBytes
  ) return Object.freeze({ ok: false, reason: "buffer-budget" });
  const values = new Float32Array(floatCount);
  for (let index = 0; index < marks.length; index += 1) {
    const mark = marks[index]!;
    if (!markIsValid(mark)) {
      return Object.freeze({ ok: false, reason: "invalid-mark" });
    }
    const offset = index * STUDIO_DRY_MEDIA_PACKED_MARK_FLOAT_STRIDE_V1;
    values[offset] = mark.x;
    values[offset + 1] = mark.y;
    values[offset + 2] = mark.halfLength;
    values[offset + 3] = mark.halfThickness;
    values[offset + 4] = mark.angleRadians;
    values[offset + 5] = mark.alpha;
    values[offset + 6] = mark.opacity;
    values[offset + 7] = mark.flow;
    values[offset + 8] = mark.hardness;
    values[offset + 9] = mark.edgeRoughness;
    values[offset + 10] = mark.grainFrequency;
    values[offset + 11] = mark.grainPhase;
    values[offset + 12] = mark.superellipseExponent;
    values[offset + 13] = markShapeCode(mark.shape);
    values[offset + 14] = mark.stationIndex;
    values[offset + 15] = mark.laneIndex;
  }
  return Object.freeze({
    ok: true,
    version: STUDIO_DRY_MEDIA_ANISOTROPIC_GRAIN_VERSION_V1,
    stride: STUDIO_DRY_MEDIA_PACKED_MARK_FLOAT_STRIDE_V1,
    markCount: marks.length,
    values,
  });
}
