/**
 * WASM 선형 메모리 뷰 캐시 · JS RGBA 스크래치 풀 · 지속형(persistent) WASM 선형 타일 풀.
 *
 * - `createWasmLinearMemoryViewCache`: `WebAssembly.Memory.buffer` 참조가 바뀔 때(`memory.grow`)만
 *   `Uint8Array` / `Float32Array` 뷰를 갱신해 매 커널 호출의 TypedArray 래퍼 할당과 이중 복사를 제거한다.
 * - `createRgbaScratchBufferPool`: 동일 바이트 크기의 JS `Uint8Array` 타일 버퍼를 재사용해 GC 부하를 줄인다.
 * - `createPersistentWasmTilePoolFromCoreBytes` / `createPersistentWasmTilePoolFromFastKernelsBytes`:
 *   레이어 타일을 WASM 선형 메모리에 상주시킨 채 다층 합성(`wasm_composite_tile_dirty_rect` 또는
 *   `toonstudio_composite_rgba_fixed_simd`)을 수행해 층간 JS↔WASM 복사를 0회로 줄인다.
 */

import { normalizeWasmArrayBuffer } from "./wasm64-cpu-tier";
import { createDualAddressWidthWasmAdapter } from "./wasm64-memory64-abi-adapter";
import type { TileBlendModeCode, WasmDirtyRect } from "./wasm64-hotpath-types";

export interface WasmLinearMemoryViewCache {
  readonly getU8: () => Uint8Array;
  readonly getF32: () => Float32Array;
  readonly getU32: () => Uint32Array;
  readonly writeU8: (ptr: number, src: Uint8Array | Uint8ClampedArray) => void;
  readonly writeF32: (ptr: number, src: Float32Array) => void;
  readonly writeU32: (ptr: number, src: Uint32Array) => void;
  readonly readU8Copy: (ptr: number, byteLen: number) => Uint8Array;
  readonly readU8Into: (
    ptr: number,
    byteLen: number,
    dst: Uint8Array | Uint8ClampedArray,
    dstOffset?: number,
  ) => void;
  readonly readF32Into: (ptr: number, elementCount: number, dst: Float32Array) => void;
  readonly writeDirtyRectPacked: (
    dstPtr: number,
    srcTile: Uint8Array | Uint8ClampedArray,
    tileWidth: number,
    dirty: WasmDirtyRect,
  ) => void;
  readonly readDirtyRectPackedInto: (
    srcPtr: number,
    dstTile: Uint8Array | Uint8ClampedArray,
    tileWidth: number,
    dirty: WasmDirtyRect,
  ) => void;
}

/**
 * `WebAssembly.Memory` 버퍼가 성장(`memory.grow`)하기 전까지 단일 전체 뷰를 재사용한다.
 */
