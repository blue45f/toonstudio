/**
 * 10대 프로덕션 핫패스 공용 동기식 Rust WASM64/WASM32 가속 브리지 (`studio-wasm64-hotpath-accelerators`).
 *
 * - `wasm64-cached-runtime-slots.ts`와 순수 타입만 참조해 초기 진입 그래프(`check-studio-eager-graph`)를 보호한다.
 * - 확장 스위트(`extended-suite`)와 고속 커널(`fast-kernels`) 두 슬롯을 조회하며, 미예열·예외 시 `null` 반환(Fail-Closed).
 */

import {
  getCachedExtendedSuiteRuntimeSlot,
  getCachedFastKernelsExtRuntimeSlot,
  requestFastKernelsPrewarmAsync,
} from "./wasm64-cached-runtime-slots";
import type {
  StudioWasm64ExtendedSuiteRuntime,
  WasmFingerFabrikInput,
  WasmFingerFabrikResult,
  WasmLtLineartParams,
  WasmLtLineartResult,
} from "./wasm64-extended-suite-types";
import type {
  WasmCcdSpineIkInput,
  WasmCcdSpineIkResult,
  WasmTwoBoneIkInput,
  WasmTwoBoneIkResult,
} from "./wasm64-extended-suite-virtual-space";
import type { FastKernelsExtRuntime } from "./wasm64-fast-kernels-ext-loader";

export const POLYLINE_ERASE_FLAG_CLOSED = 1 << 0;
export const POLYLINE_ERASE_FLAG_TARGET = 1 << 1;
export const POLYLINE_ERASE_FLAG_REFER_OTHER = 1 << 2;
export const POLYLINE_ERASE_FLAG_SELF_INTERSECT = 1 << 3;

export const HALFTONE_ROT_PATTERN_CIRCLE = 0;
export const HALFTONE_ROT_PATTERN_LINE = 1;
export const HALFTONE_ROT_PATTERN_DIAMOND = 2;
export const HALFTONE_ROT_PATTERN_CROSS = 3;
export const HALFTONE_ROT_PATTERN_STAR = 4;
export const HALFTONE_ROT_FLAG_MONO = 1 << 3;
export const HALFTONE_ROT_FLAG_INVERT = 1 << 4;
export const HALFTONE_ROT_FLAG_ALPHA_MASK = 1 << 5;

export interface WasmPolylineEraseSpansResult {
  readonly keptSpans: Float32Array;
  readonly keptCount: number;
  readonly intersections: Float32Array;
  readonly intersectionCount: number;
  readonly stats: Uint32Array;
}

export interface WasmWebtoonDedupTilesResult {
  readonly summary: Uint32Array;
  readonly entriesU64: BigUint64Array;
}

export interface HotpathAcceleratorAvailability {
  readonly fastKernelsReady: boolean;
  readonly fastKernelsBackend: "wasm64" | "wasm32" | "js" | "cold";
  readonly extendedSuiteReady: boolean;
  readonly extendedSuiteAddressBits: 64 | 32 | 0;
}

type RawWasmFn = (...args: (number | bigint)[]) => number | bigint;

function getReadyFast(): FastKernelsExtRuntime | null {
  const rt = getCachedFastKernelsExtRuntimeSlot();
  if (!rt || rt.backend === "js") { requestFastKernelsPrewarmAsync(); return null; }
  return rt;
}

function getReadySuite(): StudioWasm64ExtendedSuiteRuntime | null { return getCachedExtendedSuiteRuntimeSlot(); }

const MAX_RETAINED_SUITE_RAW_SLAB_BYTES = 16 * 1024 * 1024;
interface SuiteRawSlabState {
  slabPtr: number; slabCap: number; busy: boolean; highWaterBytes: number;
  buf: ArrayBufferLike | null; u8: Uint8Array | null; u32: Uint32Array | null; f32: Float32Array | null; u64: BigUint64Array | null;
}
const suiteRawSlabPool = new WeakMap<object, SuiteRawSlabState>();
function syncRawViews(pool: SuiteRawSlabState, memory: WebAssembly.Memory): void {
  const cur = memory.buffer;
  if (cur !== pool.buf) { pool.buf = cur; pool.u8 = null; pool.u32 = null; pool.f32 = null; pool.u64 = null; }
}

