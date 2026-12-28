/**
 * `studio-wasm64-extended-suite.wasm` (`--features full-suite`, 40 exports, `ext=0x7ffff`)
 * 지연 로드 전용 타입 안전 런타임 브리지 진입점.
 *
 * - 앱 셸 초기 진입 그래프에서 절대 정적 import하지 않고, 고급 래스터·3D·가상 스튜디오 기능
 *   실행 시점에만 동적 import + `fetch("/wasm/studio-wasm64-extended-suite.wasm")`로 지연 로드한다.
 * - 모든 C-ABI 호출은 `withArena` 스코프에서 `wasm_alloc` → `try ... finally { wasm_free }`를
 *   강제해 정상·오류 경로 모두 선형 메모리 누수 0건을 보장한다.
 */

import {
  detectWasmMemory64Support,
  fetchAndInstantiateWasmUrl,
  inferWasmBinaryCpuTier,
  normalizeWasmArrayBuffer,
} from "./wasm64-cpu-tier";
import { createExtended3dOps } from "./wasm64-extended-suite-3d";
import {
  createExtendedSuiteArenaManager,
  isExtendedSuiteExports,
  type RawExtendedSuiteExports,
} from "./wasm64-extended-suite-arena";
import { createExtendedDrawingProOps } from "./wasm64-extended-suite-drawing";
import { createExtendedNaturalMediaOps } from "./wasm64-extended-suite-natural-media";
import { createExtendedRasterOps } from "./wasm64-extended-suite-raster";
import { createExtendedVirtualSpaceOps } from "./wasm64-extended-suite-virtual-space";
import { createExtendedWave5Ops } from "./wasm64-extended-suite-production-drawing";
import {
  WASM64_EXTENDED_SUITE_EXPECTED_3D_CAPS,
  WASM64_EXTENDED_SUITE_EXPECTED_ABI,
  WASM64_EXTENDED_SUITE_EXPECTED_CAPS,
  WASM64_EXTENDED_SUITE_EXPECTED_DRAWING_PRO_CAPS,
  WASM64_EXTENDED_SUITE_EXPECTED_HOTPATH_CAPS,
  WASM64_EXTENDED_SUITE_EXPECTED_STAGE_CAPS,
  type LoadStudioWasm64ExtendedSuiteOptions,
  type StudioWasm64ExtendedSuiteMetadata,
  type StudioWasm64ExtendedSuiteRuntime,
} from "./wasm64-extended-suite-types";
import {
  STUDIO_WASM64_EXTENDED_SUITE_MEMORY64_URL,
  STUDIO_WASM64_EXTENDED_SUITE_URL,
} from "./wasm64-hotpath-types";
import { createDualAddressWidthWasmAdapter } from "./wasm64-memory64-abi-adapter";
import { setCachedExtendedSuiteRuntimeSlot } from "./wasm64-cached-runtime-slots";

