/**
 * 라이브·커밋 캔버스 공용 2.5D 실물 질감 물리 셰이딩 런타임.
 *
 * - 유화/아크릴(`impasto-oil`): 알파+붓결 높이장 3×3 소벨 법선과 35° 측면 광원(Raking Light)으로
 *   물감 이랑 하이라이트·자가 그림자·새틴 스펙큘러 입체감을 실시간 합성한다.
 * - 수채화/수묵(`watercolor-granulation`): 알파 경계 기울기 기반 가장자리 안료 응집(Coffee-Ring Backrun)과
 *   종이 골짜기 침착(Valley Granulation)을 합성한다.
 * - 연필/목탄/파스텔(`dry-contact-tooth`): 비주기 이중 회전 종이 높이장 기반 봉우리 접촉(Peak-Catch)
 *   마찰 대비와 흑연 미세 광택을 합성한다.
 * - 붓/캘리그래피(`wet-bristle-ink`): 붓모 결 농담과 젖은 안료 깊이감을 보강한다.
 * - 기존 바이트 동결 단위 테스트를 보호하기 위해 기본값은 `"off"`로 두고, 대화형 `/studio` 셸과
 *   명시적 `mode` 옵션에서만 활성화한다.
 */

import { readStudioPenFeel, writeStudioPenFeel } from "../input-settings/studio-pen-feel-preference";
import { resolveStudioBrushRenderFamily } from "./brush";
import { tryWasmApplyImpastoSobelReliefRgba } from "../wasm64/runtime-bridge/studio-wasm64-drawing-tools-bridge";
import { resolveStudioDocumentPaperSurface } from "./studio-paper-granulation-runtime";
import {
  DEFAULT_REBELLE_LIGHT_AZIMUTH_DEG,
  DEFAULT_REBELLE_LIGHT_ELEVATION_DEG,
  getStudioRebelleEnvironment,
  STUDIO_METALLIC_FOIL_PRESETS,
  type StudioMetallicFoilId,
} from "./studio-rebelle-physics-store";

export type StudioTactileReliefMode = "off" | "sculpted" | "vivid";

export type StudioTactileReliefProfile =
  | "none"
  | "impasto-oil"
  | "watercolor-granulation"
  | "dry-contact-tooth"
  | "wet-bristle-ink";

export interface StudioTactileReliefRgbaOptions {
  readonly width: number;
  readonly height: number;
  readonly profile: StudioTactileReliefProfile;
  readonly mode: Exclude<StudioTactileReliefMode, "off">;
  readonly worldOriginX?: number;
  readonly worldOriginY?: number;
  readonly worldScale?: number;
  readonly paperSeed?: number;
  readonly innerX?: number;
  readonly innerY?: number;
  readonly innerWidth?: number;
  readonly innerHeight?: number;
  readonly lightAzimuthDeg?: number;
  readonly lightElevationDeg?: number;
  readonly metallicPigment?: StudioMetallicFoilId;
}

// 35도 좌상단 측면 광원(Raking Light) 단위 벡터 및 Rust WASM64 Sobel 셰이더 방위/고도각
const LIGHT_X = -0.6;
const LIGHT_Y = -0.56;
const LIGHT_Z = 0.571314274;
const IMPASTO_LIGHT_AZIMUTH_DEG = Math.fround((Math.atan2(LIGHT_Y, LIGHT_X) * 180) / Math.PI);
const IMPASTO_LIGHT_ELEVATION_DEG = Math.fround((Math.asin(LIGHT_Z) * 180) / Math.PI);

// 비주기 이중 회전 종이 격자(contact-tooth-v2와 동일한 황금비·무리 회전각)
const DETILE_RATIO = 0.618033988749895;
const COS_A = Math.cos(0.2617993877991494);
const SIN_A = Math.sin(0.2617993877991494);
const COS_B = Math.cos(0.6457725);
const SIN_B = Math.sin(0.6457725);

let currentTactileReliefMode: StudioTactileReliefMode = "off";
let hydratedInteractiveDefault = false;
const reliefListeners = new Set<(mode: StudioTactileReliefMode) => void>();

let scratchCanvas: HTMLCanvasElement | null = null;
let scratchCtx: CanvasRenderingContext2D | null = null;
const pooledFields: (Float32Array | null)[] = [null, null, null];
let pooledSubRgba: Uint8ClampedArray | null = null;
function acquirePooledFloat32Field(slot: 0 | 1 | 2, total: number): Float32Array {
  if (total > 1_048_576) return new Float32Array(total);
  let buf = pooledFields[slot];
  if (!buf || buf.length < total) pooledFields[slot] = buf = new Float32Array(Math.max(total, 65536));
  return buf.subarray(0, total);
}
function acquirePooledSubRgba(byteLength: number): Uint8ClampedArray {
  if (byteLength > 4_194_304) return new Uint8ClampedArray(byteLength);
  if (!pooledSubRgba || pooledSubRgba.length < byteLength) {
    pooledSubRgba = new Uint8ClampedArray(Math.max(byteLength, 262_144));
  }
  return pooledSubRgba.subarray(0, byteLength);
}

