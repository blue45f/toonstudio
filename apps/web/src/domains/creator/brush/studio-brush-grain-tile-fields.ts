/**
 * 내장 질감 열 장의 높이 필드 — 무늬 4종과 종이 6종을 타일 바이트로 굽는다.
 *
 * 획은 내장 질감을 이름으로만 저장하므로(`studio-brush-grain-tile`), 그리는 쪽은 같은 식으로 언제든 다시 구울 수
 * 있어야 한다. 순수하고 결정적이며(Math.random·Date.now·DOM 없음), 모든 타일은 반복 경계에서 이어진다.
 */

import {
  getStudioPaperPresetV1,
  samplePaperHeightV1,
  type StudioPaperPresetIdV1,
} from "./studio-paper-media-profile";

/** 내장 타일 한 변의 텍셀 수. */
export const STUDIO_BRUSH_BUILTIN_GRAIN_TILE_SIZE = 256;

export const STUDIO_BRUSH_PATTERN_STYLE_IDS_V1 = Object.freeze([
  "noise",
  "paper-fibre",
  "canvas-weave",
  "halftone-dots",
] as const);

export type StudioBrushPatternStyleIdV1 = (typeof STUDIO_BRUSH_PATTERN_STYLE_IDS_V1)[number];

function clamp01(value: number): number {
  return value <= 0 ? 0 : value >= 1 ? 1 : value;
}

/** 낱장 시드 — FNV-1a. 무늬·종이마다 고정이라 같은 이름은 언제나 같은 그림이다. */
function tileSeed(key: string): number {
  let hash = 2166136261;
  for (let index = 0; index < key.length; index += 1) {
    hash ^= key.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

// ---------------------------------------------------------------------------
// 결정적 필드 — 주기 격자 값 노이즈 + 텍셀 해시 (타일 경계 연속)
// ---------------------------------------------------------------------------

function texelHash(x: number, y: number, salt: number): number {
  let hash = Math.imul(x | 0, 374761393) ^ Math.imul(y | 0, 668265263) ^ Math.imul(salt | 0, 2246822519);
  hash = Math.imul(hash ^ (hash >>> 13), 1274126177);
  return ((hash ^ (hash >>> 16)) >>> 0) / 4294967296;
}

function smoothStep(t: number): number {
  return t * t * (3 - 2 * t);
}

function wrapIndex(value: number, period: number): number {
  return ((value % period) + period) % period;
}

/** 주기 격자 값 노이즈 — 격자 좌표를 축별 주기로 감아 타일 경계에서 연속이다. */
function periodicValueNoise(x: number, y: number, periodX: number, periodY: number, salt: number): number {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const tx = smoothStep(x - ix);
  const ty = smoothStep(y - iy);
  const x0 = wrapIndex(ix, periodX);
  const x1 = wrapIndex(ix + 1, periodX);
  const y0 = wrapIndex(iy, periodY);
  const y1 = wrapIndex(iy + 1, periodY);
  const top = texelHash(x0, y0, salt) * (1 - tx) + texelHash(x1, y0, salt) * tx;
  const bottom = texelHash(x0, y1, salt) * (1 - tx) + texelHash(x1, y1, salt) * tx;
  return top * (1 - ty) + bottom * ty;
}

/** 타일 좌표(텍셀 단위)에서의 fBm — 옥타브마다 격자 주기가 2배, 진폭은 절반. */
function periodicFbm(x: number, y: number, size: number, cells: number, octaves: number, salt: number): number {
  let sum = 0;
  let amplitude = 1;
  let norm = 0;
  let period = cells;
  for (let octave = 0; octave < octaves; octave += 1) {
    sum += periodicValueNoise((x / size) * period, (y / size) * period, period, period, salt + octave * 7919) * amplitude;
    norm += amplitude;
    amplitude *= 0.5;
    period *= 2;
  }
  return sum / norm;
}

/**
 * 스타일 필드 값(0..1). x·y는 타일 텍셀 좌표(0..size), seed는 스타일 고정 시드.
 * 미리보기 UI가 베이크 없이 같은 값을 읽을 수 있게 공개한다(베이크와 동일 함수).
 */
export function sampleStudioBrushPatternFieldV1(
  styleId: StudioBrushPatternStyleIdV1,
  x: number,
  y: number,
  size: number = STUDIO_BRUSH_BUILTIN_GRAIN_TILE_SIZE,
): number {
  const seed = tileSeed(`studio-brush-pattern-r8-v1:${styleId}`);
  const salt = (seed ^ 0x9e3779b9) | 0;
  switch (styleId) {
    case "noise":
      return periodicFbm(x, y, size, 8, 4, salt);
    case "paper-fibre": {
      const base = periodicFbm(x, y, size, 16, 4, salt);
      // 가로로 긴 섬유 줄무늬 — x로는 느리게(주기 4), y로는 빠르게(주기 48) 변한다.
      const fibre = periodicValueNoise((x / size) * 4, (y / size) * 48, 4, 48, salt ^ 0x51);
      const grain = texelHash(Math.floor(x), Math.floor(y), salt ^ 0x55);
      return clamp01((base - 0.5) * 2.1 + 0.5 + (fibre - 0.5) * 0.3 + (grain - 0.5) * 0.35);
    }
    case "canvas-weave": {
      const period = 8;
      const cellX = Math.floor(x / period);
      const cellY = Math.floor(y / period);
      const u = (x / period) % 1;
      const v = (y / period) % 1;
      const warp = Math.sin(Math.PI * u);
      const weft = Math.sin(Math.PI * v);
      const top = (cellX + cellY) % 2 === 0 ? warp : weft;
      const jitter = texelHash(Math.floor(x), Math.floor(y), salt);
      return clamp01(0.25 + 0.65 * top + (jitter - 0.5) * 0.15);
    }
    case "halftone-dots": {
      const period = 8;
      const u = ((x / period) % 1) - 0.5;
      const v = ((y / period) % 1) - 0.5;
      const distance = Math.sqrt(u * u + v * v);
      const t = clamp01((0.35 - distance) / 0.1 + 0.5);
      return 1 - smoothStep(t);
    }
    default:
      return 0;
  }
}

/** 무늬 한 장을 R8 바이트로 굽는다. */
export function bakeStudioBrushPatternTileBytes(
  styleId: StudioBrushPatternStyleIdV1,
  size: number = STUDIO_BRUSH_BUILTIN_GRAIN_TILE_SIZE,
): Uint8Array {
  const bytes = new Uint8Array(size * size);
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const value = sampleStudioBrushPatternFieldV1(styleId, x + 0.5, y + 0.5, size);
      bytes[y * size + x] = Math.round(clamp01(value) * 255);
    }
  }
  return bytes;
}

