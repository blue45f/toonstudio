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
} from "../studio-denoise-atrous";
import {
  atrousDenoiseStepRgbaJs,
  hairlineDarkRidgeBinarizeU8Js,
  subinkAntibleedDilateU8Js,
  validateFastKernelExtDims,
} from "./wasm64-fast-kernels-ext-js-fallback";
import {
  createDualAddressWidthWasmAdapter,
  detectWasmMemory64Support,
  inspectWasmBinaryMemorySection,
  WASM_MEMORY64_FLAG,
} from "./wasm64-memory64-abi-adapter";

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
}

export interface FastKernelsExtRuntime extends StudioDenoiseAtrousRgbaAccelerator {
  readonly backend: FastKernelsExtBackend;
  readonly addressBits: 64 | 32 | 0;
  readonly memory64Active: boolean;
  readonly getMetadata: () => FastKernelsExtMetadata;
  readonly atrousDenoiseStepRgba: (
    srcRgba: Uint8Array,
    dstRgba: Uint8Array,
    width: number,
    height: number,
    stepSize: number,
    sigmaColor: number,
    sigmaSpatial: number,
  ) => number;
  readonly hairlineDarkRidgeBinarizeU8: (
    gray: Uint8Array,
    outBits: Uint8Array,
    width: number,
    height: number,
    globalThreshold: number,
    ridgeThreshold: number,
  ) => number;
  readonly subinkAntibleedDilateU8: (
    inkAlpha: Uint8Array,
    labelsIn: Uint8Array,
    labelsOut: Uint8Array,
    width: number,
    height: number,
    inkFloor: number,
    maxRadius: number,
  ) => number;
  readonly getLinearMemoryBytes: () => number;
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
  readonly wasm_atrous_denoise_step_rgba: (
    srcPtr: number,
    dstPtr: number,
    width: number,
    height: number,
    stepSize: number,
    sigmaColor: number,
    sigmaSpatial: number,
  ) => number;
  readonly wasm_hairline_dark_ridge_binarize_u8: (
    grayPtr: number,
    outBitsPtr: number,
    width: number,
    height: number,
    globalThreshold: number,
    ridgeThreshold: number,
  ) => number;
  readonly wasm_subink_antibleed_dilate_u8: (
    inkAlphaPtr: number,
    labelsInPtr: number,
    labelsOutPtr: number,
    width: number,
    height: number,
    inkFloor: number,
    maxRadius: number,
  ) => number;
}

const REQUIRED_EXT_EXPORTS: readonly string[] = Object.freeze([
  "memory",
  "wasm_fast_kernels_abi_version",
  "wasm_fast_kernels_capabilities",
  "wasm_fast_kernels_ext_capabilities",
  "wasm_pointer_width_bits",
  "wasm_alloc",
  "wasm_free",
  "wasm_atrous_denoise_step_rgba",
  "wasm_hairline_dark_ridge_binarize_u8",
  "wasm_subink_antibleed_dilate_u8",
]);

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
    getLinearMemoryBytes: () => 0,
    dispose: () => {
      if (getStudioDenoiseWasm64Accelerator() === runtime) {
        registerStudioDenoiseWasm64Accelerator(null);
      }
    },
  };
  return runtime;
}

interface ScratchSlot {
  ptr: number;
  capacity: number;
}