function withSuiteRawAlloc<T>(
  suite: StudioWasm64ExtendedSuiteRuntime, fnName: string,
  fn: (memory: WebAssembly.Memory, ptrArg: (p: number) => number | bigint, alloc: (bytes: number, zeroFill?: boolean) => number, callI32: (...args: (number | bigint)[]) => number, views: SuiteRawSlabState) => T,
): T | null {
  if (suite.getMetadata().linearMemoryBytes === 0) return null;
  const exp = suite.getRawExports?.() as Record<string, unknown> | undefined;
  if (!exp || !(exp.memory instanceof WebAssembly.Memory) || typeof exp.wasm_alloc !== "function" || typeof exp.wasm_free !== "function" || typeof exp[fnName] !== "function") return null;
  const memory = exp.memory, isMem64 = suite.getMetadata().memory64Active;
  const rawAlloc = exp.wasm_alloc as (len: number | bigint) => number | bigint;
  const rawFree = exp.wasm_free as (ptr: number | bigint, len: number | bigint) => void;
  const targetFn = exp[fnName] as RawWasmFn;
  const ptrArg = (p: number): number | bigint => (isMem64 ? BigInt(p) : p >>> 0);
  const toSizeArg = (bytes: number): number | bigint => (isMem64 ? BigInt(bytes) : bytes >>> 0);
  let pool = suiteRawSlabPool.get(exp);
  if (!pool) {
    pool = { slabPtr: 0, slabCap: 0, busy: false, highWaterBytes: 0, buf: null, u8: null, u32: null, f32: null, u64: null };
    suiteRawSlabPool.set(exp, pool);
  }
  const useSlab = !pool.busy;
  if (useSlab) pool.busy = true;
  let slabCursor = 0;
  let frameBytes = 0;
  const heapAllocs: Array<[number, number]> = [];
  const alloc = (bytes: number, zeroFill = true): number => {
    const req = Math.max(16, bytes);
    const aligned = Math.ceil(req / 16) * 16;
    if (useSlab && aligned <= MAX_RETAINED_SUITE_RAW_SLAB_BYTES) {
      frameBytes += aligned;
      if (frameBytes <= MAX_RETAINED_SUITE_RAW_SLAB_BYTES && frameBytes > pool.highWaterBytes) {
        pool.highWaterBytes = frameBytes;
      }
      if (pool.slabPtr !== 0 && slabCursor + aligned <= pool.slabCap) {
        const ptr = pool.slabPtr + slabCursor;
        slabCursor += aligned;
        syncRawViews(pool, memory);
        const u8 = (pool.u8 ??= new Uint8Array(pool.buf!));
        if (zeroFill) u8.fill(0, ptr, ptr + req);
        else if (bytes < req) u8.fill(0, ptr + bytes, ptr + req);
        return ptr;
      }
    }
    const raw = rawAlloc(toSizeArg(req));
    const p = typeof raw === "bigint" ? Number(raw) : raw >>> 0;
    if (!Number.isSafeInteger(p) || p <= 0) throw new Error(`WASM alloc failed (${req}B)`);
    heapAllocs.push([p, req]);
    syncRawViews(pool, memory);
    const u8 = (pool.u8 ??= new Uint8Array(pool.buf!));
    if (zeroFill) u8.fill(0, p, p + req);
    else if (bytes < req) u8.fill(0, p + bytes, p + req);
    return p;
  };
  try { return fn(memory, ptrArg, alloc, (...args) => Number(targetFn(...args)), pool); }
  catch { return null; }
  finally {
    while (heapAllocs.length > 0) {
      const pair = heapAllocs.pop();
      if (pair) rawFree(ptrArg(pair[0]), toSizeArg(pair[1]));
    }
    if (useSlab) {
      if (pool.highWaterBytes > pool.slabCap && pool.highWaterBytes <= MAX_RETAINED_SUITE_RAW_SLAB_BYTES) {
        if (pool.slabPtr > 0) {
          try { rawFree(ptrArg(pool.slabPtr), toSizeArg(pool.slabCap)); } catch { /* ignore cleanup error */ }
          pool.slabPtr = 0;
          pool.slabCap = 0;
        }
        const nextCap = Math.min(MAX_RETAINED_SUITE_RAW_SLAB_BYTES, Math.max(4096, Math.ceil(pool.highWaterBytes / 4096) * 4096));
        try {
          const raw = rawAlloc(toSizeArg(nextCap));
          const p = typeof raw === "bigint" ? Number(raw) : raw >>> 0;
          if (Number.isSafeInteger(p) && p > 0 && (p % 16) === 0) {
            pool.slabPtr = p;
            pool.slabCap = nextCap;
          } else if (Number.isSafeInteger(p) && p > 0) {
            rawFree(ptrArg(p), toSizeArg(nextCap));
          }
        } catch {
          pool.slabPtr = 0;
          pool.slabCap = 0;
        }
      }
      pool.busy = false;
    }
  }
}