/**
 * 비주기 W7 높이 필드의 표준 타일화 — 4-탭 토러스 크로스페이드.
 * t(x,y) = Σ h(x−iS, y−jS)·w — x=0 과 x=S 가 같은 값으로 이어져 반복 경계가 사라진다.
 * 대비가 가장자리로 갈수록 다소 눌리는 것은 크로스페이드의 알려진 비용이며, 이빨 분산은
 * 테스트가 하한을 고정한다(질감 우선 계약).
 */
export function bakeStudioPaperMediaTileBytes(
  presetId: StudioPaperPresetIdV1,
  size: number = STUDIO_BRUSH_BUILTIN_GRAIN_TILE_SIZE,
): Uint8Array {
  const preset = getStudioPaperPresetV1(presetId);
  const seed = tileSeed(`studio-paper-media-r8-v1:${presetId}`);
  const bytes = new Uint8Array(size * size);
  for (let y = 0; y < size; y += 1) {
    const py = y + 0.5;
    const fy = py / size;
    for (let x = 0; x < size; x += 1) {
      const px = x + 0.5;
      const fx = px / size;
      const h00 = samplePaperHeightV1(preset, px, py, seed);
      const h10 = samplePaperHeightV1(preset, px - size, py, seed);
      const h01 = samplePaperHeightV1(preset, px, py - size, seed);
      const h11 = samplePaperHeightV1(preset, px - size, py - size, seed);
      const height =
        h00 * (1 - fx) * (1 - fy)
        + h10 * fx * (1 - fy)
        + h01 * (1 - fx) * fy
        + h11 * fx * fy;
      bytes[y * size + x] = Math.round(clamp01(height) * 255);
    }
  }
  return bytes;
}