function buildWasmExtRuntime(
  exportsObj: AdaptedFastKernelsExtExports,
  meta: FastKernelsExtMetadata,
): FastKernelsExtRuntime {
  const slots: ScratchSlot[] = [
    { ptr: 0, capacity: 0 },
    { ptr: 0, capacity: 0 },
    { ptr: 0, capacity: 0 },
  ];
  let disposed = false;

  const ensureSlot = (slotIdx: number, minBytes: number): number => {
    if (disposed) {
      throw new Error("해제된 FastKernelsExtRuntime 인스턴스는 호출할 수 없어요.");
    }
    const required = Math.max(16, minBytes);
    const slot = slots[slotIdx];
    if (slot.ptr > 0 && slot.capacity >= required) {
      return slot.ptr;
    }
    if (slot.ptr > 0 && slot.capacity > 0) {
      exportsObj.wasm_free(slot.ptr, slot.capacity);
    }
    const ptr = exportsObj.wasm_alloc(required);
    if (ptr <= 0) {
      slot.ptr = 0;
      slot.capacity = 0;
      throw new Error(`WASM 확장 커널 선형 메모리 할당 실패 (${String(required)} B)`);
    }
    slot.ptr = ptr;
    slot.capacity = required;
    return ptr;
  };

  const assertCode = (code: number, name: string): number => {
    if (code < 0) {
      throw new Error(`WASM 확장 커널(${name}) 오류 코드 반환: ${String(code)}`);
    }
    return code;
  };

  const runtime: FastKernelsExtRuntime = {
    backend: meta.backend,
    addressBits: meta.addressBits,
    memory64Active: meta.memory64Active,
    getMetadata: () => meta,

    atrousDenoiseStepRgba(srcRgba, dstRgba, width, height, stepSize, sigmaColor, sigmaSpatial) {
      const pixelCount = validateFastKernelExtDims(width, height);
      const byteLen = pixelCount * 4;
      if (srcRgba.length !== byteLen || dstRgba.length !== byteLen) {
        throw new RangeError("À-Trous RGBA 버퍼 길이가 해상도와 일치하지 않아요.");
      }
      const srcPtr = ensureSlot(0, byteLen);
      const dstPtr = ensureSlot(1, byteLen);
      new Uint8Array(exportsObj.memory.buffer, srcPtr, byteLen).set(srcRgba);
      const processed = assertCode(
        exportsObj.wasm_atrous_denoise_step_rgba(
          srcPtr,
          dstPtr,
          width >>> 0,
          height >>> 0,
          stepSize >>> 0,
          sigmaColor,
          sigmaSpatial,
        ),
        "atrous_denoise_step_rgba",
      );
      dstRgba.set(new Uint8Array(exportsObj.memory.buffer, dstPtr, byteLen));
      return processed;
    },

    hairlineDarkRidgeBinarizeU8(gray, outBits, width, height, globalThreshold, ridgeThreshold) {
      const pixelCount = validateFastKernelExtDims(width, height);
      if (gray.length !== pixelCount || outBits.length !== pixelCount) {
        throw new RangeError("펜선 이진화 버퍼 길이가 해상도와 일치하지 않아요.");
      }
      const grayPtr = ensureSlot(0, pixelCount);
      const outPtr = ensureSlot(1, pixelCount);
      new Uint8Array(exportsObj.memory.buffer, grayPtr, pixelCount).set(gray);
      const inkCount = assertCode(
        exportsObj.wasm_hairline_dark_ridge_binarize_u8(
          grayPtr,
          outPtr,
          width >>> 0,
          height >>> 0,
          globalThreshold >>> 0,
          ridgeThreshold >>> 0,
        ),
        "hairline_dark_ridge_binarize_u8",
      );
      outBits.set(new Uint8Array(exportsObj.memory.buffer, outPtr, pixelCount));
      return inkCount;
    },

    subinkAntibleedDilateU8(inkAlpha, labelsIn, labelsOut, width, height, inkFloor, maxRadius) {
      const pixelCount = validateFastKernelExtDims(width, height);
      if (
        inkAlpha.length !== pixelCount ||
        labelsIn.length !== pixelCount ||
        labelsOut.length !== pixelCount
      ) {
        throw new RangeError("서브-잉크 안티-블리드 버퍼 길이가 해상도와 일치하지 않아요.");
      }
      const inkPtr = ensureSlot(0, pixelCount);
      const inPtr = ensureSlot(1, pixelCount);
      const outPtr = ensureSlot(2, pixelCount);
      new Uint8Array(exportsObj.memory.buffer, inkPtr, pixelCount).set(inkAlpha);
      new Uint8Array(exportsObj.memory.buffer, inPtr, pixelCount).set(labelsIn);
      const filled = assertCode(
        exportsObj.wasm_subink_antibleed_dilate_u8(
          inkPtr,
          inPtr,
          outPtr,
          width >>> 0,
          height >>> 0,
          inkFloor >>> 0,
          maxRadius >>> 0,
        ),
        "subink_antibleed_dilate_u8",
      );
      labelsOut.set(new Uint8Array(exportsObj.memory.buffer, outPtr, pixelCount));
      return filled;
    },

    getLinearMemoryBytes: () => (disposed ? 0 : exportsObj.memory.buffer.byteLength),

    dispose() {
      if (disposed) return;
      disposed = true;
      if (getStudioDenoiseWasm64Accelerator() === runtime) {
        registerStudioDenoiseWasm64Accelerator(null);
      }
      for (const slot of slots) {
        if (slot.ptr > 0 && slot.capacity > 0) {
          exportsObj.wasm_free(slot.ptr, slot.capacity);
        }
        slot.ptr = 0;
        slot.capacity = 0;
      }
    },
  };

  return runtime;
}