export function getHotpathAcceleratorAvailability(): HotpathAcceleratorAvailability {
  const fast = getCachedFastKernelsExtRuntimeSlot(), suite = getCachedExtendedSuiteRuntimeSlot(), meta = suite?.getMetadata();
  return Object.freeze({
    fastKernelsReady: Boolean(fast && fast.backend !== "js"), fastKernelsBackend: fast ? fast.backend : "cold",
    extendedSuiteReady: Boolean(suite), extendedSuiteAddressBits: meta ? meta.addressBits : 0,
  });
}

// 1) Fill: Meijster 2D EDT + SDF Gap-Close Flood Fill
export function tryWasmMeijsterEdt2dSqF32(mask: Uint8Array, width: number, height: number): Float32Array | null {
  const fast = getReadyFast();
  if (!fast) return null;
  try { const out = new Float32Array(width * height); fast.meijsterEdt2dSqF32(mask, width, height, out); return out; } catch { return null; }
}

export function tryWasmSdfGapCloseFloodFillU8(
  lineartMask: Uint8Array, width: number, height: number, seedX: number, seedY: number, gapCloseRadiusPx: number, outMask?: Uint8Array,
): { readonly mask: Uint8Array; readonly filledPixels: number } | null {
  const fast = getReadyFast();
  if (!fast) return null;
  try {
    const target = outMask ?? new Uint8Array(width * height);
    return { mask: target, filledPixels: fast.sdfGapCloseFloodFillU8(lineartMask, width, height, seedX, seedY, gapCloseRadiusPx, target) };
  } catch { return null; }
}

// 2) Fill Expansion: Sub-Ink Anti-Bleed Dilate
export function tryWasmSubinkAntibleedDilateU8(
  inkAlpha: Uint8Array, labelsIn: Uint8Array, width: number, height: number, inkFloor: number, maxRadius: number,
): Uint8Array | null {
  const fast = getReadyFast();
  if (!fast) return null;
  try { const out = new Uint8Array(width * height); fast.subinkAntibleedDilateU8(inkAlpha, labelsIn, out, width, height, inkFloor, maxRadius); return out; } catch { return null; }
}

// 4) LT Convert & BG3D: Kuwahara, Gaussian Blur, G-Buffer Lineart, Hairline Ridge
export function tryWasmKuwaharaInkSmoothRgba(srcRgba: Uint8Array | Uint8ClampedArray, width: number, height: number, radius: number): Uint8ClampedArray | null {
  const fast = getReadyFast();
  if (!fast) return null;
  try { const dst = new Uint8ClampedArray(width * height * 4); fast.kuwaharaInkSmoothRgba(srcRgba, dst, width, height, radius); return dst; } catch { return null; }
}

