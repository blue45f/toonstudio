/**
 * 촉 × 질감 타일 — 도장 하나의 자국을 그릴 때 만든다.
 *
 * 파일 참조 경로(`composeStudioBrushR8TipPaperAlphaMap`)는 계획할 때 도장마다 촉 크기(대개 128칸)의 Float32 그림을
 * 만들어 획이 끝날 때까지 들고 있다. 그래서 16px 브러시도 도장 하나에 1.7~2ms 를 쓰고, 16MiB 예산 때문에 256번째
 * 도장에서 획이 거절된다. 여기서는 두 가지를 바꾼다.
 * - 자국은 입력만 적어 두고 `alphas`를 읽는 순간 만든다. 획이 길어도 계획이 들고 있는 그림은 없다.
 * - 해상도는 촉이 아니라 도장 크기에서 정한다. 작은 도장은 빨라지고 큰 도장은 질감이 촉 해상도에 뭉개지지 않는다.
 *
 * 캔버스에 고정한 질감은 종이다: 모든 획이 문서의 같은 자리에서 같은 무늬를 만난다. 획마다 위치를 섞으면 겹쳐 칠한 면에서
 * 무늬가 사라진다. 획에 고정한 질감만 획마다 다른 자리에서 시작한다.
 */

import { deferStudioBrushTipAlphaMap, studioBrushTipAlphasAt } from "./studio-brush-deferred-alpha-map";
import { STUDIO_BRUSH_GRAIN_TILE_CELLS, type StudioBrushGrainTileTexels } from "./studio-brush-grain-tile";
import { resolveStudioBrushGrainMovementAnchor } from "./studio-brush-grain-movement";
import { isStudioValueDeeplyFrozen, mixedUnit } from "./studio-brush-r8-grain-runtime";
import { applyStudioBrushTextureV1, studioBrushTextureIsPlainMultiplyV1 } from "./studio-brush-texture-combine";
import { STUDIO_BRUSH_TIP_ALPHA_MAP_SIZE_RANGE, type StudioBrushTipAlphaMap } from "./studio-brush-tip-stamp";

import type { NormalizedStudioBrushGrainSettings } from "./studio-brush-material-dynamics";

const MAP_TEXELS_PER_PIXEL = 2, SMALLEST_MAP_SIZE = 16, TAU = Math.PI * 2;
const PHASE_QUANTIZATION = 16_384, ANGLE_QUANTIZATION = 65_536;
const COMPOSED_ALPHA_LRU_LIMIT = 64;
const TEXTURE_KEY_CACHE = new WeakMap<object, string>();
function textureKeyOf(t: object): string {
  if (!isStudioValueDeeplyFrozen(t)) return JSON.stringify(t);
  let k = TEXTURE_KEY_CACHE.get(t);
  if (k === undefined) { k = JSON.stringify(t); TEXTURE_KEY_CACHE.set(t, k); }
  return k;
}

interface GrainMipLevel {
  readonly width: number;
  readonly height: number;
  readonly texels: Uint8Array;
}

const TILE_MIP_CACHE = new WeakMap<StudioBrushGrainTileTexels, readonly GrainMipLevel[]>();
const COMPOSED_ALPHA_CACHE = new Map<string, Float32Array>();
let composedCacheHits = 0;
let composedCacheMisses = 0;
let composedBufferAllocations = 0;

/** 질감 타일 합성 캐시 통계를 반환한다. */
export function studioBrushGrainCompositionCacheStats(): Readonly<{
  entries: number;
  hits: number;
  misses: number;
  bufferAllocations: number;
}> {
  return Object.freeze({
    entries: COMPOSED_ALPHA_CACHE.size,
    hits: composedCacheHits,
    misses: composedCacheMisses,
    bufferAllocations: composedBufferAllocations,
  });
}

/** 테스트 격리 및 메모리 해제용 질감 합성 캐시 초기화. */
export function clearStudioBrushGrainCompositionCache(): void {
  COMPOSED_ALPHA_CACHE.clear();
  composedCacheHits = 0;
  composedCacheMisses = 0;
  composedBufferAllocations = 0;
}

function storeComposedAlphaCache(revKey: string, alphas: Float32Array): void {
  if (COMPOSED_ALPHA_CACHE.size >= COMPOSED_ALPHA_LRU_LIMIT) {
    const oldestKey = COMPOSED_ALPHA_CACHE.keys().next().value;
    // 퇴출된 버퍼는 호출자가 보관 중일 수 있으므로 재사용·덮어쓰기하지 않고 GC에 맡긴다.
    if (oldestKey !== undefined) COMPOSED_ALPHA_CACHE.delete(oldestKey);
  }
  COMPOSED_ALPHA_CACHE.set(revKey, alphas);
}

