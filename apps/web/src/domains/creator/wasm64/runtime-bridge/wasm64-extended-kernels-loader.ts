/**
 * `studio-wasm64-fast-kernels` Track-14 2차 실물 Rust WASM64(`memory64` + `wasm32`) 커널 4종 로더.
 *
 * - 1) `xpbdClothDistanceStep`: 3D 의상·헤어 XPBD 거리 제약 다중 반복 제자리 솔버
 * - 2) `wetPaperCapillaryStep`: 가변 점성 2D 수채 모세관 확산·증발·커피링 역류(Backrun) 스텝
 * - 3) `photoSketchExtractLines`: Photo-to-ToonStack 적응형 그림자 제거·선화 추출기
 * - 4) `foleyBiquadFrictionBlock`: xorshift32 + 직렬 Bandpass/Lowshelf Biquad 실시간 Foley DSP 블록
 *
 * Fable-5.2 하드닝 규약(`ensureSlot` `0x7fff_ffff`/NaN/정수 가드, 분리 버퍼 차단,
 * `memory.grow` 전 슬롯 선할당, 비중첩 검증, `dispose` 시 라이브 가속기 자동 해제)을 준수하며
 * 오프라인·미지원 환경에서는 동일 수식의 순수 JS 폴백으로 무중단 전환한다.
 */

import {
  getStudioPhotoSketchWasm64Accelerator,
  registerStudioPhotoSketchWasm64Accelerator,
  type StudioPhotoSketchWasm64Accelerator,
} from "../../lt-convert/studio-photo-lt-background";
import {
  getStudioFoleyWasm64Accelerator,
  registerStudioFoleyWasm64Accelerator,
  type StudioFoleyFrictionWasm64Accelerator,
} from "../../studio-cuttoon-editor/studio-live-stroke-foley-pcm-bridge";
import {
  getStudioXpbdWasm64Accelerator,
  registerStudioXpbdWasm64Accelerator,
  type StudioXpbdDistanceWasm64Accelerator,
} from "../../webgpu-xpbd-lighting/webgpu-xpbd-solver";
import { fetchAndInstantiateWasmUrl } from "./wasm64-cpu-tier";
import {
  createDualAddressWidthWasmAdapter,
  detectWasmMemory64Support,
  inspectWasmBinaryMemorySection,
  WASM_MEMORY64_FLAG,
} from "./wasm64-memory64-abi-adapter";
import { createWasmLinearMemoryViewCache } from "./wasm64-tile-scratch-pool";
import {
  assertAttachedBuffer,
  foleyBiquadFrictionBlockJs,
  photoSketchExtractLinesJs,
  validateFoleyArgs,
  validatePhotoSketchArgs,
  validateWetPaperArgs,
  validateXpbdArgs,
  WAVE2_FOLEY_STATE_LEN,
  wetPaperCapillaryStepJs,
  xpbdClothDistanceStepJs,
} from "./wasm64-extended-kernels-js-fallback";

export {
  foleyBiquadFrictionBlockJs,
  photoSketchExtractLinesJs,
  WAVE2_FOLEY_DEFAULT_SEED,
  WAVE2_FOLEY_MAX_SAMPLES,
  WAVE2_FOLEY_STATE_LEN,
  WAVE2_PHOTO_SKETCH_MAX_RADIUS,
  WAVE2_XPBD_MAX_ITERATIONS,
  wetPaperCapillaryStepJs,
  xpbdClothDistanceStepJs,
} from "./wasm64-extended-kernels-js-fallback";

export const STUDIO_WASM64_WAVE2_MEMORY64_URL = "/wasm/studio-wasm64-fast-kernels-memory64.wasm";
export const STUDIO_WASM64_WAVE2_URL = "/wasm/studio-wasm64-fast-kernels.wasm";

export const WAVE2_KERNELS_EXPECTED_ABI = 1;
export const WAVE2_KERNELS_EXPECTED_CAPS = 0x0f;
export const WAVE2_KERNELS_EXPECTED_EXT_CAPS = 0x07;
export const WAVE2_KERNELS_CAP_BIT = 1 << 3;
export const WAVE2_KERNELS_EXPECTED_WAVE2_CAPS = 0x0f;

const WASM32_MAX_SLOT_BYTES = 0x7fff_ffff;

export type Wave2KernelsBackend = "wasm64" | "wasm32" | "js";