export function tryWasmGaussianBlurRgba(
  srcRgba: Uint8Array | Uint8ClampedArray, width: number, height: number, sigma: number, mask?: Uint8Array | null,
): Uint8ClampedArray | null {
  const suite = getReadySuite();
  const px = width * height, byteLen = px * 4;
  if (!suite || width <= 0 || height <= 0 || sigma <= 0 || srcRgba.length < byteLen) return null;
  return withSuiteRawAlloc(suite, "wasm_gaussian_blur_rgba", (memory, ptrArg, alloc, callI32, v) => {
    const srcPtr = alloc(byteLen, false), dstPtr = alloc(byteLen);
    const maskPtr = mask && mask.length >= px ? alloc(px, false) : 0;
    syncRawViews(v, memory);
    const u8 = (v.u8 ??= new Uint8Array(v.buf!));
    u8.set(srcRgba.subarray(0, byteLen), srcPtr);
    if (maskPtr && mask) u8.set(mask.subarray(0, px), maskPtr);
    if (callI32(ptrArg(srcPtr), ptrArg(maskPtr), ptrArg(dstPtr), width >>> 0, height >>> 0, sigma) < 0) return null;
    syncRawViews(v, memory);
    const out = new Uint8ClampedArray(byteLen);
    out.set((v.u8 ??= new Uint8Array(v.buf!)).subarray(dstPtr, dstPtr + byteLen));
    return out;
  });
}

export function tryWasmUnsharpMaskRgba(
  srcRgba: Uint8Array | Uint8ClampedArray,
  width: number,
  height: number,
  sigma: number,
  amount: number,
  threshold = 0,
): Uint8ClampedArray | null {
  const suite = getReadySuite();
  const px = width * height, byteLen = px * 4;
  if (
    !suite ||
    !Number.isInteger(width) ||
    !Number.isInteger(height) ||
    width <= 0 ||
    height <= 0 ||
    !Number.isFinite(sigma) ||
    sigma < 0 ||
    !Number.isFinite(amount) ||
    amount < 0 ||
    !Number.isFinite(threshold) ||
    srcRgba.length < byteLen
  ) {
    return null;
  }
  const threshU8 = Math.max(0, Math.min(255, Math.round(threshold)));
  return withSuiteRawAlloc(suite, "wasm_unsharp_mask_rgba", (memory, ptrArg, alloc, callI32, v) => {
    const srcPtr = alloc(byteLen, false), dstPtr = alloc(byteLen);
    syncRawViews(v, memory);
    (v.u8 ??= new Uint8Array(v.buf!)).set(srcRgba.subarray(0, byteLen), srcPtr);
    if (callI32(ptrArg(srcPtr), ptrArg(dstPtr), width >>> 0, height >>> 0, sigma, amount, threshU8) < 0) return null;
    syncRawViews(v, memory);
    const out = new Uint8ClampedArray(byteLen);
    out.set((v.u8 ??= new Uint8Array(v.buf!)).subarray(dstPtr, dstPtr + byteLen));
    return out;
  });
}

export function tryWasmCompositeRgbaFixedSimd(
  dstRgba: Uint8Array | Uint8ClampedArray,
  srcRgba: Uint8Array | Uint8ClampedArray,
  blendMode = 0,
  opacityU8 = 255,
): number | null {
  const fast = getReadyFast();
  const len = Math.min(dstRgba.length, srcRgba.length) & ~3;
  const mode = Math.trunc(blendMode);
  if (!fast || typeof fast.compositeRgbaFixedSimd !== "function" || !Number.isInteger(mode) || mode < 0 || mode > 3) {
    return null;
  }
  if (len === 0) return 0;
  const op = Math.max(0, Math.min(255, Math.round(opacityU8)));
  if (op === 0) return 0;
  try {
    const count = fast.compositeRgbaFixedSimd(dstRgba.subarray(0, len), srcRgba.subarray(0, len), mode, op);
    return count >= 0 ? count : null;
  } catch {
    return null;
  }
}

