/**
 * `studio-wasm64-fast-kernels` Track-2 확장 3종 커널 실물 `.wasm` (`memory64` + `wasm32`) 로더 및
 * 듀얼 주소 폭(`i64`/`i32`) 런타임 브리지.
 *
 * - 1) `atrousDenoiseStepRgba`: 5×5 B3-스플라인 엣지 보존 양방향 À-Trous 디노이즈 1패스
 * - 2) `hairlineDarkRidgeBinarizeU8`: 600DPI 4방향 어두운 능선 응답 + 국소 대비 적응형 1비트 이진화
 * - 3) `subinkAntibleedDilateU8`: 깊이 우선 서브-잉크 안티-블리드 웨이브프런트 팽창
 *
 * `createDualAddressWidthWasmAdapter`를 통해 `memory64` (`flags & 0x04 === 0x04`, `i64` 포인터)와
 * `wasm32` (`flags === 0x00`, `i32` 포인터)를 자동 어댑팅하며, 오프라인·미지원 환경에서는
 * 동일 수학의 순수 JS 폴백(`wasm64-fast-kernels-ext-js-fallback`)으로 무중단 전환한다.
 */

import {
  getStudioDenoiseWasm64Accelerator,
  registerStudioDenoiseWasm64Accelerator,
  type StudioDenoiseAtrousRgbaAccelerator,
} from "./wasm64-kernel-accelerator-slots";
import {
  atrousDenoiseStepRgbaJs,
  hairlineDarkRidgeBinarizeU8Js,
  subinkAntibleedDilateU8Js,
  validateFastKernelExtDims,
} from "./wasm64-fast-kernels-ext-js-fallback";
import { fetchAndInstantiateWasmUrl } from "./wasm64-cpu-tier";
import {
  createDualAddressWidthWasmAdapter,
  detectWasmMemory64Support,
  inspectWasmBinaryMemorySection,
  WASM_MEMORY64_FLAG,
} from "./wasm64-memory64-abi-adapter";
import { createWasmLinearMemoryViewCache } from "./wasm64-tile-scratch-pool";
import {
  crc32IeeeJs,
  tileSsdInpaintMatchJs,
  unfilterPngScanlinesJs,
  ycbcrSsimWindowedJs,
} from "./wasm64-fast-kernels-codec-js-fallback";

import { getCachedFastKernelsExtRuntimeSlot, notifyFastKernelsRawExportsDisposed, setCachedFastKernelsExtRuntimeSlot } from "./wasm64-cached-runtime-slots";

export {
  atrousDenoiseStepRgbaJs,
  hairlineDarkRidgeBinarizeU8Js,
  subinkAntibleedDilateU8Js,
};

export const STUDIO_WASM64_FAST_KERNELS_MEMORY64_URL =
  "/wasm/studio-wasm64-fast-kernels-memory64.wasm";
export const STUDIO_WASM64_FAST_KERNELS_URL = "/wasm/studio-wasm64-fast-kernels.wasm";

export const FAST_KERNELS_EXT_EXPECTED_ABI = 1;
export const FAST_KERNELS_EXT_EXPECTED_CAPS = 0x0f;
export const FAST_KERNELS_EXT_EXPECTED_EXT_CAPS = 0x07;

export type FastKernelsExtBackend = "wasm64" | "wasm32" | "js";

export interface FastKernelsExtMetadata {
  readonly backend: FastKernelsExtBackend;
  readonly addressBits: 64 | 32 | 0;
  readonly memory64Active: boolean;
  readonly memoryFlags: number | null;
  readonly abiVersion: number;
  readonly capabilitiesMask: number;
  readonly extCapabilitiesMask: number;
  readonly wasmByteLength: number;
  readonly resolvedUrl: string | null;
  readonly fallbackReason: string | null;
}

export interface YcbcrSsimFastResult {
  readonly ssim: number;
  readonly meanLumaDelta: number;
  readonly maxChannelDiff: number;
  readonly windowCount: number;
  readonly backend: FastKernelsExtBackend;
}

export interface TileSsdPatchMatchResult {
  readonly found: boolean;
  readonly bestX: number;
  readonly bestY: number;
  readonly backend: FastKernelsExtBackend;
}

export interface LoadFastKernelsExtOptions {
  readonly forceJsFallback?: boolean;
  readonly forceBackend?: "auto" | FastKernelsExtBackend;
  readonly wasm64Bytes?: Uint8Array;
  readonly wasm32Bytes?: Uint8Array;
  readonly wasm64Url?: string;
  readonly wasm32Url?: string;
  readonly fetchFn?: typeof fetch;
  readonly validateFn?: (bytes: Uint8Array) => boolean;
  /** true이면 로드 완료 시 `studio-denoise-atrous` RGBA 고속 훅에 자동 등록한다. */
  readonly registerDenoiseAccelerator?: boolean;
  /** true이면 싱글턴 동기 캐시에 런타임을 등록한다. */
  readonly registerCache?: boolean;
}