export interface Wave2KernelsMetadata {
  readonly backend: Wave2KernelsBackend;
  readonly addressBits: 64 | 32 | 0;
  readonly memory64Active: boolean;
  readonly memoryFlags: number | null;
  readonly abiVersion: number;
  readonly capabilitiesMask: number;
  readonly extCapabilitiesMask: number;
  readonly wave2CapabilitiesMask: number;
  readonly wasmByteLength: number;
  readonly resolvedUrl: string | null;
  readonly fallbackReason: string | null;
}

export interface LoadWave2KernelsOptions {
  readonly forceJsFallback?: boolean;
  readonly forceBackend?: "auto" | Wave2KernelsBackend;
  readonly wasm64Bytes?: Uint8Array;
  readonly wasm32Bytes?: Uint8Array;
  readonly wasm64Url?: string;
  readonly wasm32Url?: string;
  readonly fetchFn?: typeof fetch;
  readonly validateFn?: (bytes: Uint8Array) => boolean;
  /** true이면 로드 완료 시 XPBD·Foley·Photo-Sketch 라이브 핫패스 가속기에 일괄 등록한다. */
  readonly registerLiveHotpaths?: boolean;
  readonly registerXpbdAccelerator?: boolean;
  readonly registerFoleyAccelerator?: boolean;
  readonly registerPhotoSketchAccelerator?: boolean;
}

export interface Wave2KernelsRuntime
  extends StudioXpbdDistanceWasm64Accelerator,
    StudioFoleyFrictionWasm64Accelerator,
    StudioPhotoSketchWasm64Accelerator {
  readonly backend: Wave2KernelsBackend;
  readonly addressBits: 64 | 32 | 0;
  readonly memory64Active: boolean;
  readonly getMetadata: () => Wave2KernelsMetadata;
  readonly wetPaperCapillaryStep: (
    pigmentIn: Float32Array, wetnessIn: Float32Array, paperGrain: Float32Array,
    pigmentOut: Float32Array, wetnessOut: Float32Array,
    width: number, height: number, diffusionRate: number, evaporationRate: number, backrunStrength: number,
  ) => number;
  readonly getLinearMemoryBytes: () => number;
  readonly dispose: () => void;
}

interface AdaptedWave2KernelsExports {
  readonly memory: WebAssembly.Memory;
  readonly wasm_fast_kernels_abi_version: () => number;
  readonly wasm_fast_kernels_capabilities: () => number;
  readonly wasm_fast_kernels_ext_capabilities: () => number;
  readonly wasm_fast_kernels_wave2_capabilities: () => number;
  readonly wasm_pointer_width_bits: () => number;
  readonly wasm_alloc: (byteLen: number) => number;
  readonly wasm_free: (ptr: number, byteLen: number) => void;
  readonly toonstudio_xpbd_cloth_distance_step: (
    positionsPtr: number, invMassPtr: number, edgesPtr: number, restLengthsPtr: number, lambdasPtr: number,
    vertexCount: number, edgeCount: number, iterations: number, compliance: number, dt: number,
  ) => number;
  readonly toonstudio_wet_paper_capillary_step: (
    pigmentInPtr: number, wetnessInPtr: number, paperGrainPtr: number,
    pigmentOutPtr: number, wetnessOutPtr: number,
    width: number, height: number, diffusionRate: number, evaporationRate: number, backrunStrength: number,
  ) => number;
  readonly toonstudio_photo_sketch_extract_lines: (
    srcRgbaPtr: number, dstRgbaPtr: number, width: number, height: number,
    radius: number, sensitivity: number, blackPoint: number,
  ) => number;
  readonly toonstudio_foley_biquad_friction_block: (
    outPtr: number, statePtr: number, sampleCount: number, channels: number,
    strokeSpeed: number, pressure: number, tiltRad: number, substrateRoughness: number, sampleRate: number,
  ) => number;
}

const REQUIRED_WAVE2_EXPORTS: readonly string[] = Object.freeze([
  "memory",
  "wasm_fast_kernels_abi_version",
  "wasm_fast_kernels_capabilities",
  "wasm_fast_kernels_ext_capabilities",
  "wasm_fast_kernels_wave2_capabilities",
  "wasm_pointer_width_bits",
  "wasm_alloc",
  "wasm_free",
  "toonstudio_xpbd_cloth_distance_step",
  "toonstudio_wet_paper_capillary_step",
  "toonstudio_photo_sketch_extract_lines",
  "toonstudio_foley_biquad_friction_block",
]);