function clamp01(value: number): number {
  return value <= 0 ? 0 : value >= 1 ? 1 : value;
}

function clampByte(value: number): number {
  const rounded = Math.round(value);
  return rounded <= 0 ? 0 : rounded >= 255 ? 255 : rounded;
}

function clampByteRoundHalfUp(value: number): number {
  if (!Number.isFinite(value) || value <= 0) return 0;
  if (value >= 255) return 255;
  return Math.floor(value + 0.5);
}

function resolveImpastoSobelParams5(
  profile: "impasto-oil" | "wet-bristle-ink",
  mode: Exclude<StudioTactileReliefMode, "off">,
  lightAzimuthDeg?: number,
  lightElevationDeg?: number,
): readonly [number, number, number, number, number] {
  const env = getStudioRebelleEnvironment();
  const az = lightAzimuthDeg ?? env.lightAzimuthDeg;
  const el = lightElevationDeg ?? env.lightElevationDeg;
  const useDefaultAzEl =
    az === DEFAULT_REBELLE_LIGHT_AZIMUTH_DEG && el === DEFAULT_REBELLE_LIGHT_ELEVATION_DEG;
  const resolvedAz = useDefaultAzEl ? IMPASTO_LIGHT_AZIMUTH_DEG : Math.fround(az);
  const resolvedEl = useDefaultAzEl ? IMPASTO_LIGHT_ELEVATION_DEG : Math.fround(Math.max(15, Math.min(82, el)));
  if (profile === "impasto-oil") {
    return [
      resolvedAz,
      resolvedEl,
      Math.fround(mode === "vivid" ? 1.35 : 0.95),
      Math.fround(mode === "vivid" ? 0.85 : 0.68),
      Math.fround(mode === "vivid" ? 0.92 : 0.78),
    ];
  }
  return [
    resolvedAz,
    resolvedEl,
    Math.fround(mode === "vivid" ? 0.72 : 0.48),
    Math.fround(mode === "vivid" ? 0.44 : 0.28),
    Math.fround(mode === "vivid" ? 0.62 : 0.48),
  ];
}

function applyMetallicFoilHighlightSlice(
  rgba: Uint8ClampedArray,
  heightField: Float32Array,
  width: number,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  metallicId: StudioMetallicFoilId,
  params5: readonly [number, number, number, number, number],
): void {
  if (metallicId === "none") return;
  const descriptor = STUDIO_METALLIC_FOIL_PRESETS[metallicId];
  const azRad = (params5[0] * Math.PI) / 180;
  const elRad = (Math.max(12, Math.min(82, params5[1])) * Math.PI) / 180;
  const lx = Math.cos(elRad) * Math.cos(azRad);
  const ly = Math.cos(elRad) * Math.sin(azRad);
  const lz = Math.sin(elRad);
  const hLen = Math.hypot(lx, ly, lz + 1);
  const hx = lx / hLen;
  const hy = ly / hLen;
  const hz = (lz + 1) / hLen;
  const lastX = width - 1;
  const lastY = Math.max(0, Math.floor(heightField.length / width) - 1);
  const [br, bg, bb] = descriptor.baseReflectance;
  const [ir, ig, ib] = descriptor.iridescenceTint;
  const glintScale = 92 * descriptor.flakeSparkle;
  for (let y = y0; y < y1; y += 1) {
    const row = y * width;
    const rowM1 = (y > 0 ? y - 1 : 0) * width;
    const rowP1 = (y < lastY ? y + 1 : lastY) * width;
    for (let x = x0; x < x1; x += 1) {
      const idx = row + x;
      const p = idx * 4;
      if (rgba[p + 3]! <= 0) continue;
      const xm1 = x > 0 ? x - 1 : 0;
      const xp1 = x < lastX ? x + 1 : lastX;
      const gx = heightField[row + xp1]! - heightField[row + xm1]!;
      const gy = heightField[rowP1 + x]! - heightField[rowM1 + x]!;
      const gxs = -gx * 3.2;
      const gys = -gy * 3.2;
      const invN = 1 / Math.sqrt(gxs * gxs + gys * gys + 1);
      const ndoth = clamp01((gxs * hx + gys * hy + hz) * invN);
      const n2 = ndoth * ndoth, n4 = n2 * n2, foil = n4 * n4 * n2;
      rgba[p] = clampByteRoundHalfUp(rgba[p]! * (0.72 + 0.38 * br) + foil * glintScale * ir);
      rgba[p + 1] = clampByteRoundHalfUp(rgba[p + 1]! * (0.72 + 0.38 * bg) + foil * glintScale * ig);
      rgba[p + 2] = clampByteRoundHalfUp(rgba[p + 2]! * (0.72 + 0.38 * bb) + foil * glintScale * ib);
    }
  }
}