export function tryWasmExtractLtLineartFromGbuffer(
  normalXyz: Float32Array, depth: Float32Array, width: number, height: number, params?: WasmLtLineartParams,
): WasmLtLineartResult | null {
  const suite = getReadySuite();
  if (!suite) return null;
  try { return suite.extractLtLineart(normalXyz, depth, width, height, params); } catch { return null; }
}

export function tryWasmHairlineDarkRidgeBinarizeU8(
  gray: Uint8Array, width: number, height: number, globalThreshold: number, ridgeThreshold: number,
): Uint8Array | null {
  const fast = getReadyFast();
  if (!fast) return null;
  try {
    const out = new Uint8Array(width * height);
    fast.hairlineDarkRidgeBinarizeU8(gray, out, width, height, globalThreshold, ridgeThreshold);
    return out;
  } catch { return null; }
}

// 5) Vector Eraser & Stroke Knife: Polyline Intersection Eraser, RDP Simplify, Chaikin Smooth
export function tryWasmPolylineIntersectEraseSpansF32(
  ptsXy: Float32Array, strokeMeta: Uint32Array, strokeCount: number, eraserXy: Float32Array,
  halfWidths: Float32Array | null, params6: Float32Array,
  maxSpans = Math.max(64, strokeCount * 8), maxIx = Math.max(64, strokeCount * 8),
): WasmPolylineEraseSpansResult | null {
  const fast = getReadyFast();
  if (!fast) return null;
  try {
    const outSpans = new Float32Array(maxSpans * 4), outIx = new Float32Array(maxIx * 10), stats = new Uint32Array(8);
    const keptCount = fast.polylineIntersectEraseSpansF32(ptsXy, strokeMeta, strokeCount, eraserXy, halfWidths, params6, outSpans, outIx, stats);
    if ((stats[7] ?? 0) !== 0) return null;
    const ixTotal = stats[2] ?? 0;
    return { keptSpans: outSpans.subarray(0, keptCount * 4), keptCount, intersections: outIx.subarray(0, ixTotal * 10), intersectionCount: ixTotal, stats };
  } catch { return null; }
}

export function tryWasmVectorSimplifyRdp(inXy: Float32Array, epsilon: number): Float32Array | null {
  const suite = getReadySuite(), ptCount = inXy.length >>> 1;
  if (!suite || ptCount < 2) return null;
  return withSuiteRawAlloc(suite, "wasm_vector_simplify_rdp", (memory, ptrArg, alloc, callI32, v) => {
    const inPtr = alloc(ptCount * 8, false), outPtr = alloc(ptCount * 8);
    syncRawViews(v, memory);
    (v.f32 ??= new Float32Array(v.buf!)).set(inXy.subarray(0, ptCount * 2), inPtr / 4);
    const written = callI32(ptrArg(inPtr), ptCount >>> 0, epsilon, ptrArg(outPtr), ptCount >>> 0);
    if (written < 0) return null;
    syncRawViews(v, memory);
    return (v.f32 ??= new Float32Array(v.buf!)).slice(outPtr / 4, outPtr / 4 + written * 2);
  });
}