interface ScratchSlot {
  ptr: number;
  capacity: number;
}

type HotpathRegistrationOptions = Pick<
  LoadWave2KernelsOptions,
  "registerLiveHotpaths" | "registerXpbdAccelerator" | "registerFoleyAccelerator" | "registerPhotoSketchAccelerator"
>;

let cachedExtendedKernelsRuntime: Wave2KernelsRuntime | null = null;
let warmupExtendedKernelsPromise: Promise<Wave2KernelsRuntime> | null = null;

function unregisterRuntimeHotpaths(runtime: Wave2KernelsRuntime): void {
  if (cachedExtendedKernelsRuntime === runtime) cachedExtendedKernelsRuntime = null;
  if (getStudioXpbdWasm64Accelerator() === runtime) registerStudioXpbdWasm64Accelerator(null);
  if (getStudioFoleyWasm64Accelerator() === runtime) registerStudioFoleyWasm64Accelerator(null);
  if (getStudioPhotoSketchWasm64Accelerator() === runtime) registerStudioPhotoSketchWasm64Accelerator(null);
}

function attachRuntimeHotpaths(
  runtime: Wave2KernelsRuntime,
  options: HotpathRegistrationOptions,
): Wave2KernelsRuntime {
  if (options.registerLiveHotpaths) {
    cachedExtendedKernelsRuntime = runtime;
  }
  if (options.registerLiveHotpaths || options.registerXpbdAccelerator) {
    registerStudioXpbdWasm64Accelerator(runtime);
  }
  if (options.registerLiveHotpaths || options.registerFoleyAccelerator) {
    registerStudioFoleyWasm64Accelerator(runtime);
  }
  if (options.registerLiveHotpaths || options.registerPhotoSketchAccelerator) {
    registerStudioPhotoSketchWasm64Accelerator(runtime);
  }
  return runtime;
}

/** 오프라인·미지원 환경용 Wave-2 순수 JS 폴백 런타임을 생성한다. */
export function createWave2KernelsJsFallbackRuntime(
  fallbackReason: string | null = null,
): Wave2KernelsRuntime {
  const metadata: Wave2KernelsMetadata = Object.freeze({
    backend: "js",
    addressBits: 0,
    memory64Active: false,
    memoryFlags: null,
    abiVersion: WAVE2_KERNELS_EXPECTED_ABI,
    capabilitiesMask: WAVE2_KERNELS_EXPECTED_CAPS,
    extCapabilitiesMask: WAVE2_KERNELS_EXPECTED_EXT_CAPS,
    wave2CapabilitiesMask: WAVE2_KERNELS_EXPECTED_WAVE2_CAPS,
    wasmByteLength: 0,
    resolvedUrl: null,
    fallbackReason,
  });

  let disposed = false;
  const assertAlive = (): void => {
    if (disposed) throw new Error("해제된 Wave2KernelsRuntime 인스턴스는 호출할 수 없어요.");
  };

  const runtime: Wave2KernelsRuntime = {
    backend: "js",
    addressBits: 0,
    memory64Active: false,
    getMetadata: () => metadata,
    xpbdClothDistanceStep(p, m, e, r, vc, ec, it, c, dt) {
      assertAlive();
      return xpbdClothDistanceStepJs(p, m, e, r, vc, ec, it, c, dt);
    },
    wetPaperCapillaryStep(pIn, wIn, g, pOut, wOut, w, h, d, ev, b) {
      assertAlive();
      return wetPaperCapillaryStepJs(pIn, wIn, g, pOut, wOut, w, h, d, ev, b);
    },
    photoSketchExtractLines(src, dst, w, h, rad, sens, bp) {
      assertAlive();
      return photoSketchExtractLinesJs(src, dst, w, h, rad, sens, bp);
    },
    foleyBiquadFrictionBlock(out, st, sc, ch, spd, prs, tilt, rough, sr) {
      assertAlive();
      return foleyBiquadFrictionBlockJs(out, st, sc, ch, spd, prs, tilt, rough, sr);
    },
    getLinearMemoryBytes: () => 0,
    dispose() {
      if (disposed) return;
      disposed = true;
      unregisterRuntimeHotpaths(runtime);
    },
  };
  return runtime;
}