function applyImpastoSobelFallbackSlice(
  rgba: Uint8ClampedArray,
  heightField: Float32Array,
  width: number,
  height: number,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  params5: readonly [number, number, number, number, number],
): void {
  const azRad = (params5[0] * Math.PI) / 180;
  const elRad = (Math.max(12, Math.min(82, params5[1])) * Math.PI) / 180;
  const reliefDepth = Math.max(0.1, params5[2]);
  const specularStrength = clamp01(params5[3]);
  const shadowStrength = clamp01(params5[4]);

  const lx = Math.cos(elRad) * Math.cos(azRad);
  const ly = Math.cos(elRad) * Math.sin(azRad);
  const lz = Math.sin(elRad);
  const hLen = Math.hypot(lx, ly, lz + 1);
  const hx = lx / hLen;
  const hy = ly / hLen;
  const hz = (lz + 1) / hLen;
  const reliefScale = 2.6 * reliefDepth;
  const lastX = width - 1;
  const lastY = height - 1;

  for (let y = y0; y < y1; y += 1) {
    const ym1 = y > 0 ? y - 1 : 0;
    const yp1 = y < lastY ? y + 1 : lastY;
    const row = y * width;
    const rowM1 = ym1 * width;
    const rowP1 = yp1 * width;

    for (let x = x0; x < x1; x += 1) {
      const idx = row + x;
      const centerH = heightField[idx]!;
      const xm1 = x > 0 ? x - 1 : 0;
      const xp1 = x < lastX ? x + 1 : lastX;
      const tl = heightField[rowM1 + xm1]!, tc = heightField[rowM1 + x]!, tr = heightField[rowM1 + xp1]!;
      const ml = heightField[row + xm1]!, mr = heightField[row + xp1]!;
      const bl = heightField[rowP1 + xm1]!, bc = heightField[rowP1 + x]!, br = heightField[rowP1 + xp1]!;
      const gx = tr + 2 * mr + br - (tl + 2 * ml + bl);
      const gy = bl + 2 * bc + br - (tl + 2 * tc + tr);
      const slopeMag = Math.sqrt(gx * gx + gy * gy);
      if (centerH <= 0.002 && slopeMag <= 0.002) continue;
      const nxRaw = -gx * reliefScale;
      const nyRaw = -gy * reliefScale;
      const invN = 1 / Math.sqrt(nxRaw * nxRaw + nyRaw * nyRaw + 1);
      const nx = nxRaw * invN;
      const ny = nyRaw * invN;
      const diffuseDelta = clamp01(nx * lx + ny * ly + invN * lz) - lz;
      const ndoth = clamp01(nx * hx + ny * hy + invN * hz);
      const n2 = ndoth * ndoth, n4 = n2 * n2, n8 = n4 * n4;
      const spec = n8 * n8 * n4 * n2 * specularStrength * clamp01(slopeMag * 1.45) * clamp01(centerH * 1.35 + 0.15);
      const diffShift = diffuseDelta >= 0 ? diffuseDelta * 68 : diffuseDelta * 82 * shadowStrength;
      const shift = diffShift * reliefDepth + spec * 104;
      const p = idx * 4;
      rgba[p] = clampByteRoundHalfUp(rgba[p]! + shift);
      rgba[p + 1] = clampByteRoundHalfUp(rgba[p + 1]! + shift);
      rgba[p + 2] = clampByteRoundHalfUp(rgba[p + 2]! + shift);
    }
  }
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  if (edge1 <= edge0) return x >= edge1 ? 1 : 0;
  const t = clamp01((x - edge0) / (edge1 - edge0));
  return t * t * (3 - 2 * t);
}

function isValidMode(value: unknown): value is StudioTactileReliefMode {
  return value === "off" || value === "sculpted" || value === "vivid";
}

function emitTactileReliefMode(): void {
  for (const listener of reliefListeners) {
    listener(currentTactileReliefMode);
  }
}

/** 현재 전역 실물 질감 셰이딩 모드를 반환한다. */
export function getStudioTactileReliefMode(): StudioTactileReliefMode {
  return currentTactileReliefMode;
}

/** 전역 실물 질감 셰이딩 모드를 변경한다. */
export function setStudioTactileReliefMode(
  mode: StudioTactileReliefMode,
): StudioTactileReliefMode {
  if (!isValidMode(mode)) return currentTactileReliefMode;
  hydratedInteractiveDefault = true;
  writeStudioPenFeel("tactile", mode);
  if (currentTactileReliefMode !== mode) {
    currentTactileReliefMode = mode;
    emitTactileReliefMode();
  }
  return currentTactileReliefMode;
}

/**
 * 대화형 `/studio` UI가 마운트될 때 1회 호출해, 작가가 고른 모드나 기본 `"sculpted"` 모드를 켠다.
 * 헤드리스/단위 테스트가 별도로 호출하지 않으면 기존 바이트 동결 렌더러 계약이 그대로 유지된다.
 */
export function hydrateInteractiveStudioTactileReliefMode(): StudioTactileReliefMode {
  if (hydratedInteractiveDefault) return currentTactileReliefMode;
  hydratedInteractiveDefault = true;
  const mode = readStudioPenFeel<StudioTactileReliefMode>("tactile", ["off", "sculpted", "vivid"]) ?? "sculpted";
  if (currentTactileReliefMode !== mode) {
    currentTactileReliefMode = mode;
    emitTactileReliefMode();
  }
  return currentTactileReliefMode;
}

