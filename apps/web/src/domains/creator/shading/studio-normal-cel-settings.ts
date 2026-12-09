import type { NormalLightingCelSettings, NormalLightingSettings } from "@toonstudio/contracts/studio-normal-lighting";
import { createNormalLightingLight } from "./studio-normal-lighting";

export const NORMAL_LIGHTING_CEL_RANGES = {
  shadowThreshold: { min: 0, max: 1, step: 0.01 },
  highlightThreshold: { min: 0, max: 1, step: 0.01 },
  smoothness: { min: 0, max: 0.5, step: 0.01 },
  cleanup: { min: 0, max: 8, step: 1 },
  gamma: { min: 0.25, max: 4, step: 0.05 },
  gain: { min: 0, max: 4, step: 0.05 },
  mix: { min: 0, max: 1, step: 0.01 },
} as const;

export function createNormalLightingCelSettings(enabled = false): NormalLightingCelSettings {
  return { enabled, shadowThreshold: 0.38, highlightThreshold: 0.72, smoothness: 0.06, cleanup: 0,
    shadowColor: "#596780", highlightColor: "#fff1ce", gamma: 1, gain: 1, mix: 1 };
}

// 위쪽은 넓고 부드럽게, 옆·아래쪽은 더 분명한 명암으로 읽히도록 정한 자체 조명안이다.
const directionTones = [
  { shadowThreshold: 0.38, highlightThreshold: 0.72, smoothness: 0.06, gain: 1 },
  { shadowThreshold: 0.38, highlightThreshold: 0.72, smoothness: 0.06, gain: 1 },
  { shadowThreshold: 0.40, highlightThreshold: 0.75, smoothness: 0.05, gain: 1.05 },
  { shadowThreshold: 0.44, highlightThreshold: 0.80, smoothness: 0.04, gain: 1.10 },
  { shadowThreshold: 0.46, highlightThreshold: 0.82, smoothness: 0.04, gain: 1.15 },
  { shadowThreshold: 0.44, highlightThreshold: 0.80, smoothness: 0.04, gain: 1.10 },
  { shadowThreshold: 0.40, highlightThreshold: 0.75, smoothness: 0.05, gain: 1.05 },
  { shadowThreshold: 0.38, highlightThreshold: 0.72, smoothness: 0.06, gain: 1 },
] as const;

/** 8방향 점광원과 셀 톤을 하나의 초안 변경으로 적용한다. 원본 설정은 바꾸지 않는다. */
export function createNormalLightingCelPreset(
  settings: NormalLightingSettings, direction: 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7,
): NormalLightingSettings {
  const tone = directionTones[direction];
  if (!tone) throw new Error("invalid-settings");
  const radians = direction * Math.PI / 4;
  return { ...settings, ambient: 0.3, ambientColor: "#ffffff", lights: [{
    ...createNormalLightingLight("cel-key"), kind: "point", color: "#ffffff", intensity: 2.2,
    azimuth: direction * 45, x: 50 + 55 * Math.sin(radians), y: 50 - 55 * Math.cos(radians), height: 80, range: 250,
  }], cel: { ...createNormalLightingCelSettings(true), ...tone } };
}
