import { CUT_LIGHTING_PROFILES } from "./cut-layered-coloring-engine";
import {
  assertCutRgbaBuffer,
  clamp01,
  createCutRgbaBuffer,
  CUT_PSD_FOLDERS,
  type CutLightingMood,
  type CutProductionLayer,
  type CutRgbaBuffer,
} from "./cut-production-types";

import type {
  Serial3dReshootFrame,
  Serial3dReshootPreset,
} from "../serial-asset-automation/serial-asset-automation-types";

export type CutRelightLightDirection =
  | "top-left"
  | "top-right"
  | "back-rim"
  | "under-dramatic";

export const CUT_RELIGHT_LIGHT_DIRECTIONS: readonly CutRelightLightDirection[] = Object.freeze([
  "top-left",
  "top-right",
  "back-rim",
  "under-dramatic",
]);

export const CUT_RELIGHT_LIGHT_LABELS: Readonly<Record<CutRelightLightDirection, string>> = Object.freeze({
  "top-left": "좌상단 주광",
  "top-right": "우상단 주광",
  "back-rim": "후면 림라이트",
  "under-dramatic": "하단 극적광",
});

export interface CutCustom3dCameraConfig {
  readonly yawDeg: number;
  readonly pitchDeg: number;
  readonly fovDeg: number;
  readonly distanceMultiplier: number;
  readonly lightDirection: CutRelightLightDirection;
  readonly rimIntensity: number;
}

export const DEFAULT_CUT_3D_CAMERA_CONFIG: CutCustom3dCameraConfig = Object.freeze({
  yawDeg: -24,
  pitchDeg: 8,
  fovDeg: 42,
  distanceMultiplier: 1.04,
  lightDirection: "top-left",
  rimIntensity: 0.65,
});

const clampRange = (value: number, min: number, max: number): number => {
  if (!Number.isFinite(value)) return min;
  return Math.max(min, Math.min(max, value));
};

export function resolveLightVector(
  direction: CutRelightLightDirection,
): readonly [number, number, number] {
  switch (direction) {
    case "top-right":
      return Object.freeze([-0.52, 0.62, 0.59] as const);
    case "back-rim":
      return Object.freeze([0.22, 0.48, -0.85] as const);
    case "under-dramatic":
      return Object.freeze([0.12, -0.78, 0.61] as const);
    case "top-left":
    default:
      return Object.freeze([0.52, 0.62, 0.59] as const);
  }
}

/** 자유 요·피치·화각·광원 방향 설정으로 CPU 재촬영용 커스텀 프리셋을 생성한다. */
export function buildCustomSerial3dReshootPreset(
  config: CutCustom3dCameraConfig,
  labelKo?: string,
): Serial3dReshootPreset {
  const yawDeg = Math.round(clampRange(config.yawDeg, -180, 180));
  const pitchDeg = Math.round(clampRange(config.pitchDeg, -45, 60));
  const fovDeg = Math.round(clampRange(config.fovDeg, 24, 72));
  const distanceMultiplier = Number(clampRange(config.distanceMultiplier, 0.75, 1.65).toFixed(2));
  return {
    id: "front",
    labelKo: labelKo?.trim() || `자유 구도 (${yawDeg}° / ${pitchDeg}°)`,
    yawDeg,
    pitchDeg,
    fovDeg,
    distanceMultiplier,
    lightDir: resolveLightVector(config.lightDirection),
  };
}

function assertReshootFrame(frame: Serial3dReshootFrame): void {
  if (
    !Number.isSafeInteger(frame.width)
    || !Number.isSafeInteger(frame.height)
    || frame.width < 1
    || frame.height < 1
  ) {
    throw new RangeError("3D 재촬영 프레임 크기는 1px 이상 정수여야 해요.");
  }
  if (
    !(frame.shadedRgba instanceof Uint8ClampedArray)
    || frame.shadedRgba.length !== frame.width * frame.height * 4
  ) {
    throw new RangeError("3D 재촬영 프레임 버퍼 길이가 가로×세로×4와 맞지 않아요.");
  }
}

function sampleLuminanceAndAlpha(
  frame: Serial3dReshootFrame,
  u: number,
  v: number,
): { readonly lum: number; readonly alpha: number } {
  const sx = Math.min(frame.width - 1, Math.max(0, Math.floor(u * frame.width)));
  const sy = Math.min(frame.height - 1, Math.max(0, Math.floor(v * frame.height)));
  const idx = (sy * frame.width + sx) * 4;
  const r = frame.shadedRgba[idx] ?? 0;
  const g = frame.shadedRgba[idx + 1] ?? 0;
  const b = frame.shadedRgba[idx + 2] ?? 0;
  const a = (frame.shadedRgba[idx + 3] ?? 0) / 255;
  return {
    lum: (0.299 * r + 0.587 * g + 0.114 * b) / 255,
    alpha: a,
  };
}

