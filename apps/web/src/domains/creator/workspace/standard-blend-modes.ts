/** 표준 합성 모드의 이름. 화소를 섞는 계산은 `standard-blend.ts`에 있다. */

export const STUDIO_STANDARD_BLEND_MODES = [
  "normal",
  "multiply",
  "screen",
  "overlay",
  "soft-light",
  "hard-light",
  "darken",
  "lighten",
  "color-dodge",
  "color-burn",
  "difference",
  "exclusion",
  "hue",
  "saturation",
  "color",
  "luminosity",
] as const;

export type StudioStandardBlendMode = (typeof STUDIO_STANDARD_BLEND_MODES)[number];

const STUDIO_STANDARD_BLEND_MODE_SET = new Set<string>(STUDIO_STANDARD_BLEND_MODES);

export function isStudioStandardBlendMode(value: unknown): value is StudioStandardBlendMode {
  return typeof value === "string" && STUDIO_STANDARD_BLEND_MODE_SET.has(value);
}