export function createWasmLinearMemoryViewCache(
  memory: WebAssembly.Memory,
): WasmLinearMemoryViewCache {
  let cachedBuffer: ArrayBufferLike | null = null;
  let cachedU8: Uint8Array | null = null;
  let cachedF32: Float32Array | null = null;
  let cachedU32: Uint32Array | null = null;

  const syncBuffer = (): ArrayBufferLike => {
    const current = memory.buffer;
    if (current !== cachedBuffer) {
      cachedBuffer = current;
      cachedU8 = null;
      cachedF32 = null;
      cachedU32 = null;
    }
    return current;
  };

  const getU8 = (): Uint8Array => {
    const buf = syncBuffer();
    cachedU8 ??= new Uint8Array(buf);
    return cachedU8;
  };

  const getF32 = (): Float32Array => {
    const buf = syncBuffer();
    cachedF32 ??= new Float32Array(buf);
    return cachedF32;
  };

  const getU32 = (): Uint32Array => {
    const buf = syncBuffer();
    cachedU32 ??= new Uint32Array(buf);
    return cachedU32;
  };

  return {
    getU8,
    getF32,
    getU32,
    writeU8(ptr, src) {
      if (src.byteLength === 0) return;
      getU8().set(src, ptr);
    },
    writeF32(ptr, src) {
      if (src.length === 0) return;
      getF32().set(src, ptr >>> 2);
    },
    writeU32(ptr, src) {
      if (src.length === 0) return;
      getU32().set(src, ptr >>> 2);
    },
    readU8Copy(ptr, byteLen) {
      if (byteLen <= 0) return new Uint8Array(0);
      return getU8().slice(ptr, ptr + byteLen);
    },
    readU8Into(ptr, byteLen, dst, dstOffset = 0) {
      if (byteLen <= 0) return;
      dst.set(getU8().subarray(ptr, ptr + byteLen), dstOffset);
    },
    readF32Into(ptr, elementCount, dst) {
      if (elementCount <= 0) return;
      const start = ptr >>> 2;
      dst.set(getF32().subarray(start, start + elementCount));
    },
    writeDirtyRectPacked(dstPtr, srcTile, tileWidth, dirty) {
      const mem = getU8();
      const dirtyRowBytes = dirty.width * 4;
      const tileRowBytes = tileWidth * 4;
      const xOffset = dirty.x * 4;
      if (dirty.x === 0 && dirty.width === tileWidth) {
        const start = dirty.y * tileRowBytes;
        mem.set(srcTile.subarray(start, start + dirty.height * tileRowBytes), dstPtr);
        return;
      }
      let dstOffset = dstPtr;
      let srcRowStart = dirty.y * tileRowBytes + xOffset;
      for (let row = 0; row < dirty.height; row += 1) {
        mem.set(srcTile.subarray(srcRowStart, srcRowStart + dirtyRowBytes), dstOffset);
        srcRowStart += tileRowBytes;
        dstOffset += dirtyRowBytes;
      }
    },
    readDirtyRectPackedInto(srcPtr, dstTile, tileWidth, dirty) {
      const mem = getU8();
      const dirtyRowBytes = dirty.width * 4;
      const tileRowBytes = tileWidth * 4;
      const xOffset = dirty.x * 4;
      if (dirty.x === 0 && dirty.width === tileWidth) {
        const dstStart = dirty.y * tileRowBytes;
        dstTile.set(mem.subarray(srcPtr, srcPtr + dirty.height * tileRowBytes), dstStart);
        return;
      }
      let srcOffset = srcPtr;
      let dstRowStart = dirty.y * tileRowBytes + xOffset;
      for (let row = 0; row < dirty.height; row += 1) {
        dstTile.set(mem.subarray(srcOffset, srcOffset + dirtyRowBytes), dstRowStart);
        srcOffset += dirtyRowBytes;
        dstRowStart += tileRowBytes;
      }
    },
  };
}

export interface RgbaScratchBufferPoolStats {
  readonly pooledCount: number;
  readonly pooledBytes: number;
  readonly acquires: number;
  readonly hits: number;
  readonly allocations: number;
}

export interface RgbaScratchBufferPool {
  readonly acquire: (byteLen: number) => Uint8Array;
  readonly release: (buffer: Uint8Array) => void;
  readonly clear: () => void;
  readonly getStats: () => RgbaScratchBufferPoolStats;
}

/** 동일 길이 RGBA `Uint8Array` 타일 스크래치 버퍼를 상한 내에서 재사용한다. */
export function createRgbaScratchBufferPool(maxEntries = 16): RgbaScratchBufferPool {
  const cap = Math.max(1, Math.min(128, Math.floor(maxEntries)));
  const buckets = new Map<number, Uint8Array[]>();
  let pooledCount = 0;
  let pooledBytes = 0;
  let acquires = 0;
  let hits = 0;
  let allocations = 0;

  return {
    acquire(byteLen) {
      if (!Number.isInteger(byteLen) || byteLen < 0) {
        throw new RangeError(`유효하지 않은 스크래치 버퍼 크기예요: ${String(byteLen)}`);
      }
      acquires += 1;
      const bucket = buckets.get(byteLen);
      if (bucket && bucket.length > 0) {
        const reused = bucket.pop()!;
        pooledCount -= 1;
        pooledBytes -= byteLen;
        hits += 1;
        return reused;
      }
      allocations += 1;
      return new Uint8Array(byteLen);
    },
    release(buffer) {
      if (buffer.byteOffset !== 0 || buffer.byteLength !== buffer.buffer.byteLength) return;
      if (pooledCount >= cap) return;
      const byteLen = buffer.byteLength;
      let bucket = buckets.get(byteLen);
      if (!bucket) {
        bucket = [];
        buckets.set(byteLen, bucket);
      }
      bucket.push(buffer);
      pooledCount += 1;
      pooledBytes += byteLen;
    },
    clear() {
      buckets.clear();
      pooledCount = 0;
      pooledBytes = 0;
    },
    getStats: () => ({ pooledCount, pooledBytes, acquires, hits, allocations }),
  };
}