function buildWasmWave2Runtime(
  exportsObj: AdaptedWave2KernelsExports,
  meta: Wave2KernelsMetadata,
): Wave2KernelsRuntime {
  const memCache = createWasmLinearMemoryViewCache(exportsObj.memory);
  const slots: ScratchSlot[] = Array.from({ length: 5 }, () => ({ ptr: 0, capacity: 0 }));
  let disposed = false;

  const ensureSlot = (slotIdx: number, requiredBytes: number): number => {
    if (disposed) throw new Error("해제된 Wave2KernelsRuntime 인스턴스는 호출할 수 없어요.");
    if (
      !Number.isSafeInteger(requiredBytes) ||
      requiredBytes < 0 ||
      (meta.addressBits === 32 && requiredBytes > WASM32_MAX_SLOT_BYTES)
    ) {
      throw new RangeError(`유효하지 않은 Wasm 선형 메모리 슬롯 크기예요: ${String(requiredBytes)}`);
    }
    if (requiredBytes === 0) return 0;
    const allocBytes = Math.max(16, requiredBytes);
    if (meta.addressBits === 32 && allocBytes > WASM32_MAX_SLOT_BYTES) {
      throw new RangeError(`Wasm32 슬롯 상한(0x7fffffff)을 초과했어요: ${String(allocBytes)}`);
    }
    const slot = slots[slotIdx]!;
    if (slot.ptr > 0 && slot.capacity >= allocBytes) return slot.ptr;
    if (slot.ptr > 0 && slot.capacity > 0) {
      exportsObj.wasm_free(slot.ptr, slot.capacity);
      slot.ptr = 0;
      slot.capacity = 0;
    }
    const ptr = exportsObj.wasm_alloc(allocBytes);
    if (!Number.isSafeInteger(ptr) || ptr <= 0) {
      throw new Error(`WASM Wave-2 선형 메모리 할당 실패 (${String(allocBytes)} B)`);
    }
    slot.ptr = ptr;
    slot.capacity = allocBytes;
    return ptr;
  };

  const assertCode = (code: number, name: string): number => {
    if (!Number.isFinite(code) || code < 0) {
      throw new Error(`WASM Wave-2 커널(${name}) 오류 코드 반환: ${String(code)}`);
    }
    return code;
  };

  const runtime: Wave2KernelsRuntime = {
    backend: meta.backend,
    addressBits: meta.addressBits,
    memory64Active: meta.memory64Active,
    getMetadata: () => meta,

    xpbdClothDistanceStep(positions, invMass, edges, restLengths, vertexCount, edgeCount, iterations, compliance, dt) {
      validateXpbdArgs(positions, invMass, edges, restLengths, vertexCount, edgeCount, iterations, compliance, dt);
      const posPtr = ensureSlot(0, positions.byteLength);
      const massPtr = ensureSlot(1, invMass.byteLength);
      const edgePtr = edgeCount > 0 ? ensureSlot(2, edges.byteLength) : 0;
      const restPtr = edgeCount > 0 ? ensureSlot(3, restLengths.byteLength) : 0;
      const lambdasPtr = edgeCount > 0 ? ensureSlot(4, edgeCount * 4) : 0;

      memCache.writeF32(posPtr, positions);
      memCache.writeF32(massPtr, invMass);
      if (edgeCount > 0) {
        memCache.writeU32(edgePtr, edges);
        memCache.writeF32(restPtr, restLengths);
      }
      const solved = assertCode(
        exportsObj.toonstudio_xpbd_cloth_distance_step(
          posPtr, massPtr, edgePtr, restPtr, lambdasPtr,
          vertexCount >>> 0, edgeCount >>> 0, iterations >>> 0, compliance, dt,
        ),
        "toonstudio_xpbd_cloth_distance_step",
      );
      memCache.readF32Into(posPtr, positions.length, positions);
      return solved;
    },

    wetPaperCapillaryStep(
      pigmentIn, wetnessIn, paperGrain, pigmentOut, wetnessOut,
      width, height, diffusionRate, evaporationRate, backrunStrength,
    ) {
      const pixelCount = validateWetPaperArgs(
        pigmentIn, wetnessIn, paperGrain, pigmentOut, wetnessOut,
        width, height, diffusionRate, evaporationRate, backrunStrength,
      );
      const rgbaLen = pixelCount * 4;
      const pInPtr = ensureSlot(0, rgbaLen * 4);
      const wInPtr = ensureSlot(1, pixelCount * 4);
      const grainPtr = ensureSlot(2, pixelCount * 4);
      const pOutPtr = ensureSlot(3, rgbaLen * 4);
      const wOutPtr = ensureSlot(4, pixelCount * 4);

      memCache.writeF32(pInPtr, pigmentIn);
      memCache.writeF32(wInPtr, wetnessIn);
      memCache.writeF32(grainPtr, paperGrain);
      const processed = assertCode(
        exportsObj.toonstudio_wet_paper_capillary_step(
          pInPtr, wInPtr, grainPtr, pOutPtr, wOutPtr,
          width >>> 0, height >>> 0, diffusionRate, evaporationRate, backrunStrength,
        ),
        "toonstudio_wet_paper_capillary_step",
      );
      memCache.readF32Into(pOutPtr, rgbaLen, pigmentOut);
      memCache.readF32Into(wOutPtr, pixelCount, wetnessOut);
      return processed;
    },

    photoSketchExtractLines(srcRgba, dstRgba, width, height, radius, sensitivity, blackPoint) {
      const pixelCount = validatePhotoSketchArgs(srcRgba, dstRgba, width, height, radius, sensitivity, blackPoint);
      const byteLen = pixelCount * 4;
      const srcPtr = ensureSlot(0, byteLen);
      const dstPtr = ensureSlot(1, byteLen);
      memCache.writeU8(srcPtr, srcRgba);
      const inkPixels = assertCode(
        exportsObj.toonstudio_photo_sketch_extract_lines(
          srcPtr, dstPtr, width >>> 0, height >>> 0, radius >>> 0, sensitivity, blackPoint,
        ),
        "toonstudio_photo_sketch_extract_lines",
      );
      memCache.readU8Into(dstPtr, byteLen, dstRgba);
      return inkPixels;
    },

    foleyBiquadFrictionBlock(
      out, state, sampleCount, channels, strokeSpeed, pressure, tiltRad, substrateRoughness, sampleRate,
    ) {
      validateFoleyArgs(out, state, sampleCount, channels, strokeSpeed, pressure, tiltRad, substrateRoughness, sampleRate);
      const outPtr = ensureSlot(0, out.byteLength);
      const statePtr = ensureSlot(1, state.byteLength);
      memCache.writeF32(statePtr, state);
      const rendered = assertCode(
        exportsObj.toonstudio_foley_biquad_friction_block(
          outPtr, statePtr, sampleCount >>> 0, channels >>> 0,
          strokeSpeed, pressure, tiltRad, substrateRoughness, sampleRate,
        ),
        "toonstudio_foley_biquad_friction_block",
      );
      memCache.readF32Into(outPtr, out.length, out);
      memCache.readF32Into(statePtr, WAVE2_FOLEY_STATE_LEN, state);
      return rendered;
    },

    getLinearMemoryBytes: () => (disposed ? 0 : exportsObj.memory.buffer.byteLength),

    dispose() {
      if (disposed) return;
      disposed = true;
      unregisterRuntimeHotpaths(runtime);
      for (const slot of slots) {
        if (slot.ptr > 0 && slot.capacity > 0) exportsObj.wasm_free(slot.ptr, slot.capacity);
        slot.ptr = 0;
        slot.capacity = 0;
      }
    },
  };

  return runtime;
}

