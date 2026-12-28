/**
 * 고해상도 128×128 실물 매체 브러시 팁 아틀라스 및 Kubelka-Munk 분광 광학 혼색 엔진.
 * 실제 화구 8종의 물리 단면을 128×128 Float32Array + 밉맵(128/64/32/16)으로 사전 생성·
 * LRU 캐싱하고, 16파장(400~700nm) 5안료 Kubelka-Munk 광학 혼색을 제공한다.
 */

import {
  isWasmHotpathAcceleratorReady,
  tryWasmKm16PigmentMixBatch,
} from "../../wasm64/runtime-bridge/studio-wasm64-drawing-hotpath-accelerators";

export const TIP_ATLAS_BASE_SIZE = 128 as const;
export const TIP_ATLAS_MIP_SIZES = [128, 64, 32, 16] as const;
export type TipMipSize = (typeof TIP_ATLAS_MIP_SIZES)[number];
export const HOG_BRISTLE_HAIR_COUNT = 48 as const;

export const REAL_MEDIA_TIP_IDS = [
  "graphite-pencil-6b", "wax-crayon-block", "square-charcoal", "soft-pastel-chalk",
  "sable-watercolor", "hog-bristle-oil", "gpen-nib-elastic", "marker-chisel-felt",
] as const;
export type RealMediaTipId = (typeof REAL_MEDIA_TIP_IDS)[number];

export interface RgbColor { readonly r: number; readonly g: number; readonly b: number; }
export interface RealMediaTipOptions { readonly pressure?: number; readonly seed?: number; }

export interface TipMipSupportBounds { readonly uMin: number; readonly uMax: number; readonly vMin: number; readonly vMax: number; }
export interface TipMipLevelEntry { readonly size: TipMipSize; readonly data: Float32Array; readonly bounds: TipMipSupportBounds; }
export interface TipMipmapPyramid {
  readonly level128: Float32Array; readonly level64: Float32Array; readonly level32: Float32Array; readonly level16: Float32Array;
  readonly mip128: TipMipLevelEntry; readonly mip64: TipMipLevelEntry; readonly mip32: TipMipLevelEntry; readonly mip16: TipMipLevelEntry;
  readonly byteLength: number;
}

export interface TipMaskStats {
  readonly coverage: number;
  readonly mean: number;
  readonly variance: number;
  readonly centroidX: number;
  readonly centroidY: number;
  readonly asymmetryScore: number;
  readonly edgeSharpness: number;
  readonly furrowVariance: number;
  readonly bristleCount: number;
}

export interface RealMediaTipMask {
  readonly tipId: RealMediaTipId;
  readonly size: typeof TIP_ATLAS_BASE_SIZE;
  readonly pressure: number;
  readonly seed: number;
  readonly data: Float32Array;
  readonly mipmaps: TipMipmapPyramid;
  readonly stats: TipMaskStats;
  readonly byteLength: number;
}

export interface KubelkaMunkMixResult {
  readonly color: RgbColor;
  readonly srgbLerp: RgbColor;
  readonly kmGreenDominance: number;
  readonly lerpGreenDominance: number;
  readonly kmSaturation: number;
  readonly lerpSaturation: number;
}

export interface TipAtlasCacheStats {
  readonly entries: number;
  readonly maxEntries: number;
  readonly bytes: number;
  readonly maxBytes: number;
  readonly hits: number;
  readonly misses: number;
  readonly evictions: number;
}

function clamp01(v: number): number { return v <= 0 ? 0 : v >= 1 ? 1 : v; }
function clampByte(v: number): number { return v <= 0 ? 0 : v >= 255 ? 255 : Math.round(v); }
function smoothstep(e0: number, e1: number, x: number): number {
  if (e0 === e1) return x < e0 ? 0 : 1;
  const t = clamp01((x - e0) / (e1 - e0));
  return t * t * (3 - 2 * t);
}