export type PersistentTilePoolEngineKind = "drawing-core-straight" | "fast-kernels-premul-simd";

export interface PersistentTileCompositeStep {
  readonly srcTileId: string;
  readonly blendMode?: TileBlendModeCode;
  readonly opacityU8?: number;
  readonly dirtyRect?: WasmDirtyRect;
}

export interface PersistentWasmTilePoolStats {
  readonly engine: PersistentTilePoolEngineKind;
  readonly addressBits: 64 | 32;
  readonly memory64Active: boolean;
  readonly residentTileCount: number;
  readonly residentBytes: number;
  readonly linearMemoryBytes: number;
  readonly compositeCalls: number;
  readonly zeroCopyResidentComposites: number;
}

export interface PersistentWasmTilePool {
  readonly allocateTile: (tileId: string, width: number, height: number) => void;
  readonly uploadTile: (
    tileId: string,
    rgba: Uint8Array | Uint8ClampedArray,
    width: number,
    height: number,
  ) => void;
  readonly clearTile: (tileId: string) => void;
  readonly compositeResidentTile: (
    dstTileId: string,
    srcTileId: string,
    options?: {
      readonly blendMode?: TileBlendModeCode;
      readonly opacityU8?: number;
      readonly dirtyRect?: WasmDirtyRect;
    },
  ) => number;
  readonly compositeTileStack: (
    dstTileId: string,
    steps: readonly PersistentTileCompositeStep[],
  ) => number;
  readonly readTileInto: (
    tileId: string,
    targetRgba: Uint8Array | Uint8ClampedArray,
  ) => void;
  readonly borrowTileView: (tileId: string) => Uint8Array;
  readonly releaseTile: (tileId: string) => boolean;
  readonly getStats: () => PersistentWasmTilePoolStats;
  readonly dispose: () => void;
}

interface ResidentTileSlot {
  ptr: number;
  capacity: number;
  width: number;
  height: number;
  byteLen: number;
}

interface BasePoolExports {
  readonly memory: WebAssembly.Memory;
  readonly wasm_alloc: (byteLen: number) => number;
  readonly wasm_free: (ptr: number, byteLen: number) => void;
}

interface CorePoolExports extends BasePoolExports {
  readonly wasm_composite_tile_dirty_rect: (
    dstPtr: number,
    srcPtr: number,
    tileWidth: number,
    tileHeight: number,
    dirtyX: number,
    dirtyY: number,
    dirtyWidth: number,
    dirtyHeight: number,
    blendMode: number,
    opacityU8: number,
  ) => number;
}

interface FastKernelsPoolExports extends BasePoolExports {
  readonly toonstudio_composite_rgba_fixed_simd: (
    dstPtr: number,
    srcPtr: number,
    pixelCount: number,
    blendMode: number,
    opacityU8: number,
  ) => number;
}