/** 실물 질감 모드를 `입체(sculpted) → 강조(vivid) → 끄기(off)` 순으로 순환한다. */
export function cycleStudioTactileReliefMode(): StudioTactileReliefMode {
  const next: StudioTactileReliefMode =
    currentTactileReliefMode === "sculpted"
      ? "vivid"
      : currentTactileReliefMode === "vivid"
        ? "off"
        : "sculpted";
  return setStudioTactileReliefMode(next);
}

export function subscribeStudioTactileReliefMode(
  listener: (mode: StudioTactileReliefMode) => void,
): () => void {
  reliefListeners.add(listener);
  return () => {
    reliefListeners.delete(listener);
  };
}

/** 테스트 격리용 상태 초기화. */
export function resetStudioTactileReliefRuntimeForTests(): void {
  currentTactileReliefMode = "off"; hydratedInteractiveDefault = false;
  pooledFields[0] = pooledFields[1] = pooledFields[2] = null;
  reliefListeners.clear();
}

/** 브러시 ID 또는 렌더 패밀리를 2.5D 실물 질감 프로파일로 매핑한다. */
export function resolveStudioTactileReliefProfileForBrush(
  brushIdOrFamily: unknown,
): StudioTactileReliefProfile {
  if (typeof brushIdOrFamily === "string") {
    const lower = brushIdOrFamily.trim().toLowerCase();
    if (
      lower.includes("watercolor") ||
      lower.includes("ink-wash") ||
      lower.includes("inkwash") ||
      lower.includes("wash")
    ) {
      return "watercolor-granulation";
    }
    if (lower.includes("oil") || lower.includes("acrylic") || lower.includes("impasto") || lower.includes("gouache")) {
      return "impasto-oil";
    }
    if (
      lower.includes("pencil") ||
      lower.includes("charcoal") ||
      lower.includes("pastel") ||
      lower.includes("chalk") ||
      lower.includes("crayon") ||
      lower.includes("dry-media")
    ) {
      return "dry-contact-tooth";
    }
  }
  const family = resolveStudioBrushRenderFamily(brushIdOrFamily);
  if (family === "oil") return "impasto-oil";
  if (family === "watercolor") return "watercolor-granulation";
  if (family === "pencil" || family === "dry-media" || family === "pastel") {
    return "dry-contact-tooth";
  }
  if (family === "brush" || family === "calligraphy") {
    return "wet-bristle-ink";
  }
  return "none";
}

/**
 * 결정론적 2D 가치 노이즈 + 비주기 이중 회전 종이 요철 높이장(`0..1`).
 * 모든 타일과 라이브 오버레이가 동일한 문서 좌표 `(wx, wy)`에서 같은 종이 결을 샘플링한다.
 */
function hashNoise2D(x: number, y: number, seedTerm: number): number {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = x - ix;
  const fy = y - iy;
  const ux = fx * fx * (3 - 2 * fx);
  const uy = fy * fy * (3 - 2 * fy);
  const hx0 = Math.imul(ix, 374761393);
  const hx1 = Math.imul(ix + 1, 374761393);
  const hy0 = Math.imul(iy, 668265263) ^ seedTerm;
  const hy1 = Math.imul(iy + 1, 668265263) ^ seedTerm;
  const ha = Math.imul((hx0 ^ hy0) ^ ((hx0 ^ hy0) >>> 13), 1274126177);
  const hb = Math.imul((hx1 ^ hy0) ^ ((hx1 ^ hy0) >>> 13), 1274126177);
  const hc = Math.imul((hx0 ^ hy1) ^ ((hx0 ^ hy1) >>> 13), 1274126177);
  const hd = Math.imul((hx1 ^ hy1) ^ ((hx1 ^ hy1) >>> 13), 1274126177);
  const a = ((ha ^ (ha >>> 16)) >>> 0) / 4294967295;
  const b = ((hb ^ (hb >>> 16)) >>> 0) / 4294967295;
  const c = ((hc ^ (hc >>> 16)) >>> 0) / 4294967295;
  const d = ((hd ^ (hd >>> 16)) >>> 0) / 4294967295;
  return a + (b - a) * ux + (c - a) * uy + (a - b - c + d) * ux * uy;
}

export function sampleDeterministicPaperToothHeight(
  wx: number,
  wy: number,
  seed: number,
): number {
  const coarse = hashNoise2D((wx * COS_A - wy * SIN_A) * 0.24, (wx * SIN_A + wy * COS_A) * 0.24, Math.imul(seed, 1442695041));
  const fine = hashNoise2D((wx * COS_B - wy * SIN_B) * (0.24 / DETILE_RATIO) + 19.3, (wx * SIN_B + wy * COS_B) * (0.24 / DETILE_RATIO) - 7.1, Math.imul(seed ^ 0x51a7, 1442695041));
  const micro = hashNoise2D(wx * 0.78 - 3.7, wy * 0.78 + 11.2, Math.imul(seed ^ 0x9e37, 1442695041));
  return clamp01(coarse * 0.54 + fine * 0.31 + micro * 0.15);
}

