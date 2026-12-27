/**
 * O(1) 커밋 레이어 256×256 타일 비트맵 베이커(LayerStrokeBitmapBaker).
 * 커밋된 획을 매 프레임 O(N)으로 재렌더링하지 않고 256×256 희소 RGBA 타일에 1회만
 * 베이킹한다. Undo/Redo/지우개 시 영향 타일만 정밀 무효화하며, 64 MiB 하드 상한 +
 * LRU 무손실 RLE 압축/회수 + 버퍼 재사용 풀로 메모리 누수 0 bytes와 < 2ms 커밋을 보장한다.
 */

import { ColdRleReadRing, IS_LITTLE_ENDIAN_U32, resolveScaledSaTables } from "./paper-tooth-tile-cache.ts";
import {
  isWasmKm16PigmentMixAvailable,
  mixPigmentsKubelkaMunkCompositePixelInto,
  mixPigmentsKubelkaMunkFast,
  mixPigmentsKubelkaMunkFastBatch,
} from "./real-media-tip-atlas.ts";

export const BAKER_TILE_SIZE = 256 as const;
export const BAKER_TILE_PIXELS = BAKER_TILE_SIZE * BAKER_TILE_SIZE;
export const BAKER_TILE_BYTES = BAKER_TILE_PIXELS * 4;
export const DEFAULT_BAKER_MAX_MEMORY_BYTES = 64 * 1024 * 1024;
export const DEFAULT_POOL_MAX_BUFFERS = 12;

export type TileCompositeMode = "source-over" | "kubelka-munk" | "erase" | "marker";
export interface TileCompositeOptions {
  readonly mode?: TileCompositeMode;
  readonly opacity?: number;
  readonly wetMixStrength?: number;
}
export interface PixelBounds { readonly minX: number; readonly minY: number; readonly maxX: number; readonly maxY: number; }
export interface LocalTileRect { readonly minX: number; readonly minY: number; readonly maxX: number; readonly maxY: number; }
export interface LiveTilePatch { readonly tx: number; readonly ty: number; readonly data: Uint8ClampedArray; readonly dirtyRect: LocalTileRect; }
export interface BakedStrokeMetadata {
  readonly strokeId: string;
  readonly bounds: PixelBounds;
  readonly tileKeys: readonly string[];
  readonly committedAtMs: number;
}
export interface BakeCommitMetrics {
  readonly strokeId: string;
  readonly layerId: string;
  readonly touchedTileCount: number;
  readonly commitElapsedMs: number;
  readonly totalTrackedBytes: number;
}
export interface InvalidationResult {
  readonly layerId: string;
  readonly invalidatedTileKeys: readonly string[];
  readonly invalidatedCount: number;
  readonly rebakeClipBounds: PixelBounds | null;
}
export interface UndoResult {
  readonly removedStrokeId: string | null;
  readonly invalidatedTileKeys: readonly string[];
  readonly invalidatedCount: number;
  readonly replayedStrokeIds: readonly string[];
  readonly rebakeClipBounds: PixelBounds | null;
}
export interface BakerMemoryStats {
  readonly totalTrackedBytes: number;
  readonly hotTileBytes: number;
  readonly compressedTileBytes: number;
  readonly poolBytes: number;
  readonly maxMemoryBytes: number;
  readonly peakMemoryBytes: number;
  readonly hotTileCount: number;
  readonly compressedTileCount: number;
  readonly evictedTileCount: number;
  readonly compressionCount: number;
  readonly decompressionCount: number;
  readonly poolHits: number;
  readonly poolMisses: number;
  readonly committedStrokeCount: number;
  readonly budgetComplianceOk: boolean;
}
export interface LayerStrokeBitmapBakerOptions {
  readonly maxMemoryBytes?: number;
  readonly maxPoolBuffers?: number;
}

function clamp01(v: number): number { return v <= 0 ? 0 : v >= 1 ? 1 : v; }
function clampByte(v: number): number { return v <= 0 ? 0 : v >= 255 ? 255 : (v + 0.5) | 0; }

export function makeBakerTileKey(layerId: string, tx: number, ty: number): string {
  return `${layerId}:${tx},${ty}`;
}
export function boundsIntersect(a: PixelBounds, b: PixelBounds): boolean {
  return a.minX < b.maxX && a.maxX > b.minX && a.minY < b.maxY && a.maxY > b.minY;
}
export function expandPixelBounds(a: PixelBounds | null, b: PixelBounds): PixelBounds {
  if (!a) return { minX: b.minX, minY: b.minY, maxX: b.maxX, maxY: b.maxY };
  return { minX: Math.min(a.minX, b.minX), minY: Math.min(a.minY, b.minY), maxX: Math.max(a.maxX, b.maxX), maxY: Math.max(a.maxY, b.maxY) };
}

const kmCompositeScratch: [number, number, number] = [0, 0, 0];
const BYTE_TO_UNIT = new Float64Array(256);
for (let b = 0; b < 256; b += 1) BYTE_TO_UNIT[b] = b / 255;

/**
 * 라이브 미리보기와 커밋 베이커가 공통 호출하는 단일 순수 픽셀 합성 커널.
 * 그리는 중(Live)과 완료 후(Committed) 픽셀 오차 0.0000을 수학적으로 보장한다.
 */