function buildPersistentTilePool(
  engine: PersistentTilePoolEngineKind,
  exportsObj: BasePoolExports,
  addressBits: 64 | 32,
  memory64Active: boolean,
  runComposite: (
    dst: ResidentTileSlot,
    src: ResidentTileSlot,
    blendMode: TileBlendModeCode,
    opacityU8: number,
    dirtyRect?: WasmDirtyRect,
  ) => number,
): PersistentWasmTilePool {
  const memCache = createWasmLinearMemoryViewCache(exportsObj.memory);
  const tiles = new Map<string, ResidentTileSlot>();
  let disposed = false;
  let residentBytes = 0;
  let compositeCalls = 0;
  let zeroCopyResidentComposites = 0;

  const assertLive = (): void => {
    if (disposed) throw new Error("해제된 PersistentWasmTilePool 인스턴스는 사용할 수 없어요");
  };

  const requireDims = (width: number, height: number): number => {
    if (!Number.isInteger(width) || !Number.isInteger(height) || width <= 0 || height <= 0) {
      throw new RangeError(`유효하지 않은 타일 크기예요: ${String(width)}x${String(height)}`);
    }
    const byteLen = width * height * 4;
    if (!Number.isSafeInteger(byteLen) || (addressBits === 32 && byteLen > 0x7fff_ffff)) {
      throw new RangeError(`타일 바이트 길이가 허용 범위를 초과했어요: ${String(byteLen)}`);
    }
    return byteLen;
  };

  const ensureTileSlot = (tileId: string, width: number, height: number): ResidentTileSlot => {
    assertLive();
    const byteLen = requireDims(width, height);
    const existing = tiles.get(tileId);
    if (existing) {
      if (existing.capacity >= byteLen) {
        existing.width = width;
        existing.height = height;
        existing.byteLen = byteLen;
        return existing;
      }
      exportsObj.wasm_free(existing.ptr, existing.capacity);
      residentBytes -= existing.capacity;
    }
    const ptr = exportsObj.wasm_alloc(byteLen);
    if (ptr <= 0) {
      if (existing) tiles.delete(tileId);
      throw new Error(`WASM 타일 풀 슬롯 할당 실패 (${String(byteLen)} B)`);
    }
    residentBytes += byteLen;
    const slot: ResidentTileSlot = { ptr, capacity: byteLen, width, height, byteLen };
    tiles.set(tileId, slot);
    return slot;
  };

  const requireSlot = (tileId: string): ResidentTileSlot => {
    assertLive();
    const slot = tiles.get(tileId);
    if (!slot) throw new RangeError(`등록되지 않은 타일 슬롯이에요: ${tileId}`);
    return slot;
  };

  const compositeResidentTile: PersistentWasmTilePool["compositeResidentTile"] = (
    dstTileId,
    srcTileId,
    options = {},
  ) => {
    if (dstTileId === srcTileId) {
      throw new RangeError("동일한 타일 슬롯을 소스와 대상으로 동시에 합성할 수 없어요");
    }
    const dst = requireSlot(dstTileId);
    const src = requireSlot(srcTileId);
    if (dst.width !== src.width || dst.height !== src.height) {
      throw new RangeError(
        `타일 해상도 불일치: dst=${dst.width}x${dst.height}, src=${src.width}x${src.height}`,
      );
    }
    const blendMode: TileBlendModeCode = options.blendMode ?? 0;
    const opacityU8 = Math.max(0, Math.min(255, Math.round(options.opacityU8 ?? 255)));
    compositeCalls += 1;
    zeroCopyResidentComposites += 1;
    if (opacityU8 === 0) return 0;
    const rc = runComposite(dst, src, blendMode, opacityU8, options.dirtyRect);
    if (rc < 0) throw new Error(`지속형 WASM 타일 합성 오류 코드: ${String(rc)}`);
    return rc;
  };

  return {
    allocateTile(tileId, width, height) {
      const slot = ensureTileSlot(tileId, width, height);
      memCache.getU8().fill(0, slot.ptr, slot.ptr + slot.byteLen);
    },
    uploadTile(tileId, rgba, width, height) {
      const byteLen = requireDims(width, height);
      if (rgba.byteLength !== byteLen) {
        throw new RangeError(`타일 업로드 길이 불일치: actual=${rgba.byteLength}, expected=${byteLen}`);
      }
      const slot = ensureTileSlot(tileId, width, height);
      memCache.writeU8(slot.ptr, rgba);
    },
    clearTile(tileId) {
      const slot = requireSlot(tileId);
      memCache.getU8().fill(0, slot.ptr, slot.ptr + slot.byteLen);
    },
    compositeResidentTile,
    compositeTileStack(dstTileId, steps) {
      let total = 0;
      for (const step of steps) {
        total += compositeResidentTile(dstTileId, step.srcTileId, step);
      }
      return total;
    },
    readTileInto(tileId, targetRgba) {
      const slot = requireSlot(tileId);
      if (targetRgba.byteLength !== slot.byteLen) {
        throw new RangeError(
          `타일 읽기 대상 길이 불일치: actual=${targetRgba.byteLength}, expected=${slot.byteLen}`,
        );
      }
      memCache.readU8Into(slot.ptr, slot.byteLen, targetRgba);
    },
    borrowTileView(tileId) {
      const slot = requireSlot(tileId);
      return memCache.getU8().subarray(slot.ptr, slot.ptr + slot.byteLen);
    },
    releaseTile(tileId) {
      assertLive();
      const slot = tiles.get(tileId);
      if (!slot) return false;
      exportsObj.wasm_free(slot.ptr, slot.capacity);
      residentBytes -= slot.capacity;
      tiles.delete(tileId);
      return true;
    },
    getStats: () => ({
      engine,
      addressBits,
      memory64Active,
      residentTileCount: tiles.size,
      residentBytes,
      linearMemoryBytes: disposed ? 0 : exportsObj.memory.buffer.byteLength,
      compositeCalls,
      zeroCopyResidentComposites,
    }),
    dispose() {
      if (disposed) return;
      disposed = true;
      for (const slot of tiles.values()) {
        exportsObj.wasm_free(slot.ptr, slot.capacity);
      }
      tiles.clear();
      residentBytes = 0;
    },
  };
}