export interface FastKernelsExtRuntime extends StudioDenoiseAtrousRgbaAccelerator {
  readonly backend: FastKernelsExtBackend;
  readonly addressBits: 64 | 32 | 0;
  readonly memory64Active: boolean;
  readonly getMetadata: () => FastKernelsExtMetadata;
  readonly atrousDenoiseStepRgba: (srcRgba: Uint8Array, dstRgba: Uint8Array, width: number, height: number, stepSize: number, sigmaColor: number, sigmaSpatial: number) => number;
  readonly hairlineDarkRidgeBinarizeU8: (gray: Uint8Array, outBits: Uint8Array, width: number, height: number, globalThreshold: number, ridgeThreshold: number) => number;
  readonly subinkAntibleedDilateU8: (inkAlpha: Uint8Array, labelsIn: Uint8Array, labelsOut: Uint8Array, width: number, height: number, inkFloor: number, maxRadius: number) => number;
  readonly crc32IeeeU8: (data: Uint8Array, seedCrc?: number) => number;
  readonly unfilterPngScanlinesU8: (scanlines: Uint8Array, out: Uint8Array, width: number, height: number, bpp: number) => number;
  readonly ycbcrSsimWindowedF32: (rgbaA: Uint8Array | Uint8ClampedArray, rgbaB: Uint8Array | Uint8ClampedArray, width: number, height: number) => YcbcrSsimFastResult;
  readonly tileSsdInpaintMatchRgba: (rgba: Uint8Array | Uint8ClampedArray, mask: Uint8Array, width: number, height: number, targetX: number, targetY: number, patchRadius: number, searchRadius: number) => TileSsdPatchMatchResult;
  readonly sdfGapCloseFloodFillU8: (lineartMask: Uint8Array, width: number, height: number, seedX: number, seedY: number, gapCloseRadiusPx: number, outMask: Uint8Array) => number;
  readonly meijsterEdt2dSqF32: (obstacleMask: Uint8Array, width: number, height: number, outDistSq: Float32Array) => number;
  readonly xpbdClothDistanceStep: (positions: Float32Array, invMass: Float32Array, edges: Uint32Array, restLengths: Float32Array, lambdas: Float32Array, vertexCount: number, edgeCount: number, iterations: number, compliance: number, dt: number) => number;
  readonly wetPaperCapillaryStep: (pigmentIn: Float32Array, wetnessIn: Float32Array, paperGrain: Float32Array, pigmentOut: Float32Array, wetnessOut: Float32Array, width: number, height: number, diffusionRate: number, evaporationRate: number, backrunStrength: number) => number;
  readonly photoSketchExtractLines: (srcRgba: Uint8Array | Uint8ClampedArray, dstRgba: Uint8Array | Uint8ClampedArray, width: number, height: number, radius: number, sensitivity: number, blackPoint: number) => number;
  readonly stampSoftDabRgbaSimd: (canvasRgba: Uint8Array | Uint8ClampedArray, width: number, height: number, cx: number, cy: number, radiusPx: number, hardness: number, rgbaPacked: number) => number;
  readonly rcasSharpenTileRgba: (srcRgba: Uint8Array | Uint8ClampedArray, dstRgba: Uint8Array | Uint8ClampedArray, width: number, height: number, sharpness: number) => number;
  readonly polylineIntersectEraseSpansF32: (ptsXy: Float32Array, strokeMeta: Uint32Array, strokeCount: number, eraserXy: Float32Array, halfWidths: Float32Array | null, params6: Float32Array, outSpans: Float32Array, outIx?: Float32Array | null, outStats?: Uint32Array | null) => number;
  readonly kuwaharaInkSmoothRgba: (srcRgba: Uint8Array | Uint8ClampedArray, dstRgba: Uint8Array | Uint8ClampedArray, width: number, height: number, radius: number) => number;
  readonly rgbaToCmykGcrU8: (rgba: Uint8Array | Uint8ClampedArray, outCmyk: Uint8Array, pixelCount: number, tacLimitPct?: number) => number;
  readonly halftoneRotScreenU8: (srcRgba: Uint8Array | Uint8ClampedArray, dstRgba: Uint8Array | Uint8ClampedArray, width: number, height: number, dotSize: number, angleDeg: number, strengthPct: number, modeAndFlags: number) => number;
  readonly compositeRgbaFixedSimd?: (dstRgba: Uint8Array | Uint8ClampedArray, srcRgba: Uint8Array | Uint8ClampedArray, blendMode: number, opacityU8: number) => number;
  readonly getLinearMemoryBytes: () => number;
  readonly getRawExports?: () => Record<string, unknown> | null;
  readonly dispose: () => void;
}

interface AdaptedFastKernelsExtExports {
  readonly memory: WebAssembly.Memory;
  readonly wasm_fast_kernels_abi_version: () => number;
  readonly wasm_fast_kernels_capabilities: () => number;
  readonly wasm_fast_kernels_ext_capabilities: () => number;
  readonly wasm_pointer_width_bits: () => number;
  readonly wasm_alloc: (byteLen: number) => number;
  readonly wasm_free: (ptr: number, byteLen: number) => void;
  readonly wasm_atrous_denoise_step_rgba: (srcPtr: number, dstPtr: number, width: number, height: number, stepSize: number, sigmaColor: number, sigmaSpatial: number) => number;
  readonly wasm_hairline_dark_ridge_binarize_u8: (grayPtr: number, outBitsPtr: number, width: number, height: number, globalThreshold: number, ridgeThreshold: number) => number;
  readonly wasm_subink_antibleed_dilate_u8: (inkAlphaPtr: number, labelsInPtr: number, labelsOutPtr: number, width: number, height: number, inkFloor: number, maxRadius: number) => number;
}

const REQUIRED_EXT_EXPORTS: readonly string[] = Object.freeze([
  "memory", "wasm_fast_kernels_abi_version", "wasm_fast_kernels_capabilities",
  "wasm_fast_kernels_ext_capabilities", "wasm_pointer_width_bits", "wasm_alloc", "wasm_free",
  "wasm_atrous_denoise_step_rgba", "wasm_hairline_dark_ridge_binarize_u8", "wasm_subink_antibleed_dilate_u8",
  "wasm_crc32_ieee_u8", "wasm_png_unfilter_scanlines_u8", "wasm_ycbcr_ssim_windowed_f32",
  "wasm_tile_ssd_inpaint_match_rgba", "wasm_meijster_edt2d_sq_f32", "wasm_sdf_gap_close_flood_fill_u8",
  "wasm_polyline_intersect_erase_spans_f32", "wasm_kuwahara_ink_smooth_rgba",
  "wasm_rgba_to_cmyk_gcr_u8", "wasm_halftone_rot_screen_u8",
]);

function sdfGapCloseFloodFillJs(lineart: Uint8Array, w: number, h: number, sx: number, sy: number, outMask: Uint8Array): number {
  const n = validateFastKernelExtDims(w, h);
  outMask.fill(0, 0, n);
  if (sx < 0 || sx >= w || sy < 0 || sy >= h || lineart[sy * w + sx]! > 0) return 0;
  const q = new Int32Array(n);
  let head = 0, tail = 0, count = 0;
  q[tail++] = sy * w + sx;
  outMask[sy * w + sx] = 1;
  while (head < tail) {
    const p = q[head++]!; count += 1;
    const x = p % w, y = (p - x) / w;
    if (x > 0 && !outMask[p - 1] && !lineart[p - 1]) { outMask[p - 1] = 1; q[tail++] = p - 1; }
    if (x + 1 < w && !outMask[p + 1] && !lineart[p + 1]) { outMask[p + 1] = 1; q[tail++] = p + 1; }
    if (y > 0 && !outMask[p - w] && !lineart[p - w]) { outMask[p - w] = 1; q[tail++] = p - w; }
    if (y + 1 < h && !outMask[p + w] && !lineart[p + w]) { outMask[p + w] = 1; q[tail++] = p + w; }
  }
  return count;
}