/**
 * RGBA 픽셀 버퍼에 매체별 2.5D 실물 질감(임파스토 측면 광원·수채화 백런/침착·연필 봉우리 접촉)을 적용한다.
 * 인플레이스로 `rgba`를 갱신하며, 유효 픽셀 수를 반환한다.
 */
export function applyStudioTactilePhysicalReliefToRgba(
  rgba: Uint8ClampedArray,
  options: StudioTactileReliefRgbaOptions,
): number {
  const { width, height, profile, mode } = options;
  if (profile === "none" || width < 3 || height < 3 || rgba.length < width * height * 4) {
    return 0;
  }

  const strength = mode === "vivid" ? 1.45 : 1.0;
  const invScale = options.worldScale && options.worldScale > 1e-4 ? 1 / options.worldScale : 1;
  const originX = options.worldOriginX ?? 0;
  const originY = options.worldOriginY ?? 0;
  const seed = options.paperSeed ?? 42;

  const isSobelReliefProfile = profile === "impasto-oil" || profile === "wet-bristle-ink";
  const total = width * height;
  const heightField = isSobelReliefProfile ? acquirePooledFloat32Field(0, total) : null;
  const alphaField = isSobelReliefProfile ? null : acquirePooledFloat32Field(1, total);
  const toothField = isSobelReliefProfile ? null : acquirePooledFloat32Field(2, total);
  const seedCoarse = Math.imul(seed, 1442695041);
  const seedFine = Math.imul(seed ^ 0x51a7, 1442695041);
  const seedMicro = Math.imul(seed ^ 0x9e37, 1442695041);
  const scaleB = 0.24 / DETILE_RATIO;
  let touchedPixels = 0;
  let minX = width;
  let minY = height;
  let maxX = -1;
  let maxY = -1;

  if (isSobelReliefProfile) {
    const hf = heightField!, isImpasto = profile === "impasto-oil";
    const [gxK, gyK, tK] = isImpasto ? [0.92 * 1.45, 0.38 * 1.45, 2.4] : [0.85 * 1.7, -0.52 * 1.7, 1.8];
    const [aW, gW, tW] = isImpasto ? [0.74, 0.16, 0.14] : [0.82, 0.12, 0.06];
    for (let y = 0; y < height; y += 1) {
      const wy = originY + y * invScale, rowOff = y * width;
      const wySinA = wy * SIN_A, wyCosA = wy * COS_A, wySinB = wy * SIN_B, wyCosB = wy * COS_B;
      const wyMicro = wy * 0.78 + 11.2, wyGroove = wy * gyK;
      for (let x = 0, p = rowOff * 4; x < width; x += 1, p += 4) {
        const idx = rowOff + x, a = rgba[p + 3]!;
        if (a === 0) { hf[idx] = 0; continue; }
        touchedPixels += 1;
        if (x < minX) minX = x; if (x > maxX) maxX = x; if (y < minY) minY = y; if (y > maxY) maxY = y;
        const wx = originX + x * invScale, aNorm = a / 255;
        const tooth = clamp01(
          hashNoise2D((wx * COS_A - wySinA) * 0.24, (wx * SIN_A + wyCosA) * 0.24, seedCoarse) * 0.54
          + hashNoise2D((wx * COS_B - wySinB) * scaleB + 19.3, (wx * SIN_B + wyCosB) * scaleB - 7.1, seedFine) * 0.31
          + hashNoise2D(wx * 0.78 - 3.7, wyMicro, seedMicro) * 0.15,
        );
        hf[idx] = aNorm * aW + (0.5 + 0.5 * Math.sin(wx * gxK + wyGroove + tooth * tK)) * aNorm * gW + tooth * aNorm * tW;
      }
    }
  } else {
    const af = alphaField!, tf = toothField!;
    for (let y = 0; y < height; y += 1) {
      const wy = originY + y * invScale, rowOff = y * width;
      const wySinA = wy * SIN_A, wyCosA = wy * COS_A, wySinB = wy * SIN_B, wyCosB = wy * COS_B, wyMicro = wy * 0.78 + 11.2;
      for (let x = 0, p = rowOff * 4; x < width; x += 1, p += 4) {
        const idx = rowOff + x, a = rgba[p + 3]!;
        if (a === 0) { af[idx] = 0; tf[idx] = 0; continue; }
        touchedPixels += 1;
        if (x < minX) minX = x; if (x > maxX) maxX = x; if (y < minY) minY = y; if (y > maxY) maxY = y;
        const wx = originX + x * invScale;
        af[idx] = a / 255;
        tf[idx] = clamp01(
          hashNoise2D((wx * COS_A - wySinA) * 0.24, (wx * SIN_A + wyCosA) * 0.24, seedCoarse) * 0.54
          + hashNoise2D((wx * COS_B - wySinB) * scaleB + 19.3, (wx * SIN_B + wyCosB) * scaleB - 7.1, seedFine) * 0.31
          + hashNoise2D(wx * 0.78 - 3.7, wyMicro, seedMicro) * 0.15,
        );
      }
    }
  }

  if (touchedPixels === 0) return 0;

  const reqX0 = Math.max(0, options.innerX ?? 0);
  const reqY0 = Math.max(0, options.innerY ?? 0);
  const reqX1 = Math.min(width, reqX0 + (options.innerWidth ?? width));
  const reqY1 = Math.min(height, reqY0 + (options.innerHeight ?? height));
  const margin = isSobelReliefProfile ? 1 : 0;
  const x0 = Math.max(reqX0, minX - margin);
  const y0 = Math.max(reqY0, minY - margin);
  const x1 = Math.min(reqX1, maxX + 1 + margin);
  const y1 = Math.min(reqY1, maxY + 1 + margin);
  if (x0 >= x1 || y0 >= y1) return touchedPixels;

  if (profile === "impasto-oil" || profile === "wet-bristle-ink") {
    const metallicId = options.metallicPigment ?? getStudioRebelleEnvironment().metallicPigment;
    const params5 = resolveImpastoSobelParams5(
      profile,
      mode,
      options.lightAzimuthDeg,
      options.lightElevationDeg,
    );
    const fullFrame = x0 === 0 && y0 === 0 && x1 === width && y1 === height;
    let subX0 = Math.max(0, x0 - 1);
    let subY0 = Math.max(0, y0 - 1);
    let subX1 = Math.min(width, x1 + 1);
    let subY1 = Math.min(height, y1 + 1);
    if (subX1 - subX0 < 3) { subX0 = Math.max(0, Math.min(subX0, width - 3)); subX1 = subX0 + 3; }
    if (subY1 - subY0 < 3) { subY0 = Math.max(0, Math.min(subY0, height - 3)); subY1 = subY0 + 3; }
    const subW = subX1 - subX0;
    const subH = subY1 - subY0;
    const useSubRectWasm = subW * subH < total;

    if (useSubRectWasm) {
      const subPx = subW * subH;
      const subRgba = acquirePooledSubRgba(subPx * 4);
      const subHeight = acquirePooledFloat32Field(2, subPx);
      const rowBytes = subW * 4;
      for (let sy = 0; sy < subH; sy += 1) {
        const srcRow = (subY0 + sy) * width + subX0;
        const dstRow = sy * subW;
        subRgba.set(rgba.subarray(srcRow * 4, srcRow * 4 + rowBytes), dstRow * 4);
        subHeight.set(heightField!.subarray(srcRow, srcRow + subW), dstRow);
      }
      const wasmLit = tryWasmApplyImpastoSobelReliefRgba(
        subRgba,
        subHeight,
        subHeight,
        subW,
        subH,
        params5,
        subRgba,
      );
      if (wasmLit) {
        const copyBytes = (x1 - x0) * 4;
        for (let y = y0; y < y1; y += 1) {
          const srcOffset = ((y - subY0) * subW + (x0 - subX0)) * 4;
          const dstOffset = (y * width + x0) * 4;
          rgba.set(wasmLit.rgba.subarray(srcOffset, srcOffset + copyBytes), dstOffset);
        }
        applyMetallicFoilHighlightSlice(rgba, heightField!, width, x0, y0, x1, y1, metallicId, params5);
        return touchedPixels;
      }
    } else {
      const wasmLit = tryWasmApplyImpastoSobelReliefRgba(
        rgba,
        heightField!,
        heightField!,
        width,
        height,
        params5,
        fullFrame ? rgba : undefined,
      );
      if (wasmLit) {
        if (!fullFrame) {
          const rowBytes = (x1 - x0) * 4;
          for (let y = y0; y < y1; y += 1) {
            const offset = (y * width + x0) * 4;
            rgba.set(wasmLit.rgba.subarray(offset, offset + rowBytes), offset);
          }
        }
        applyMetallicFoilHighlightSlice(rgba, heightField!, width, x0, y0, x1, y1, metallicId, params5);
        return touchedPixels;
      }
    }
    applyImpastoSobelFallbackSlice(rgba, heightField!, width, height, x0, y0, x1, y1, params5);
    applyMetallicFoilHighlightSlice(rgba, heightField!, width, x0, y0, x1, y1, metallicId, params5);
    return touchedPixels;
  }

  const lastX = width - 1;
  const lastY = height - 1;
  const af = alphaField!;
  const tf = toothField!;
  if (profile === "watercolor-granulation") {
    const backrunRgb = 0.28 * strength, valleyRgb = 0.15 * strength;
    const backrunA = 0.18 * strength, valleyA = 0.08 * strength;
    for (let y = y0; y < y1; y += 1) {
      const row = y * width, rowM1 = (y > 0 ? y - 1 : 0) * width, rowP1 = (y < lastY ? y + 1 : lastY) * width;
      for (let x = x0; x < x1; x += 1) {
        const idx = row + x, aNorm = af[idx]!;
        if (aNorm <= 0.015) continue;
        const daX = af[row + (x < lastX ? x + 1 : lastX)]! - af[row + (x > 0 ? x - 1 : 0)]!;
        const daY = af[rowP1 + x]! - af[rowM1 + x]!;
        const backrunEdge = clamp01(Math.sqrt(daX * daX + daY * daY) * 2.1) * smoothstep(0.06, 0.72, aNorm);
        const valleyBias = (0.5 - tf[idx]!) * 2;
        const pigmentMul = 1 - backrunEdge * backrunRgb - valleyBias * valleyRgb;
        const p = idx * 4;
        rgba[p] = clampByte(rgba[p]! * pigmentMul);
        rgba[p + 1] = clampByte(rgba[p + 1]! * pigmentMul);
        rgba[p + 2] = clampByte(rgba[p + 2]! * pigmentMul);
        rgba[p + 3] = clampByte(rgba[p + 3]! * (1 + backrunEdge * backrunA + valleyBias * valleyA));
      }
    }
  } else if (profile === "dry-contact-tooth") {
    const sheenScale = 22 * strength, valleyScale = 0.36 * strength, liftScale = 0.22 * strength;
    for (let y = y0; y < y1; y += 1) {
      const row = y * width, rowM1 = (y > 0 ? y - 1 : 0) * width, rowP1 = (y < lastY ? y + 1 : lastY) * width;
      for (let x = x0; x < x1; x += 1) {
        const idx = row + x, aNorm = af[idx]!;
        if (aNorm <= 0.015) continue;
        const tooth = tf[idx]!;
        const toothSlope = tf[row + (x < lastX ? x + 1 : lastX)]! - tf[row + (x > 0 ? x - 1 : 0)]!
          + (tf[rowP1 + x]! - tf[rowM1 + x]!);
        const sheen = clamp01(-toothSlope * 1.4) * sheenScale * smoothstep(0.12, 0.75, aNorm);
        const peakMul = 1 + (tooth - 0.5) * liftScale;
        const valleyCut = (1 - aNorm * 0.72) * (1 - tooth) * valleyScale;
        const p = idx * 4;
        rgba[p] = clampByte(rgba[p]! * peakMul + sheen);
        rgba[p + 1] = clampByte(rgba[p + 1]! * peakMul + sheen);
        rgba[p + 2] = clampByte(rgba[p + 2]! * peakMul + sheen);
        rgba[p + 3] = clampByte(rgba[p + 3]! * clamp01(1 - valleyCut));
      }
    }
  }

  return touchedPixels;
}

