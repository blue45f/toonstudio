/**
 * 자동 명암 "AI 입체"의 형태 필드(순수·결정적, DOM 없음, REA 9회차).
 *
 * 작업 해상도 Ww×Hw(긴 변 ≤ 1024)에서 알파 A, 마스크 M = A > 0으로:
 *  1. 깊이 되돌리기: 정사각형으로 늘려 읽은 predicted_depth(518²·392²)를 Ww×Hw로 쌍선형 표본한다(늘린 비율을 되돌림).
 *  2. 마스크 안 정규화: lo, hi = M 안 2%·98% 백분위, d = clamp((D − lo)/(hi − lo)). 전역 정규화는 단색 배경과 인물의
 *     차가 내부 기복을 덮는다(REA 9 반박 검토 확인 4).
 *  3. 실루엣 팽창: 자동 명암 엔진의 거리 필드로 infl = √(1 − (1 − min(1, dist/dmax))²), dmax = M 안 99% 백분위.
 *  4. 섞기 h = (1 − ρ)·d + ρ·infl, ρ = 둥글기(깊이가 없으면 ρ = 1, "AI 없이 실루엣 입체").
 *  5. 매끄럽게: 마스크 정규화 가우스 h_s = G(h·M)/G(M)(박스 세 번 근사), σ = σ₀·max(Ww, Hw)/384.
 *  6. 법선 — 필터 갤러리 노멀 맵(map.normal-map)과 같은 규약: 높이 h_s·S(S = κ·0.104·max(Ww, Hw)), 3×3 소벨, 가장자리
 *     반복, n = normalize(−gx, +gy, Z = 2), Y 위. M 밖은 (0, 0, 1). 미리보기 색은 같은 (n + 1)/2·255 사상이다.
 *
 * (REA 10회차) 참조 선화의 선 벽 B(1 = 선)가 있으면:
 *  - 부위 팽창: P = M ∧ ¬B 안에서 가장 가까운 벽(투명 ∪ 선)까지의 거리로 같은 식의 partInflation을 만든다(dmax는 P 안 99%).
 *  - 섞기 infl = (1 − β)·inflation + β·partInflation(β = 부위 나누기 세기, 기본 0.5).
 *  - 매끄럽게: 같은 높이를 가우스와 벽을 넘지 않는 도메인 변환 재귀 필터(Gastal·Oliveira 2011, RF, 3회)로 각각 다듬어
 *    β로 섞는다(β에 연속). 벽 매끄럽게에서 선 픽셀의 높이는 벽 아닌 4이웃의 평균이다(선 위 소벨이 절벽이 되지 않게).
 *  - 벽이 없거나 β = 0이면 예전과 바이트까지 같다.
 */
import {
  computeOpaqueSilhouetteDistanceField,
  sampleShadingNormalField,
  shadingAssistLightVector3,
  type StudioShadingNormalField,
} from "../studio-shading-assist";

import type { StudioImageDataLike } from "../studio-filters";

export interface StudioShadingShape {
  /** 둥글기 ρ 0..1 — 실루엣 팽창 섞기. */
  readonly roundness: number;
  /** 입체감 κ 0.25..2.5 — 높이 배율. */
  readonly relief: number;
  /** 매끄럽게 σ₀ 0.5..4 — 384px 기준 가우스 반경. */
  readonly smoothing: number;
}

export const STUDIO_SHADING_SHAPE_DEFAULTS: StudioShadingShape = Object.freeze({ roundness: 0.35, relief: 1, smoothing: 2 });
export const STUDIO_SHADING_SHAPE_RANGES = Object.freeze({
  roundness: { min: 0, max: 1 },
  relief: { min: 0.25, max: 2.5 },
  smoothing: { min: 0.5, max: 4 },
});
/** 노멀 맵 필터 기본 강도 20 ÷ 10. */
export const STUDIO_SHADING_NORMAL_Z = 2;

/** 정사각형으로 늘려 읽은 깊이(size×size, 클수록 가깝다). */
export interface StudioShadingDepthMap {
  readonly data: Float32Array;
  readonly size: number;
}

/** 형태 슬라이더와 무관한 앞 단계(깊이 되돌리기·정규화·팽창). 슬라이더를 움직이면 이것을 다시 쓴다. */
export interface StudioShadingGeometryBase {
  readonly width: number;
  readonly height: number;
  readonly mask: Uint8Array;
  /** 마스크 안 정규화 깊이(깊이가 없으면 null). */
  readonly depth: Float32Array | null;
  readonly inflation: Float32Array;
  /** 선 벽(1 = 선, 마스크 밖 0). 없으면 null. */
  readonly barrier: Uint8Array | null;
  /** 선 벽까지 거리로 만든 부위 팽창(벽이 없으면 null). */
  readonly partInflation: Float32Array | null;
}