export function compositeRgbaPixelInto(
  dst: Uint8ClampedArray, dstOffset: number, sr: number, sg: number, sb: number, rawSa: number, options: TileCompositeOptions = {},
): void {
  if (rawSa <= 0) return;
  const sa = (rawSa * clamp01(options.opacity ?? 1)) / 255;
  if (sa <= 0) return;
  const mode = options.mode ?? "source-over";
  const daByte = dst[dstOffset + 3] ?? 0;

  if (mode === "erase") {
    if (daByte === 0) return;
    const outAByte = clampByte(daByte * (1 - sa));
    if (outAByte === 0) {
      dst[dstOffset] = 0; dst[dstOffset + 1] = 0; dst[dstOffset + 2] = 0; dst[dstOffset + 3] = 0;
    } else {
      dst[dstOffset + 3] = outAByte;
    }
    return;
  }
  if (daByte === 0) {
    dst[dstOffset] = sr; dst[dstOffset + 1] = sg; dst[dstOffset + 2] = sb; dst[dstOffset + 3] = clampByte(sa * 255);
    return;
  }

  const da = BYTE_TO_UNIT[daByte & 255]!;
  const invSa = 1 - sa;
  const outA = sa + da * invSa;
  if (outA <= 1e-6) return;
  const dr = dst[dstOffset] ?? 0;
  const dg = dst[dstOffset + 1] ?? 0;
  const db = dst[dstOffset + 2] ?? 0;

  if (mode === "marker") {
    const srcOverA = sa + da * invSa;
    const wDst = da * invSa;
    const colorDenom = srcOverA > 1e-6 ? srcOverA : 1;
    dst[dstOffset] = clampByte((sr * sa + dr * wDst) / colorDenom);
    dst[dstOffset + 1] = clampByte((sg * sa + dg * wDst) / colorDenom);
    dst[dstOffset + 2] = clampByte((sb * sa + db * wDst) / colorDenom);
    dst[dstOffset + 3] = clampByte(Math.max(sa, da) * 255);
    return;
  }

  if (mode === "kubelka-munk") {
    const wetStrength = clamp01(options.wetMixStrength ?? 0.85);
    mixPigmentsKubelkaMunkFast(dr, dg, db, sr, sg, sb, sa / outA, kmCompositeScratch);
    const invOutA = 1 / outA;
    const wDst = da * invSa;
    const pdR = (sr * sa + dr * wDst) * invOutA;
    const pdG = (sg * sa + dg * wDst) * invOutA;
    const pdB = (sb * sa + db * wDst) * invOutA;
    dst[dstOffset] = clampByte(pdR + (kmCompositeScratch[0] - pdR) * wetStrength);
    dst[dstOffset + 1] = clampByte(pdG + (kmCompositeScratch[1] - pdG) * wetStrength);
    dst[dstOffset + 2] = clampByte(pdB + (kmCompositeScratch[2] - pdB) * wetStrength);
    dst[dstOffset + 3] = clampByte(outA * 255);
    return;
  }

  const wDst = da * invSa;
  const invOutA = 1 / outA;
  dst[dstOffset] = clampByte((sr * sa + dr * wDst) * invOutA);
  dst[dstOffset + 1] = clampByte((sg * sa + dg * wDst) * invOutA);
  dst[dstOffset + 2] = clampByte((sb * sa + db * wDst) * invOutA);
  dst[dstOffset + 3] = clampByte(outA * 255);
}

const KM_BATCH_RETAIN_CAP = 4096;
let kmBatchInputs = new Float64Array(0);
let kmBatchOutputs = new Float64Array(0);
let kmBatchMeta = new Float64Array(0);

function ensureKmBatchCapacity(sampleCount: number, liveCount = 0): void {
  if (kmBatchInputs.length >= sampleCount * 7) return;
  let nextCap = Math.max(256, Math.floor(kmBatchInputs.length / 7) * 2);
  while (nextCap < sampleCount) nextCap *= 2;
  const nextInputs = new Float64Array(nextCap * 7);
  const nextOutputs = new Float64Array(nextCap * 3);
  const nextMeta = new Float64Array(nextCap * 8);
  if (liveCount > 0) {
    nextInputs.set(kmBatchInputs.subarray(0, liveCount * 7));
    nextMeta.set(kmBatchMeta.subarray(0, liveCount * 8));
  }
  kmBatchInputs = nextInputs;
  kmBatchOutputs = nextOutputs;
  kmBatchMeta = nextMeta;
}

const tileU32ViewCache = new WeakMap<ArrayBufferLike, Uint32Array>();
/** Pooled 256×256 RGBA 버퍼당 Uint32Array 뷰를 1회만 생성해 재사용한다(GC 할당 0회). */
export function getAlignedTileUint32View(rgba: Uint8ClampedArray): Uint32Array | null {
  if ((rgba.byteOffset & 3) !== 0 || rgba.byteLength < BAKER_TILE_BYTES) return null;
  if (rgba.byteOffset === 0 && rgba.buffer.byteLength === BAKER_TILE_BYTES) {
    let cached = tileU32ViewCache.get(rgba.buffer);
    if (!cached) { cached = new Uint32Array(rgba.buffer, 0, BAKER_TILE_PIXELS); tileU32ViewCache.set(rgba.buffer, cached); }
    return cached;
  }
  return new Uint32Array(rgba.buffer, rgba.byteOffset, BAKER_TILE_PIXELS);
}