/** 이미 확보된 `studio-wasm64-fast-kernels` `.wasm` 바이트를 인스턴스화해 확장 3종 런타임을 생성한다. */
export async function createFastKernelsExtFromBytes(
  wasmBytes: Uint8Array | ArrayBuffer,
  options: {
    readonly expectMemory64?: boolean;
    readonly resolvedUrl?: string | null;
    readonly registerDenoiseAccelerator?: boolean;
  } = {},
): Promise<FastKernelsExtRuntime> {
  const view =
    wasmBytes instanceof Uint8Array
      ? new Uint8Array(wasmBytes.byteLength)
      : new Uint8Array(wasmBytes.slice(0));
  if (wasmBytes instanceof Uint8Array) {
    view.set(wasmBytes);
  }
  const section = inspectWasmBinaryMemorySection(view);
  if (!section.validWasmHeader || !section.hasMemorySection) {
    throw new Error("유효한 WebAssembly 바이너리 또는 Section 5(Memory)가 아니에요.");
  }
  if (options.expectMemory64 === true && !section.isMemory64) {
    throw new Error(
      `memory64 플래그(0x${WASM_MEMORY64_FLAG.toString(16)})가 누락됐어요: flags=${String(section.flags)}`,
    );
  }
  if (options.expectMemory64 === false && section.isMemory64) {
    throw new Error(`wasm32 바이너리에 memory64 플래그가 설정돼 있어요: flags=${String(section.flags)}`);
  }

  const { instance } = await WebAssembly.instantiate(view.buffer, {});
  for (const exportName of REQUIRED_EXT_EXPORTS) {
    if (!(exportName in instance.exports)) {
      throw new Error(`studio-wasm64-fast-kernels 필수 확장 export 누락: ${exportName}`);
    }
  }

  const dual = createDualAddressWidthWasmAdapter<AdaptedFastKernelsExtExports>(instance.exports, {
    binaryBytes: view,
  });
  const e = dual.adaptedExports;
  const abiVersion = e.wasm_fast_kernels_abi_version() >>> 0;
  const capabilitiesMask = e.wasm_fast_kernels_capabilities() >>> 0;
  const extCapabilitiesMask = e.wasm_fast_kernels_ext_capabilities() >>> 0;
  const ptrBits = e.wasm_pointer_width_bits() >>> 0;

  if (abiVersion !== FAST_KERNELS_EXT_EXPECTED_ABI) {
    throw new Error(`Fast-Kernels ABI 버전 불일치: actual=${String(abiVersion)}`);
  }
  if (capabilitiesMask !== FAST_KERNELS_EXT_EXPECTED_CAPS) {
    throw new Error(`Fast-Kernels 기본 기능 마스크 불일치: 0x${capabilitiesMask.toString(16)}`);
  }
  if (extCapabilitiesMask !== FAST_KERNELS_EXT_EXPECTED_EXT_CAPS) {
    throw new Error(`Fast-Kernels 확장 기능 마스크 불일치: 0x${extCapabilitiesMask.toString(16)}`);
  }
  if (ptrBits !== dual.addressBits) {
    throw new Error(`포인터 비트폭 불일치: expected=${String(dual.addressBits)}, actual=${String(ptrBits)}`);
  }

  const runtime = buildWasmExtRuntime(
    e,
    Object.freeze({
      backend: dual.memory64Active ? "wasm64" : "wasm32",
      addressBits: dual.addressBits,
      memory64Active: dual.memory64Active,
      memoryFlags: section.flags,
      abiVersion,
      capabilitiesMask,
      extCapabilitiesMask,
      wasmByteLength: view.byteLength,
      resolvedUrl: options.resolvedUrl ?? null,
      fallbackReason: null,
    }),
  );

  if (options.registerDenoiseAccelerator) {
    registerStudioDenoiseWasm64Accelerator(runtime);
  }
  return runtime;
}