/** 형태 슬라이더 + 부위 나누기 세기 β(0..1, 선 벽이 있을 때만 쓴다). */
export type StudioShadingShapeInput = Partial<StudioShadingShape> & { readonly partStrength?: number };

export interface StudioShadingGeometryField extends StudioShadingNormalField {
  readonly mask: Uint8Array;
  /** 매끄럽게 한 높이 h_s(0..1, M 밖 0). "깊이 보기"가 그린다. */
  readonly heights: Float32Array;
}

/** 방위각·고도 → 광원 쪽 단위 벡터(Y 위). 엔진과 같은 함수다. */
export const studioShadingLightVector = shadingAssistLightVector3;

/** 형태 필드의 법선을 (x, y)(필드 픽셀 좌표)에서 쌍선형으로 읽어 정규화한다. */
export function sampleStudioShadingNormal(field: StudioShadingNormalField, x: number, y: number): Float32Array {
  const out = new Float32Array(3);
  sampleShadingNormalField(field, x, y, out);
  return out;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/** 형태 슬라이더 값을 범위 안으로 자른다(숫자가 아니면 기본값). */
export function normalizeStudioShadingShape(shape: Partial<StudioShadingShape> | null | undefined): StudioShadingShape {
  const pick = (key: keyof StudioShadingShape) => {
    const value = shape?.[key];
    const range = STUDIO_SHADING_SHAPE_RANGES[key];
    return typeof value === "number" && Number.isFinite(value) ? clamp(value, range.min, range.max) : STUDIO_SHADING_SHAPE_DEFAULTS[key];
  };
  return { roundness: pick("roundness"), relief: pick("relief"), smoothing: pick("smoothing") };
}

/** 값 목록의 p 백분위(0..1, 정렬한 사본에서 가장 가까운 순위). */
function percentile(sorted: Float32Array, p: number): number {
  if (sorted.length === 0) return 0;
  return sorted[Math.min(sorted.length - 1, Math.max(0, Math.round(p * (sorted.length - 1))))];
}

function maskedSorted(values: ArrayLike<number>, mask: Uint8Array, count: number): Float32Array {
  const picked = new Float32Array(count);
  let at = 0;
  for (let index = 0; index < mask.length; index += 1) if (mask[index]) picked[at++] = values[index];
  return picked.sort();
}

/** 깊이(size×size)를 width×height 픽셀 중심에서 쌍선형으로 읽는다. */
export function resampleStudioShadingDepth(depth: StudioShadingDepthMap, width: number, height: number): Float32Array {
  const { data, size } = depth;
  const out = new Float32Array(width * height);
  for (let y = 0; y < height; y += 1) {
    const sy = clamp(((y + 0.5) * size) / height - 0.5, 0, size - 1);
    const y0 = Math.floor(sy);
    const y1 = Math.min(size - 1, y0 + 1);
    const fy = sy - y0;
    for (let x = 0; x < width; x += 1) {
      const sx = clamp(((x + 0.5) * size) / width - 0.5, 0, size - 1);
      const x0 = Math.floor(sx);
      const x1 = Math.min(size - 1, x0 + 1);
      const fx = sx - x0;
      const top = data[y0 * size + x0] * (1 - fx) + data[y0 * size + x1] * fx;
      const bottom = data[y1 * size + x0] * (1 - fx) + data[y1 * size + x1] * fx;
      out[y * width + x] = top * (1 - fy) + bottom * fy;
    }
  }
  return out;
}

/** 거리 필드 → √(1 − (1 − min(1, d/dmax))²) 팽창(dmax = 영역 안 99% 백분위, 영역 밖 0). */
function inflate(distance: Float32Array, region: Uint8Array, inside: number): Float32Array {
  const dmax = Math.max(1, inside > 0 ? percentile(maskedSorted(distance, region, inside), 0.99) : 1);
  const out = new Float32Array(region.length);
  for (let index = 0; index < region.length; index += 1) {
    if (!region[index]) continue;
    const r = 1 - Math.min(1, distance[index] / dmax);
    out[index] = Math.sqrt(Math.max(0, 1 - r * r));
  }
  return out;
}

/** 슬라이더와 무관한 앞 단계. image는 작업 해상도 RGBA(알파만 쓴다). barrier는 같은 크기의 선 벽(1 = 선). */
export function prepareStudioShadingGeometry(
  image: StudioImageDataLike,
  depth: StudioShadingDepthMap | null,
  barrier: Uint8Array | null = null,
): StudioShadingGeometryBase {
  const { width, height, data } = image;
  const count = width * height;
  const mask = new Uint8Array(count);
  let inside = 0;
  for (let index = 0; index < count; index += 1) {
    if (data[index * 4 + 3] > 0) {
      mask[index] = 1;
      inside += 1;
    }
  }
  let normalizedDepth: Float32Array | null = null;
  if (depth && inside > 0) {
    const raw = resampleStudioShadingDepth(depth, width, height);
    const sorted = maskedSorted(raw, mask, inside);
    const lo = percentile(sorted, 0.02);
    const hi = percentile(sorted, 0.98);
    const span = hi - lo;
    normalizedDepth = new Float32Array(count);
    for (let index = 0; index < count; index += 1) {
      normalizedDepth[index] = mask[index] && span > 1e-6 ? clamp((raw[index] - lo) / span, 0, 1) : 0;
    }
  }
  const inflation = inflate(computeOpaqueSilhouetteDistanceField(data, width, height), mask, inside);
  // 선 벽: 마스크 밖은 버리고, 마스크 안 선 픽셀이 하나도 없으면 벽이 없는 것과 같다.
  let walls: Uint8Array | null = null;
  let partInside = 0;
  if (barrier && barrier.length === count) {
    walls = new Uint8Array(count);
    let wallCount = 0;
    for (let index = 0; index < count; index += 1) {
      if (!mask[index]) continue;
      if (barrier[index]) {
        walls[index] = 1;
        wallCount += 1;
      } else {
        partInside += 1;
      }
    }
    if (wallCount === 0) walls = null;
  }
  let partInflation: Float32Array | null = null;
  if (walls) {
    const region = new Uint8Array(count);
    for (let index = 0; index < count; index += 1) region[index] = mask[index] && !walls[index] ? 1 : 0;
    partInflation = inflate(computeOpaqueSilhouetteDistanceField(data, width, height, walls), region, partInside);
  }
  return { width, height, mask, depth: normalizedDepth, inflation, barrier: walls, partInflation };
}

/** 박스 세 번으로 가우스 σ를 근사하는 반경들(Kutskir, "Fastest Gaussian Blur"). */
function boxRadii(sigma: number): number[] {
  const ideal = Math.sqrt((12 * sigma * sigma) / 3 + 1);
  let lower = Math.floor(ideal);
  if (lower % 2 === 0) lower -= 1;
  const upper = lower + 2;
  const m = Math.round((12 * sigma * sigma - 3 * lower * lower - 12 * lower - 9) / (-4 * lower - 4));
  return [0, 1, 2].map((index) => ((index < m ? lower : upper) - 1) / 2);
}

/** 한 축 박스 평균(가장자리 반복, 누적 합). */
function boxLine(source: Float32Array, target: Float32Array, start: number, stride: number, length: number, radius: number): void {
  if (radius <= 0) {
    for (let index = 0; index < length; index += 1) target[start + index * stride] = source[start + index * stride];
    return;
  }
  const at = (index: number) => source[start + clamp(index, 0, length - 1) * stride];
  let sum = 0;
  for (let index = -radius; index <= radius; index += 1) sum += at(index);
  const scale = 1 / (2 * radius + 1);
  for (let index = 0; index < length; index += 1) {
    target[start + index * stride] = sum * scale;
    sum += at(index + radius + 1) - at(index - radius);
  }
}

function boxBlur(values: Float32Array, width: number, height: number, radius: number): Float32Array {
  const across = new Float32Array(values.length);
  for (let y = 0; y < height; y += 1) boxLine(values, across, y * width, 1, width, radius);
  const out = new Float32Array(values.length);
  for (let x = 0; x < width; x += 1) boxLine(across, out, x, width, height, radius);
  return out;
}

function gaussianBlur(values: Float32Array, width: number, height: number, sigma: number): Float32Array {
  let current = values;
  for (const radius of boxRadii(sigma)) current = boxBlur(current, width, height, Math.max(0, Math.round(radius)));
  return current;
}

/**
 * 노멀 맵 필터와 같은 3×3 소벨 법선(Y 위, 가장자리 반복)을 out(3·N)에 쓴다. 계산 순서도 필터와 같아서 out을
 * Float64Array로 주면 encodeStudioShadingNormalPreview 결과가 필터와 바이트까지 같다.
 */
export function computeStudioShadingSobelNormals(
  heights: ArrayLike<number>,
  width: number,
  height: number,
  z: number,
  out: Float32Array | Float64Array = new Float32Array(width * height * 3),
): Float32Array | Float64Array {
  const at = (x: number, y: number): number =>
    heights[(y < 0 ? 0 : y >= height ? height - 1 : y) * width + (x < 0 ? 0 : x >= width ? width - 1 : x)];
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const gx = at(x + 1, y - 1) + 2 * at(x + 1, y) + at(x + 1, y + 1) - at(x - 1, y - 1) - 2 * at(x - 1, y) - at(x - 1, y + 1);
      const gy = at(x - 1, y + 1) + 2 * at(x, y + 1) + at(x + 1, y + 1) - at(x - 1, y - 1) - 2 * at(x, y - 1) - at(x + 1, y - 1);
      const nx = -gx, ny = gy;
      const inverse = 1 / Math.sqrt(nx * nx + ny * ny + z * z);
      const offset = (y * width + x) * 3;
      out[offset] = nx * inverse;
      out[offset + 1] = ny * inverse;
      out[offset + 2] = z * inverse;
    }
  }
  return out;
}