function hash2d(ix: number, iy: number, seed: number): number {
  let h = (Math.imul(ix, 374761393) + Math.imul(iy, 668265263) + Math.imul(seed, 1442695041)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

function valueNoise2d(x: number, y: number, seed: number): number {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = x - ix;
  const fy = y - iy;
  const ux = fx * fx * (3 - 2 * fx);
  const uy = fy * fy * (3 - 2 * fy);
  const a = hash2d(ix, iy, seed);
  const b = hash2d(ix + 1, iy, seed);
  const c = hash2d(ix, iy + 1, seed);
  const d = hash2d(ix + 1, iy + 1, seed);
  return (a + (b - a) * ux) * (1 - uy) + (c + (d - c) * ux) * uy;
}

function fbm2d(x: number, y: number, seed: number, octaves: number): number {
  let sum = 0; let amp = 0.5; let freq = 1; let norm = 0;
  for (let o = 0; o < octaves; o += 1) {
    sum += valueNoise2d(x * freq, y * freq, seed + o * 97) * amp;
    norm += amp; freq *= 2.03; amp *= 0.5;
  }
  return norm > 0 ? sum / norm : 0;
}

function cellularEdge2d(x: number, y: number, seed: number): { f1: number; f2: number } {
  const ix = Math.floor(x), iy = Math.floor(y);
  let f1Sq = 9801, f2Sq = 9801;
  for (let dy = -1; dy <= 1; dy += 1) {
    for (let dx = -1; dx <= 1; dx += 1) {
      const cx = ix + dx + 0.12 + 0.76 * hash2d(ix + dx, iy + dy, seed) - x;
      const cy = iy + dy + 0.12 + 0.76 * hash2d(ix + dx, iy + dy, seed + 521) - y;
      const dSq = cx * cx + cy * cy;
      if (dSq < f1Sq) { f2Sq = f1Sq; f1Sq = dSq; } else if (dSq < f2Sq) { f2Sq = dSq; }
    }
  }
  return { f1: Math.sqrt(f1Sq), f2: Math.sqrt(f2Sq) };
}

function sdRoundedBox(px: number, py: number, hx: number, hy: number, r: number): number {
  const qx = Math.abs(px) - hx + r, qy = Math.abs(py) - hy + r;
  const ax = qx > 0 ? qx : 0, ay = qy > 0 ? qy : 0;
  return Math.sqrt(ax * ax + ay * ay) + Math.min(Math.max(qx, qy), 0) - r;
}

const GRAPHITE_COS = Math.cos((28 * Math.PI) / 180), GRAPHITE_SIN = Math.sin((28 * Math.PI) / 180);
const CHARCOAL_COS = Math.cos((6 * Math.PI) / 180), CHARCOAL_SIN = Math.sin((6 * Math.PI) / 180);
const MARKER_COS = Math.cos((34 * Math.PI) / 180), MARKER_SIN = Math.sin((34 * Math.PI) / 180);
interface HogBristleHair { readonly cx: number; readonly cy: number; readonly radius: number; readonly load: number; }
interface CrayonLobe { readonly cx: number; readonly cy: number; readonly rx: number; readonly ry: number; }
interface CrayonCrumb { readonly cx: number; readonly cy: number; readonly r: number; readonly strength: number; }

const WAX_CRAYON_LOBES: readonly CrayonLobe[] = [
  { cx: -0.22, cy: -0.14, rx: 0.46, ry: 0.4 }, { cx: 0.26, cy: -0.1, rx: 0.42, ry: 0.36 },
  { cx: -0.1, cy: 0.24, rx: 0.48, ry: 0.38 }, { cx: 0.22, cy: 0.22, rx: 0.38, ry: 0.34 },
  { cx: -0.38, cy: 0.14, rx: 0.3, ry: 0.28 }, { cx: 0.04, cy: -0.34, rx: 0.34, ry: 0.26 },
];

function buildHogBristleBundle(seed: number): readonly HogBristleHair[] {
  const hairs: HogBristleHair[] = [];
  const goldenAngle = 2.399963229728653;
  // 48개 개별 돈모를 6개 붓모 다발 클러스터로 배치해 끌 때 실제 붓자국 고랑을 생성한다.
  for (let i = 0; i < HOG_BRISTLE_HAIR_COUNT; i += 1) {
    const tuftIdx = i % 6;
    const tuftCenterX = -0.66 + tuftIdx * 0.264;
    const localIdx = Math.floor(i / 6);
    const localR = Math.sqrt((localIdx + 0.5) / 8);
    const angle = localIdx * goldenAngle + tuftIdx * 1.13 + hash2d(i, 3, seed) * 0.45;
    hairs.push({
      cx: tuftCenterX + Math.cos(angle) * localR * 0.105 + (hash2d(i, 7, seed) - 0.5) * 0.045,
      cy: Math.sin(angle) * localR * 0.44 * (1 - 0.28 * tuftCenterX * tuftCenterX) + (hash2d(i, 11, seed) - 0.5) * 0.06,
      radius: 0.046 + hash2d(i, 17, seed) * 0.032,
      load: 0.72 + hash2d(i, 23, seed) * 0.28,
    });
  }
  return hairs;
}

function buildWaxCrayonCrumbs(seed: number): readonly CrayonCrumb[] {
  const crumbs: CrayonCrumb[] = [];
  for (let i = 0; i < 20; i += 1) {
    const angle = (i / 20) * Math.PI * 2 + hash2d(i, 1, seed) * 0.28;
    const dist = 0.72 + hash2d(i, 2, seed) * 0.21;
    crumbs.push({
      cx: Math.cos(angle) * dist,
      cy: Math.sin(angle) * dist,
      r: 0.028 + hash2d(i, 3, seed) * 0.044,
      strength: 0.42 + hash2d(i, 4, seed) * 0.48,
    });
  }
  return crumbs;
}

function evalGraphitePencil6b(nx: number, ny: number, seed: number): number {
  // 28° 비대칭 연필심 마모면(선단 첨예, 후단 완만 테이퍼) + 파쇄된 흑연 결정 립
  const bx = nx * GRAPHITE_COS + ny * GRAPHITE_SIN, by = -nx * GRAPHITE_SIN + ny * GRAPHITE_COS, sx = bx - 0.16, sy = by + 0.05;
  const taper = sx > 0 ? Math.max(0.32, 1 - 0.62 * sx) : 1 + 0.18 * Math.abs(sx), rx = sx / (sx > 0 ? 0.66 : 0.88), ry = sy / (0.46 * taper);
  const radial = Math.sqrt(rx * rx + ry * ry);
  const silhouette = 1 - smoothstep(0.84, 1.04, radial + (fbm2d(bx * 6.5 + 3.1, by * 7.2 - 1.4, seed, 3) - 0.5) * 0.18);
  if (silhouette <= 0.001) return 0;
  const bevelPressure = smoothstep(-0.85, 0.55, sx) * 0.52 + 0.48;
  const ridgeA = 1 - Math.abs(2 * fbm2d(bx * 10.5, by * 23, seed + 19, 3) - 1);
  const ridgeB = 1 - Math.abs(2 * fbm2d(bx * 19 - by * 9, by * 15, seed + 41, 2) - 1);
  const flake = 0.45 + 0.55 * hash2d(Math.floor((nx + 1) * 64), Math.floor((ny + 1) * 64), seed + 73);
  return clamp01(silhouette * bevelPressure * (0.24 + 0.52 * Math.pow(ridgeA, 1.35) + 0.24 * ridgeB * flake) * 1.12);
}

function evalWaxCrayonBlock(nx: number, ny: number, seed: number, crumbs: readonly CrayonCrumb[]): number {
  let minFieldSq = 9801;
  for (let i = 0; i < WAX_CRAYON_LOBES.length; i += 1) {
    const lobe = WAX_CRAYON_LOBES[i];
    if (!lobe) continue;
    const lx = (nx - lobe.cx) / lobe.rx, ly = (ny - lobe.cy) / lobe.ry, dSq = lx * lx + ly * ly;
    if (dSq < minFieldSq) minFieldSq = dSq;
  }
  const theta = Math.atan2(ny, nx);
  const jagged = 0.07 * Math.cos(3 * theta + 0.4) + 0.05 * Math.sin(5 * theta - 0.8);
  const blockMask = 1 - smoothstep(0.86, 1.03, Math.sqrt(minFieldSq) + jagged + (fbm2d(nx * 5.2 + 7, ny * 5.2 - 2, seed, 3) - 0.5) * 0.28);
  let waxValue = 0;
  if (blockMask > 0.001) {
    const clump = fbm2d(nx * 8.5 - 3, ny * 8.5 + 4, seed + 31, 3);
    const fineCavity = cellularEdge2d(nx * 6.5, ny * 6.5, seed + 67).f1;
    waxValue = blockMask * (0.32 + 0.68 * smoothstep(0.24, 0.58, clump) * (0.45 + 0.55 * smoothstep(0.18, 0.52, fineCavity)));
  }
  let crumbVal = 0;
  for (let i = 0; i < crumbs.length; i += 1) {
    const crumb = crumbs[i];
    if (!crumb) continue;
    const dx = nx - crumb.cx, dy = ny - crumb.cy, limit = crumb.r * 1.35, dSq = dx * dx + dy * dy;
    if (dSq < limit * limit) {
      crumbVal = Math.max(crumbVal, (1 - smoothstep(crumb.r * 0.45, crumb.r * 1.15, Math.sqrt(dSq))) * crumb.strength);
    }
  }
  return clamp01(Math.max(waxValue, crumbVal));
}

function evalSquareCharcoal(nx: number, ny: number, seed: number): number {
  const rx = nx * CHARCOAL_COS + ny * CHARCOAL_SIN; const ry = -nx * CHARCOAL_SIN + ny * CHARCOAL_COS;
  const chipNoise = (fbm2d(rx * 11, ry * 11, seed + 13, 3) - 0.5) * 0.1;
  const sd = Math.max(
    sdRoundedBox(rx, ry, 0.74, 0.64, 0.05),
    rx + ry - 1.1 + chipNoise,
    -rx - ry - 1.14 + chipNoise,
    -rx + ry - 1.22 + chipNoise * 0.7,
  );
  const boxMask = 1 - smoothstep(-0.02, 0.055, sd + (fbm2d(rx * 14 + 2, ry * 14 - 5, seed + 29, 3) - 0.5) * 0.065);
  if (boxMask <= 0.001) return 0;
  const strata = 0.58 + 0.42 * fbm2d(rx * 4.5, ry * 21, seed + 53, 3);
  const crack = 1 - 0.45 * smoothstep(0.68, 0.88, 1 - Math.abs(2 * fbm2d(rx * 9, ry * 9, seed + 89, 2) - 1));
  return clamp01(boxMask * strata * crack * (0.55 + 0.45 * valueNoise2d(rx * 32, ry * 32, seed + 107)) * 1.15);
}

function evalSoftPastelChalk(nx: number, ny: number, seed: number): number {
  const ex = nx / 0.84, ey = ny / 0.76;
  const outerHalo = 1 - smoothstep(0.58, 1.04, Math.sqrt(ex * ex + ey * ey) + (fbm2d(nx * 4.5, ny * 4.5, seed, 2) - 0.5) * 0.18);
  if (outerHalo <= 0.001) return 0;
  // 다공성 분필 입자 클러스터: 중첩 미세 분필 알갱이 군집 + 다공성 공기 기공(크랙 선 방지)
  const clusterField = fbm2d(nx * 6.8 + 2.3, ny * 6.8 - 1.9, seed + 17, 3);
  const fineGranule = 1 - smoothstep(0.14, 0.58, cellularEdge2d(nx * 14.5 - 1.7, ny * 14.5 + 3.2, seed + 43).f1);
  const microPores = smoothstep(0.24, 0.62, valueNoise2d(nx * 26 + 5.1, ny * 26 - 3.4, seed + 71));
  const chalkDust = valueNoise2d(nx * 48, ny * 48, seed + 97);
  const body = (0.2 + 0.55 * smoothstep(0.26, 0.72, clusterField) + 0.4 * fineGranule) * (0.35 + 0.65 * microPores) * (0.65 + 0.35 * chalkDust);
  return clamp01(outerHalo * body * 1.32);
}

function evalSableWatercolor(nx: number, ny: number, seed: number): number {
  const yNorm = clamp01((ny + 0.86) / 1.66);
  const bellyWidth = 0.12 + 0.66 * Math.sin(Math.pow(yNorm, 0.72) * Math.PI);
  const sx = (Math.abs(nx) / Math.max(0.06, bellyWidth)) * 0.88, sy = Math.max(0, Math.abs(ny - 0.03) / 0.84 - 0.12) * 1.08;
  const r = Math.sqrt(sx * sx + sy * sy) + (fbm2d(nx * 5.5 + 1.2, ny * 5.5 - 2.7, seed, 3) - 0.5) * 0.11;
  const waterHalo = 1 - smoothstep(0.66, 1.08, r);
  if (waterHalo <= 0.001) return 0;
  // 외곽 미세 모세관 경계(커피링) + 중앙 세이블 붓모 갈라짐
  const capT = (r - 0.79) / 0.085, capillaryBand = Math.exp(-(capT * capT));
  const innerWash = 0.56 + 0.16 * (1 - smoothstep(0, 0.75, r));
  const hairRibbons = 0.5 + 0.5 * Math.cos(nx * 34 + fbm2d(nx * 6, ny * 8, seed + 61, 2) * 2.4);
  const splitT = nx / 0.11, centerSplit = Math.exp(-(splitT * splitT)) * smoothstep(0.55, -0.55, ny);
  const splitCut = 1 - 0.42 * centerSplit * (1 - hairRibbons) - 0.14 * (1 - hairRibbons) * smoothstep(0.3, -0.7, ny);
  return clamp01(waterHalo * (innerWash + 0.34 * capillaryBand) * splitCut);
}

function evalHogBristleOil(nx: number, ny: number, hairs: readonly HogBristleHair[]): number {
  let maxBristle = 0; let bridgeSum = 0;
  for (let i = 0; i < hairs.length; i += 1) {
    const h = hairs[i];
    if (!h) continue;
    const dx = nx - h.cx, dy = ny - h.cy, limit = h.radius * 1.45, dSq = dx * dx + dy * dy;
    if (dSq < limit * limit) {
      const d = Math.sqrt(dSq);
      maxBristle = Math.max(maxBristle, (1 - smoothstep(h.radius * 0.55, h.radius * 1.02, d)) * h.load);
      bridgeSum += Math.max(0, 1 - d / limit) * 0.05;
    }
  }
  return clamp01(Math.max(maxBristle, Math.min(0.1, bridgeSum)));
}

function evalGpenNibElastic(nx: number, ny: number, pressure: number): number {
  const p = clamp01(pressure);
  const widthScale = 0.16 + 0.84 * Math.pow(p, 0.85);
  const tipY = -0.86; const tailY = 0.68;
  if (ny < tipY - 0.04 || ny > tailY + 0.04) return 0;
  const t = clamp01((ny - tipY) / (tailY - tipY));
  const halfWidth = widthScale * (t < 0.62 ? 0.025 + 0.62 * Math.pow(t / 0.62, 1.25) : 0.645 * (1 - 0.58 * Math.pow((t - 0.62) / 0.38, 1.4)));
  let ink = (1 - smoothstep(-0.014, 0.016, Math.abs(nx) - halfWidth)) * smoothstep(tipY - 0.018, tipY + 0.018, ny) * (1 - smoothstep(tailY - 0.03, tailY + 0.02, ny));
  if (ink <= 0.001) return 0;
  const slitStart = tipY + 0.16 * (1 - 0.4 * p);
  if (ny > slitStart && ny < 0.28) {
    const slitHalf = (0.01 + 0.036 * p) * (0.35 + 0.65 * ((ny - slitStart) / (0.28 - slitStart)));
    ink *= 0.18 + 0.82 * smoothstep(slitHalf * 0.55, slitHalf * 1.25, Math.abs(nx));
  }
  const holeDy = ny - 0.29, holeR = Math.sqrt(nx * nx + holeDy * holeDy);
  return clamp01(ink * (0.22 + 0.78 * smoothstep(0.055 * widthScale, 0.095 * widthScale, holeR)));
}

function evalMarkerChiselFelt(nx: number, ny: number, seed: number): number {
  const u = nx * MARKER_COS + ny * MARKER_SIN; const v = -nx * MARKER_SIN + ny * MARKER_COS;
  const skewedU = u + v * 0.22;
  const fiberTip = (Math.sin(v * 72 + seed) * 0.5 + 0.5) * 0.038;
  const fiberSide = (valueNoise2d(u * 38, v * 8, seed + 19) - 0.5) * 0.022;
  const body = 1 - smoothstep(-0.018, 0.024, sdRoundedBox(skewedU, v, 0.82 - fiberTip, 0.27 - fiberSide, 0.045));
  if (body <= 0.001) return 0;
  const striation = 0.9 + 0.1 * Math.cos(v * 68 + valueNoise2d(u * 12, v * 28, seed + 53) * 1.8);
  const endFray = Math.abs(skewedU) > 0.68 ? 0.84 + 0.16 * valueNoise2d(u * 48, v * 48, seed + 83) : 1;
  return clamp01(body * striation * endFray);
}

function downsampleBox2x(src: Float32Array, srcSize: number): Float32Array {
  const dstSize = srcSize >> 1;
  const dst = new Float32Array(dstSize * dstSize);
  for (let y = 0; y < dstSize; y += 1) {
    const r0 = (y << 1) * srcSize; const r1 = r0 + srcSize; const dr = y * dstSize;
    for (let x = 0; x < dstSize; x += 1) {
      const sx = x << 1;
      dst[dr + x] = ((src[r0 + sx] ?? 0) + (src[r0 + sx + 1] ?? 0) + (src[r1 + sx] ?? 0) + (src[r1 + sx + 1] ?? 0)) * 0.25;
    }
  }
  return dst;
}

function computeMipSupportBounds(data: Float32Array, size: TipMipSize): TipMipSupportBounds {
  let ixMin: number = size, ixMax = -1, iyMin: number = size, iyMax = -1;
  for (let y = 0; y < size; y += 1) {
    const row = y * size;
    for (let x = 0; x < size; x += 1) {
      if (data[row + x]! > 0.004) {
        if (x < ixMin) ixMin = x; if (x > ixMax) ixMax = x;
        if (y < iyMin) iyMin = y; if (y > iyMax) iyMax = y;
      }
    }
  }
  if (ixMax < ixMin) return { uMin: 1, uMax: 0, vMin: 1, vMax: 0 };
  const invMax = 1 / (size - 1);
  return { uMin: Math.max(0, (ixMin - 1) * invMax), uMax: Math.min(1, (ixMax + 1) * invMax), vMin: Math.max(0, (iyMin - 1) * invMax), vMax: Math.min(1, (iyMax + 1) * invMax) };
}

export function buildTipMipmapPyramid(baseMask: Float32Array, baseSize: number = TIP_ATLAS_BASE_SIZE): TipMipmapPyramid {
  if (baseSize !== TIP_ATLAS_BASE_SIZE || baseMask.length !== TIP_ATLAS_BASE_SIZE * TIP_ATLAS_BASE_SIZE) {
    throw new Error(`Expected ${TIP_ATLAS_BASE_SIZE}x${TIP_ATLAS_BASE_SIZE} Float32Array tip mask.`);
  }
  const level64 = downsampleBox2x(baseMask, 128), level32 = downsampleBox2x(level64, 64), level16 = downsampleBox2x(level32, 32);
  return {
    level128: baseMask, level64, level32, level16,
    mip128: { size: 128, data: baseMask, bounds: computeMipSupportBounds(baseMask, 128) },
    mip64: { size: 64, data: level64, bounds: computeMipSupportBounds(level64, 64) },
    mip32: { size: 32, data: level32, bounds: computeMipSupportBounds(level32, 32) },
    mip16: { size: 16, data: level16, bounds: computeMipSupportBounds(level16, 16) },
    byteLength: baseMask.byteLength + level64.byteLength + level32.byteLength + level16.byteLength,
  };
}

export function selectTipMipLevel(pyramid: TipMipmapPyramid, targetDiameterPx: number): TipMipLevelEntry {
  if (targetDiameterPx <= 20) return pyramid.mip16;
  if (targetDiameterPx <= 44) return pyramid.mip32;
  if (targetDiameterPx <= 88) return pyramid.mip64;
  return pyramid.mip128;
}

export function sampleTipMaskBilinear(pyramid: TipMipmapPyramid, u: number, v: number, targetDiameterPx: number): number {
  if (u < 0 || u > 1 || v < 0 || v > 1) return 0;
  const mip = selectTipMipLevel(pyramid, targetDiameterPx);
  const size = mip.size; const data = mip.data;
  const fx = u * (size - 1); const fy = v * (size - 1);
  const x0 = Math.floor(fx); const y0 = Math.floor(fy);
  const x1 = x0 + 1 < size ? x0 + 1 : x0; const y1 = y0 + 1 < size ? y0 + 1 : y0;
  const tx = fx - x0; const ty = fy - y0;
  const r0 = y0 * size; const r1 = y1 * size;
  const top = (data[r0 + x0] ?? 0) + ((data[r0 + x1] ?? 0) - (data[r0 + x0] ?? 0)) * tx;
  const bot = (data[r1 + x0] ?? 0) + ((data[r1 + x1] ?? 0) - (data[r1 + x0] ?? 0)) * tx;
  return top + (bot - top) * ty;
}

export function computeTipMaskStats(data: Float32Array, size: number, bristleCount = 0): TipMaskStats {
  const total = size * size;
  let sum = 0; let sumSq = 0; let active = 0; let cxSum = 0; let cySum = 0;
  let edgeGrad = 0; let edgeCount = 0; let asymDiff = 0;
  for (let y = 0; y < size; y += 1) {
    const ny = ((y + 0.5) / size) * 2 - 1;
    const row = y * size; const mRow = (size - 1 - y) * size;
    for (let x = 0; x < size; x += 1) {
      const val = data[row + x] ?? 0;
      sum += val; sumSq += val * val;
      if (val > 0.05) { active += 1; cxSum += (((x + 0.5) / size) * 2 - 1) * val; cySum += ny * val; }
      asymDiff += Math.abs(val - (data[mRow + (size - 1 - x)] ?? 0));
      if (x + 1 < size && y + 1 < size) {
        const gx = (data[row + x + 1] ?? 0) - val, gy = (data[row + size + x] ?? 0) - val, gSq = gx * gx + gy * gy;
        if (gSq > 0.0064) { edgeGrad += Math.sqrt(gSq); edgeCount += 1; }
      }
    }
  }
  const yStart = Math.floor(size * 0.35); const yEnd = Math.floor(size * 0.65);
  const cols: number[] = [];
  for (let x = Math.floor(size * 0.12); x < Math.floor(size * 0.88); x += 1) {
    let cSum = 0;
    for (let y = yStart; y < yEnd; y += 1) cSum += data[y * size + x] ?? 0;
    cols.push(cSum / Math.max(1, yEnd - yStart));
  }
  let diffSq = 0;
  for (let i = 1; i < cols.length; i += 1) { const d = (cols[i] ?? 0) - (cols[i - 1] ?? 0); diffSq += d * d; }
  const mean = sum / total;
  return {
    coverage: active / total, mean, variance: Math.max(0, sumSq / total - mean * mean),
    centroidX: sum > 1e-6 ? cxSum / sum : 0, centroidY: sum > 1e-6 ? cySum / sum : 0,
    asymmetryScore: sum > 1e-6 ? asymDiff / (2 * sum) : 0,
    edgeSharpness: edgeCount > 0 ? edgeGrad / edgeCount : 0,
    furrowVariance: cols.length > 1 ? diffSq / (cols.length - 1) : 0,
    bristleCount,
  };
}

export function generateRealMediaTipMask(tipId: RealMediaTipId, options: RealMediaTipOptions = {}): RealMediaTipMask {
  const size = TIP_ATLAS_BASE_SIZE;
  const pressure = clamp01(options.pressure ?? 0.78);
  const seed = (options.seed ?? 20261123) | 0;
  const data = new Float32Array(size * size);
  const hogHairs = tipId === "hog-bristle-oil" ? buildHogBristleBundle(seed) : null;
  const waxCrumbs = tipId === "wax-crayon-block" ? buildWaxCrayonCrumbs(seed) : null;
  for (let y = 0; y < size; y += 1) {
    const ny = ((y + 0.5) / size) * 2 - 1;
    const row = y * size;
    for (let x = 0; x < size; x += 1) {
      const nx = ((x + 0.5) / size) * 2 - 1;
      let val: number;
      if (tipId === "graphite-pencil-6b") val = evalGraphitePencil6b(nx, ny, seed);
      else if (tipId === "wax-crayon-block") val = evalWaxCrayonBlock(nx, ny, seed, waxCrumbs ?? []);
      else if (tipId === "square-charcoal") val = evalSquareCharcoal(nx, ny, seed);
      else if (tipId === "soft-pastel-chalk") val = evalSoftPastelChalk(nx, ny, seed);
      else if (tipId === "sable-watercolor") val = evalSableWatercolor(nx, ny, seed);
      else if (tipId === "hog-bristle-oil") val = evalHogBristleOil(nx, ny, hogHairs ?? []);
      else if (tipId === "gpen-nib-elastic") val = evalGpenNibElastic(nx, ny, pressure);
      else val = evalMarkerChiselFelt(nx, ny, seed);
      data[row + x] = val;
    }
  }
  const mipmaps = buildTipMipmapPyramid(data, size);
  const stats = computeTipMaskStats(data, size, hogHairs ? hogHairs.length : 0);
  return { tipId, size, pressure, seed, data, mipmaps, stats, byteLength: mipmaps.byteLength };
}

export function computeTipPairwiseDistance(maskA: Float32Array, maskB: Float32Array): number {
  const len = Math.min(maskA.length, maskB.length);
  if (len === 0) return 0;
  let sumAbs = 0; let eSum = 0;
  for (let i = 0; i < len; i += 1) {
    const a = maskA[i] ?? 0; const b = maskB[i] ?? 0;
    sumAbs += Math.abs(a - b); eSum += a + b;
  }
  return sumAbs / Math.max(1e-6, eSum);
}

export class RealMediaTipAtlasCache {
  private readonly maxEntries: number;
  private readonly maxBytes: number;
  private readonly entries = new Map<string, RealMediaTipMask>();
  private currentBytes = 0;
  private hits = 0;
  private misses = 0;
  private evictions = 0;
  private mruTipId: RealMediaTipId | "" = "";
  private mruQp = -1;
  private mruSeed = 0;
  private mruKey = "";
  private mruMask: RealMediaTipMask | null = null;

  constructor(options: { readonly maxEntries?: number; readonly maxBytes?: number } = {}) {
    this.maxEntries = Math.max(8, options.maxEntries ?? 64);
    this.maxBytes = Math.max(1024 * 1024, options.maxBytes ?? 8 * 1024 * 1024);
  }

  get(tipId: RealMediaTipId, options?: RealMediaTipOptions): RealMediaTipMask {
    return this.getFast(tipId, options?.pressure, options?.seed);
  }

  getFast(tipId: RealMediaTipId, rawPressure?: number, rawSeed?: number): RealMediaTipMask {
    const pressure = clamp01(rawPressure ?? 0.78);
    const seed = (rawSeed ?? 20261123) | 0;
    const qP = tipId === "gpen-nib-elastic" ? Math.round(pressure * 16) : 12;
    if (this.mruMask !== null && this.mruTipId === tipId && this.mruQp === qP && this.mruSeed === seed) {
      this.hits += 1;
      return this.mruMask;
    }
    const key = `${tipId}:p${qP}:s${seed}`;
    const existing = this.entries.get(key);
    if (existing) {
      this.hits += 1; this.entries.delete(key); this.entries.set(key, existing);
      this.mruTipId = tipId; this.mruQp = qP; this.mruSeed = seed; this.mruKey = key; this.mruMask = existing;
      return existing;
    }
    this.misses += 1;
    const created = generateRealMediaTipMask(tipId, { pressure: tipId === "gpen-nib-elastic" ? qP / 16 : 0.78, seed });
    this.entries.set(key, created);
    this.currentBytes += created.byteLength;
    while (this.entries.size > this.maxEntries || this.currentBytes > this.maxBytes) {
      const oldestKey = this.entries.keys().next().value;
      if (oldestKey === undefined) break;
      const oldest = this.entries.get(oldestKey);
      this.entries.delete(oldestKey);
      if (oldestKey === this.mruKey) { this.mruMask = null; this.mruTipId = ""; this.mruKey = ""; }
      if (oldest) this.currentBytes = Math.max(0, this.currentBytes - oldest.byteLength);
      this.evictions += 1;
    }
    if (this.entries.has(key)) {
      this.mruTipId = tipId; this.mruQp = qP; this.mruSeed = seed; this.mruKey = key; this.mruMask = created;
    }
    return created;
  }

  prewarmAll(seed = 20261123): void { for (const tipId of REAL_MEDIA_TIP_IDS) this.getFast(tipId, undefined, seed); }

  getStats(): TipAtlasCacheStats {
    return { entries: this.entries.size, maxEntries: this.maxEntries, bytes: this.currentBytes, maxBytes: this.maxBytes, hits: this.hits, misses: this.misses, evictions: this.evictions };
  }

  clear(): void { this.entries.clear(); this.currentBytes = 0; this.mruMask = null; this.mruTipId = ""; this.mruKey = ""; }
}

// ============================================================================
// Kubelka-Munk 16파장(400~700nm) 5안료 광학 혼색 엔진
// ============================================================================

const KM_BANDS = 16;
const CIE_XBAR = [0.0143, 0.1344, 0.3483, 0.2908, 0.0956, 0.0049, 0.0633, 0.2904, 0.5945, 0.9163, 1.0622, 0.8544, 0.4479, 0.1649, 0.0468, 0.0114];
const CIE_YBAR = [0.0004, 0.004, 0.023, 0.06, 0.139, 0.323, 0.71, 0.954, 0.995, 0.87, 0.631, 0.381, 0.175, 0.061, 0.017, 0.0041];
const CIE_ZBAR = [0.0679, 0.6456, 1.7471, 1.6692, 0.813, 0.272, 0.0782, 0.0203, 0.0039, 0.0017, 0.0008, 0.0002, 0, 0, 0, 0];
const CIE_D65 = [82.75, 93.43, 104.86, 117.81, 115.92, 109.35, 104.79, 107.69, 104.05, 96.33, 90.01, 87.7, 83.7, 80.03, 78.28, 71.61];

// 5안료 반사율 R(λ): 블루, 옐로, 레드, 티타늄 화이트(고산란 S=4.5), 아이보리 블랙
const PIGMENT_R_0 = [0.8, 0.88, 0.92, 0.86, 0.48, 0.3, 0.22, 0.12, 0.032, 0.018, 0.016, 0.016, 0.018, 0.02, 0.022, 0.025];
const PIGMENT_R_1 = [0.022, 0.022, 0.024, 0.028, 0.052, 0.48, 0.9, 0.96, 0.97, 0.97, 0.97, 0.97, 0.96, 0.96, 0.95, 0.95];
const PIGMENT_R_2 = [0.22, 0.18, 0.14, 0.06, 0.022, 0.018, 0.018, 0.028, 0.085, 0.36, 0.82, 0.94, 0.96, 0.96, 0.96, 0.95];
const PIGMENT_R_3 = [0.96, 0.985, 0.99, 0.99, 0.99, 0.99, 0.99, 0.99, 0.99, 0.99, 0.99, 0.99, 0.99, 0.99, 0.99, 0.99];
const PIGMENT_R_4 = [0.008, 0.008, 0.008, 0.008, 0.008, 0.008, 0.008, 0.008, 0.008, 0.008, 0.008, 0.008, 0.008, 0.008, 0.008, 0.008];
const S0 = 0.65; const S1 = 1.05; const S2 = 0.8; const S3 = 4.5; const S4 = 0.45;

function buildKCurve(refl: readonly number[], scatter: number): Float64Array {
  const k = new Float64Array(KM_BANDS);
  for (let i = 0; i < KM_BANDS; i += 1) { const r = refl[i] ?? 0.5; k[i] = (scatter * (1 - r) * (1 - r)) / (2 * r); }
  return k;
}

const K0 = buildKCurve(PIGMENT_R_0, S0);
const K1 = buildKCurve(PIGMENT_R_1, S1);
const K2 = buildKCurve(PIGMENT_R_2, S2);
const K3 = buildKCurve(PIGMENT_R_3, S3);
const K4 = buildKCurve(PIGMENT_R_4, S4);
const SPEC_TO_LIN_R = new Float64Array(KM_BANDS);
const SPEC_TO_LIN_G = new Float64Array(KM_BANDS);
const SPEC_TO_LIN_B = new Float64Array(KM_BANDS);

(function initSpectralMatrices(): void {
  let sx = 0; let sy = 0; let sz = 0;
  for (let i = 0; i < KM_BANDS; i += 1) {
    const d = CIE_D65[i] ?? 0;
    sx += (CIE_XBAR[i] ?? 0) * d; sy += (CIE_YBAR[i] ?? 0) * d; sz += (CIE_ZBAR[i] ?? 0) * d;
  }
  for (let i = 0; i < KM_BANDS; i += 1) {
    const d = CIE_D65[i] ?? 0;
    const wx = ((CIE_XBAR[i] ?? 0) * d * 0.95047) / sx;
    const wy = ((CIE_YBAR[i] ?? 0) * d) / sy;
    const wz = ((CIE_ZBAR[i] ?? 0) * d * 1.08883) / sz;
    SPEC_TO_LIN_R[i] = 3.2404542 * wx - 1.5371385 * wy - 0.4985314 * wz;
    SPEC_TO_LIN_G[i] = -0.969266 * wx + 1.8760108 * wy + 0.041556 * wz;
    SPEC_TO_LIN_B[i] = 0.0556434 * wx - 0.2040259 * wy + 1.0572252 * wz;
  }
})();

function srgbToLinear(u: number): number { const c = clamp01(u); return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4); }
function linearToSrgb(u: number): number { const c = clamp01(u); return c <= 0.0031308 ? 12.92 * c : 1.055 * Math.pow(c, 1 / 2.4) - 0.055; }

const SRGB_BYTE_TO_LINEAR = new Float64Array(256);
const SRGB_LINEAR_THRESHOLDS = new Float64Array(256);
const SRGB_COARSE_BINS = 4096;
const SRGB_COARSE_MIN = new Uint8Array(SRGB_COARSE_BINS + 1);
const SRGB_COARSE_MAX = new Uint8Array(SRGB_COARSE_BINS + 1);
(() => {
  for (let byte = 0; byte < 256; byte += 1) SRGB_BYTE_TO_LINEAR[byte] = srgbToLinear(byte / 255);
  const dv = new DataView(new ArrayBuffer(8));
  dv.setFloat64(0, 1, false);
  const oneH = dv.getUint32(0, false), oneL = dv.getUint32(4, false);
  for (let b = 1; b < 256; b += 1) {
    let loH = 0, loL = 0, hiH = oneH, hiL = oneL;
    while (loH < hiH || (loH === hiH && loL < hiL)) {
      const sumL = loL + hiL, sumH = loH + hiH + (sumL > 0xffffffff ? 1 : 0);
      const midH = sumH >>> 1, midL = ((sumH & 1) * 0x80000000 + ((sumL >>> 0) >>> 1)) >>> 0;
      dv.setUint32(0, midH, false); dv.setUint32(4, midL, false);
      if (clampByte(linearToSrgb(dv.getFloat64(0, false)) * 255) >= b) { hiH = midH; hiL = midL; }
      else { const nextL = (midL + 1) >>> 0; loH = nextL === 0 ? midH + 1 : midH; loL = nextL; }
    }
    dv.setUint32(0, loH, false); dv.setUint32(4, loL, false);
    SRGB_LINEAR_THRESHOLDS[b] = dv.getFloat64(0, false);
  }
  for (let bin = 0; bin <= SRGB_COARSE_BINS; bin += 1) {
    SRGB_COARSE_MIN[bin] = clampByte(linearToSrgb(bin / SRGB_COARSE_BINS) * 255);
    SRGB_COARSE_MAX[bin] = clampByte(linearToSrgb(Math.min(1, (bin + 1) / SRGB_COARSE_BINS)) * 255);
  }
})();

/** 0-ULP IEEE-754 exact replacement for `clampByte(linearToSrgb(u) * 255)` with 0 `Math.pow` calls. */
export function linearToSrgbByteExact(u: number): number {
  if (Number.isNaN(u)) return NaN;
  if (u <= 0) return 0;
  if (u >= 1) return 255;
  const bin = (u * SRGB_COARSE_BINS) | 0;
  let lo = SRGB_COARSE_MIN[bin]!;
  let hi = SRGB_COARSE_MAX[bin]!;
  if (lo === hi) return lo;
  while (lo < hi) {
    const mid = (lo + hi + 1) >>> 1;
    if (u >= SRGB_LINEAR_THRESHOLDS[mid]!) lo = mid;
    else hi = mid - 1;
  }
  return lo;
}

const KM_MANIFOLD_CELLS = 32768;
const kmManifoldReady = new Uint8Array(KM_MANIFOLD_CELLS);
const kmManifoldData = new Float64Array(KM_MANIFOLD_CELLS * 8);
const kmSolveScratchC = new Float64Array(5);
const scratchLin = new Float64Array(3);
const kmCompositeScratch: [number, number, number] = [0, 0, 0];

function evalPigmentsToLinear(c0: number, c1: number, c2: number, c3: number, c4: number, out: Float64Array): void {
  const invS = 1 / Math.max(1e-6, c0 * S0 + c1 * S1 + c2 * S2 + c3 * S3 + c4 * S4);
  let r = 0, g = 0, b = 0;
  for (let i = 0; i < KM_BANDS; i += 1) {
    const u = (c0 * K0[i]! + c1 * K1[i]! + c2 * K2[i]! + c3 * K3[i]! + c4 * K4[i]!) * invS;
    const refl = 1 + u - Math.sqrt(u * u + 2 * u + 1e-12);
    r += SPEC_TO_LIN_R[i]! * refl; g += SPEC_TO_LIN_G[i]! * refl; b += SPEC_TO_LIN_B[i]! * refl;
  }
  out[0] = r; out[1] = g; out[2] = b;
}

function resolvePigmentConcSlot(ri: number, gi: number, bi: number): number {
  // 5비트 양자화(32³ 셀) 평탄 SoA 매니폴드로 객체 할당·Map 해시·LRU 축출을 모두 제거한다.
  const qr = ri >> 3, qg = gi >> 3, qb = bi >> 3;
  const key = (qr << 10) | (qg << 5) | qb;
  const slot = key << 3;
  if (kmManifoldReady[key] !== 0) return slot;

  const cr255 = Math.min(255, (qr << 3) + 4), cg255 = Math.min(255, (qg << 3) + 4), cb255 = Math.min(255, (qb << 3) + 4);
  const tr = SRGB_BYTE_TO_LINEAR[cr255]!, tg = SRGB_BYTE_TO_LINEAR[cg255]!, tb = SRGB_BYTE_TO_LINEAR[cb255]!;
  const r = cr255 / 255, g = cg255 / 255, b = cb255 / 255;
  const mn = Math.min(r, g, b), mx = Math.max(r, g, b);
  const cr = r - mn, cg = g - mn, cb = b - mn;
  const yel = Math.min(cr, cg) + Math.max(0, cg - cr) * 0.6;
  const red = Math.max(0, cr - cg);
  const blu = cb + Math.max(0, cg - cr) * 0.6;
  const sum = blu + yel + red + mn * 0.5 + (1 - mx) * 0.4 + 1e-9;
  const c = kmSolveScratchC;
  c[0] = blu / sum; c[1] = yel / sum; c[2] = red / sum; c[3] = (mn * 0.5) / sum; c[4] = ((1 - mx) * 0.4) / sum;

  const lossOf = (): number => {
    evalPigmentsToLinear(c[0]!, c[1]!, c[2]!, c[3]!, c[4]!, scratchLin);
    const d0 = scratchLin[0]! - tr, d1 = scratchLin[1]! - tg, d2 = scratchLin[2]! - tb;
    return d0 * d0 + d1 * d1 + d2 * d2;
  };
  let bestLoss = lossOf();
  for (let delta = 0.25; delta >= 0.007 && bestLoss >= 2e-5; delta *= 0.5) {
    for (let i = 0; i < 5; i += 1) {
      for (let j = i + 1; j < 5; j += 1) {
        const ci = c[i]!, cj = c[j]!;
        const dPlus = Math.min(delta, cj);
        if (dPlus > 1e-6) {
          c[i] = ci + dPlus; c[j] = cj - dPlus;
          const l = lossOf();
          if (l < bestLoss) { bestLoss = l; continue; }
          c[i] = ci; c[j] = cj;
        }
        const dMinus = Math.min(delta, ci);
        if (dMinus > 1e-6) {
          c[i] = ci - dMinus; c[j] = cj + dMinus;
          const l = lossOf();
          if (l < bestLoss) { bestLoss = l; continue; }
          c[i] = ci; c[j] = cj;
        }
      }
    }
  }
  evalPigmentsToLinear(c[0]!, c[1]!, c[2]!, c[3]!, c[4]!, scratchLin);
  kmManifoldData[slot] = c[0]!; kmManifoldData[slot + 1] = c[1]!; kmManifoldData[slot + 2] = c[2]!;
  kmManifoldData[slot + 3] = c[3]!; kmManifoldData[slot + 4] = c[4]!;
  kmManifoldData[slot + 5] = scratchLin[0]!; kmManifoldData[slot + 6] = scratchLin[1]!; kmManifoldData[slot + 7] = scratchLin[2]!;
  kmManifoldReady[key] = 1;
  return slot;
}

export function isWasmKm16PigmentMixAvailable(): boolean {
  return isWasmHotpathAcceleratorReady();
}

export function mixPigmentsKubelkaMunkFast(
  r1: number, g1: number, b1: number, r2: number, g2: number, b2: number, ratio: number, out: [number, number, number],
): void {
  const t = clamp01(ratio);
  const ri1 = clampByte(r1), gi1 = clampByte(g1), bi1 = clampByte(b1);
  if (t <= 0) { out[0] = ri1; out[1] = gi1; out[2] = bi1; return; }
  const ri2 = clampByte(r2), gi2 = clampByte(g2), bi2 = clampByte(b2);
  if (t >= 1) { out[0] = ri2; out[1] = gi2; out[2] = bi2; return; }
  if (ri1 === ri2 && gi1 === gi2 && bi1 === bi2) { out[0] = ri1; out[1] = gi1; out[2] = bi1; return; }
  const s1 = resolvePigmentConcSlot(ri1, gi1, bi1), s2 = resolvePigmentConcSlot(ri2, gi2, bi2);
  const w1 = 1 - t;
  const resR1 = SRGB_BYTE_TO_LINEAR[ri1]! - kmManifoldData[s1 + 5]!;
  const resG1 = SRGB_BYTE_TO_LINEAR[gi1]! - kmManifoldData[s1 + 6]!;
  const resB1 = SRGB_BYTE_TO_LINEAR[bi1]! - kmManifoldData[s1 + 7]!;
  const resR2 = SRGB_BYTE_TO_LINEAR[ri2]! - kmManifoldData[s2 + 5]!;
  const resG2 = SRGB_BYTE_TO_LINEAR[gi2]! - kmManifoldData[s2 + 6]!;
  const resB2 = SRGB_BYTE_TO_LINEAR[bi2]! - kmManifoldData[s2 + 7]!;
  evalPigmentsToLinear(
    w1 * kmManifoldData[s1]! + t * kmManifoldData[s2]!,
    w1 * kmManifoldData[s1 + 1]! + t * kmManifoldData[s2 + 1]!,
    w1 * kmManifoldData[s1 + 2]! + t * kmManifoldData[s2 + 2]!,
    w1 * kmManifoldData[s1 + 3]! + t * kmManifoldData[s2 + 3]!,
    w1 * kmManifoldData[s1 + 4]! + t * kmManifoldData[s2 + 4]!,
    scratchLin,
  );
  out[0] = linearToSrgbByteExact(scratchLin[0]! + w1 * resR1 + t * resR2);
  out[1] = linearToSrgbByteExact(scratchLin[1]! + w1 * resG1 + t * resG2);
  out[2] = linearToSrgbByteExact(scratchLin[2]! + w1 * resB1 + t * resB2);
}

export function mixPigmentsKubelkaMunkCompositePixelInto(
  dst: Uint8ClampedArray, offset: number, sr: number, sg: number, sb: number,
  sa: number, da: number, outA: number, wetStrength: number,
): void {
  const dr = dst[offset]!, dg = dst[offset + 1]!, db = dst[offset + 2]!;
  mixPigmentsKubelkaMunkFast(dr, dg, db, sr, sg, sb, sa / outA, kmCompositeScratch);
  const invOutA = 1 / outA, wDst = da * (1 - sa);
  const pdR = (sr * sa + dr * wDst) * invOutA;
  const pdG = (sg * sa + dg * wDst) * invOutA;
  const pdB = (sb * sa + db * wDst) * invOutA;
  dst[offset] = clampByte(pdR + (kmCompositeScratch[0] - pdR) * wetStrength);
  dst[offset + 1] = clampByte(pdG + (kmCompositeScratch[1] - pdG) * wetStrength);
  dst[offset + 2] = clampByte(pdB + (kmCompositeScratch[2] - pdB) * wetStrength);
  dst[offset + 3] = clampByte(outA * 255);
}

/** 여러 혼색을 한 번에 계산한다. WASM 배치가 준비되지 않으면 기존 TypeScript 경로로 되돌린다. */
export function mixPigmentsKubelkaMunkFastBatch(inputs7: Float64Array, outputs3: Float64Array): void {
  if (inputs7.length === 0 || inputs7.length % 7 !== 0) return;
  const sampleCount = inputs7.length / 7;
  if (outputs3.length < sampleCount * 3) return;
  const accelerated = tryWasmKm16PigmentMixBatch(inputs7);
  if (accelerated && accelerated.length === sampleCount * 3) {
    outputs3.set(accelerated);
    return;
  }
  for (let i = 0; i < sampleCount; i += 1) {
    const base = i * 7;
    mixPigmentsKubelkaMunkFast(
      inputs7[base] ?? 0, inputs7[base + 1] ?? 0, inputs7[base + 2] ?? 0,
      inputs7[base + 3] ?? 0, inputs7[base + 4] ?? 0, inputs7[base + 5] ?? 0,
      inputs7[base + 6] ?? 0, kmCompositeScratch,
    );
    const out = i * 3;
    outputs3[out] = kmCompositeScratch[0];
    outputs3[out + 1] = kmCompositeScratch[1];
    outputs3[out + 2] = kmCompositeScratch[2];
  }
}

export function mixPigmentsKubelkaMunk(colorA: RgbColor, colorB: RgbColor, ratio: number): RgbColor {
  const out: [number, number, number] = [0, 0, 0];
  mixPigmentsKubelkaMunkFast(colorA.r, colorA.g, colorA.b, colorB.r, colorB.g, colorB.b, ratio, out);
  return { r: out[0], g: out[1], b: out[2] };
}

function computeHslSaturation(color: RgbColor): number {
  const r = color.r / 255; const g = color.g / 255; const b = color.b / 255;
  const mx = Math.max(r, g, b); const mn = Math.min(r, g, b);
  const d = mx - mn;
  return d <= 1e-6 ? 0 : d / (1 - Math.abs(mx + mn - 1));
}

export function mixPigmentsKubelkaMunkDetailed(colorA: RgbColor, colorB: RgbColor, ratio: number): KubelkaMunkMixResult {
  const t = clamp01(ratio);
  const color = mixPigmentsKubelkaMunk(colorA, colorB, t);
  const srgbLerp: RgbColor = {
    r: clampByte(colorA.r + (colorB.r - colorA.r) * t),
    g: clampByte(colorA.g + (colorB.g - colorA.g) * t),
    b: clampByte(colorA.b + (colorB.b - colorA.b) * t),
  };
  return {
    color, srgbLerp,
    kmGreenDominance: color.g - Math.max(color.r, color.b),
    lerpGreenDominance: srgbLerp.g - Math.max(srgbLerp.r, srgbLerp.b),
    kmSaturation: computeHslSaturation(color),
    lerpSaturation: computeHslSaturation(srgbLerp),
  };
}