/** 다운샘플링 시 앨리어싱·깜빡임을 막는 주기 박스필터 밉맵 피라미드(동결 타일당 1회 생성). */
function resolveGrainMipPyramid(tile: StudioBrushGrainTileTexels): readonly GrainMipLevel[] {
  const cacheable = Object.isFrozen(tile);
  if (cacheable) {
    const cached = TILE_MIP_CACHE.get(tile);
    if (cached) return cached;
  }
  const levels: GrainMipLevel[] = [{ width: tile.width, height: tile.height, texels: tile.texels }];
  let curW = tile.width, curH = tile.height, cur = tile.texels;
  while (curW > 1 || curH > 1) {
    const nextW = Math.max(1, curW >> 1);
    const nextH = Math.max(1, curH >> 1);
    const next = new Uint8Array(nextW * nextH);
    const stepX = curW / nextW, stepY = curH / nextH;
    for (let y = 0; y < nextH; y += 1) {
      const y0 = Math.floor(y * stepY) % curH;
      const y1 = (y0 + (curH > 1 ? 1 : 0)) % curH;
      const row0 = y0 * curW, row1 = y1 * curW;
      for (let x = 0; x < nextW; x += 1) {
        const x0 = Math.floor(x * stepX) % curW;
        const x1 = (x0 + (curW > 1 ? 1 : 0)) % curW;
        next[y * nextW + x] = (cur[row0 + x0]! + cur[row0 + x1]! + cur[row1 + x0]! + cur[row1 + x1]! + 2) >> 2;
      }
    }
    levels.push({ width: nextW, height: nextH, texels: next });
    curW = nextW; curH = nextH; cur = next;
  }
  if (cacheable) TILE_MIP_CACHE.set(tile, levels);
  return levels;
}

export interface StudioBrushGrainTileDab {
  readonly tip: StudioBrushTipAlphaMap;
  readonly tile: StudioBrushGrainTileTexels;
  readonly grain: NormalizedStudioBrushGrainSettings;
  readonly centerX: number;
  readonly centerY: number;
  readonly radiusX: number;
  readonly radiusY: number;
  readonly angleRadians: number;
  readonly strokeOriginX: number;
  readonly strokeOriginY: number;
  readonly strokeSeed: number;
  readonly erasing: boolean;
}

/** 문서 1px 에 두 칸 이상을 쓰는 가장 작은 2의 거듭제곱. 촉 그림의 상한(256칸)을 넘지 않는다. */
export function studioBrushDabMapSize(radiusX: number, radiusY: number): number {
  const wanted = 2 * Math.max(radiusX, radiusY) * MAP_TEXELS_PER_PIXEL;
  let size = SMALLEST_MAP_SIZE;
  while (size < wanted && size < STUDIO_BRUSH_TIP_ALPHA_MAP_SIZE_RANGE.max) size *= 2;
  return size;
}

function wrap(index: number, size: number): number {
  const rest = index % size;
  return rest < 0 ? rest + size : rest;
}

function wrapFloat(value: number, period: number): number {
  const rest = value % period;
  return rest < 0 ? rest + period : rest;
}

function sampleMipBilinear(level: GrainMipLevel, u: number, v: number): number {
  const { texels, width, height } = level;
  const left = Math.floor(u), top = Math.floor(v), tx = u - left, ty = v - top;
  const x0 = wrap(left, width), x1 = x0 + 1 === width ? 0 : x0 + 1;
  const y0 = wrap(top, height) * width, y1 = y0 + width === texels.length ? 0 : y0 + width;
  const upper = texels[y0 + x0]! * (1 - tx) + texels[y0 + x1]! * tx;
  const lower = texels[y1 + x0]! * (1 - tx) + texels[y1 + x1]! * tx;
  return upper * (1 - ty) + lower * ty;
}

interface DabPhaseSpec {
  readonly originU: number;
  readonly originV: number;
  readonly colStepU: number;
  readonly colStepV: number;
  readonly rowStepU: number;
  readonly rowStepV: number;
  readonly footprintTexels: number;
  readonly texture: NormalizedStudioBrushGrainSettings["texture"] | null;
  readonly plainZero: boolean;
  readonly rolling: boolean;
}