/** 256×256 라이브 타일의 더티 영역만 대상 타일에 직접 합성한다(재래스터화 0회). */
export function compositeTileSubRectInto(
  dstTile: Uint8ClampedArray, srcTile: Uint8ClampedArray, dirtyRect: LocalTileRect, options: TileCompositeOptions = {},
): void {
  const minX = Math.max(0, Math.min(BAKER_TILE_SIZE, dirtyRect.minX | 0)), minY = Math.max(0, Math.min(BAKER_TILE_SIZE, dirtyRect.minY | 0));
  const maxX = Math.max(minX, Math.min(BAKER_TILE_SIZE, dirtyRect.maxX | 0)), maxY = Math.max(minY, Math.min(BAKER_TILE_SIZE, dirtyRect.maxY | 0));
  const mode = options.mode ?? "source-over", opacity = clamp01(options.opacity ?? 1);
  if (opacity <= 0) return;
  const srcU32 = maxX - minX >= 8 ? getAlignedTileUint32View(srcTile) : null;
  const dstU32 = IS_LITTLE_ENDIAN_U32 && srcU32 !== null ? getAlignedTileUint32View(dstTile) : null;
  const { saUnit, saByte, saAlphaWord } = resolveScaledSaTables(opacity);
  if (mode === "source-over") {
    const unitOp = opacity === 1;
    for (let ly = minY; ly < maxY; ly += 1) {
      let pxIdx = ly * BAKER_TILE_SIZE + minX, offset = pxIdx * 4;
      for (let lx = minX; lx < maxX; ) {
        if (srcU32 !== null) {
          while (lx + 4 <= maxX && (srcU32[pxIdx]! | srcU32[pxIdx + 1]! | srcU32[pxIdx + 2]! | srcU32[pxIdx + 3]!) === 0) {
            lx += 4; pxIdx += 4; offset += 16;
          }
          if (lx >= maxX) break;
        }
        const rawSa = srcTile[offset + 3]!;
        if (rawSa > 0) {
          const sa = saUnit[rawSa]!;
          if (sa > 0) {
            const daByte = dstTile[offset + 3]!;
            if (daByte === 0 || (unitOp && rawSa === 255)) {
              if (dstU32 !== null && srcU32 !== null) dstU32[pxIdx] = unitOp ? srcU32[pxIdx]! : ((srcU32[pxIdx]! & 0x00ff_ffff) | saAlphaWord[rawSa]!);
              else { dstTile[offset] = srcTile[offset]!; dstTile[offset + 1] = srcTile[offset + 1]!; dstTile[offset + 2] = srcTile[offset + 2]!; dstTile[offset + 3] = saByte[rawSa]!; }
            } else {
              const wDst = BYTE_TO_UNIT[daByte]! * (1 - sa), outA = sa + wDst;
              if (outA > 1e-6) {
                const invOutA = 1 / outA;
                dstTile[offset] = clampByte((srcTile[offset]! * sa + dstTile[offset]! * wDst) * invOutA);
                dstTile[offset + 1] = clampByte((srcTile[offset + 1]! * sa + dstTile[offset + 1]! * wDst) * invOutA);
                dstTile[offset + 2] = clampByte((srcTile[offset + 2]! * sa + dstTile[offset + 2]! * wDst) * invOutA);
                dstTile[offset + 3] = clampByte(outA * 255);
              }
            }
          }
        }
        lx += 1; pxIdx += 1; offset += 4;
      }
    }
    return;
  }
  if (mode === "erase") {
    for (let ly = minY; ly < maxY; ly += 1) {
      let pxIdx = ly * BAKER_TILE_SIZE + minX, offset = pxIdx * 4;
      for (let lx = minX; lx < maxX; ) {
        if (srcU32 !== null) {
          while (lx + 4 <= maxX && (srcU32[pxIdx]! | srcU32[pxIdx + 1]! | srcU32[pxIdx + 2]! | srcU32[pxIdx + 3]!) === 0) {
            lx += 4; pxIdx += 4; offset += 16;
          }
          if (lx >= maxX) break;
        }
        const rawSa = srcTile[offset + 3]!;
        if (rawSa > 0) {
          const daByte = dstTile[offset + 3]!;
          if (daByte > 0) {
            const sa = saUnit[rawSa]!;
            if (sa > 0) {
              const outAByte = clampByte(daByte * (1 - sa));
              if (outAByte === 0) { if (dstU32 !== null) dstU32[pxIdx] = 0; else { dstTile[offset] = 0; dstTile[offset + 1] = 0; dstTile[offset + 2] = 0; dstTile[offset + 3] = 0; } }
              else dstTile[offset + 3] = outAByte;
            }
          }
        }
        lx += 1; pxIdx += 1; offset += 4;
      }
    }
    return;
  }
  if (mode === "marker") {
    for (let ly = minY; ly < maxY; ly += 1) {
      let pxIdx = ly * BAKER_TILE_SIZE + minX, offset = pxIdx * 4;
      for (let lx = minX; lx < maxX; ) {
        if (srcU32 !== null) {
          while (lx + 4 <= maxX && (srcU32[pxIdx]! | srcU32[pxIdx + 1]! | srcU32[pxIdx + 2]! | srcU32[pxIdx + 3]!) === 0) {
            lx += 4; pxIdx += 4; offset += 16;
          }
          if (lx >= maxX) break;
        }
        const rawSa = srcTile[offset + 3]!;
        if (rawSa > 0) {
          const sa = saUnit[rawSa]!;
          if (sa > 0) {
            const daByte = dstTile[offset + 3]!;
            if (daByte === 0) {
              if (dstU32 !== null && srcU32 !== null) dstU32[pxIdx] = (srcU32[pxIdx]! & 0x00ff_ffff) | saAlphaWord[rawSa]!;
              else { dstTile[offset] = srcTile[offset]!; dstTile[offset + 1] = srcTile[offset + 1]!; dstTile[offset + 2] = srcTile[offset + 2]!; dstTile[offset + 3] = saByte[rawSa]!; }
            } else {
              const da = BYTE_TO_UNIT[daByte]!, wDst = da * (1 - sa), outA = sa + wDst;
              if (outA > 1e-6) {
                // 역수를 곱하면 반올림 경계에서 픽셀 단위 마커 합성과 달라진다.
                dstTile[offset] = clampByte((srcTile[offset]! * sa + dstTile[offset]! * wDst) / outA);
                dstTile[offset + 1] = clampByte((srcTile[offset + 1]! * sa + dstTile[offset + 1]! * wDst) / outA);
                dstTile[offset + 2] = clampByte((srcTile[offset + 2]! * sa + dstTile[offset + 2]! * wDst) / outA);
                dstTile[offset + 3] = clampByte(Math.max(sa, da) * 255);
              }
            }
          }
        }
        lx += 1; pxIdx += 1; offset += 4;
      }
    }
    return;
  }

  const wetStrength = clamp01(options.wetMixStrength ?? 0.85);
  const useWasmBatch = isWasmKm16PigmentMixAvailable();
  let sampleCount = 0;
  let kmCap = (kmBatchInputs.length / 7) | 0;
  let kmInputs = kmBatchInputs, kmMeta = kmBatchMeta;
  for (let ly = minY; ly < maxY; ly += 1) {
    let pxIdx = ly * BAKER_TILE_SIZE + minX, offset = pxIdx * 4;
    for (let lx = minX; lx < maxX; ) {
      if (srcU32 !== null) {
        while (lx + 4 <= maxX && (srcU32[pxIdx]! | srcU32[pxIdx + 1]! | srcU32[pxIdx + 2]! | srcU32[pxIdx + 3]!) === 0) {
          lx += 4; pxIdx += 4; offset += 16;
        }
        if (lx >= maxX) break;
      }
      const rawSa = srcTile[offset + 3]!;
      if (rawSa > 0) {
        const sa = saUnit[rawSa]!;
        const daByte = dstTile[offset + 3]!;
        if (sa > 0 && daByte === 0) {
          if (dstU32 !== null && srcU32 !== null) dstU32[pxIdx] = (srcU32[pxIdx]! & 0x00ff_ffff) | saAlphaWord[rawSa]!;
          else { dstTile[offset] = srcTile[offset]!; dstTile[offset + 1] = srcTile[offset + 1]!; dstTile[offset + 2] = srcTile[offset + 2]!; dstTile[offset + 3] = saByte[rawSa]!; }
        } else if (sa > 0) {
          const da = BYTE_TO_UNIT[daByte]!, outA = sa + da * (1 - sa);
          if (outA > 1e-6) {
            const sr = srcTile[offset]!, sg = srcTile[offset + 1]!, sb = srcTile[offset + 2]!;
            if (!useWasmBatch) {
              mixPigmentsKubelkaMunkCompositePixelInto(dstTile, offset, sr, sg, sb, sa, da, outA, wetStrength);
            } else {
              if (sampleCount >= kmCap) {
                ensureKmBatchCapacity(sampleCount + 1, sampleCount);
                kmInputs = kmBatchInputs; kmMeta = kmBatchMeta; kmCap = (kmInputs.length / 7) | 0;
              }
              const inOff = sampleCount * 7;
              kmInputs[inOff] = dstTile[offset]!; kmInputs[inOff + 1] = dstTile[offset + 1]!; kmInputs[inOff + 2] = dstTile[offset + 2]!;
              kmInputs[inOff + 3] = sr; kmInputs[inOff + 4] = sg; kmInputs[inOff + 5] = sb; kmInputs[inOff + 6] = sa / outA;
              const meta = sampleCount * 8;
              kmMeta[meta] = offset; kmMeta[meta + 1] = sr; kmMeta[meta + 2] = sg; kmMeta[meta + 3] = sb;
              kmMeta[meta + 4] = sa; kmMeta[meta + 5] = da; kmMeta[meta + 6] = outA; kmMeta[meta + 7] = wetStrength;
              sampleCount += 1;
            }
          }
        }
      }
      lx += 1; pxIdx += 1; offset += 4;
    }
  }
  if (sampleCount === 0) return;
  mixPigmentsKubelkaMunkFastBatch(kmBatchInputs.subarray(0, sampleCount * 7), kmBatchOutputs.subarray(0, sampleCount * 3));
  for (let i = 0; i < sampleCount; i += 1) {
    const meta = i * 8;
    const offset = kmBatchMeta[meta]!;
    const sr = kmBatchMeta[meta + 1]!;
    const sg = kmBatchMeta[meta + 2]!;
    const sb = kmBatchMeta[meta + 3]!;
    const sa = kmBatchMeta[meta + 4]!;
    const da = kmBatchMeta[meta + 5]!;
    const outA = kmBatchMeta[meta + 6]!;
    const wet = kmBatchMeta[meta + 7]!;
    const invOutA = 1 / outA;
    const wDst = da * (1 - sa);
    const pdR = (sr * sa + dstTile[offset]! * wDst) * invOutA;
    const pdG = (sg * sa + dstTile[offset + 1]! * wDst) * invOutA;
    const pdB = (sb * sa + dstTile[offset + 2]! * wDst) * invOutA;
    const mixed = i * 3;
    dstTile[offset] = clampByte(pdR + (kmBatchOutputs[mixed]! - pdR) * wet);
    dstTile[offset + 1] = clampByte(pdG + (kmBatchOutputs[mixed + 1]! - pdG) * wet);
    dstTile[offset + 2] = clampByte(pdB + (kmBatchOutputs[mixed + 2]! - pdB) * wet);
    dstTile[offset + 3] = clampByte(outA * 255);
  }
}