export function tryWasmVectorSmoothChaikin(
  inXy: Float32Array, iterations: number, closed: boolean, ratio = 0.25,
): Float32Array | null {
  const suite = getReadySuite(), ptCount = inXy.length >>> 1;
  if (!suite || ptCount < 2 || iterations <= 0 || iterations > 6) return null;
  const outCap = Math.min(65_536, ptCount * (1 << iterations) + 4);
  return withSuiteRawAlloc(suite, "wasm_vector_smooth_chaikin", (memory, ptrArg, alloc, callI32, v) => {
    const inPtr = alloc(ptCount * 8, false), outPtr = alloc(outCap * 8);
    syncRawViews(v, memory);
    (v.f32 ??= new Float32Array(v.buf!)).set(inXy.subarray(0, ptCount * 2), inPtr / 4);
    const written = callI32(ptrArg(inPtr), ptCount >>> 0, iterations >>> 0, closed ? 1 : 0, ratio, ptrArg(outPtr), outCap >>> 0);
    if (written < 0) return null;
    syncRawViews(v, memory);
    return (v.f32 ??= new Float32Array(v.buf!)).slice(outPtr / 4, outPtr / 4 + written * 2);
  });
}

// 6) Halftone Screen (CMYK / Mono / 5 patterns + invert + alpha-mask)
export function tryWasmHalftoneRotScreenU8(
  srcRgba: Uint8Array | Uint8ClampedArray, width: number, height: number,
  dotSize: number, angleDeg: number, strengthPct: number, modeAndFlags: number,
): Uint8ClampedArray<ArrayBuffer> | null {
  const fast = getReadyFast();
  if (!fast) return null;
  try { const dst = new Uint8ClampedArray(width * height * 4); fast.halftoneRotScreenU8(srcRgba, dst, width, height, dotSize, angleDeg, strengthPct, modeAndFlags); return dst; } catch { return null; }
}

// 7) PDF Print Export: GCR 100% + optional TAC RGBA -> CMYK
export function tryWasmRgbaToCmykGcrU8(rgba: Uint8Array | Uint8ClampedArray, tacLimitPct = 400): Uint8Array | null {
  const fast = getReadyFast();
  if (!fast || rgba.length === 0 || rgba.length % 4 !== 0) return null;
  try { const out = new Uint8Array(rgba.length); fast.rgbaToCmykGcrU8(rgba, out, rgba.length >>> 2, tacLimitPct); return out; } catch { return null; }
}

// 8) Tile Codec & Multi-pass PSD: PackBits RLE, XOR Tile Delta, CRC32 IEEE
export function tryWasmPackbitsRleEncode(src: Uint8Array): Uint8Array | null {
  const suite = getReadySuite();
  if (!suite || src.length === 0) return null;
  return withSuiteRawAlloc(suite, "wasm_packbits_rle_encode", (memory, ptrArg, alloc, callI32, v) => {
    const cap = src.length + Math.ceil(src.length / 128) + 8;
    const srcPtr = alloc(src.length, false), dstPtr = alloc(cap);
    syncRawViews(v, memory);
    (v.u8 ??= new Uint8Array(v.buf!)).set(src, srcPtr);
    const written = callI32(ptrArg(srcPtr), src.length >>> 0, ptrArg(dstPtr), cap >>> 0);
    if (written < 0) return null;
    syncRawViews(v, memory);
    return (v.u8 ??= new Uint8Array(v.buf!)).slice(dstPtr, dstPtr + written);
  });
}

export function tryWasmPackbitsRleDecode(src: Uint8Array, expectedLen: number): Uint8Array | null {
  const suite = getReadySuite();
  if (!suite || src.length === 0 || expectedLen <= 0) return null;
  return withSuiteRawAlloc(suite, "wasm_packbits_rle_decode", (memory, ptrArg, alloc, callI32, v) => {
    const srcPtr = alloc(src.length, false), dstPtr = alloc(expectedLen);
    syncRawViews(v, memory);
    (v.u8 ??= new Uint8Array(v.buf!)).set(src, srcPtr);
    const written = callI32(ptrArg(srcPtr), src.length >>> 0, ptrArg(dstPtr), expectedLen >>> 0);
    if (written < 0) return null;
    syncRawViews(v, memory);
    return (v.u8 ??= new Uint8Array(v.buf!)).slice(dstPtr, dstPtr + written);
  });
}