/** 오프라인·미지원 환경용 순수 JS 폴백 런타임을 생성한다. */
export function createFastKernelsExtJsFallbackRuntime(
  fallbackReason: string | null = null,
): FastKernelsExtRuntime {
  const metadata: FastKernelsExtMetadata = Object.freeze({
    backend: "js",
    addressBits: 0,
    memory64Active: false,
    memoryFlags: null,
    abiVersion: FAST_KERNELS_EXT_EXPECTED_ABI,
    capabilitiesMask: FAST_KERNELS_EXT_EXPECTED_CAPS,
    extCapabilitiesMask: FAST_KERNELS_EXT_EXPECTED_EXT_CAPS,
    wasmByteLength: 0,
    resolvedUrl: null,
    fallbackReason,
  });

  const runtime: FastKernelsExtRuntime = {
    backend: "js",
    addressBits: 0,
    memory64Active: false,
    getMetadata: () => metadata,
    atrousDenoiseStepRgba: atrousDenoiseStepRgbaJs,
    hairlineDarkRidgeBinarizeU8: hairlineDarkRidgeBinarizeU8Js,
    subinkAntibleedDilateU8: subinkAntibleedDilateU8Js,
    crc32IeeeU8: (data, seedCrc = 0) => crc32IeeeJs(data, seedCrc),
    unfilterPngScanlinesU8: (scanlines, out, w, h, bpp) => unfilterPngScanlinesJs(scanlines, out, w, h, bpp),
    ycbcrSsimWindowedF32: (a, b, w, h) => ycbcrSsimWindowedJs(a, b, w, h),
    tileSsdInpaintMatchRgba: (rgba, mask, w, h, tx, ty, pr, sr) => tileSsdInpaintMatchJs(rgba, mask, w, h, tx, ty, pr, sr),
    sdfGapCloseFloodFillU8: (lineart, w, h, sx, sy, _gapRadiusPx, outMask) =>
      sdfGapCloseFloodFillJs(lineart, w, h, sx, sy, outMask),
    meijsterEdt2dSqF32: () => { throw new Error("JS fallback runtime은 meijsterEdt2dSqF32를 직접 제공하지 않아요."); },
    xpbdClothDistanceStep: () => { throw new Error("JS fallback runtime은 xpbdClothDistanceStep을 직접 제공하지 않아요."); },
    wetPaperCapillaryStep: () => { throw new Error("JS fallback runtime은 wetPaperCapillaryStep을 직접 제공하지 않아요."); },
    photoSketchExtractLines: () => { throw new Error("JS fallback runtime은 photoSketchExtractLines를 직접 제공하지 않아요."); },
    stampSoftDabRgbaSimd: () => { throw new Error("JS fallback runtime은 stampSoftDabRgbaSimd를 직접 제공하지 않아요."); },
    rcasSharpenTileRgba: () => { throw new Error("JS fallback runtime은 rcasSharpenTileRgba를 직접 제공하지 않아요."); },
    polylineIntersectEraseSpansF32: () => { throw new Error("JS fallback runtime은 polylineIntersectEraseSpansF32를 직접 제공하지 않아요."); },
    kuwaharaInkSmoothRgba: () => { throw new Error("JS fallback runtime은 kuwaharaInkSmoothRgba를 직접 제공하지 않아요."); },
    rgbaToCmykGcrU8: () => { throw new Error("JS fallback runtime은 rgbaToCmykGcrU8을 직접 제공하지 않아요."); },
    halftoneRotScreenU8: () => { throw new Error("JS fallback runtime은 halftoneRotScreenU8을 직접 제공하지 않아요."); },
    getLinearMemoryBytes: () => 0,
    getRawExports: () => null,
    dispose: () => {
      if (getStudioDenoiseWasm64Accelerator() === runtime) {
        registerStudioDenoiseWasm64Accelerator(null);
      }
      if (cachedFastKernelsExtRuntime === runtime) {
        cachedFastKernelsExtRuntime = null;
      }
    },
  };
  return runtime;
}

interface ScratchSlot {
  ptr: number;
  capacity: number;
}

type RawFastKernelFn = (...args: (number | bigint)[]) => number | bigint;