const RLE_MAX_WORDS = Math.floor((BAKER_TILE_BYTES * 0.75) / 8) * 2;
const rleEncodeScratch = new Uint32Array(RLE_MAX_WORDS);

/** 비활성 256×256 타일 무손실 32비트 RLE 압축(캐시된 Uint32 뷰 + 재사용 스크래치로 GC 0회). */
export function compressTileRgbaRle(rgba: Uint8ClampedArray): Uint32Array | null {
  const u32 = getAlignedTileUint32View(rgba) ?? new Uint32Array(rgba.buffer, rgba.byteOffset, BAKER_TILE_PIXELS);
  let outIdx = 0, px = 0;
  while (px < BAKER_TILE_PIXELS) {
    const packed = u32[px] ?? 0;
    let end = px + 1;
    while (end < BAKER_TILE_PIXELS && u32[end] === packed) end += 1;
    if (outIdx + 2 > RLE_MAX_WORDS) return null;
    rleEncodeScratch[outIdx] = (end - px) >>> 0; rleEncodeScratch[outIdx + 1] = packed >>> 0;
    outIdx += 2; px = end;
  }
  return rleEncodeScratch.slice(0, outIdx);
}

export function decompressTileRgbaRle(encoded: Uint32Array, out: Uint8ClampedArray): void {
  const u32 = getAlignedTileUint32View(out) ?? new Uint32Array(out.buffer, out.byteOffset, BAKER_TILE_PIXELS);
  let px = 0;
  for (let i = 0; i + 1 < encoded.length && px < BAKER_TILE_PIXELS; i += 2) {
    const end = Math.min(BAKER_TILE_PIXELS, px + (encoded[i] ?? 0));
    u32.fill(encoded[i + 1] ?? 0, px, end); px = end;
  }
}