interface ImageDataReadableContext {
  getImageData?: (sx: number, sy: number, sw: number, sh: number) => ImageData;
  putImageData?: (imageData: ImageData, dx: number, dy: number) => void;
  setTransform?: (a: number, b: number, c: number, d: number, e: number, f: number) => void;
}

/** 오프스크린 타일 `ImageData`(bleed 포함)에 인플레이스로 2.5D 실물 질감 셰이딩을 적용한다. */
export function applyStudioTactileReliefToImageData(
  imageData: Pick<ImageData, "data" | "width" | "height">,
  params: {
    readonly width?: number; readonly height?: number; readonly brushIdOrFamily: unknown;
    readonly worldOriginX: number; readonly worldOriginY: number; readonly worldScale: number;
    readonly modeOverride?: StudioTactileReliefMode; readonly paperSeed?: number;
  },
): boolean {
  const mode = params.modeOverride ?? currentTactileReliefMode;
  if (mode === "off") return false;
  const profile = resolveStudioTactileReliefProfileForBrush(params.brushIdOrFamily);
  if (profile === "none") return false;
  const width = params.width ?? imageData.width;
  const height = params.height ?? imageData.height;
  if (width < 3 || height < 3) return false;
  const seed = params.paperSeed ?? resolveStudioDocumentPaperSurface().seed;
  return applyStudioTactilePhysicalReliefToRgba(imageData.data, {
    width, height, profile, mode,
    worldOriginX: params.worldOriginX, worldOriginY: params.worldOriginY,
    worldScale: params.worldScale, paperSeed: seed,
  }) > 0;
}