async function resolveBinaryBytes(
  directBytes: Uint8Array | undefined,
  url: string,
  fetchFn: typeof fetch | null,
): Promise<Uint8Array> {
  if (directBytes) return directBytes;
  if (!fetchFn) {
    throw new Error(`fetch API가 없어 WASM 바이너리를 로드할 수 없어요: ${url}`);
  }
  const response = await fetchFn(url);
  if (!response.ok) {
    throw new Error(`WASM 바이너리 로드 실패(${String(response.status)}): ${url}`);
  }
  return new Uint8Array(await response.arrayBuffer());
}

/**
 * `memory64` 우선 -> `wasm32` 폴백 -> 순수 JS 폴백 순서로 확장 고속 커널 런타임을 로드한다.
 */
export async function loadFastKernelsExtRuntime(
  options: LoadFastKernelsExtOptions = {},
): Promise<FastKernelsExtRuntime> {
  const attach = (rt: FastKernelsExtRuntime): FastKernelsExtRuntime => {
    if (options.registerDenoiseAccelerator) {
      registerStudioDenoiseWasm64Accelerator(rt);
    }
    return rt;
  };

  if (options.forceJsFallback || options.forceBackend === "js") {
    return attach(
      createFastKernelsExtJsFallbackRuntime(
        options.forceJsFallback ? "forceJsFallback" : "forceBackend=js",
      ),
    );
  }

  const fetchFn = options.fetchFn ?? (typeof fetch === "function" ? fetch : null);
  const wasm64Url = options.wasm64Url ?? STUDIO_WASM64_FAST_KERNELS_MEMORY64_URL;
  const wasm32Url = options.wasm32Url ?? STUDIO_WASM64_FAST_KERNELS_URL;
  const mode = options.forceBackend ?? "auto";

  if (mode === "wasm64") {
    const bytes = await resolveBinaryBytes(options.wasm64Bytes, wasm64Url, fetchFn);
    return createFastKernelsExtFromBytes(bytes, {
      expectMemory64: true,
      resolvedUrl: wasm64Url,
      registerDenoiseAccelerator: options.registerDenoiseAccelerator,
    });
  }

  if (mode === "wasm32") {
    const bytes = await resolveBinaryBytes(options.wasm32Bytes, wasm32Url, fetchFn);
    return createFastKernelsExtFromBytes(bytes, {
      expectMemory64: false,
      resolvedUrl: wasm32Url,
      registerDenoiseAccelerator: options.registerDenoiseAccelerator,
    });
  }

  if (detectWasmMemory64Support(options.validateFn)) {
    try {
      const bytes64 = await resolveBinaryBytes(options.wasm64Bytes, wasm64Url, fetchFn);
      return await createFastKernelsExtFromBytes(bytes64, {
        expectMemory64: true,
        resolvedUrl: wasm64Url,
        registerDenoiseAccelerator: options.registerDenoiseAccelerator,
      });
    } catch {
      // wasm32 폴백으로 안전 전환
    }
  }

  try {
    const bytes32 = await resolveBinaryBytes(options.wasm32Bytes, wasm32Url, fetchFn);
    return await createFastKernelsExtFromBytes(bytes32, {
      expectMemory64: false,
      resolvedUrl: wasm32Url,
      registerDenoiseAccelerator: options.registerDenoiseAccelerator,
    });
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    return attach(createFastKernelsExtJsFallbackRuntime(`wasm-load-fallback:${reason}`));
  }
}