function buildWasmExtRuntime(
  exportsObj: AdaptedFastKernelsExtExports,
  meta: FastKernelsExtMetadata,
  rawExports: Record<string, unknown>,
): FastKernelsExtRuntime {
  const memCache = createWasmLinearMemoryViewCache(exportsObj.memory);
  let cachedI32Buf: ArrayBufferLike | null = null, cachedI32: Int32Array | null = null;
  const getI32 = (): Int32Array => {
    const buf = exportsObj.memory.buffer;
    if (buf !== cachedI32Buf || !cachedI32) { cachedI32Buf = buf; cachedI32 = new Int32Array(buf); }
    return cachedI32;
  };
  const ptrArg = (ptr: number): number | bigint => (meta.memory64Active ? BigInt(ptr) : ptr >>> 0);
  const callRawI32 = (name: string, ...args: (number | bigint)[]): number => Number((rawExports[name] as RawFastKernelFn)(...args));
  const callRawU32 = (name: string, ...args: (number | bigint)[]): number => Number((rawExports[name] as RawFastKernelFn)(...args)) >>> 0;
  const slots: ScratchSlot[] = Array.from({ length: 9 }, () => ({ ptr: 0, capacity: 0 }));
  let disposed = false;
  const ensureSlot = (slotIdx: number, minBytes: number): number => {
    if (disposed) throw new Error("해제된 FastKernelsExtRuntime 인스턴스는 호출할 수 없어요.");
    const required = Math.max(16, minBytes), slot = slots[slotIdx];
    if (slot.ptr > 0 && slot.capacity >= required) return slot.ptr;
    const prevPtr = slot.ptr, prevCap = slot.capacity;
    // 해제 전 선초기화해 free/alloc 실패 시 dispose() 이중 해제를 차단한다.
    slot.ptr = 0; slot.capacity = 0;
    if (prevPtr > 0 && prevCap > 0) exportsObj.wasm_free(prevPtr, prevCap);
    const ptr = exportsObj.wasm_alloc(required);
    if (ptr <= 0) throw new Error(`WASM 확장 커널 선형 메모리 할당 실패 (${String(required)} B)`);
    slot.ptr = ptr; slot.capacity = required;
    return ptr;
  };
  const assertCode = (code: number, name: string): number => {
    if (code < 0) throw new Error(`WASM 확장 커널(${name}) 오류 코드 반환: ${String(code)}`);
    return code;
  };

  const runtime: FastKernelsExtRuntime = {
    backend: meta.backend,
    addressBits: meta.addressBits,
    memory64Active: meta.memory64Active,
    getMetadata: () => meta,

    atrousDenoiseStepRgba(srcRgba, dstRgba, width, height, stepSize, sigmaColor, sigmaSpatial) {
      const byteLen = validateFastKernelExtDims(width, height) * 4;
      if (srcRgba.length !== byteLen || dstRgba.length !== byteLen) throw new RangeError("À-Trous RGBA 버퍼 길이가 해상도와 일치하지 않아요.");
      const srcPtr = ensureSlot(0, byteLen), dstPtr = ensureSlot(1, byteLen);
      memCache.writeU8(srcPtr, srcRgba);
      const processed = assertCode(exportsObj.wasm_atrous_denoise_step_rgba(srcPtr, dstPtr, width >>> 0, height >>> 0, stepSize >>> 0, sigmaColor, sigmaSpatial), "atrous_denoise_step_rgba");
      memCache.readU8Into(dstPtr, byteLen, dstRgba);
      return processed;
    },

    hairlineDarkRidgeBinarizeU8(gray, outBits, width, height, globalThreshold, ridgeThreshold) {
      const pixelCount = validateFastKernelExtDims(width, height);
      if (gray.length !== pixelCount || outBits.length !== pixelCount) throw new RangeError("펜선 이진화 버퍼 길이가 해상도와 일치하지 않아요.");
      const grayPtr = ensureSlot(0, pixelCount), outPtr = ensureSlot(1, pixelCount);
      memCache.writeU8(grayPtr, gray);
      const inkCount = assertCode(exportsObj.wasm_hairline_dark_ridge_binarize_u8(grayPtr, outPtr, width >>> 0, height >>> 0, globalThreshold >>> 0, ridgeThreshold >>> 0), "hairline_dark_ridge_binarize_u8");
      memCache.readU8Into(outPtr, pixelCount, outBits);
      return inkCount;
    },

    subinkAntibleedDilateU8(inkAlpha, labelsIn, labelsOut, width, height, inkFloor, maxRadius) {
      const pixelCount = validateFastKernelExtDims(width, height);
      if (inkAlpha.length !== pixelCount || labelsIn.length !== pixelCount || labelsOut.length !== pixelCount) {
        throw new RangeError("서브-잉크 안티-블리드 버퍼 길이가 해상도와 일치하지 않아요.");
      }
      const inkPtr = ensureSlot(0, pixelCount), inPtr = ensureSlot(1, pixelCount), outPtr = ensureSlot(2, pixelCount);
      memCache.writeU8(inkPtr, inkAlpha);
      memCache.writeU8(inPtr, labelsIn);
      const filled = assertCode(exportsObj.wasm_subink_antibleed_dilate_u8(inkPtr, inPtr, outPtr, width >>> 0, height >>> 0, inkFloor >>> 0, maxRadius >>> 0), "subink_antibleed_dilate_u8");
      memCache.readU8Into(outPtr, pixelCount, labelsOut);
      return filled;
    },

    crc32IeeeU8(data, seedCrc = 0) {
      let crc = seedCrc >>> 0;
      if (data.length === 0) return crc;
      const chunkBytes = Math.min(data.length, 2_097_152);
      const inPtr = ensureSlot(0, chunkBytes);
      for (let off = 0; off < data.length; off += chunkBytes) {
        const slice = data.subarray(off, Math.min(data.length, off + chunkBytes));
        memCache.writeU8(inPtr, slice);
        crc = callRawU32("wasm_crc32_ieee_u8", ptrArg(inPtr), slice.length >>> 0, crc);
      }
      return crc;
    },

    unfilterPngScanlinesU8(scanlines, out, width, height, bpp) {
      const rowBytes = width * bpp, inTotal = (rowBytes + 1) * height, outTotal = rowBytes * height;
      if (width <= 0 || height <= 0 || bpp <= 0 || scanlines.length < inTotal || out.length < outTotal) {
        throw new RangeError("PNG 스캔라인 디코딩 버퍼/치수가 올바르지 않아요.");
      }
      const inPtr = ensureSlot(0, inTotal), outPtr = ensureSlot(1, outTotal);
      memCache.writeU8(inPtr, scanlines.subarray(0, inTotal));
      const written = assertCode(callRawI32("wasm_png_unfilter_scanlines_u8", ptrArg(inPtr), ptrArg(outPtr), width >>> 0, height >>> 0, bpp >>> 0), "png_unfilter_scanlines_u8");
      memCache.readU8Into(outPtr, outTotal, out);
      return written;
    },

    ycbcrSsimWindowedF32(rgbaA, rgbaB, width, height) {
      const byteLen = validateFastKernelExtDims(width, height) * 4;
      if (rgbaA.length < byteLen || rgbaB.length < byteLen) throw new RangeError("YCbCr SSIM RGBA 버퍼 길이가 해상도와 일치하지 않아요.");
      const aPtr = ensureSlot(0, byteLen), bPtr = ensureSlot(1, byteLen), metricsPtr = ensureSlot(2, 12);
      memCache.writeU8(aPtr, rgbaA.subarray(0, byteLen));
      memCache.writeU8(bPtr, rgbaB.subarray(0, byteLen));
      const windowCount = assertCode(callRawI32("wasm_ycbcr_ssim_windowed_f32", ptrArg(aPtr), ptrArg(bPtr), width >>> 0, height >>> 0, ptrArg(metricsPtr)), "ycbcr_ssim_windowed_f32");
      const m = memCache.getF32();
      const mBase = metricsPtr / 4;
      return { ssim: m[mBase] ?? 0, meanLumaDelta: m[mBase + 1] ?? 0, maxChannelDiff: m[mBase + 2] ?? 0, windowCount, backend: meta.backend };
    },

    tileSsdInpaintMatchRgba(rgba, mask, width, height, targetX, targetY, patchRadius, searchRadius) {
      const pixelCount = validateFastKernelExtDims(width, height), rgbaLen = pixelCount * 4;
      if (rgba.length < rgbaLen || mask.length < pixelCount) throw new RangeError("인페인팅 패치 탐색 버퍼 길이가 해상도와 일치하지 않아요.");
      const rgbaPtr = ensureSlot(0, rgbaLen), maskPtr = ensureSlot(1, pixelCount), outXyPtr = ensureSlot(2, 8);
      memCache.writeU8(rgbaPtr, rgba.subarray(0, rgbaLen));
      memCache.writeU8(maskPtr, mask.subarray(0, pixelCount));
      const hit = assertCode(callRawI32("wasm_tile_ssd_inpaint_match_rgba", ptrArg(rgbaPtr), ptrArg(maskPtr), width >>> 0, height >>> 0, targetX >>> 0, targetY >>> 0, patchRadius >>> 0, searchRadius >>> 0, ptrArg(outXyPtr)), "tile_ssd_inpaint_match_rgba");
      const xy = getI32();
      const xyBase = outXyPtr / 4;
      return { found: hit === 1, bestX: xy[xyBase] ?? -1, bestY: xy[xyBase + 1] ?? -1, backend: meta.backend };
    },

    sdfGapCloseFloodFillU8(lineartMask, width, height, seedX, seedY, gapCloseRadiusPx, outMask) {
      const pixelCount = validateFastKernelExtDims(width, height);
      if (lineartMask.length < pixelCount || outMask.length < pixelCount) throw new RangeError("SDF 틈새 닫기 채우기 버퍼 길이가 해상도와 일치하지 않아요.");
      const linePtr = ensureSlot(0, pixelCount), distPtr = ensureSlot(1, pixelCount * 4), outPtr = ensureSlot(2, pixelCount);
      memCache.writeU8(linePtr, lineartMask.subarray(0, pixelCount));
      assertCode(callRawI32("wasm_meijster_edt2d_sq_f32", ptrArg(linePtr), width >>> 0, height >>> 0, ptrArg(distPtr)), "meijster_edt2d_sq_f32");
      const filled = assertCode(callRawI32("wasm_sdf_gap_close_flood_fill_u8", ptrArg(linePtr), ptrArg(distPtr), width >>> 0, height >>> 0, seedX >>> 0, seedY >>> 0, gapCloseRadiusPx, ptrArg(outPtr)), "sdf_gap_close_flood_fill_u8");
      memCache.readU8Into(outPtr, pixelCount, outMask);
      return filled;
    },

    meijsterEdt2dSqF32(obstacleMask, width, height, outDistSq) {
      const px = validateFastKernelExtDims(width, height);
      if (obstacleMask.length < px || outDistSq.length < px) throw new RangeError("Meijster EDT 버퍼 길이 오류");
      const mPtr = ensureSlot(0, px), dPtr = ensureSlot(1, px * 4);
      memCache.writeU8(mPtr, obstacleMask.subarray(0, px));
      const n = assertCode(callRawI32("wasm_meijster_edt2d_sq_f32", ptrArg(mPtr), width >>> 0, height >>> 0, ptrArg(dPtr)), "meijster_edt2d_sq_f32");
      memCache.readF32Into(dPtr, px, outDistSq);
      return n;
    },

    xpbdClothDistanceStep(positions, invMass, edges, restLengths, lambdas, vCnt, eCnt, iters, compliance, dt) {
      const pPtr = ensureSlot(0, Math.max(16, vCnt * 12)), mPtr = ensureSlot(1, Math.max(16, vCnt * 4));
      const ePtr = ensureSlot(2, Math.max(16, eCnt * 8)), rPtr = ensureSlot(3, Math.max(16, eCnt * 4)), lPtr = ensureSlot(4, Math.max(16, eCnt * 4));
      memCache.writeF32(pPtr, positions.subarray(0, vCnt * 3));
      memCache.writeF32(mPtr, invMass.subarray(0, vCnt));
      if (eCnt > 0) {
        memCache.writeU32(ePtr, edges.subarray(0, eCnt * 2));
        memCache.writeF32(rPtr, restLengths.subarray(0, eCnt));
        memCache.writeF32(lPtr, lambdas.subarray(0, eCnt));
      }
      const rc = assertCode(callRawI32("toonstudio_xpbd_cloth_distance_step", ptrArg(pPtr), ptrArg(mPtr), ptrArg(ePtr), ptrArg(rPtr), ptrArg(lPtr), vCnt >>> 0, eCnt >>> 0, iters >>> 0, compliance, dt), "xpbd_cloth_distance_step");
      memCache.readF32Into(pPtr, vCnt * 3, positions);
      if (eCnt > 0) memCache.readF32Into(lPtr, eCnt, lambdas);
      return rc;
    },

    wetPaperCapillaryStep(pigIn, wetIn, grain, pigOut, wetOut, width, height, diff, evap, backrun) {
      const px = validateFastKernelExtDims(width, height), rgbaLength = px * 4, scalarBytes = px * Float32Array.BYTES_PER_ELEMENT;
      if (pigIn.length !== rgbaLength || pigOut.length !== rgbaLength || wetIn.length !== px || wetOut.length !== px || grain.length !== px) {
        throw new RangeError("수채 안료 RGBA·수분·종이 요철 버퍼 길이가 해상도와 일치하지 않아요.");
      }
      const pigmentBytes = rgbaLength * Float32Array.BYTES_PER_ELEMENT;
      const p0 = ensureSlot(0, pigmentBytes), p1 = ensureSlot(1, scalarBytes), p2 = ensureSlot(2, scalarBytes), p3 = ensureSlot(3, pigmentBytes), p4 = ensureSlot(4, scalarBytes);
      memCache.writeF32(p0, pigIn);
      memCache.writeF32(p1, wetIn);
      memCache.writeF32(p2, grain);
      const rc = assertCode(callRawI32("toonstudio_wet_paper_capillary_step", ptrArg(p0), ptrArg(p1), ptrArg(p2), ptrArg(p3), ptrArg(p4), width >>> 0, height >>> 0, diff, evap, backrun), "wet_paper_capillary_step");
      memCache.readF32Into(p3, rgbaLength, pigOut);
      memCache.readF32Into(p4, px, wetOut);
      return rc;
    },

    photoSketchExtractLines(srcRgba, dstRgba, width, height, radius, sensitivity, blackPoint) {
      const byteLen = validateFastKernelExtDims(width, height) * 4;
      const sPtr = ensureSlot(0, byteLen), dPtr = ensureSlot(1, byteLen);
      memCache.writeU8(sPtr, srcRgba.subarray(0, byteLen));
      const rc = assertCode(callRawI32("toonstudio_photo_sketch_extract_lines", ptrArg(sPtr), ptrArg(dPtr), width >>> 0, height >>> 0, radius >>> 0, sensitivity, blackPoint), "photo_sketch_extract_lines");
      memCache.readU8Into(dPtr, byteLen, dstRgba);
      return rc;
    },

    stampSoftDabRgbaSimd(canvasRgba, width, height, cx, cy, radiusPx, hardness, rgbaPacked) {
      const byteLen = validateFastKernelExtDims(width, height) * 4;
      if (Number.isFinite(cx) && Number.isFinite(cy) && Number.isFinite(radiusPx) && Number.isFinite(hardness)) {
        if (radiusPx <= 0 || ((rgbaPacked >>> 24) & 0xff) === 0) return 0;
        const x0 = Math.max(0, Math.floor(cx - radiusPx) - 1), y0 = Math.max(0, Math.floor(cy - radiusPx) - 1);
        const x1 = Math.min(width, Math.ceil(cx + radiusPx) + 1), y1 = Math.min(height, Math.ceil(cy + radiusPx) + 1);
        if (x1 <= x0 || y1 <= y0) return 0;
        const subW = x1 - x0, subH = y1 - y0, subBytes = subW * subH * 4;
        if (subBytes < byteLen / 2) {
          const cPtr = ensureSlot(0, subBytes), dirty = { x: x0, y: y0, width: subW, height: subH };
          memCache.writeDirtyRectPacked(cPtr, canvasRgba, width, dirty);
          const rc = assertCode(callRawI32("toonstudio_stamp_soft_dab_rgba_simd", ptrArg(cPtr), subW >>> 0, subH >>> 0, cx - x0, cy - y0, radiusPx, hardness, rgbaPacked >>> 0), "stamp_soft_dab_rgba_simd");
          memCache.readDirtyRectPackedInto(cPtr, canvasRgba, width, dirty);
          return rc;
        }
      }
      const cPtr = ensureSlot(0, byteLen);
      memCache.writeU8(cPtr, canvasRgba.subarray(0, byteLen));
      const rc = assertCode(callRawI32("toonstudio_stamp_soft_dab_rgba_simd", ptrArg(cPtr), width >>> 0, height >>> 0, cx, cy, radiusPx, hardness, rgbaPacked >>> 0), "stamp_soft_dab_rgba_simd");
      memCache.readU8Into(cPtr, byteLen, canvasRgba);
      return rc;
    },

    rcasSharpenTileRgba(srcRgba, dstRgba, width, height, sharpness) {
      const byteLen = validateFastKernelExtDims(width, height) * 4;
      const sPtr = ensureSlot(0, byteLen), dPtr = ensureSlot(1, byteLen);
      memCache.writeU8(sPtr, srcRgba.subarray(0, byteLen));
      const rc = assertCode(callRawI32("toonstudio_rcas_sharpen_tile_rgba", ptrArg(sPtr), ptrArg(dPtr), width >>> 0, height >>> 0, sharpness), "rcas_sharpen_tile_rgba");
      memCache.readU8Into(dPtr, byteLen, dstRgba);
      return rc;
    },

    polylineIntersectEraseSpansF32(ptsXy, strokeMeta, strokeCount, eraserXy, halfWidths, params6, outSpans, outIx, outStats) {
      const totalPts = ptsXy.length >>> 1, erCnt = eraserXy.length >>> 1, spanCap = outSpans.length >>> 2;
      const ixCap = outIx ? Math.floor(outIx.length / 10) : 0;
      const pPtr = totalPts > 0 ? ensureSlot(0, ptsXy.byteLength) : 0;
      const mPtr = strokeCount > 0 ? ensureSlot(1, strokeCount * 16) : 0;
      const ePtr = erCnt > 0 ? ensureSlot(2, eraserXy.byteLength) : 0;
      const hPtr = halfWidths && totalPts > 0 ? ensureSlot(3, totalPts * 4) : 0;
      const prPtr = ensureSlot(4, 24), spPtr = spanCap > 0 ? ensureSlot(5, spanCap * 16) : 0;
      const ixPtr = ixCap > 0 ? ensureSlot(6, ixCap * 40) : 0, stPtr = outStats ? ensureSlot(7, 32) : 0;
      if (pPtr) memCache.writeF32(pPtr, ptsXy);
      if (mPtr) memCache.writeU32(mPtr, strokeMeta.subarray(0, strokeCount * 4));
      if (ePtr) memCache.writeF32(ePtr, eraserXy);
      if (hPtr && halfWidths) memCache.writeF32(hPtr, halfWidths.subarray(0, totalPts));
      memCache.writeF32(prPtr, params6.subarray(0, 6));
      const kept = assertCode(callRawI32("wasm_polyline_intersect_erase_spans_f32", ptrArg(pPtr), ptrArg(mPtr), strokeCount >>> 0, totalPts >>> 0, ptrArg(ePtr), erCnt >>> 0, ptrArg(hPtr), ptrArg(prPtr), ptrArg(spPtr), spanCap >>> 0, ptrArg(ixPtr), ixCap >>> 0, ptrArg(stPtr)), "polyline_intersect_erase_spans_f32");
      if (spPtr && kept > 0) memCache.readF32Into(spPtr, kept * 4, outSpans.subarray(0, kept * 4));
      if (stPtr && outStats) outStats.set(memCache.getU32().subarray(stPtr / 4, stPtr / 4 + 8));
      const ixWritten = stPtr && outStats ? Math.min(ixCap, outStats[2] ?? 0) : 0;
      if (ixPtr && outIx && ixWritten > 0) memCache.readF32Into(ixPtr, ixWritten * 10, outIx.subarray(0, ixWritten * 10));
      return kept;
    },

    kuwaharaInkSmoothRgba(srcRgba, dstRgba, width, height, radius) {
      const byteLen = validateFastKernelExtDims(width, height) * 4;
      const sPtr = ensureSlot(0, byteLen), dPtr = ensureSlot(1, byteLen);
      memCache.writeU8(sPtr, srcRgba.subarray(0, byteLen));
      const rc = assertCode(callRawI32("wasm_kuwahara_ink_smooth_rgba", ptrArg(sPtr), ptrArg(dPtr), width >>> 0, height >>> 0, radius >>> 0), "kuwahara_ink_smooth_rgba");
      memCache.readU8Into(dPtr, byteLen, dstRgba);
      return rc;
    },

    rgbaToCmykGcrU8(rgba, outCmyk, pixelCount, tacLimitPct = 400) {
      const byteLen = pixelCount * 4;
      if (pixelCount <= 0 || rgba.length < byteLen || outCmyk.length < byteLen) throw new RangeError("CMYK GCR 버퍼 길이 오류");
      const sPtr = ensureSlot(0, byteLen), dPtr = ensureSlot(1, byteLen);
      memCache.writeU8(sPtr, rgba.subarray(0, byteLen));
      const rc = assertCode(callRawI32("wasm_rgba_to_cmyk_gcr_u8", ptrArg(sPtr), ptrArg(dPtr), pixelCount >>> 0, tacLimitPct >>> 0), "rgba_to_cmyk_gcr_u8");
      memCache.readU8Into(dPtr, byteLen, outCmyk);
      return rc;
    },

    halftoneRotScreenU8(srcRgba, dstRgba, width, height, dotSize, angleDeg, strengthPct, modeAndFlags) {
      const byteLen = validateFastKernelExtDims(width, height) * 4;
      const sPtr = ensureSlot(0, byteLen), dPtr = ensureSlot(1, byteLen);
      memCache.writeU8(sPtr, srcRgba.subarray(0, byteLen));
      const rc = assertCode(callRawI32("wasm_halftone_rot_screen_u8", ptrArg(sPtr), ptrArg(dPtr), width >>> 0, height >>> 0, dotSize, angleDeg, strengthPct, modeAndFlags >>> 0), "halftone_rot_screen_u8");
      memCache.readU8Into(dPtr, byteLen, dstRgba);
      return rc;
    },

    compositeRgbaFixedSimd(dstRgba, srcRgba, blendMode, opacityU8) {
      if (typeof rawExports.toonstudio_composite_rgba_fixed_simd !== "function") throw new Error("toonstudio_composite_rgba_fixed_simd export가 없어요.");
      const byteLen = Math.min(dstRgba.length, srcRgba.length) & ~3, mode = Math.trunc(blendMode), op = Math.max(0, Math.min(255, Math.round(opacityU8)));
      if (byteLen === 0 || op === 0) return 0;
      if (mode < 0 || mode > 3) throw new RangeError(`고정소수점 SIMD 합성 모드 범위(0..3) 초과: ${String(blendMode)}`);
      const dPtr = ensureSlot(0, byteLen), sPtr = ensureSlot(1, byteLen);
      memCache.writeU8(dPtr, dstRgba.subarray(0, byteLen));
      memCache.writeU8(sPtr, srcRgba.subarray(0, byteLen));
      const rc = assertCode(callRawI32("toonstudio_composite_rgba_fixed_simd", ptrArg(dPtr), ptrArg(sPtr), (byteLen >>> 2) >>> 0, mode >>> 0, op >>> 0), "toonstudio_composite_rgba_fixed_simd");
      memCache.readU8Into(dPtr, byteLen, dstRgba);
      return rc;
    },

    getLinearMemoryBytes: () => (disposed ? 0 : exportsObj.memory.buffer.byteLength),
    getRawExports: () => (disposed ? null : rawExports),
    dispose() {
      if (disposed) return;
      disposed = true;
      if (getStudioDenoiseWasm64Accelerator() === runtime) registerStudioDenoiseWasm64Accelerator(null);
      if (cachedFastKernelsExtRuntime === runtime) cachedFastKernelsExtRuntime = null;
      notifyFastKernelsRawExportsDisposed(rawExports);
      for (const slot of slots) {
        if (slot.ptr > 0 && slot.capacity > 0) exportsObj.wasm_free(slot.ptr, slot.capacity);
        slot.ptr = 0; slot.capacity = 0;
      }
    },
  };

  return runtime;
}