export interface Apply3dRelightInput {
  readonly baseColorLayer: CutProductionLayer;
  readonly celShadowLayer: CutProductionLayer;
  readonly highlightLayer: CutProductionLayer;
  readonly reshootFrame: Serial3dReshootFrame;
  readonly mood?: CutLightingMood;
  readonly rimIntensity?: number;
}

export interface Apply3dRelightResult {
  readonly celShadowLayer: CutProductionLayer;
  readonly highlightLayer: CutProductionLayer;
  readonly relitShadowPixels: number;
  readonly relitHighlightPixels: number;
}

/**
 * 3D 재촬영 프레임의 명암 휘도 맵을 2D 채색 엔진의
 * `셀 명암(multiply)` + `하이라이트(screen)` 레이어에 직결 합성한다.
 */
export function apply3dRelightToColorLayers(
  input: Apply3dRelightInput,
): Apply3dRelightResult {
  assertCutRgbaBuffer(input.baseColorLayer.rgba);
  assertCutRgbaBuffer(input.celShadowLayer.rgba);
  assertCutRgbaBuffer(input.highlightLayer.rgba);
  assertReshootFrame(input.reshootFrame);
  const { width, height, data: baseData } = input.baseColorLayer.rgba;
  if (
    input.celShadowLayer.rgba.width !== width
    || input.celShadowLayer.rgba.height !== height
    || input.highlightLayer.rgba.width !== width
    || input.highlightLayer.rgba.height !== height
  ) {
    throw new RangeError("리라이트 합성 대상 레이어들의 해상도가 같아야 해요.");
  }
  const mood: CutLightingMood = input.mood ?? "neutral-day";
  const profile = CUT_LIGHTING_PROFILES[mood];
  const rimIntensity = clamp01(input.rimIntensity ?? 0.65);

  const shadowBuf: CutRgbaBuffer = createCutRgbaBuffer(width, height);
  const highlightBuf: CutRgbaBuffer = createCutRgbaBuffer(width, height);
  shadowBuf.data.set(input.celShadowLayer.rgba.data);
  highlightBuf.data.set(input.highlightLayer.rgba.data);

  let relitShadowPixels = 0;
  let relitHighlightPixels = 0;

  for (let y = 0; y < height; y += 1) {
    const v = (y + 0.5) / height;
    for (let x = 0; x < width; x += 1) {
      const i = (y * width + x) * 4;
      const baseAlpha = baseData[i + 3] ?? 0;
      if (baseAlpha <= 12) continue;
      const u = (x + 0.5) / width;
      const sample = sampleLuminanceAndAlpha(input.reshootFrame, u, v);
      if (sample.alpha <= 0.08) continue;

      if (sample.lum < 0.46) {
        const strength = clamp01((0.46 - sample.lum) / 0.46) * (0.45 + 0.45 * profile.shadowOpacity);
        const targetAlpha = Math.round(strength * baseAlpha);
        if (targetAlpha > shadowBuf.data[i + 3]!) {
          shadowBuf.data[i] = profile.shadowTint.r;
          shadowBuf.data[i + 1] = profile.shadowTint.g;
          shadowBuf.data[i + 2] = profile.shadowTint.b;
          shadowBuf.data[i + 3] = targetAlpha;
          relitShadowPixels += 1;
        }
      } else if (sample.lum > 0.64) {
        const nearEdge = sampleLuminanceAndAlpha(input.reshootFrame, Math.max(0, u - 1.5 / Math.max(1, input.reshootFrame.width)), v).alpha < 0.2
          || sampleLuminanceAndAlpha(input.reshootFrame, Math.min(1, u + 1.5 / Math.max(1, input.reshootFrame.width)), v).alpha < 0.2
          || sampleLuminanceAndAlpha(input.reshootFrame, u, Math.max(0, v - 1.5 / Math.max(1, input.reshootFrame.height))).alpha < 0.2;
        const rimBoost = nearEdge ? 0.35 * rimIntensity : 0;
        const strength = clamp01(((sample.lum - 0.64) / 0.36) * (0.35 + 0.55 * rimIntensity) + rimBoost);
        const targetAlpha = Math.round(strength * baseAlpha * profile.highlightOpacity);
        if (targetAlpha > highlightBuf.data[i + 3]!) {
          highlightBuf.data[i] = profile.highlightTint.r;
          highlightBuf.data[i + 1] = profile.highlightTint.g;
          highlightBuf.data[i + 2] = profile.highlightTint.b;
          highlightBuf.data[i + 3] = targetAlpha;
          relitHighlightPixels += 1;
        }
      }
    }
  }

  return {
    celShadowLayer: {
      ...input.celShadowLayer,
      folder: CUT_PSD_FOLDERS.characterColor,
      blendMode: "multiply",
      clipBelow: true,
      rgba: shadowBuf,
    },
    highlightLayer: {
      ...input.highlightLayer,
      folder: CUT_PSD_FOLDERS.characterColor,
      blendMode: "screen",
      clipBelow: true,
      rgba: highlightBuf,
    },
    relitShadowPixels,
    relitHighlightPixels,
  };
}