export function tryWasmXorTileDeltaBytes(prev: Uint8Array, next: Uint8Array): Uint8Array | null {
  const suite = getReadySuite(), len = prev.length;
  if (!suite || len === 0 || next.length !== len) return null;
  return withSuiteRawAlloc(suite, "wasm_xor_tile_delta_bytes", (memory, ptrArg, alloc, callI32, v) => {
    const pPtr = alloc(len, false), nPtr = alloc(len, false), oPtr = alloc(len);
    syncRawViews(v, memory);
    const u8 = (v.u8 ??= new Uint8Array(v.buf!));
    u8.set(prev, pPtr);
    u8.set(next, nPtr);
    if (callI32(ptrArg(pPtr), ptrArg(nPtr), ptrArg(oPtr), len >>> 0) < 0) return null;
    syncRawViews(v, memory);
    return (v.u8 ??= new Uint8Array(v.buf!)).slice(oPtr, oPtr + len);
  });
}

export function tryWasmCrc32IeeeU8(data: Uint8Array, seedCrc = 0): number | null {
  const fast = getReadyFast();
  if (!fast) return null;
  try { return fast.crc32IeeeU8(data, seedCrc); } catch { return null; }
}

// 9) Publishing Preflight: Webtoon Smart Slice Planner & FNV-1a 64-bit Tile Dedup
export function tryWasmWebtoonPlanSmartSlices(
  rgba: Uint8Array | Uint8ClampedArray, width: number, height: number, params6?: Float32Array | null,
): Float32Array | null {
  const suite = getReadySuite(), byteLen = width * height * 4;
  if (!suite || width <= 0 || height <= 0 || rgba.length < byteLen) return null;
  return withSuiteRawAlloc(suite, "wasm_webtoon_plan_smart_slices", (memory, ptrArg, alloc, callI32, v) => {
    const rgbaPtr = alloc(byteLen, false), pPtr = params6 && params6.length >= 6 ? alloc(24, false) : 0;
    syncRawViews(v, memory);
    (v.u8 ??= new Uint8Array(v.buf!)).set(rgba.subarray(0, byteLen), rgbaPtr);
    if (pPtr && params6) (v.f32 ??= new Float32Array(v.buf!)).set(params6.subarray(0, 6), pPtr / 4);
    const spanCount = callI32(ptrArg(rgbaPtr), width >>> 0, height >>> 0, ptrArg(pPtr), ptrArg(0), 0);
    if (spanCount <= 0) return null;
    const outPtr = alloc(spanCount * 20);
    const written = callI32(ptrArg(rgbaPtr), width >>> 0, height >>> 0, ptrArg(pPtr), ptrArg(outPtr), spanCount >>> 0);
    if (written < 0) return null;
    syncRawViews(v, memory);
    return (v.f32 ??= new Float32Array(v.buf!)).slice(outPtr / 4, outPtr / 4 + written * 5);
  });
}

export function tryWasmWebtoonDedupTilesFnv64(
  rgba: Uint8Array | Uint8ClampedArray, width: number, height: number, tileSize: number,
): WasmWebtoonDedupTilesResult | null {
  const suite = getReadySuite(), byteLen = width * height * 4;
  if (!suite || width <= 0 || height <= 0 || tileSize <= 0 || rgba.length < byteLen) return null;
  const maxTiles = Math.ceil(width / tileSize) * Math.ceil(height / tileSize);
  return withSuiteRawAlloc(suite, "wasm_webtoon_dedup_tiles_fnv64", (memory, ptrArg, alloc, callI32, v) => {
    const rgbaPtr = alloc(byteLen, false), sumPtr = alloc(32), entPtr = alloc(maxTiles * 16);
    syncRawViews(v, memory);
    (v.u8 ??= new Uint8Array(v.buf!)).set(rgba.subarray(0, byteLen), rgbaPtr);
    if (callI32(ptrArg(rgbaPtr), width >>> 0, height >>> 0, tileSize >>> 0, ptrArg(sumPtr), ptrArg(entPtr), maxTiles >>> 0) < 0) return null;
    syncRawViews(v, memory);
    const summary = (v.u32 ??= new Uint32Array(v.buf!)).slice(sumPtr / 4, sumPtr / 4 + 8);
    const entriesU64 = (v.u64 ??= new BigUint64Array(v.buf!)).slice(entPtr / 8, entPtr / 8 + (summary[2] ?? 0) * 2);
    return { summary, entriesU64 };
  });
}