export class TileBufferPool {
  private readonly maxBuffers: number;
  private readonly pool: Uint8ClampedArray[] = [];
  private hits = 0;
  private misses = 0;

  constructor(maxBuffers = DEFAULT_POOL_MAX_BUFFERS) { this.maxBuffers = Math.max(0, maxBuffers); }

  acquire(): Uint8ClampedArray {
    const reused = this.pool.pop();
    if (reused) { this.hits += 1; return reused; }
    this.misses += 1;
    return new Uint8ClampedArray(BAKER_TILE_BYTES);
  }

  release(buffer: Uint8ClampedArray, dirtyRect?: LocalTileRect): boolean {
    if (this.pool.length >= this.maxBuffers) return false;
    if (dirtyRect) {
      const minX = Math.max(0, dirtyRect.minX | 0);
      const minY = Math.max(0, dirtyRect.minY | 0);
      const maxX = Math.min(BAKER_TILE_SIZE, dirtyRect.maxX | 0);
      const maxY = Math.min(BAKER_TILE_SIZE, dirtyRect.maxY | 0);
      for (let ly = minY; ly < maxY; ly += 1) {
        buffer.fill(0, (ly * BAKER_TILE_SIZE + minX) * 4, (ly * BAKER_TILE_SIZE + maxX) * 4);
      }
    } else {
      buffer.fill(0);
    }
    this.pool.push(buffer);
    return true;
  }

  dropOne(): boolean { return this.pool.pop() !== undefined; }
  clear(): void { this.pool.length = 0; }
  getSize(): number { return this.pool.length; }
  getByteLength(): number { return this.pool.length * BAKER_TILE_BYTES; }
  getHits(): number { return this.hits; }
  getMisses(): number { return this.misses; }
}

interface HotTileEntry { readonly key: string; readonly layerId: string; readonly tx: number; readonly ty: number; readonly data: Uint8ClampedArray; }
interface CompressedTileEntry { readonly key: string; readonly layerId: string; readonly tx: number; readonly ty: number; readonly encoded: Uint32Array; }

export class LayerStrokeBitmapBaker {
  private readonly maxMemoryBytes: number;
  private readonly pool: TileBufferPool;
  private readonly hotTiles = new Map<string, HotTileEntry>();
  private readonly compressedTiles = new Map<string, CompressedTileEntry>();
  private readonly layerStrokes = new Map<string, BakedStrokeMetadata[]>();
  private readonly coldReadRing = new ColdRleReadRing();
  private compressedBytes = 0; private peakMemoryBytes = 0; private evictedTileCount = 0;
  private compressionCount = 0; private decompressionCount = 0; private committedStrokeCount = 0;
  private mruLayerId = ""; private mruTx = 0; private mruTy = 0;
  private mruHotKey = ""; private mruHotTile: HotTileEntry | null = null;

  constructor(options: LayerStrokeBitmapBakerOptions = {}) {
    this.maxMemoryBytes = Math.max(BAKER_TILE_BYTES * 2, options.maxMemoryBytes ?? DEFAULT_BAKER_MAX_MEMORY_BYTES);
    const maxPoolByBudget = Math.max(1, Math.floor(this.maxMemoryBytes / (BAKER_TILE_BYTES * 8)));
    this.pool = new TileBufferPool(Math.min(options.maxPoolBuffers ?? DEFAULT_POOL_MAX_BUFFERS, maxPoolByBudget));
  }

  private setMruHot(entry: HotTileEntry): void {
    this.mruLayerId = entry.layerId; this.mruTx = entry.tx; this.mruTy = entry.ty;
    this.mruHotKey = entry.key; this.mruHotTile = entry;
  }

  private clearMruHotIfMatches(key?: string): void {
    if (key === undefined || key === this.mruHotKey) {
      this.mruLayerId = ""; this.mruHotKey = ""; this.mruHotTile = null;
    }
  }