function validateMemorySectionExpectation(
  binaryBytes: Uint8Array,
  expectMemory64?: boolean,
): number | null {
  const section = inspectWasmBinaryMemorySection(binaryBytes);
  if (!section.validWasmHeader || !section.hasMemorySection) {
    throw new Error("유효한 WebAssembly 바이너리 또는 Section 5(Memory)가 아니에요.");
  }
  if (expectMemory64 === true && !section.isMemory64) {
    throw new Error(`memory64 플래그(0x${WASM_MEMORY64_FLAG.toString(16)})가 누락됐어요: flags=${String(section.flags)}`);
  }
  if (expectMemory64 === false && section.isMemory64) {
    throw new Error(`wasm32 바이너리에 memory64 플래그가 설정돼 있어요: flags=${String(section.flags)}`);
  }
  return section.flags;
}

function createWave2KernelsFromInstance(
  instance: WebAssembly.Instance,
  meta: {
    readonly binaryBytes: Uint8Array | null;
    readonly memoryFlags: number | null;
    readonly wasmByteLength: number;
  },
  options: { readonly expectMemory64?: boolean; readonly resolvedUrl?: string | null } & HotpathRegistrationOptions = {},
): Wave2KernelsRuntime {
  for (const exportName of REQUIRED_WAVE2_EXPORTS) {
    if (!(exportName in instance.exports)) {
      throw new Error(`studio-wasm64-fast-kernels 필수 Wave-2 export 누락: ${exportName}`);
    }
  }

  const dual = createDualAddressWidthWasmAdapter<AdaptedWave2KernelsExports>(instance.exports, {
    binaryBytes: meta.binaryBytes,
  });
  if (options.expectMemory64 === true && !dual.memory64Active) {
    throw new Error(`memory64 플래그(0x${WASM_MEMORY64_FLAG.toString(16)})가 누락됐어요`);
  }
  if (options.expectMemory64 === false && dual.memory64Active) {
    throw new Error("wasm32 바이너리에 memory64 플래그가 설정돼 있어요");
  }
  const e = dual.adaptedExports;
  const abiVersion = e.wasm_fast_kernels_abi_version() >>> 0;
  const capabilitiesMask = e.wasm_fast_kernels_capabilities() >>> 0;
  const extCapabilitiesMask = e.wasm_fast_kernels_ext_capabilities() >>> 0;
  const wave2CapabilitiesMask = e.wasm_fast_kernels_wave2_capabilities() >>> 0;
  const ptrBits = e.wasm_pointer_width_bits() >>> 0;

  if (abiVersion !== WAVE2_KERNELS_EXPECTED_ABI) {
    throw new Error(`Wave-2 ABI 버전 불일치: actual=${String(abiVersion)}`);
  }
  if (capabilitiesMask !== WAVE2_KERNELS_EXPECTED_CAPS) {
    throw new Error(`기본 기능 마스크 불일치: 0x${capabilitiesMask.toString(16)}`);
  }
  if (extCapabilitiesMask !== WAVE2_KERNELS_EXPECTED_EXT_CAPS) {
    throw new Error(`확장 기능 마스크 불일치: 0x${extCapabilitiesMask.toString(16)}`);
  }
  if (
    wave2CapabilitiesMask !== WAVE2_KERNELS_EXPECTED_WAVE2_CAPS ||
    (wave2CapabilitiesMask & WAVE2_KERNELS_CAP_BIT) !== WAVE2_KERNELS_CAP_BIT
  ) {
    throw new Error(`Wave-2 기능 마스크 불일치: 0x${wave2CapabilitiesMask.toString(16)}`);
  }
  if (ptrBits !== dual.addressBits) {
    throw new Error(`포인터 비트폭 불일치: expected=${String(dual.addressBits)}, actual=${String(ptrBits)}`);
  }

  const runtime = buildWasmWave2Runtime(
    e,
    Object.freeze({
      backend: dual.memory64Active ? "wasm64" : "wasm32",
      addressBits: dual.addressBits,
      memory64Active: dual.memory64Active,
      memoryFlags: meta.memoryFlags,
      abiVersion,
      capabilitiesMask,
      extCapabilitiesMask,
      wave2CapabilitiesMask,
      wasmByteLength: meta.wasmByteLength,
      resolvedUrl: options.resolvedUrl ?? null,
      fallbackReason: null,
    }),
  );
  return attachRuntimeHotpaths(runtime, options);
}