/**
 * 오프스크린 타일 캔버스(이미 bleed 여백 포함)에 인플레이스로 2.5D 실물 질감 셰이딩을 적용한다.
 * 테스트용 스텁 컨텍스트처럼 `getImageData`가 없으면 조용히 false를 반환하고 원본을 보존한다.
 */
export function applyStudioTactileReliefToTileContext(
  context: unknown,
  params: {
    readonly width: number; readonly height: number; readonly brushIdOrFamily: unknown;
    readonly worldOriginX: number; readonly worldOriginY: number; readonly worldScale: number;
    readonly modeOverride?: StudioTactileReliefMode; readonly paperSeed?: number;
  },
): boolean {
  const mode = params.modeOverride ?? currentTactileReliefMode;
  if (mode === "off" || resolveStudioTactileReliefProfileForBrush(params.brushIdOrFamily) === "none") return false;
  const ctx = context as ImageDataReadableContext | null | undefined;
  if (!ctx || typeof ctx.getImageData !== "function" || typeof ctx.putImageData !== "function") return false;
  if (params.width < 3 || params.height < 3) return false;
  try {
    const img = ctx.getImageData(0, 0, params.width, params.height);
    if (applyStudioTactileReliefToImageData(img, params)) {
      ctx.putImageData(img, 0, 0);
      return true;
    }
  } catch {
    // 보안 오염/스텁 캔버스 환경에서는 원본 스트로크를 안전하게 유지한다.
  }
  return false;
}