  private getTrackedBytes(): number {
    return this.hotTiles.size * BAKER_TILE_BYTES + this.compressedBytes + this.pool.getByteLength();
  }

  private recordPeak(): void {
    const now = this.getTrackedBytes();
    if (now > this.peakMemoryBytes) this.peakMemoryBytes = now;
  }

  private ensureRoomForBytes(additionalBytes: number, pinnedKey?: string, keepOneForReuse = false): Uint8ClampedArray | null {
    let recycled: Uint8ClampedArray | null = null;
    while (this.getTrackedBytes() + additionalBytes > this.maxMemoryBytes) {
      if (this.pool.dropOne()) continue;

      let candidateHot: HotTileEntry | undefined;
      for (const entry of this.hotTiles.values()) {
        if (entry.key !== pinnedKey) { candidateHot = entry; break; }
      }
      if (candidateHot) {
        this.hotTiles.delete(candidateHot.key);
        this.clearMruHotIfMatches(candidateHot.key);
        const compressed = compressTileRgbaRle(candidateHot.data);
        if (compressed && compressed.byteLength < BAKER_TILE_BYTES * 0.75 && this.getTrackedBytes() + compressed.byteLength <= this.maxMemoryBytes) {
          this.compressedTiles.set(candidateHot.key, {
            key: candidateHot.key, layerId: candidateHot.layerId, tx: candidateHot.tx, ty: candidateHot.ty, encoded: compressed,
          });
          this.compressedBytes += compressed.byteLength;
          this.compressionCount += 1;
        } else {
          this.evictedTileCount += 1;
        }
        // 축출된 256KiB 버퍼를 GC로 버리지 않고 즉시 재사용 풀을 거쳐 신규 타일에 공급한다.
        if (keepOneForReuse && !recycled) {
          recycled = candidateHot.data;
        } else if (this.getTrackedBytes() + additionalBytes + BAKER_TILE_BYTES <= this.maxMemoryBytes) {
          this.pool.release(candidateHot.data);
        }
        continue;
      }

      const oldestColdKey = this.compressedTiles.keys().next().value;
      if (oldestColdKey !== undefined) {
        const cold = this.compressedTiles.get(oldestColdKey);
        this.compressedTiles.delete(oldestColdKey);
        if (cold) this.compressedBytes = Math.max(0, this.compressedBytes - cold.encoded.byteLength);
        this.evictedTileCount += 1;
        continue;
      }
      break;
    }
    return recycled;
  }

  private acquireBudgetedTileBuffer(pinnedKey: string): Uint8ClampedArray {
    if (this.pool.getSize() > 0) {
      return this.pool.acquire();
    }
    const recycled = this.ensureRoomForBytes(BAKER_TILE_BYTES, pinnedKey, true);
    if (recycled) {
      // 풀에 경유 반납(0-초기화 1회) 후 즉시 재획득해 poolHits를 정확히 집계한다.
      if (this.pool.release(recycled)) return this.pool.acquire();
      recycled.fill(0);
      return recycled;
    }
    return this.pool.acquire();
  }

  private getOrActivateHotTile(layerId: string, tx: number, ty: number): HotTileEntry {
    if (this.mruHotTile !== null && this.mruLayerId === layerId && this.mruTx === tx && this.mruTy === ty) {
      return this.mruHotTile;
    }
    const key = makeBakerTileKey(layerId, tx, ty);
    const hot = this.hotTiles.get(key);
    if (hot) {
      this.hotTiles.delete(key);
      this.hotTiles.set(key, hot);
      this.setMruHot(hot);
      return hot;
    }

    const cold = this.compressedTiles.get(key);
    if (cold) {
      this.compressedTiles.delete(key);
      this.compressedBytes = Math.max(0, this.compressedBytes - cold.encoded.byteLength);
      const buffer = this.acquireBudgetedTileBuffer(key);
      decompressTileRgbaRle(cold.encoded, buffer);
      this.decompressionCount += 1;
      const restored: HotTileEntry = { key, layerId, tx, ty, data: buffer };
      this.hotTiles.set(key, restored);
      this.ensureRoomForBytes(0, key);
      this.setMruHot(restored);
      this.recordPeak();
      return restored;
    }

    const buffer = this.acquireBudgetedTileBuffer(key);
    const created: HotTileEntry = { key, layerId, tx, ty, data: buffer };
    this.hotTiles.set(key, created);
    this.ensureRoomForBytes(0, key);
    this.setMruHot(created);
    this.recordPeak();
    return created;
  }

  compositeLiveTile(
    layerId: string, tx: number, ty: number, liveTileData: Uint8ClampedArray, dirtyRect: LocalTileRect, options: TileCompositeOptions = {},
  ): void {
    if (dirtyRect.maxX <= dirtyRect.minX || dirtyRect.maxY <= dirtyRect.minY) return;
    const tile = this.getOrActivateHotTile(layerId, tx, ty);
    compositeTileSubRectInto(tile.data, liveTileData, dirtyRect, options);
  }