export { STUDIO_WASM64_EXTENDED_SUITE_MEMORY64_URL, STUDIO_WASM64_EXTENDED_SUITE_URL };
export {
  WASM64_EXTENDED_SUITE_EXPECTED_3D_CAPS, WASM64_EXTENDED_SUITE_EXPECTED_ABI,
  WASM64_EXTENDED_SUITE_EXPECTED_CAPS, WASM64_EXTENDED_SUITE_EXPECTED_DRAWING_PRO_CAPS,
  WASM64_EXTENDED_SUITE_EXPECTED_HOTPATH_CAPS, WASM64_EXTENDED_SUITE_EXPECTED_STAGE_CAPS,
} from "./wasm64-extended-suite-types";
export type {
  FoleyFilterModeName, HalftonePatternCode, HalftonePatternName, LiquifyModeCode, LiquifyModeName,
  LoadStudioWasm64ExtendedSuiteOptions, PsdColorModeName, RgbaColorInput, StageDepthRangeName,
  StudioWasm64ExtendedSuiteMetadata, StudioWasm64ExtendedSuiteRuntime, WasmCmykBatchResult,
  WasmCrowdAvatarsBatchInput, WasmCrowdAvatarsBatchResult, WasmCubeLut3dOptions, WasmDelaunayResult,
  WasmDodgeBurnKernelMode, WasmDodgeBurnOptions, WasmDodgeBurnTonalRange, WasmExtendedArenaStats,
  WasmFingerFabrikInput, WasmFingerFabrikParams, WasmFingerFabrikResult, WasmFloodFillOptions,
  WasmFloodFillResult, WasmFoleyBiquadInput, WasmFoleyBiquadResult, WasmFoleyDspParams, WasmHalftoneOptions,
  WasmHalftoneResult, WasmHealCloneOptions, WasmLiquifyFieldOptions, WasmLiquifyOptions, WasmLiquifyResult,
  WasmLtLineartParams, WasmLtLineartResult, WasmMagicWandOptions, WasmMagicWandResult,
  WasmMarchingAntsOptions, WasmMarchingAntsResult, WasmMlsWarpResult, WasmOklchBatchResult,
  WasmPsdHeaderInfo, WasmRasterAdjustmentKind, WasmRgbaBatchResult, WasmSmudgeStrokeOptions,
  WasmSphereOverlapOptions, WasmSphereOverlapResult, WasmStabilizerMode, WasmStageAcousticsLightingInput,
  WasmStageAcousticsLightingResult, WasmStageCullInput, WasmStageCullResult, WasmVectorizeStrokeOptions,
  WasmVectorizeStrokeResult, WasmVerletSpringInput, WasmVerletSpringParams, WasmVerletSpringResult,
  WasmVrmSkinningInput, WasmVrmSkinningResult,
} from "./wasm64-extended-suite-types";

function nowMs(): number {
  return typeof performance !== "undefined" ? performance.now() : Date.now();
}

function assertSuiteCapabilities(e: RawExtendedSuiteExports): {
  readonly abiVersion: number;
  readonly hotpathCapabilitiesMask: number;
  readonly extended3dCapabilitiesMask: number;
  readonly atelierStageCapabilitiesMask: number;
  readonly extendedCapabilitiesMask: number;
  readonly drawingToolsProCapabilitiesMask: number;
} {
  const abiVersion = e.wasm_drawing_core_abi_version() >>> 0;
  const hotpathCapabilitiesMask = e.wasm_hotpath_capabilities() >>> 0;
  const extended3dCapabilitiesMask = e.wasm_extended_3d_capabilities() >>> 0;
  const atelierStageCapabilitiesMask = e.wasm_atelier_stage_3d_capabilities() >>> 0;
  const extendedCapabilitiesMask = e.wasm_extended_capabilities() >>> 0;
  const drawingToolsProCapabilitiesMask = e.wasm_drawing_tools_pro_capabilities() >>> 0;

  if (abiVersion !== WASM64_EXTENDED_SUITE_EXPECTED_ABI) {
    throw new Error(`확장 Wasm 스위트 ABI 버전 불일치: actual=${abiVersion}`);
  }
  if (
    hotpathCapabilitiesMask !== WASM64_EXTENDED_SUITE_EXPECTED_HOTPATH_CAPS ||
    extended3dCapabilitiesMask !== WASM64_EXTENDED_SUITE_EXPECTED_3D_CAPS ||
    atelierStageCapabilitiesMask !== WASM64_EXTENDED_SUITE_EXPECTED_STAGE_CAPS ||
    extendedCapabilitiesMask !== WASM64_EXTENDED_SUITE_EXPECTED_CAPS ||
    drawingToolsProCapabilitiesMask !== WASM64_EXTENDED_SUITE_EXPECTED_DRAWING_PRO_CAPS
  ) {
    throw new Error(
      `확장 Wasm 스위트 기능 비트마스크 불일치: hotpath=0x${hotpathCapabilitiesMask.toString(16)}, 3d=0x${extended3dCapabilitiesMask.toString(16)}, stage=0x${atelierStageCapabilitiesMask.toString(16)}, ext=0x${extendedCapabilitiesMask.toString(16)}, drawPro=0x${drawingToolsProCapabilitiesMask.toString(16)}`,
    );
  }
  return {
    abiVersion,
    hotpathCapabilitiesMask,
    extended3dCapabilitiesMask,
    atelierStageCapabilitiesMask,
    extendedCapabilitiesMask,
    drawingToolsProCapabilitiesMask,
  };
}

