/**
 * WASM 선형 메모리 뷰 캐시 (`WebAssembly.Memory.buffer` 성장 시에만 TypedArray 뷰를 재구성).
 *
 * `studio-wasm64-drawing-tools-bridge.ts`의 초기 진입 그래프에서 `wasm64-tile-scratch-pool.ts`의
 * 무거운 타일 풀·CPU 티어 로더를 끌어오지 않도록 의존성 없는 독립 유틸리티로 분리한다.
 */

import type { WasmDirtyRect } from "./wasm64-hotpath-types";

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
      getF32().set(src, Math.trunc(ptr / 4));
    },
    writeU32(ptr, src) {
      if (src.length === 0) return;
      getU32().set(src, Math.trunc(ptr / 4));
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
      const start = Math.trunc(ptr / 4);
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