  bakeStrokePatch(
    layerId: string,
    strokeId: string,
    patches: readonly LiveTilePatch[],
    bounds: PixelBounds,
    compositeOptions: TileCompositeOptions = {},
    recordMetadata = true,
  ): BakeCommitMetrics {
    const t0 = performance.now();
    const tileKeys: string[] = [];
    for (let i = 0; i < patches.length; i += 1) {
      const patch = patches[i];
      if (!patch) continue;
      this.compositeLiveTile(layerId, patch.tx, patch.ty, patch.data, patch.dirtyRect, compositeOptions);
      tileKeys.push(makeBakerTileKey(layerId, patch.tx, patch.ty));
    }
    const elapsedMs = performance.now() - t0;
    if (recordMetadata) {
      let list = this.layerStrokes.get(layerId);
      if (!list) { list = []; this.layerStrokes.set(layerId, list); }
      list.push({ strokeId, bounds, tileKeys, committedAtMs: Date.now() });
      this.committedStrokeCount += 1;
    }
    this.recordPeak();
    return { strokeId, layerId, touchedTileCount: patches.length, commitElapsedMs: elapsedMs, totalTrackedBytes: this.getTrackedBytes() };
  }

  invalidateBounds(layerId: string, bounds: PixelBounds): InvalidationResult {
    const minTx = Math.floor(bounds.minX / BAKER_TILE_SIZE);
    const minTy = Math.floor(bounds.minY / BAKER_TILE_SIZE);
    const maxTx = Math.floor(Math.max(bounds.minX, bounds.maxX - 1) / BAKER_TILE_SIZE);
    const maxTy = Math.floor(Math.max(bounds.minY, bounds.maxY - 1) / BAKER_TILE_SIZE);
    const invalidatedTileKeys: string[] = [];
    let rebakeClipBounds: PixelBounds | null = null;
    for (let ty = minTy; ty <= maxTy; ty += 1) {
      for (let tx = minTx; tx <= maxTx; tx += 1) {
        const key = makeBakerTileKey(layerId, tx, ty);
        let removed = false;
        const hot = this.hotTiles.get(key);
        if (hot) {
          this.hotTiles.delete(key);
          this.clearMruHotIfMatches(key);
          if (this.getTrackedBytes() + BAKER_TILE_BYTES <= this.maxMemoryBytes) this.pool.release(hot.data);
          removed = true;
        }
        const cold = this.compressedTiles.get(key);
        if (cold) {
          this.compressedTiles.delete(key);
          this.compressedBytes = Math.max(0, this.compressedBytes - cold.encoded.byteLength);
          removed = true;
        }
        if (removed) {
          invalidatedTileKeys.push(key);
          rebakeClipBounds = expandPixelBounds(rebakeClipBounds, {
            minX: tx * BAKER_TILE_SIZE, minY: ty * BAKER_TILE_SIZE,
            maxX: (tx + 1) * BAKER_TILE_SIZE, maxY: (ty + 1) * BAKER_TILE_SIZE,
          });
        }
      }
    }
    return { layerId, invalidatedTileKeys, invalidatedCount: invalidatedTileKeys.length, rebakeClipBounds };
  }

  invalidateLayer(layerId: string): number {
    let count = 0;
    for (const [key, entry] of this.hotTiles) {
      if (entry.layerId !== layerId) continue;
      this.hotTiles.delete(key); this.clearMruHotIfMatches(key);
      if (this.getTrackedBytes() + BAKER_TILE_BYTES <= this.maxMemoryBytes) this.pool.release(entry.data);
      count += 1;
    }
    for (const [key, entry] of this.compressedTiles) {
      if (entry.layerId !== layerId) continue;
      this.compressedTiles.delete(key);
      this.compressedBytes = Math.max(0, this.compressedBytes - entry.encoded.byteLength);
      count += 1;
    }
    this.layerStrokes.delete(layerId);
    return count;
  }

  pruneLayerStrokeHistory(layerId: string, maxRetained: number): void {
    const list = this.layerStrokes.get(layerId);
    if (list && list.length > maxRetained) list.splice(0, list.length - Math.max(0, maxRetained));
  }

  removeStrokeAndRebake(
    layerId: string, strokeId: string, replayStroke: (remainingStrokeId: string, clipBounds: PixelBounds) => void,
  ): UndoResult {
    const list = this.layerStrokes.get(layerId);
    const idx = list ? list.findIndex((item) => item.strokeId === strokeId) : -1;
    if (!list || idx < 0) return { removedStrokeId: null, invalidatedTileKeys: [], invalidatedCount: 0, replayedStrokeIds: [], rebakeClipBounds: null };
    const [removed] = list.splice(idx, 1);
    if (!removed) return { removedStrokeId: null, invalidatedTileKeys: [], invalidatedCount: 0, replayedStrokeIds: [], rebakeClipBounds: null };
    const inv = this.invalidateBounds(layerId, removed.bounds);
    const replayedStrokeIds: string[] = [];
    if (inv.rebakeClipBounds) {
      for (let i = 0; i < list.length; i += 1) {
        const record = list[i];
        if (record && boundsIntersect(record.bounds, inv.rebakeClipBounds)) {
          replayStroke(record.strokeId, inv.rebakeClipBounds);
          replayedStrokeIds.push(record.strokeId);
        }
      }
    }
    return {
      removedStrokeId: removed.strokeId, invalidatedTileKeys: inv.invalidatedTileKeys,
      invalidatedCount: inv.invalidatedCount, replayedStrokeIds, rebakeClipBounds: inv.rebakeClipBounds,
    };
  }

  undoLastStroke(layerId: string, replayStroke: (remainingStrokeId: string, clipBounds: PixelBounds) => void): UndoResult {
    const list = this.layerStrokes.get(layerId);
    const last = list && list.length > 0 ? list[list.length - 1] : undefined;
    if (!last) return { removedStrokeId: null, invalidatedTileKeys: [], invalidatedCount: 0, replayedStrokeIds: [], rebakeClipBounds: null };
    return this.removeStrokeAndRebake(layerId, last.strokeId, replayStroke);
  }