/** 이미 확보된 `studio-wasm64-fast-kernels` `.wasm` 바이트에서 Wave-2 런타임을 생성한다. */
export async function createWave2KernelsFromBytes(
  wasmBytes: Uint8Array | ArrayBuffer,
  options: { readonly expectMemory64?: boolean; readonly resolvedUrl?: string | null } & HotpathRegistrationOptions = {},
): Promise<Wave2KernelsRuntime> {
  const view =
    wasmBytes instanceof Uint8Array
      ? new Uint8Array(wasmBytes.byteLength)
      : new Uint8Array(wasmBytes.slice(0));
  if (wasmBytes instanceof Uint8Array) {
    assertAttachedBuffer(wasmBytes, "wasmBytes");
    view.set(wasmBytes);
  }
  const memoryFlags = validateMemorySectionExpectation(view, options.expectMemory64);
  const { instance } = await WebAssembly.instantiate(view.buffer, {});
  return createWave2KernelsFromInstance(
    instance,
    { binaryBytes: view, memoryFlags, wasmByteLength: view.byteLength },
    options,
  );
}

async function loadWave2KernelsSource(
  directBytes: Uint8Array | undefined,
  url: string,
  fetchFn: typeof fetch | null,
  expectMemory64: boolean,
  options: HotpathRegistrationOptions,
): Promise<Wave2KernelsRuntime> {
  if (directBytes) {
    return createWave2KernelsFromBytes(directBytes, { ...options, expectMemory64, resolvedUrl: url });
  }
  if (!fetchFn) throw new Error(`fetch API가 없어 WASM 바이너리를 로드할 수 없어요: ${url}`);
  const fetched = await fetchAndInstantiateWasmUrl(url, fetchFn);
  const memoryFlags = fetched.binaryBytes
    ? validateMemorySectionExpectation(fetched.binaryBytes, expectMemory64)
    : null;
  return createWave2KernelsFromInstance(
    fetched.instance,
    { binaryBytes: fetched.binaryBytes, memoryFlags, wasmByteLength: fetched.byteLength },
    { ...options, expectMemory64, resolvedUrl: url },
  );
}