interface ExtInstantiateOptions {
  readonly expectMemory64?: boolean;
  readonly resolvedUrl?: string | null;
  readonly registerDenoiseAccelerator?: boolean;
  readonly registerCache?: boolean;
}

function assertValidExtBinarySection(view: Uint8Array, expectMemory64?: boolean) {
  const section = inspectWasmBinaryMemorySection(view);
  if (!section.validWasmHeader || !section.hasMemorySection) throw new Error("유효한 WebAssembly 바이너리 또는 Section 5(Memory)가 아니에요.");
  if (expectMemory64 === true && !section.isMemory64) throw new Error(`memory64 플래그(0x${WASM_MEMORY64_FLAG.toString(16)})가 누락됐어요: flags=${String(section.flags)}`);
  if (expectMemory64 === false && section.isMemory64) throw new Error(`wasm32 바이너리에 memory64 플래그가 설정돼 있어요: flags=${String(section.flags)}`);
  return section;
}

function finalizeFastKernelsExtInstance(
  instance: WebAssembly.Instance,
  binaryBytes: Uint8Array | null,
  byteLength: number,
  memoryFlags: number | null,
  options: ExtInstantiateOptions,
): FastKernelsExtRuntime {
  for (const exportName of REQUIRED_EXT_EXPORTS) {
    if (!(exportName in instance.exports)) throw new Error(`studio-wasm64-fast-kernels 필수 확장 export 누락: ${exportName}`);
  }
  const dual = createDualAddressWidthWasmAdapter<AdaptedFastKernelsExtExports>(instance.exports, binaryBytes ? { binaryBytes } : {});
  if (options.expectMemory64 === true && !dual.memory64Active) throw new Error(`memory64 플래그(0x${WASM_MEMORY64_FLAG.toString(16)})가 누락됐어요`);
  if (options.expectMemory64 === false && dual.memory64Active) throw new Error("wasm32 바이너리에 memory64 플래그가 설정돼 있어요");
  const e = dual.adaptedExports;
  const abiVersion = e.wasm_fast_kernels_abi_version() >>> 0;
  const capabilitiesMask = e.wasm_fast_kernels_capabilities() >>> 0;
  const extCapabilitiesMask = e.wasm_fast_kernels_ext_capabilities() >>> 0;
  const ptrBits = e.wasm_pointer_width_bits() >>> 0;
  if (abiVersion !== FAST_KERNELS_EXT_EXPECTED_ABI) throw new Error(`Fast-Kernels ABI 버전 불일치: actual=${String(abiVersion)}`);
  if (capabilitiesMask !== FAST_KERNELS_EXT_EXPECTED_CAPS) throw new Error(`Fast-Kernels 기본 기능 마스크 불일치: 0x${capabilitiesMask.toString(16)}`);
  if (extCapabilitiesMask !== FAST_KERNELS_EXT_EXPECTED_EXT_CAPS) throw new Error(`Fast-Kernels 확장 기능 마스크 불일치: 0x${extCapabilitiesMask.toString(16)}`);
  if (ptrBits !== dual.addressBits) throw new Error(`포인터 비트폭 불일치: expected=${String(dual.addressBits)}, actual=${String(ptrBits)}`);

  const runtime = buildWasmExtRuntime(
    e,
    Object.freeze({
      backend: dual.memory64Active ? "wasm64" : "wasm32",
      addressBits: dual.addressBits,
      memory64Active: dual.memory64Active,
      memoryFlags: memoryFlags ?? (dual.memory64Active ? WASM_MEMORY64_FLAG : 0),
      abiVersion,
      capabilitiesMask,
      extCapabilitiesMask,
      wasmByteLength: byteLength,
      resolvedUrl: options.resolvedUrl ?? null,
      fallbackReason: null,
    }),
    dual.rawExports as Record<string, unknown>,
  );
  if (options.registerDenoiseAccelerator) registerStudioDenoiseWasm64Accelerator(runtime);
  if (options.registerCache) {
    cachedFastKernelsExtRuntime = runtime;
    setCachedFastKernelsExtRuntimeSlot(runtime);
  }
  return runtime;
}