/**
 * `studio-wasm64-drawing-core` `.wasm` (`wasm32` / `memory64`) 바이트로
 * 12종 W3C 블렌드 지속형 선형 타일 풀을 생성한다.
 */
export async function createPersistentWasmTilePoolFromCoreBytes(
  wasmBytes: Uint8Array | ArrayBuffer,
): Promise<PersistentWasmTilePool> {
  const buffer = normalizeWasmArrayBuffer(wasmBytes);
  const { instance } = await WebAssembly.instantiate(buffer, {});
  const raw = instance.exports;
  if (
    !(raw.memory instanceof WebAssembly.Memory) ||
    typeof raw.wasm_alloc !== "function" ||
    typeof raw.wasm_free !== "function" ||
    typeof raw.wasm_composite_tile_dirty_rect !== "function"
  ) {
    throw new Error("studio-wasm64-drawing-core 타일 풀 필수 export가 누락됐어요");
  }
  const dual = createDualAddressWidthWasmAdapter<CorePoolExports>(raw, {
    binaryBytes: new Uint8Array(buffer),
  });
  const e = dual.adaptedExports;
  return buildPersistentTilePool(
    "drawing-core-straight",
    e,
    dual.addressBits,
    dual.memory64Active,
    (dst, src, blendMode, opacityU8, dirtyRect) => {
      const dirty = dirtyRect ?? { x: 0, y: 0, width: dst.width, height: dst.height };
      if (
        !Number.isInteger(dirty.x) || !Number.isInteger(dirty.y) ||
        !Number.isInteger(dirty.width) || !Number.isInteger(dirty.height) ||
        dirty.x < 0 || dirty.y < 0 || dirty.width < 0 || dirty.height < 0 ||
        dirty.x + dirty.width > dst.width || dirty.y + dirty.height > dst.height
      ) {
        throw new RangeError(`유효하지 않은 dirtyRect 범위예요: (${dirty.x},${dirty.y},${dirty.width},${dirty.height})`);
      }
      if (dirty.width === 0 || dirty.height === 0) return 0;
      return e.wasm_composite_tile_dirty_rect(
        dst.ptr,
        src.ptr,
        dst.width >>> 0,
        dst.height >>> 0,
        dirty.x >>> 0,
        dirty.y >>> 0,
        dirty.width >>> 0,
        dirty.height >>> 0,
        blendMode,
        opacityU8,
      );
    },
  );
}

/**
 * `studio-wasm64-fast-kernels` `.wasm` (`wasm32` / `memory64`) 바이트로
 * 고정소수점 SIMD128 (`toonstudio_composite_rgba_fixed_simd`) 지속형 선형 타일 풀을 생성한다.
 */
export async function createPersistentWasmTilePoolFromFastKernelsBytes(
  wasmBytes: Uint8Array | ArrayBuffer,
): Promise<PersistentWasmTilePool> {
  const buffer = normalizeWasmArrayBuffer(wasmBytes);
  const { instance } = await WebAssembly.instantiate(buffer, {});
  const raw = instance.exports;
  if (
    !(raw.memory instanceof WebAssembly.Memory) ||
    typeof raw.wasm_alloc !== "function" ||
    typeof raw.wasm_free !== "function" ||
    typeof raw.toonstudio_composite_rgba_fixed_simd !== "function"
  ) {
    throw new Error("studio-wasm64-fast-kernels 고정소수점 SIMD 타일 합성 export가 누락됐어요");
  }
  const dual = createDualAddressWidthWasmAdapter<FastKernelsPoolExports>(raw, {
    binaryBytes: new Uint8Array(buffer),
  });
  const e = dual.adaptedExports;
  return buildPersistentTilePool(
    "fast-kernels-premul-simd",
    e,
    dual.addressBits,
    dual.memory64Active,
    (dst, src, blendMode, opacityU8) => {
      if (blendMode > 3) {
        throw new RangeError(
          `고정소수점 SIMD 합성기는 Normal(0)~Overlay(3)만 지원해요: blendMode=${String(blendMode)}`,
        );
      }
      return e.toonstudio_composite_rgba_fixed_simd(
        dst.ptr,
        src.ptr,
        (dst.width * dst.height) >>> 0,
        blendMode,
        opacityU8,
      );
    },
  );
}