/**
 * 벽을 넘지 않는 매끄럽게(도메인 변환 재귀 필터, 3회). 각 회 σ_i = σ·√3·2^(3−i)/√(4³−1), a = exp(−√2/σ_i)로 가로·세로를
 * 정방향·역방향 한 번씩 훑고, 벽(walls = 1) 픽셀을 지나는 이웃 사이에서는 섞지 않는다. 벽 픽셀 값은 바뀌지 않는다.
 */
export function smoothStudioShadingHeightsWithWalls(values: Float32Array, walls: Uint8Array, width: number, height: number, sigma: number): Float32Array {
  const out = Float32Array.from(values);
  const iterations = 3;
  for (let pass = 0; pass < iterations; pass += 1) {
    const sigmaPass = (sigma * Math.sqrt(3) * 2 ** (iterations - pass - 1)) / Math.sqrt(4 ** iterations - 1);
    if (!(sigmaPass > 1e-6)) continue;
    const a = Math.exp(-Math.SQRT2 / sigmaPass);
    for (let y = 0; y < height; y += 1) {
      const row = y * width;
      for (let k = row + 1; k < row + width; k += 1) if (!walls[k] && !walls[k - 1]) out[k] += a * (out[k - 1] - out[k]);
      for (let k = row + width - 2; k >= row; k -= 1) if (!walls[k] && !walls[k + 1]) out[k] += a * (out[k + 1] - out[k]);
    }
    for (let x = 0; x < width; x += 1) {
      for (let k = x + width; k < width * height; k += width) if (!walls[k] && !walls[k - width]) out[k] += a * (out[k - width] - out[k]);
      for (let k = x + width * (height - 2); k >= 0; k -= width) if (!walls[k] && !walls[k + width]) out[k] += a * (out[k + width] - out[k]);
    }
  }
  return out;
}