/** 이미 확보된 `studio-wasm64-fast-kernels` `.wasm` 바이트를 인스턴스화해 확장 3종 런타임을 생성한다. */
export async function createFastKernelsExtFromBytes(
  wasmBytes: Uint8Array | ArrayBuffer,
  options: ExtInstantiateOptions = {},
): Promise<FastKernelsExtRuntime> {
  const view = wasmBytes instanceof Uint8Array ? new Uint8Array(wasmBytes.byteLength) : new Uint8Array(wasmBytes.slice(0));
  if (wasmBytes instanceof Uint8Array) view.set(wasmBytes);
  const section = assertValidExtBinarySection(view, options.expectMemory64);
  const { instance } = await WebAssembly.instantiate(view.buffer, {});
  return finalizeFastKernelsExtInstance(instance, view, view.byteLength, section.flags, options);
}

async function loadFastKernelsExtTarget(
  directBytes: Uint8Array | undefined,
  url: string,
  expectMemory64: boolean,
  fetchFn: typeof fetch | null,
  fwd: Pick<ExtInstantiateOptions, "registerDenoiseAccelerator" | "registerCache">,
): Promise<FastKernelsExtRuntime> {
  if (directBytes) return createFastKernelsExtFromBytes(directBytes, { expectMemory64, resolvedUrl: url, ...fwd });
  if (!fetchFn) throw new Error(`fetch API가 없어 WASM 바이너리를 로드할 수 없어요: ${url}`);
  const fetched = await fetchAndInstantiateWasmUrl(url, fetchFn);
  const section = fetched.binaryBytes ? assertValidExtBinarySection(fetched.binaryBytes, expectMemory64) : null;
  return finalizeFastKernelsExtInstance(fetched.instance, fetched.binaryBytes, fetched.byteLength, section?.flags ?? null, { expectMemory64, resolvedUrl: url, ...fwd });
}