function resolveDabPhaseSpec(dab: StudioBrushGrainTileDab, size: number): DabPhaseSpec {
  const { grain, radiusX, radiusY, tile: { width, height } } = dab;
  const anchor = resolveStudioBrushGrainMovementAnchor(grain, dab.centerX, dab.centerY, dab.strokeOriginX, dab.strokeOriginY);
  const anchorX = anchor.space === "stroke-fixed" ? anchor.strokeOriginX ?? 0 : 0;
  const anchorY = anchor.space === "stroke-fixed" ? anchor.strokeOriginY ?? 0 : 0;
  const phaseSeed = grain.space === "stroke-fixed" ? ((dab.strokeSeed >>> 0) ^ grain.seed) >>> 0 : null;
  const phaseU = phaseSeed === null ? 0 : mixedUnit(phaseSeed, 0x9e37_79b9) * width;
  const phaseV = phaseSeed === null ? 0 : mixedUnit(phaseSeed, 0x243f_6a88) * height;
  const texelsPerPixel = width / (grain.scale * STUDIO_BRUSH_GRAIN_TILE_CELLS);
  const cosine = Math.cos(dab.angleRadians) * texelsPerPixel, sine = Math.sin(dab.angleRadians) * texelsPerPixel;
  const stepX = (2 * radiusX) / size, stepY = (2 * radiusY) / size;
  const firstX = stepX / 2 - radiusX, firstY = stepY / 2 - radiusY;
  const originU = (dab.centerX - anchorX) * texelsPerPixel + firstX * cosine - firstY * sine + phaseU - 0.5;
  const originV = (dab.centerY - anchorY) * texelsPerPixel + firstX * sine + firstY * cosine + phaseV - 0.5;
  const texture = grain.texture && !(studioBrushTextureIsPlainMultiplyV1(grain.texture) && grain.texture.depth === grain.amount)
    ? grain.texture
    : null;
  return {
    originU,
    originV,
    colStepU: stepX * cosine,
    colStepV: stepX * sine,
    rowStepU: -stepY * sine,
    rowStepV: stepY * cosine,
    footprintTexels: Math.max(stepX, stepY) * texelsPerPixel,
    texture,
    plainZero: grain.amount <= 0 && texture === null,
    rolling: (grain.movement ?? 0) >= 1 && Number.isFinite(dab.centerX) && Number.isFinite(dab.centerY),
  };
}

function composeAlphas(dab: StudioBrushGrainTileDab, size: number, revKey: string | undefined): Float32Array {
  if (revKey !== undefined) {
    const hit = COMPOSED_ALPHA_CACHE.get(revKey);
    if (hit) {
      COMPOSED_ALPHA_CACHE.delete(revKey);
      COMPOSED_ALPHA_CACHE.set(revKey, hit);
      composedCacheHits += 1;
      return hit;
    }
  }
  composedCacheMisses += 1;
  const { grain, tile } = dab;
  const { texels, width, height } = tile;
  const tip = studioBrushTipAlphasAt(dab.tip, size);
  const spec = resolveDabPhaseSpec(dab, size);
  composedBufferAllocations += 1;
  const alphas = new Float32Array(size * size);
  const contrastGain = 1 + grain.contrast * 4, amount = grain.amount, inv255 = 1 / 255;

  if (spec.plainZero) {
    for (let i = 0; i < alphas.length; i += 1) {
      const a = tip[i]!;
      alphas[i] = a >= 1 ? 1 : a > 0 ? a : 0;
    }
    if (revKey !== undefined) storeComposedAlphaCache(revKey, alphas);
    return alphas;
  }

  const useMips = spec.footprintTexels > 1.05 && (width > 1 || height > 1);
  if (!useMips) {
    const texelsLen = texels.length;
    for (let row = 0; row < size; row += 1) {
      const rowU = spec.originU + row * spec.rowStepU, rowV = spec.originV + row * spec.rowStepV, rowOff = row * size;
      for (let column = 0; column < size; column += 1) {
        const index = rowOff + column, tipAlpha = tip[index]! >= 1 ? 1 : tip[index]!;
        if (!(tipAlpha > 0)) { alphas[index] = 0; continue; }
        const u = rowU + column * spec.colStepU, v = rowV + column * spec.colStepV;
        const left = Math.floor(u), top = Math.floor(v), tx = u - left, ty = v - top;
        const x0 = wrap(left, width), x1 = x0 + 1 === width ? 0 : x0 + 1;
        const y0 = wrap(top, height) * width, y1 = y0 + width === texelsLen ? 0 : y0 + width;
        const upper = texels[y0 + x0]! * (1 - tx) + texels[y0 + x1]! * tx, lower = texels[y1 + x0]! * (1 - tx) + texels[y1 + x1]! * tx;
        const raw = ((upper * (1 - ty) + lower * ty) * inv255 - 0.5) * contrastGain + 0.5;
        const pattern = raw <= 0 ? 0 : raw >= 1 ? 1 : raw;
        alphas[index] = spec.texture
          ? applyStudioBrushTextureV1(spec.texture, tipAlpha, pattern, dab.strokeSeed, 0, null, dab.erasing)
          : tipAlpha * (1 - amount * (1 - pattern));
      }
    }
  } else {
    const mips = resolveGrainMipPyramid(tile);
    const lod = Math.min(mips.length - 1, Math.max(0, Math.log2(spec.footprintTexels)));
    const idx0 = Math.floor(lod), idx1 = Math.min(mips.length - 1, idx0 + 1), frac = lod - idx0;
    const m0 = mips[idx0]!, m1 = mips[idx1]!;
    const s0U = m0.width / width, s0V = m0.height / height;
    const s1U = m1.width / width, s1V = m1.height / height;
    for (let row = 0; row < size; row += 1) {
      const rowU = spec.originU + row * spec.rowStepU, rowV = spec.originV + row * spec.rowStepV, rowOff = row * size;
      for (let column = 0; column < size; column += 1) {
        const index = rowOff + column, tipAlpha = tip[index]! >= 1 ? 1 : tip[index]!;
        if (!(tipAlpha > 0)) { alphas[index] = 0; continue; }
        const u = rowU + column * spec.colStepU + 0.5, v = rowV + column * spec.colStepV + 0.5;
        const v0 = sampleMipBilinear(m0, u * s0U - 0.5, v * s0V - 0.5);
        const sampled = frac > 1e-4 ? v0 * (1 - frac) + sampleMipBilinear(m1, u * s1U - 0.5, v * s1V - 0.5) * frac : v0;
        const raw = (sampled * inv255 - 0.5) * contrastGain + 0.5;
        const pattern = raw <= 0 ? 0 : raw >= 1 ? 1 : raw;
        alphas[index] = spec.texture
          ? applyStudioBrushTextureV1(spec.texture, tipAlpha, pattern, dab.strokeSeed, 0, null, dab.erasing)
          : tipAlpha * (1 - amount * (1 - pattern));
      }
    }
  }
  if (revKey !== undefined) storeComposedAlphaCache(revKey, alphas);
  return alphas;
}