function buildExtendedSuiteRuntime(
  e: RawExtendedSuiteExports,
  baseMeta: Omit<StudioWasm64ExtendedSuiteMetadata, "linearMemoryBytes">,
  rawExports?: WebAssembly.Exports,
): StudioWasm64ExtendedSuiteRuntime {
  const manager = createExtendedSuiteArenaManager(e);
  const rasterOps = createExtendedRasterOps(e, manager);
  const drawingProOps = createExtendedDrawingProOps(e, manager);
  const ops3d = createExtended3dOps(e, manager);
  const wave5 = createExtendedWave5Ops(e, manager);
  const naturalMedia = createExtendedNaturalMediaOps(e, manager);
  const virtualSpaceSim = createExtendedVirtualSpaceOps(e, manager);

  return {
    getMetadata: () => ({
      ...baseMeta,
      linearMemoryBytes: manager.isDisposed() ? 0 : e.memory.buffer.byteLength,
    }),
    getArenaStats: manager.getStats,
    ...rasterOps,
    ...drawingProOps,
    ...ops3d,
    wave5,
    naturalMedia,
    virtualSpaceSim,
    getRawExports: rawExports ? () => rawExports : undefined,
    dispose: manager.dispose,
  };
}

/**
 * 이미 확보된 확장 스위트 `.wasm` 바이트(`memory64` 및 `wasm32` 모두 지원)를 직접 인스턴스화한다
 * (Node/Vitest 무모킹 검증 및 오프라인 캐시 경로).
 */
export async function createStudioWasm64ExtendedSuiteFromBytes(
  wasmBytes: Uint8Array | ArrayBuffer,
  options: Pick<LoadStudioWasm64ExtendedSuiteOptions, "cpuTierHint" | "wasmUrl"> = {},
): Promise<StudioWasm64ExtendedSuiteRuntime> {
  const started = nowMs();
  const buffer = normalizeWasmArrayBuffer(wasmBytes);
  const binaryView = new Uint8Array(buffer);
  const { instance } = await WebAssembly.instantiate(buffer, {});
  if (!isExtendedSuiteExports(instance.exports)) {
    throw new Error("studio-wasm64-extended-suite.wasm 필수 확장 export 시그니처가 누락됐어요");
  }
  const dual = createDualAddressWidthWasmAdapter<RawExtendedSuiteExports>(instance.exports, {
    binaryBytes: binaryView,
  });
  const caps = assertSuiteCapabilities(dual.adaptedExports);
  const cpuTier = options.cpuTierHint ?? inferWasmBinaryCpuTier(binaryView);
  return buildExtendedSuiteRuntime(
    dual.adaptedExports,
    {
      ...caps,
      cpuTier,
      addressBits: dual.addressBits,
      memory64Active: dual.memory64Active,
      resolvedUrl: options.wasmUrl ?? null,
      wasmByteLength: buffer.byteLength,
      loadSource: "instantiate-bytes",
      loadElapsedMs: nowMs() - started,
    },
    dual.rawExports,
  );
}

let cachedExtendedSuiteRuntime: StudioWasm64ExtendedSuiteRuntime | null = null;
let warmupExtendedSuitePromise: Promise<StudioWasm64ExtendedSuiteRuntime> | null = null;

/** 이미 로드된 확장 Wasm64 스위트 런타임을 동기 조회한다(미로드 시 null 반환). */
export function getCachedStudioWasm64ExtendedSuiteRuntime(): StudioWasm64ExtendedSuiteRuntime | null {
  return cachedExtendedSuiteRuntime;
}

/** 확장 Wasm64 스위트를 백그라운드에서 한 번만 예열하고 싱글턴으로 캐시한다. */
export function warmStudioWasm64ExtendedSuiteRuntime(
  options: LoadStudioWasm64ExtendedSuiteOptions = {},
): Promise<StudioWasm64ExtendedSuiteRuntime> {
  if (cachedExtendedSuiteRuntime) {
    return Promise.resolve(cachedExtendedSuiteRuntime);
  }
  if (!warmupExtendedSuitePromise) {
    warmupExtendedSuitePromise = loadStudioWasm64ExtendedSuiteRuntime(options).then((runtime) => {
      cachedExtendedSuiteRuntime = runtime;
      setCachedExtendedSuiteRuntimeSlot(runtime);
      return runtime;
    }).catch((err) => {
      warmupExtendedSuitePromise = null;
      throw err;
    });
  }
  return warmupExtendedSuitePromise;
}