function acquireScratchContext(width: number, height: number): {
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
} | null {
  if (typeof document === "undefined") return null;
  if (!scratchCanvas) {
    scratchCanvas = document.createElement("canvas");
    scratchCtx = scratchCanvas.getContext("2d", { alpha: true, willReadFrequently: true });
  }
  if (!scratchCanvas || !scratchCtx) return null;
  if (scratchCanvas.width < width) scratchCanvas.width = Math.max(width, 256);
  if (scratchCanvas.height < height) scratchCanvas.height = Math.max(height, 256);
  return { canvas: scratchCanvas, ctx: scratchCtx };
}

/**
 * 라이브 오버레이(`activeCanvas`)를 오염시키지 않으면서 지정 더티 사각형에 2px 헤일로 기반
 * 실물 질감 셰이딩을 적용해 `destinationContext`에 출력한다.
 * 비활성·미지원 환경에서는 `false`를 반환해 호출부가 기존 고속 `drawImage` 경로를 그대로 타도록 한다.
 */
export function drawCanvasRectWithStudioTactileRelief(
  destinationContext: CanvasRenderingContext2D,
  sourceCanvas: HTMLCanvasElement,
  rect: { readonly x: number; readonly y: number; readonly width: number; readonly height: number },
  params: {
    readonly brushIdOrFamily: unknown;
    readonly opacity: number;
    readonly worldOriginX: number;
    readonly worldOriginY: number;
    readonly worldScale: number;
    readonly clearDestinationRect?: boolean;
    readonly modeOverride?: StudioTactileReliefMode;
    readonly paperSeed?: number;
  },
): boolean {
  const mode = params.modeOverride ?? currentTactileReliefMode;
  if (mode === "off") return false;
  const profile = resolveStudioTactileReliefProfileForBrush(params.brushIdOrFamily);
  if (profile === "none") return false;
  if (rect.width < 1 || rect.height < 1) return false;

  const pad = 2;
  const padX = Math.max(0, rect.x - pad);
  const padY = Math.max(0, rect.y - pad);
  const padRight = Math.min(sourceCanvas.width, rect.x + rect.width + pad);
  const padBottom = Math.min(sourceCanvas.height, rect.y + rect.height + pad);
  const padW = padRight - padX;
  const padH = padBottom - padY;
  if (padW < 3 || padH < 3) return false;

  const scratch = acquireScratchContext(padW, padH);
  if (!scratch) return false;
  try {
    const { canvas: sCanvas, ctx: sCtx } = scratch;
    sCtx.setTransform(1, 0, 0, 1, 0, 0);
    sCtx.clearRect(0, 0, padW, padH);
    sCtx.globalCompositeOperation = "source-over";
    sCtx.globalAlpha = 1;
    sCtx.drawImage(sourceCanvas, padX, padY, padW, padH, 0, 0, padW, padH);
    const img = sCtx.getImageData(0, 0, padW, padH);
    const innerX = rect.x - padX;
    const innerY = rect.y - padY;
    const invScale = params.worldScale > 1e-4 ? 1 / params.worldScale : 1;
    const seed = params.paperSeed ?? resolveStudioDocumentPaperSurface().seed;
    const touched = applyStudioTactilePhysicalReliefToRgba(img.data, {
      width: padW, height: padH, profile, mode,
      worldOriginX: params.worldOriginX + padX * invScale,
      worldOriginY: params.worldOriginY + padY * invScale,
      worldScale: params.worldScale, paperSeed: seed,
      innerX, innerY, innerWidth: rect.width, innerHeight: rect.height,
    });
    if (touched === 0) {
      if (params.clearDestinationRect) {
        destinationContext.save();
        destinationContext.setTransform(1, 0, 0, 1, 0, 0);
        destinationContext.clearRect(rect.x, rect.y, rect.width, rect.height);
        destinationContext.restore();
      }
      return true;
    }
    sCtx.putImageData(img, 0, 0);

    destinationContext.save();
    destinationContext.setTransform(1, 0, 0, 1, 0, 0);
    if (params.clearDestinationRect) {
      destinationContext.clearRect(rect.x, rect.y, rect.width, rect.height);
    }
    destinationContext.globalCompositeOperation = "source-over";
    destinationContext.globalAlpha = clamp01(params.opacity);
    destinationContext.drawImage(
      sCanvas,
      innerX,
      innerY,
      rect.width,
      rect.height,
      rect.x,
      rect.y,
      rect.width,
      rect.height,
    );
    destinationContext.restore();
    return true;
  } catch {
    return false;
  }
}