/**
 * `memory64` 우선 -> `wasm32` 폴백 -> 순수 JS 폴백 순서로 확장 고속 커널 런타임을 로드한다.
 */
export async function loadFastKernelsExtRuntime(options: LoadFastKernelsExtOptions = {}): Promise<FastKernelsExtRuntime> {
  const attach = (rt: FastKernelsExtRuntime): FastKernelsExtRuntime => {
    if (options.registerDenoiseAccelerator) registerStudioDenoiseWasm64Accelerator(rt);
    if (options.registerCache) {
      cachedFastKernelsExtRuntime = rt;
      setCachedFastKernelsExtRuntimeSlot(rt);
    }
    return rt;
  };
  if (options.forceJsFallback || options.forceBackend === "js") {
    return attach(createFastKernelsExtJsFallbackRuntime(options.forceJsFallback ? "forceJsFallback" : "forceBackend=js"));
  }
  const fetchFn = options.fetchFn ?? (typeof fetch === "function" ? fetch : null);
  const wasm64Url = options.wasm64Url ?? STUDIO_WASM64_FAST_KERNELS_MEMORY64_URL;
  const wasm32Url = options.wasm32Url ?? STUDIO_WASM64_FAST_KERNELS_URL;
  const mode = options.forceBackend ?? "auto";
  const fwd = { registerDenoiseAccelerator: options.registerDenoiseAccelerator, registerCache: options.registerCache };
  if (mode === "wasm64") return loadFastKernelsExtTarget(options.wasm64Bytes, wasm64Url, true, fetchFn, fwd);
  if (mode === "wasm32") return loadFastKernelsExtTarget(options.wasm32Bytes, wasm32Url, false, fetchFn, fwd);
  if (detectWasmMemory64Support(options.validateFn)) {
    try { return await loadFastKernelsExtTarget(options.wasm64Bytes, wasm64Url, true, fetchFn, fwd); } catch {}
  }
  try {
    return await loadFastKernelsExtTarget(options.wasm32Bytes, wasm32Url, false, fetchFn, fwd);
  } catch (error) {
    return attach(createFastKernelsExtJsFallbackRuntime(`wasm-load-fallback:${error instanceof Error ? error.message : String(error)}`));
  }
}