/** 섞기 전 높이 raw = (1 − ρ)·d + ρ·infl, infl = (1 − β)·inflation + β·partInflation(부위 팽창이 없으면 inflation). */
function rawHeights(base: StudioShadingGeometryBase, shape: StudioShadingShape, beta: number, partInflation: Float32Array | null): Float32Array {
  const { mask, depth, inflation } = base;
  const rho = depth ? shape.roundness : 1;
  const raw = new Float32Array(mask.length);
  for (let index = 0; index < mask.length; index += 1) {
    if (!mask[index]) continue;
    const infl = partInflation ? (1 - beta) * inflation[index] + beta * partInflation[index] : inflation[index];
    raw[index] = (1 - rho) * (depth ? depth[index] : 0) + rho * infl;
  }
  return raw;
}

/** 마스크 정규화 가우스 h_s = G(raw·M)/G(M). */
function gaussianHeights(base: StudioShadingGeometryBase, raw: Float32Array, sigma: number): Float32Array {
  const { width, height, mask } = base;
  const weight = new Float32Array(mask.length);
  for (let index = 0; index < mask.length; index += 1) if (mask[index]) weight[index] = 1;
  const blurredHeight = gaussianBlur(raw, width, height, sigma);
  const blurredWeight = gaussianBlur(weight, width, height, sigma);
  const heights = new Float32Array(mask.length);
  for (let index = 0; index < mask.length; index += 1) {
    if (!mask[index] || blurredWeight[index] <= 1e-6) continue;
    heights[index] = clamp(blurredHeight[index] / blurredWeight[index], 0, 1);
  }
  return heights;
}

