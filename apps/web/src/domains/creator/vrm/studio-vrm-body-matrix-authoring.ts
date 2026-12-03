import { STUDIO_VRM_BODY_SHAPE_KEYS } from "./studio-vrm-body-shape-core";
import { sanitizeStudioVrmProportions, STUDIO_VRM_PROPORTION_KEYS, type StudioVrmProportions } from "./studio-vrm-proportion-core";

export type AvatarForgeBodyParams = {
  shoulderWidth: number;
  torsoLength: number;
  /** v3 골반 폭은 기존 문서의 메타데이터로 보존한다. */
  hipWidth: number;
  armLength: number;
  legLength: number;
};

/** 관절 간격과 말단 크기를 담당하는 9개 축. */
export const STUDIO_VRM_BODY_MATRIX_JOINT_AXES = [
  "height", "headBodyRatio", "headScale", "neckLength", "shoulderWidth", "torsoLength", "legLength", "armLength", "handFootScale",
] as const;
export const STUDIO_VRM_BODY_MATRIX_AXES = [...STUDIO_VRM_BODY_MATRIX_JOINT_AXES, ...STUDIO_VRM_BODY_SHAPE_KEYS] as const;
type BodyMatrixAxis = (typeof STUDIO_VRM_BODY_MATRIX_AXES)[number];
export interface StudioVrmBodyMatrixAuthoring {
  readonly base: StudioVrmProportions;
  readonly matrix: { readonly muscularityX: number; readonly fullnessY: number };
  readonly sliderOffsets: Partial<Record<BodyMatrixAxis, number>>;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
function isOffset(value: unknown, limit = 1): value is number {
  return typeof value === "number" && Number.isFinite(value) && Math.abs(value) <= limit;
}

export function parseStudioVrmBodyMatrixAuthoring(value: unknown): StudioVrmBodyMatrixAuthoring | undefined {
  if (!isRecord(value) || !isRecord(value.base) || !isRecord(value.matrix) || !isRecord(value.sliderOffsets)) return undefined;
  const { base, matrix, sliderOffsets } = value;
  if (!isOffset(matrix.muscularityX) || !isOffset(matrix.fullnessY)) return undefined;
  if (!STUDIO_VRM_PROPORTION_KEYS.every(key => typeof base[key] === "number" && Number.isFinite(base[key]))) return undefined;
  const offsets: Partial<Record<BodyMatrixAxis, number>> = {};
  for (const axis of STUDIO_VRM_BODY_MATRIX_AXES) {
    const offset = sliderOffsets[axis];
    if (isOffset(offset, 2) && offset !== 0) offsets[axis] = offset;
  }
  return { base: sanitizeStudioVrmProportions(Object.fromEntries(STUDIO_VRM_PROPORTION_KEYS.map(key => [key, base[key]]))), matrix: { muscularityX: matrix.muscularityX, fullnessY: matrix.fullnessY }, sliderOffsets: offsets };
}