/** `memory64` 우선 -> `wasm32` 폴백 -> 순수 JS 폴백 순서로 Wave-2 고속 커널 런타임을 로드한다. */
export async function loadWave2KernelsRuntime(
  options: LoadWave2KernelsOptions = {},
): Promise<Wave2KernelsRuntime> {
  if (options.forceJsFallback || options.forceBackend === "js") {
    return attachRuntimeHotpaths(
      createWave2KernelsJsFallbackRuntime(
        options.forceJsFallback ? "forceJsFallback" : "forceBackend=js",
      ),
      options,
    );
  }

  const fetchFn = options.fetchFn ?? (typeof fetch === "function" ? fetch : null);
  const wasm64Url = options.wasm64Url ?? STUDIO_WASM64_WAVE2_MEMORY64_URL;
  const wasm32Url = options.wasm32Url ?? STUDIO_WASM64_WAVE2_URL;
  const mode = options.forceBackend ?? "auto";

  if (mode === "wasm64") {
    return loadWave2KernelsSource(options.wasm64Bytes, wasm64Url, fetchFn, true, options);
  }
  if (mode === "wasm32") {
    return loadWave2KernelsSource(options.wasm32Bytes, wasm32Url, fetchFn, false, options);
  }

  if (detectWasmMemory64Support(options.validateFn)) {
    try {
      return await loadWave2KernelsSource(options.wasm64Bytes, wasm64Url, fetchFn, true, options);
    } catch {
      // wasm32 폴백으로 안전 전환
    }
  }

  try {
    return await loadWave2KernelsSource(options.wasm32Bytes, wasm32Url, fetchFn, false, options);
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    return attachRuntimeHotpaths(
      createWave2KernelsJsFallbackRuntime(`wasm-load-fallback:${reason}`),
      options,
    );
  }
}

export function getCachedExtendedKernelsRuntime(): Wave2KernelsRuntime | null {
  return cachedExtendedKernelsRuntime;
}

export function warmExtendedKernelsRuntime(
  options: LoadWave2KernelsOptions = {},
): Promise<Wave2KernelsRuntime> {
  if (cachedExtendedKernelsRuntime && cachedExtendedKernelsRuntime.backend !== "js") {
    return Promise.resolve(cachedExtendedKernelsRuntime);
  }
  if (!warmupExtendedKernelsPromise) {
    warmupExtendedKernelsPromise = loadWave2KernelsRuntime({
      registerLiveHotpaths: true,
      ...options,
    }).catch((err) => {
      warmupExtendedKernelsPromise = null;
      throw err;
    });
  }
  return warmupExtendedKernelsPromise;
}

export function triggerExtendedKernelsBrowserPrewarm(): void {
  if (cachedExtendedKernelsRuntime || warmupExtendedKernelsPromise) return;
  const hasHttp =
    typeof fetch === "function" &&
    typeof location !== "undefined" &&
    (location.protocol === "http:" || location.protocol === "https:");
  if (hasHttp) {
    void warmExtendedKernelsRuntime().catch(() => undefined);
  }
}
