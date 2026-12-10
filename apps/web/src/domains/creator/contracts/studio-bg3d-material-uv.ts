import type { StudioBg3dMaterialUvTransform } from "../bg3d/studio-bg3d-scene-document-types";

export const DEFAULT_STUDIO_BG3D_MATERIAL_UV: StudioBg3dMaterialUvTransform = Object.freeze({
  scale: Object.freeze([1, 1] as const), offset: Object.freeze([0, 0] as const), rotationDegrees: 0,
});

/** 원본 UV 위에 더할 유한한 변환만 허용한다. 잘못된 필드는 strict 문서 경계에서 거절된다. */
export function normalizeStudioBg3dMaterialUvTransform(value: unknown): StudioBg3dMaterialUvTransform | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const raw = value as Record<string, unknown>;
  const pair = (input: unknown, min: number, max: number): readonly [number, number] | null => {
    if (!Array.isArray(input) || input.length !== 2 || input.some(v => typeof v !== "number" || !Number.isFinite(v) || v < min || v > max)) return null;
    return [input[0], input[1]];
  };
  const scale = pair(raw.scale, 0.01, 100), offset = pair(raw.offset, -100, 100);
  if (!scale || !offset || typeof raw.rotationDegrees !== "number" || !Number.isFinite(raw.rotationDegrees) || Math.abs(raw.rotationDegrees) > 360) return null;
  return { scale, offset, rotationDegrees: raw.rotationDegrees };
}