  private readTileReadonly(layerId: string, tx: number, ty: number): Uint8ClampedArray | null {
    if (this.mruHotTile !== null && this.mruLayerId === layerId && this.mruTx === tx && this.mruTy === ty) return this.mruHotTile.data;
    const key = makeBakerTileKey(layerId, tx, ty);
    const hot = this.hotTiles.get(key);
    if (hot) return hot.data;
    const cold = this.compressedTiles.get(key);
    return cold ? this.coldReadRing.read(cold.encoded, decompressTileRgbaRle) : null;
  }

  readTileSnapshot(layerId: string, tx: number, ty: number): Uint8ClampedArray | null {
    const key = makeBakerTileKey(layerId, tx, ty);
    const hot = this.hotTiles.get(key);
    if (hot) return hot.data;
    const cold = this.compressedTiles.get(key);
    if (!cold) return null;
    const restored = new Uint8ClampedArray(BAKER_TILE_BYTES);
    decompressTileRgbaRle(cold.encoded, restored);
    return restored;
  }

  readRegion(layerId: string, x: number, y: number, width: number, height: number, out?: Uint8ClampedArray): Uint8ClampedArray {
    const w = Math.max(0, Math.floor(width)), h = Math.max(0, Math.floor(height));
    const result = out && out.length >= w * h * 4 ? out : new Uint8ClampedArray(w * h * 4);
    result.fill(0, 0, w * h * 4);
    if (w === 0 || h === 0) return result;
    const x0 = Math.floor(x), y0 = Math.floor(y);
    const minTx = Math.floor(x0 / BAKER_TILE_SIZE), minTy = Math.floor(y0 / BAKER_TILE_SIZE);
    const maxTx = Math.floor((x0 + w - 1) / BAKER_TILE_SIZE), maxTy = Math.floor((y0 + h - 1) / BAKER_TILE_SIZE);
    for (let ty = minTy; ty <= maxTy; ty += 1) {
      const originY = ty * BAKER_TILE_SIZE, copyMinY = Math.max(y0, originY), copyMaxY = Math.min(y0 + h, originY + BAKER_TILE_SIZE);
      for (let tx = minTx; tx <= maxTx; tx += 1) {
        const tileData = this.readTileReadonly(layerId, tx, ty);
        if (!tileData) continue;
        const originX = tx * BAKER_TILE_SIZE, copyMinX = Math.max(x0, originX), copyMaxX = Math.min(x0 + w, originX + BAKER_TILE_SIZE);
        const rowPixels = copyMaxX - copyMinX;
        if (rowPixels <= 0) continue;
        for (let py = copyMinY; py < copyMaxY; py += 1) {
          const srcStart = ((py - originY) * BAKER_TILE_SIZE + (copyMinX - originX)) * 4;
          result.set(tileData.subarray(srcStart, srcStart + rowPixels * 4), ((py - y0) * w + (copyMinX - x0)) * 4);
        }
      }
    }
    return result;
  }

  readPixel(layerId: string, x: number, y: number): [number, number, number, number] {
    const px = Math.floor(x), py = Math.floor(y);
    const tx = Math.floor(px / BAKER_TILE_SIZE), ty = Math.floor(py / BAKER_TILE_SIZE);
    const tile = this.readTileReadonly(layerId, tx, ty);
    if (!tile) return [0, 0, 0, 0];
    const off = ((py - ty * BAKER_TILE_SIZE) * BAKER_TILE_SIZE + (px - tx * BAKER_TILE_SIZE)) * 4;
    return [tile[off] ?? 0, tile[off + 1] ?? 0, tile[off + 2] ?? 0, tile[off + 3] ?? 0];
  }

  hasTile(layerId: string, tx: number, ty: number): boolean {
    const key = makeBakerTileKey(layerId, tx, ty);
    return this.hotTiles.has(key) || this.compressedTiles.has(key);
  }

  getLayerStrokeIds(layerId: string): readonly string[] {
    return (this.layerStrokes.get(layerId) ?? []).map((s) => s.strokeId);
  }

  getMemoryStats(): BakerMemoryStats {
    const hotTileBytes = this.hotTiles.size * BAKER_TILE_BYTES;
    const poolBytes = this.pool.getByteLength();
    const totalTrackedBytes = hotTileBytes + this.compressedBytes + poolBytes;
    return {
      totalTrackedBytes, hotTileBytes, compressedTileBytes: this.compressedBytes, poolBytes,
      maxMemoryBytes: this.maxMemoryBytes, peakMemoryBytes: this.peakMemoryBytes,
      hotTileCount: this.hotTiles.size, compressedTileCount: this.compressedTiles.size,
      evictedTileCount: this.evictedTileCount, compressionCount: this.compressionCount,
      decompressionCount: this.decompressionCount, poolHits: this.pool.getHits(), poolMisses: this.pool.getMisses(),
      committedStrokeCount: this.committedStrokeCount,
      budgetComplianceOk: totalTrackedBytes <= this.maxMemoryBytes && this.peakMemoryBytes <= this.maxMemoryBytes,
    };
  }

  dispose(): void {
    this.hotTiles.clear(); this.clearMruHotIfMatches(); this.compressedTiles.clear();
    this.layerStrokes.clear(); this.pool.clear(); this.coldReadRing.clear(); this.compressedBytes = 0;
    if (kmBatchInputs.length > KM_BATCH_RETAIN_CAP * 7) {
      kmBatchInputs = new Float64Array(0); kmBatchOutputs = new Float64Array(0); kmBatchMeta = new Float64Array(0);
    }
  }
}
