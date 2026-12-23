/** 레이어의 역할과 색 표시. 목록을 거르고 고르는 계산은 `studio-layer-navigator.ts`에 있다. */

export const STUDIO_LAYER_ROLES = [
  "storyboard",
  "rough",
  "lineart",
  "color",
  "tone",
  "lettering",
  "effect",
  "reference",
] as const;
export const STUDIO_LAYER_COLORS = ["red", "orange", "yellow", "green", "blue", "violet"] as const;
export type StudioLayerRole = (typeof STUDIO_LAYER_ROLES)[number];
export type StudioLayerColor = (typeof STUDIO_LAYER_COLORS)[number];

export function normalizeStudioLayerRole(value: unknown): StudioLayerRole | undefined {
  return includesValue(STUDIO_LAYER_ROLES, value) ? value : undefined;
}

export function normalizeStudioLayerColor(value: unknown): StudioLayerColor | undefined {
  return includesValue(STUDIO_LAYER_COLORS, value) ? value : undefined;
}

export function includesValue<Value extends string>(values: readonly Value[], value: unknown): value is Value {
  return typeof value === "string" && values.includes(value as Value);
}