/**
 * 불변 촉·질감·감긴 위상 기준의 캐시 키.
 * - 캔버스 고정 굴리기(`movement >= 1` & `space !== "stroke-fixed"`)나 강도 0은 중심 좌표와 무관하게 같은 키를 재사용한다.
 * - 획 고정(`stroke-fixed`)이나 캔버스 고정 질감은 타일 주기로 감긴 실효 위상(`originU mod W`, `originV mod H`)과
 *   해당 시드를 키에 포함해 서로 다른 획 시드 충돌 없이 동일 위상 반복 시 캐시에 적중한다.
 */
function revisionOf(dab: StudioBrushGrainTileDab, size: number): string | undefined {
  if (dab.tip.revision === undefined) return undefined;
  const { grain, tile } = dab;
  const spec = resolveDabPhaseSpec(dab, size);
  if (spec.plainZero) return `tip-grain-tile-v2|${dab.tip.revision}|${size}|plain-zero`;
  const angleQ = Math.round(wrapFloat(dab.angleRadians, TAU) * ANGLE_QUANTIZATION);
  const phaseKey = spec.rolling && grain.space !== "stroke-fixed"
    ? "roll"
    : `${Math.round(wrapFloat(spec.originU, tile.width) * PHASE_QUANTIZATION)},${Math.round(wrapFloat(spec.originV, tile.height) * PHASE_QUANTIZATION)}`;
  const seedKey = grain.space === "stroke-fixed"
    ? `${dab.strokeSeed},${grain.seed}`
    : spec.texture
      ? `${dab.strokeSeed}`
      : "";
  return `tip-grain-tile-v2|${dab.tip.revision}|${tile.key}|${size}|${phaseKey}|${dab.radiusX}|${dab.radiusY}|${angleQ}|${grain.scale}|${grain.amount}|${grain.contrast}|${seedKey}|${spec.texture ? textureKeyOf(spec.texture) : ""}|${dab.erasing ? "erase" : ""}`;
}

/** 도장 하나의 자국. 만드는 데 드는 일은 `alphas`를 읽을 때까지 미룬다. */
export function deferStudioBrushGrainTileAlphaMap(dab: StudioBrushGrainTileDab): StudioBrushTipAlphaMap {
  const size = studioBrushDabMapSize(dab.radiusX, dab.radiusY);
  let cachedRev: string | undefined;
  let hasRev = false;
  const nameOf = (): string | undefined => {
    if (!hasRev) { cachedRev = revisionOf(dab, size); hasRev = true; }
    return cachedRev;
  };
  return deferStudioBrushTipAlphaMap(dab.tip, size, nameOf, () => composeAlphas(dab, size, nameOf()));
}