/** 선 벽이 있을 때의 높이(벽 매끄럽게·선 픽셀은 이웃 평균). */
function wallAwareHeights(base: StudioShadingGeometryBase, raw: Float32Array, sigma: number, barrier: Uint8Array): Float32Array {
  const { width, height, mask } = base;
  const count = width * height;
  const walls = new Uint8Array(count);
  for (let index = 0; index < count; index += 1) if (!mask[index] || barrier[index]) walls[index] = 1;
  const smoothed = smoothStudioShadingHeightsWithWalls(raw, walls, width, height, sigma);
  const heights = new Float32Array(count);
  for (let index = 0; index < count; index += 1) {
    if (!mask[index]) continue;
    if (!barrier[index]) {
      heights[index] = clamp(smoothed[index], 0, 1);
      continue;
    }
    const x = index % width;
    let sum = 0;
    let n = 0;
    for (const neighbor of [x > 0 ? index - 1 : -1, x < width - 1 ? index + 1 : -1, index - width, index + width]) {
      if (neighbor < 0 || neighbor >= count || walls[neighbor]) continue;
      sum += smoothed[neighbor];
      n += 1;
    }
    heights[index] = clamp(n > 0 ? sum / n : smoothed[index], 0, 1);
  }
  return heights;
}

/**
 * 슬라이더를 적용해 높이·법선을 만든다(설계 7.1절 4~7단계). 선 벽이 있으면 같은 raw(β 섞기)를 가우스와 벽 매끄럽게로
 * 각각 다듬어 h = (1 − β)·가우스 + β·벽 매끄럽게로 섞는다. β가 0에서 조금 움직여도 높이가 뛰지 않고, β = 0이면 예전과 같다.
 */
export function finishStudioShadingGeometry(base: StudioShadingGeometryBase, shapeInput: StudioShadingShapeInput): StudioShadingGeometryField {
  const shape = normalizeStudioShadingShape(shapeInput);
  const { width, height, mask } = base;
  const count = width * height;
  const partStrength = shapeInput.partStrength;
  const beta = typeof partStrength === "number" && Number.isFinite(partStrength) ? clamp(partStrength, 0, 1) : 0.5;
  const scale = shape.relief * 0.104 * Math.max(width, height);
  const sigma = (shape.smoothing * Math.max(width, height)) / 384;
  const withWalls = base.barrier !== null && base.partInflation !== null && beta > 0;
  const raw = rawHeights(base, shape, beta, withWalls ? base.partInflation : null);
  const heights = beta < 1 || !withWalls ? gaussianHeights(base, raw, sigma) : new Float32Array(count);
  if (withWalls && base.barrier) {
    const walled = wallAwareHeights(base, raw, sigma, base.barrier);
    for (let index = 0; index < count; index += 1) {
      if (mask[index]) heights[index] = clamp((1 - beta) * heights[index] + beta * walled[index], 0, 1);
    }
  }
  const scaled = new Float32Array(count);
  for (let index = 0; index < count; index += 1) if (mask[index]) scaled[index] = heights[index] * scale;
  const normals = computeStudioShadingSobelNormals(scaled, width, height, STUDIO_SHADING_NORMAL_Z) as Float32Array;
  for (let index = 0; index < count; index += 1) {
    if (mask[index]) continue;
    normals[index * 3] = 0;
    normals[index * 3 + 1] = 0;
    normals[index * 3 + 2] = 1;
  }
  return { width, height, normals, mask, heights };
}

/** 앞 단계와 슬라이더 단계를 한 번에. */
export function buildStudioShadingGeometry(
  image: StudioImageDataLike,
  depth: StudioShadingDepthMap | null,
  shape: StudioShadingShapeInput,
  barrier: Uint8Array | null = null,
): StudioShadingGeometryField {
  return finishStudioShadingGeometry(prepareStudioShadingGeometry(image, depth, barrier), shape);
}