/**
 * `studio-wasm64-extended-suite` 바이너리를 지연 로드·인스턴스화한다.
 * `preferMemory64` 활성화 시 `/wasm/studio-wasm64-extended-suite-memory64.wasm`을 우선 시도하고
 * 404/미지원 시 `/wasm/studio-wasm64-extended-suite.wasm`(`wasm32`)으로 무중단 폴백한다.
 */
export async function loadStudioWasm64ExtendedSuiteRuntime(
  options: LoadStudioWasm64ExtendedSuiteOptions = {},
): Promise<StudioWasm64ExtendedSuiteRuntime> {
  if (typeof WebAssembly === "undefined") {
    throw new Error("현재 런타임에서 WebAssembly를 지원하지 않아요");
  }
  if (options.wasmBytes) {
    const runtime = await createStudioWasm64ExtendedSuiteFromBytes(options.wasmBytes, options);
    cachedExtendedSuiteRuntime = runtime;
    setCachedExtendedSuiteRuntimeSlot(runtime);
    return runtime;
  }
  const fetchImpl = options.fetchFn ?? (typeof fetch === "function" ? fetch : null);
  if (!fetchImpl) {
    throw new Error("fetch API가 없어 확장 Wasm 스위트를 네트워크에서 로드할 수 없어요");
  }
  const started = nowMs();
  const shouldPreferMemory64 =
    options.preferMemory64 ??
    (typeof window !== "undefined" && !options.fetchFn && !options.wasmUrl);
  const candidateUrls: readonly { readonly url: string; readonly isMemory64?: boolean }[] =
    options.wasmUrl
      ? [{ url: options.wasmUrl }]
      : shouldPreferMemory64 && detectWasmMemory64Support(options.validateFn)
        ? [
            { url: STUDIO_WASM64_EXTENDED_SUITE_MEMORY64_URL, isMemory64: true },
            { url: STUDIO_WASM64_EXTENDED_SUITE_URL, isMemory64: false },
          ]
        : [{ url: STUDIO_WASM64_EXTENDED_SUITE_URL, isMemory64: false }];

  let lastError: unknown = null;
  for (const candidate of candidateUrls) {
    try {
      const fetched = await fetchAndInstantiateWasmUrl(candidate.url, fetchImpl);
      if (!isExtendedSuiteExports(fetched.instance.exports)) {
        throw new Error(`studio-wasm64-extended-suite.wasm 필수 확장 export 누락 (${candidate.url})`);
      }
      const dual = createDualAddressWidthWasmAdapter<RawExtendedSuiteExports>(
        fetched.instance.exports,
        {
          binaryBytes: fetched.binaryBytes,
          isMemory64Hint: fetched.binaryBytes ? undefined : candidate.isMemory64,
        },
      );
      const caps = assertSuiteCapabilities(dual.adaptedExports);
      const cpuTier =
        options.cpuTierHint ??
        (fetched.binaryBytes ? inferWasmBinaryCpuTier(fetched.binaryBytes) : "wasm-relaxed-simd");
      const runtime = buildExtendedSuiteRuntime(
        dual.adaptedExports,
        {
          ...caps,
          cpuTier,
          addressBits: dual.addressBits,
          memory64Active: dual.memory64Active,
          resolvedUrl: candidate.url,
          wasmByteLength: fetched.byteLength,
          loadSource: fetched.loadSource,
          loadElapsedMs: nowMs() - started,
        },
        dual.rawExports,
      );
      cachedExtendedSuiteRuntime = runtime;
      setCachedExtendedSuiteRuntimeSlot(runtime);
      return runtime;
    } catch (err) {
      lastError = err;
    }
  }
  throw lastError instanceof Error
    ? lastError
    : new Error(`확장 Wasm 스위트 로드 실패: ${String(lastError)}`);
}

/** `loadStudioWasm64ExtendedSuiteRuntime` 별칭 (`preferMemory64: true` 옵션 지원). */
export const loadStudioWasm64ExtendedSuite = loadStudioWasm64ExtendedSuiteRuntime;