// 10) Character Shaper IK & Cloth + Additional Fast Kernels
export function tryWasmSolveTwoBoneIk3d(input: WasmTwoBoneIkInput): WasmTwoBoneIkResult | null {
  const suite = getReadySuite();
  if (!suite) return null;
  try { return suite.virtualSpaceSim.solveTwoBoneIk3d(input); } catch { return null; }
}

export function tryWasmSolveCcdSpineIk3d(input: WasmCcdSpineIkInput): WasmCcdSpineIkResult | null {
  const suite = getReadySuite();
  if (!suite) return null;
  try { return suite.virtualSpaceSim.solveCcdSpineIk3d(input); } catch { return null; }
}

export function tryWasmSolveFingerFabrikChain(input: WasmFingerFabrikInput): WasmFingerFabrikResult | null {
  const suite = getReadySuite();
  if (!suite) return null;
  try { return suite.solveFingerFabrikChain(input); } catch { return null; }
}

export function tryWasmXpbdClothDistanceStep(
  positions: Float32Array, invMass: Float32Array, edges: Uint32Array, restLengths: Float32Array,
  lambdas: Float32Array, iterations: number, compliance: number, dt: number,
): number | null {
  const fast = getReadyFast();
  if (!fast) return null;
  try { return fast.xpbdClothDistanceStep(positions, invMass, edges, restLengths, lambdas, invMass.length, restLengths.length, iterations, compliance, dt); } catch { return null; }
}

export function tryWasmWetPaperCapillaryStep(
  pigIn: Float32Array, wetIn: Float32Array, grain: Float32Array, pigOut: Float32Array, wetOut: Float32Array,
  width: number, height: number, diff: number, evap: number, backrun: number,
): number | null {
  const fast = getReadyFast();
  if (!fast) return null;
  try { return fast.wetPaperCapillaryStep(pigIn, wetIn, grain, pigOut, wetOut, width, height, diff, evap, backrun); } catch { return null; }
}

export function tryWasmPhotoSketchExtractLines(
  srcRgba: Uint8Array | Uint8ClampedArray, width: number, height: number, radius: number, sensitivity: number, blackPoint: number,
): Uint8ClampedArray | null {
  const fast = getReadyFast();
  if (!fast) return null;
  try { const dst = new Uint8ClampedArray(width * height * 4); fast.photoSketchExtractLines(srcRgba, dst, width, height, radius, sensitivity, blackPoint); return dst; } catch { return null; }
}

export function tryWasmStampSoftDabRgbaSimd(
  canvasRgba: Uint8Array | Uint8ClampedArray, width: number, height: number, cx: number, cy: number, radiusPx: number, hardness: number, rgbaPacked: number,
): number | null {
  const fast = getReadyFast();
  if (!fast) return null;
  try { return fast.stampSoftDabRgbaSimd(canvasRgba, width, height, cx, cy, radiusPx, hardness, rgbaPacked); } catch { return null; }
}

export function tryWasmRcasSharpenTileRgba(
  srcRgba: Uint8Array | Uint8ClampedArray, width: number, height: number, sharpness: number,
): Uint8ClampedArray | null {
  const fast = getReadyFast();
  if (!fast) return null;
  try { const dst = new Uint8ClampedArray(width * height * 4); fast.rcasSharpenTileRgba(srcRgba, dst, width, height, sharpness); return dst; } catch { return null; }
}
