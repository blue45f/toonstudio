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

function wrapFloat(value: number, period: number): number {
  const mod = value % period;
  return mod < 0 ? mod + period : mod;
}

/** 타일 경계에 완전히 이어지는 다방향 곡선 펄프 섬유 가닥(4개 서로소 정수 토러스 각도 + 도메인 워프). */
function sampleCurvedPaperFibre(u: number, v: number, salt: number): number {
  const warpX = (periodicValueNoise(u * 4, v * 4, 4, 4, salt ^ 0x11) - 0.5) * 0.16;
  const warpY = (periodicValueNoise(u * 4 + 1.7, v * 4 + 2.9, 4, 4, salt ^ 0x23) - 0.5) * 0.16;
  const wu = u + warpX;
  const wv = v + warpY;
  // 4개 정수 격자 방향(0°, 26.6°, -33.7°, 63.4°) — u,v가 1 증가하면 정수 배로 감겨 경계가 완벽히 연속.
  const f0 = periodicValueNoise(wu * 3, wv * 28, 3, 28, salt ^ 0x31);
  const f1 = periodicValueNoise((wu * 2 + wv) * 2, (-wu + wv * 2) * 16, 2, 16, salt ^ 0x47);
  const f2 = periodicValueNoise((wu * 3 - wv * 2) * 2, (wu * 2 + wv * 3) * 10, 2, 10, salt ^ 0x5d);
  const f3 = periodicValueNoise((wu + wv * 2) * 2, (-wu * 2 + wv) * 18, 2, 18, salt ^ 0x73);
  const strand = (n: number): number => {
    const ridge = Math.max(0, 1 - Math.abs(n * 2 - 1) * 2.1);
    return ridge * ridge;
  };
  const strands = strand(f0) * 0.34 + strand(f1) * 0.28 + strand(f2) * 0.2 + strand(f3) * 0.18;
  const pulp = periodicFbm(u * 256, v * 256, 256, 12, 4, salt);
  const microPulp = periodicValueNoise(u * 48, v * 48, 48, 48, salt ^ 0x89);
  return clamp01(0.18 + pulp * 0.48 + strands * 0.44 + (microPulp - 0.5) * 0.14);
}

/** 실물 평직(Plain Weave) 씨실·날실 상하 교차 단면 + 실 굵기 미세 편차 + 직조 틈새 깊이. */
function sampleRealisticCanvasWeave(u: number, v: number, size: number, salt: number): number {
  const threads = Math.max(4, Math.round(size / 8) & ~1);
  const gxRaw = u * threads;
  const gyRaw = v * threads;
  const ix0 = wrapIndex(Math.floor(gxRaw), threads);
  const iy0 = wrapIndex(Math.floor(gyRaw), threads);
  // 실 가닥별 미세 흔들림(실 길이를 따라 느리게 변하며 타일 경계 연속).
  const warpSway = (periodicValueNoise(ix0, v * 4, threads, 4, salt ^ 0x19) - 0.5) * 0.12;
  const weftSway = (periodicValueNoise(u * 4, iy0, 4, threads, salt ^ 0x2b) - 0.5) * 0.12;
  const gx = gxRaw + warpSway;
  const gy = gyRaw + weftSway;
  const cx = wrapIndex(Math.floor(gx), threads);
  const cy = wrapIndex(Math.floor(gy), threads);
  const lu = wrapFloat(gx, 1);
  const lv = wrapFloat(gy, 1);
  const warpWidth = 0.78 + 0.18 * texelHash(cx, 0, salt ^ 0x3d);
  const weftWidth = 0.78 + 0.18 * texelHash(0, cy, salt ^ 0x4f);
  const warpOver = ((cx + cy) & 1) === 0;
  const du = Math.abs(lu - 0.5) * 2 / warpWidth;
  const dv = Math.abs(lv - 0.5) * 2 / weftWidth;
  const cyl = (d: number): number => (d >= 1 ? 0 : Math.pow(1 - d * d, 0.65));
  const cWarp = cyl(du);
  const cWeft = cyl(dv);
  const archWarp = warpOver ? 0.56 + 0.44 * Math.sin(Math.PI * lv) : 0.18 + 0.24 * (1 - Math.sin(Math.PI * lv));
  const archWeft = warpOver ? 0.18 + 0.24 * (1 - Math.sin(Math.PI * lu)) : 0.56 + 0.44 * Math.sin(Math.PI * lu);
  const hWarp = cWarp * archWarp;
  const hWeft = cWeft * archWeft;
  const dominant = Math.max(hWarp, hWeft);
  const threadCover = Math.max(cWarp, cWeft);
  // 씨실·날실 사이 핀홀 직조 틈새(crevice)와 꼬인 실(yarn ply) 미세 결.
  const crevice = (1 - threadCover) * 0.26;
  const ply = periodicValueNoise(u * threads * 2, v * threads * 2, threads * 2, threads * 2, salt ^ 0x61);
  return clamp01(0.14 + dominant * 0.78 - crevice + (ply - 0.5) * 0.08 * threadCover);
}

/** 45° 회전 주기 망점 스크린 + 부드러운 도트 게인(dot-gain) 가장자리. */
function sampleRotatedHalftoneDot(x: number, y: number, size: number): number {
  const cycles = Math.max(1, Math.round(size / 16));
  const ru = ((x + y) / size) * cycles - 0.5;
  const rv = ((x - y) / size) * cycles;
  const du = wrapFloat(ru + 0.5, 1) - 0.5;
  const dv = wrapFloat(rv + 0.5, 1) - 0.5;
  const dist = Math.sqrt(du * du + dv * dv);
  // 중심(dist=0)은 0, 바깥(dist>=0.38)은 1, 가장자리에서 부드러운 잉크 번짐(dot-gain) 곡선.
  const t = clamp01((0.32 - dist) / 0.11 + 0.5);
  const dot = smoothStep(t);
  return 1 - dot * (0.85 + 0.15 * dot);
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
    case "paper-fibre":
      return sampleCurvedPaperFibre(wrapFloat(x / size, 1), wrapFloat(y / size, 1), salt);
    case "canvas-weave":
      return sampleRealisticCanvasWeave(wrapFloat(x / size, 1), wrapFloat(y / size, 1), size, salt);
    case "halftone-dots":
      return sampleRotatedHalftoneDot(x, y, size);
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