let cachedFastKernelsExtRuntime: FastKernelsExtRuntime | null = null;
let warmupFastKernelsExtPromise: Promise<FastKernelsExtRuntime> | null = null;

export function getCachedFastKernelsExtRuntime(): FastKernelsExtRuntime | null {
  return cachedFastKernelsExtRuntime ?? getCachedFastKernelsExtRuntimeSlot();
}

export function registerFastKernelsExtRuntime(runtime: FastKernelsExtRuntime | null): void {
  cachedFastKernelsExtRuntime = runtime;
  setCachedFastKernelsExtRuntimeSlot(runtime);
  if (!runtime) warmupFastKernelsExtPromise = null;
}

export function warmFastKernelsExtRuntime(options: LoadFastKernelsExtOptions = {}): Promise<FastKernelsExtRuntime> {
  if (cachedFastKernelsExtRuntime && cachedFastKernelsExtRuntime.backend !== "js") return Promise.resolve(cachedFastKernelsExtRuntime);
  if (!warmupFastKernelsExtPromise) {
    warmupFastKernelsExtPromise = loadFastKernelsExtRuntime({ registerDenoiseAccelerator: true, ...options, registerCache: true })
      .catch((err) => { warmupFastKernelsExtPromise = null; throw err; });
  }
  return warmupFastKernelsExtPromise;
}

export function triggerFastKernelsBrowserPrewarm(): void {
  if (cachedFastKernelsExtRuntime || warmupFastKernelsExtPromise) return;
  const hasHttp = typeof fetch === "function" && typeof location !== "undefined" && (location.protocol === "http:" || location.protocol === "https:");
  if (hasHttp) void warmFastKernelsExtRuntime().catch(() => undefined);
}

export function computeCrc32FastWasm(data: Uint8Array, seedCrc = 0, runtime?: FastKernelsExtRuntime | null): number {
  const rt = runtime ?? cachedFastKernelsExtRuntime;
  if (rt && rt.backend !== "js") return rt.crc32IeeeU8(data, seedCrc);
  triggerFastKernelsBrowserPrewarm();
  return crc32IeeeJs(data, seedCrc);
}

export function unfilterPngScanlinesFastWasm(scanlines: Uint8Array, width: number, height: number, bpp: number, out?: Uint8Array, runtime?: FastKernelsExtRuntime | null): Uint8Array {
  const target = out ?? new Uint8Array(width * bpp * height);
  const rt = runtime ?? cachedFastKernelsExtRuntime;
  if (rt && rt.backend !== "js") { rt.unfilterPngScanlinesU8(scanlines, target, width, height, bpp); return target; }
  triggerFastKernelsBrowserPrewarm();
  unfilterPngScanlinesJs(scanlines, target, width, height, bpp);
  return target;
}

export function computeYcbcrSsimFastWasm(rgbaA: Uint8Array | Uint8ClampedArray, rgbaB: Uint8Array | Uint8ClampedArray, width: number, height: number, runtime?: FastKernelsExtRuntime | null): YcbcrSsimFastResult {
  const rt = runtime ?? cachedFastKernelsExtRuntime;
  if (rt && rt.backend !== "js") return rt.ycbcrSsimWindowedF32(rgbaA, rgbaB, width, height);
  triggerFastKernelsBrowserPrewarm();
  return ycbcrSsimWindowedJs(rgbaA, rgbaB, width, height);
}

export function findBestPatchMatchFastWasm(rgba: Uint8Array | Uint8ClampedArray, mask: Uint8Array, width: number, height: number, targetX: number, targetY: number, patchRadius: number, searchRadius: number, runtime?: FastKernelsExtRuntime | null): TileSsdPatchMatchResult {
  const rt = runtime ?? cachedFastKernelsExtRuntime;
  if (rt && rt.backend !== "js") return rt.tileSsdInpaintMatchRgba(rgba, mask, width, height, targetX, targetY, patchRadius, searchRadius);
  triggerFastKernelsBrowserPrewarm();
  return tileSsdInpaintMatchJs(rgba, mask, width, height, targetX, targetY, patchRadius, searchRadius);
}

export function sdfGapCloseFloodFillFastWasm(lineartMask: Uint8Array, width: number, height: number, seedX: number, seedY: number, gapCloseRadiusPx = 0, outMask?: Uint8Array, runtime?: FastKernelsExtRuntime | null): Uint8Array | null {
  const rt = runtime ?? cachedFastKernelsExtRuntime;
  if (!rt || rt.backend === "js") { triggerFastKernelsBrowserPrewarm(); return null; }
  const target = outMask ?? new Uint8Array(width * height);
  rt.sdfGapCloseFloodFillU8(lineartMask, width, height, seedX, seedY, gapCloseRadiusPx, target);
  return target;
}