/** 법선을 노멀 맵과 같은 색 (n + 1)/2·255로 그린다(알파 255). */
export function encodeStudioShadingNormalPreview(field: { readonly width: number; readonly height: number; readonly normals: ArrayLike<number> }): StudioImageDataLike {
  const { width, height, normals } = field;
  const data = new Uint8ClampedArray(width * height * 4);
  for (let index = 0; index < width * height; index += 1) {
    data[index * 4] = (normals[index * 3] * 0.5 + 0.5) * 255;
    data[index * 4 + 1] = (normals[index * 3 + 1] * 0.5 + 0.5) * 255;
    data[index * 4 + 2] = (normals[index * 3 + 2] * 0.5 + 0.5) * 255;
    data[index * 4 + 3] = 255;
  }
  return { data, width, height };
}

/** "깊이 보기": 높이를 회색으로(가까울수록 밝게), 마스크 밖은 투명. */
export function encodeStudioShadingDepthPreview(field: StudioShadingGeometryField): StudioImageDataLike {
  const { width, height, heights, mask } = field;
  const data = new Uint8ClampedArray(width * height * 4);
  for (let index = 0; index < width * height; index += 1) {
    if (!mask[index]) continue;
    const value = Math.round(heights[index] * 255);
    data.fill(value, index * 4, index * 4 + 3);
    data[index * 4 + 3] = 255;
  }
  return { data, width, height };
}

/**
 * RGBA를 width×height로 다시 표본한다. 줄일 때는 면적 평균, 키울 때는 선형 보간이고, 알파를 곱한 색으로 섞어 투명한
 * 가장자리가 검게 번지지 않는다. 캔버스 없이 돌아 시험과 워커 입력 준비에서 같은 결과를 낸다.
 */
export function resampleStudioShadingImage(source: StudioImageDataLike, width: number, height: number): StudioImageDataLike {
  const { data: src, width: sw } = source;
  // 가로를 먼저 줄인다. 원본은 알파를 곱하며 읽어(전체 크기 float 사본 없이) 중간 버퍼만 float다.
  const premultiplied = (line: number, position: number, channel: number) => {
    const offset = (line * sw + position) * 4;
    return channel === 3 ? src[offset + 3] : (src[offset + channel] * src[offset + 3]) / 255;
  };
  const across = resampleAxis(premultiplied, sw, source.height, width);
  const both = resampleAxis((line, position, channel) => across[(position * width + line) * 4 + channel], source.height, width, height, true);
  // 두 번째 축은 [새 y][새 x] 순서로 썼으므로 그대로 RGBA다. 곱한 알파를 되돌린다.
  const data = new Uint8ClampedArray(width * height * 4);
  for (let offset = 0; offset < data.length; offset += 4) {
    const alpha = both[offset + 3];
    data[offset + 3] = alpha;
    if (alpha <= 0) continue;
    for (let channel = 0; channel < 3; channel += 1) data[offset + channel] = both[offset + channel] / (alpha / 255);
  }
  return { data, width, height };
}

/**
 * 한 축을 줄이거나 키운다. read(줄, 위치, 채널)로 읽고, 줄마다 target개를 [줄][위치][채널] 순서로 쓴다(transposed면
 * 결과를 [위치][줄] 순서로 쓴다).
 */
function resampleAxis(
  read: (line: number, position: number, channel: number) => number,
  from: number,
  lines: number,
  target: number,
  transposed = false,
): Float32Array {
  const out = new Float32Array(lines * target * 4);
  const ratio = from / target;
  for (let line = 0; line < lines; line += 1) {
    for (let index = 0; index < target; index += 1) {
      const offset = (transposed ? index * lines + line : line * target + index) * 4;
      if (ratio > 1) {
        const start = index * ratio;
        const end = start + ratio;
        const last = Math.min(from, Math.ceil(end));
        for (let channel = 0; channel < 4; channel += 1) {
          let sum = 0;
          for (let position = Math.floor(start); position < last; position += 1) {
            const overlap = Math.min(end, position + 1) - Math.max(start, position);
            if (overlap > 0) sum += read(line, position, channel) * overlap;
          }
          out[offset + channel] = sum / ratio;
        }
      } else {
        const center = clamp((index + 0.5) * ratio - 0.5, 0, from - 1);
        const p0 = Math.floor(center);
        const p1 = Math.min(from - 1, p0 + 1);
        const f = center - p0;
        for (let channel = 0; channel < 4; channel += 1) {
          out[offset + channel] = read(line, p0, channel) * (1 - f) + read(line, p1, channel) * f;
        }
      }
    }
  }
  return out;
}
