/**
 * `crates/studio-wasm64-drawing-core` 실제 `.wasm` 번들 런타임 핫패스 브리지 진입점.
 */

export {
  benchmarkWasm64VsJsHotpaths,
  createDualAddressWidthWasmAdapter,
  createHotpathBenchmarkFixtures,
  createStudioWasm64HotpathFromBytes,
  createStudioWasm64JsFallbackRuntime,
  DEFAULT_IMPASTO_LIGHT_PARAMS,
  DEFAULT_WASM64_HOTPATH_ROUTING,
  detectWasmCpuTier,
  detectWasmMemory64Support,
  inferCpuTierFromUrl,
  inferWasmBinaryCpuTier,
  inspectWasmBinaryMemorySection,
  loadStudioWasm64HotpathRuntime,
  loadStudioWasm64Memory64Hotpath,
  probeWasmCpuTierCapabilities,
  resolveWasmCoreTierCandidates,
  STUDIO_WASM64_CORE_MEMORY64_URL,
  STUDIO_WASM64_CORE_RELAXED_SIMD_URL,
  STUDIO_WASM64_CORE_SIMD_URL,
  STUDIO_WASM64_CORE_URL,
  STUDIO_WASM64_EXTENDED_SUITE_MEMORY64_URL,
  STUDIO_WASM64_EXTENDED_SUITE_URL,
  WASM64_HOTPATH_EXPECTED_ABI,
  WASM64_HOTPATH_EXPECTED_CAPABILITIES,
  WASM_MEMORY64_FLAG,
  WASM_MEMORY64_PROBE_BYTES,
  WASM_RELAXED_SIMD_PROBE_BYTES,
  WASM_SCALAR_PROBE_BYTES,
  WASM_SIMD128_PROBE_BYTES,
  type DualAddressWidthWasmAdapter,
  type HotpathBenchmarkFixtures,
  type HotpathBenchmarkSuiteResult,
  type HotpathBlurOptions,
  type HotpathBlurResult,
  type HotpathImpastoOptions,
  type HotpathImpastoResult,
  type HotpathKernelBenchmarkEntry,
  type HotpathKm16StripResult,
  type HotpathTileCompositeOptions,
  type HotpathTileCompositeResult,
  type HotpathUnsharpOptions,
  type HotpathUnsharpResult,
  type HotpathXorDeltaResult,
  type ImpastoLightParams,
  type LoadStudioWasm64HotpathOptions,
  type StudioWasm64HotpathMetadata,
  type StudioWasm64HotpathRuntime,
  type StudioWasm64HotpathTelemetry,
  type TileBlendModeCode,
  type Wasm64CpuTier,
  type Wasm64CpuTierProbe,
  type Wasm64ExecutableTier,
  type Wasm64HotpathBackendMode,
  type Wasm64HotpathLoadSource,
  type Wasm64HotpathRouteKey,
  type Wasm64HotpathRoutingConfig,
  type WasmBinaryMemorySectionInfo,
  type WasmCoreTierCandidate,
  type WasmDirtyRect,
  type WasmValidateFn,
  type ZeroCopyUnsharpViewResult,
} from "./wasm64-hotpath-loader";

export type {
  LoadStudioWasm64ExtendedSuiteOptions,
  StudioWasm64ExtendedSuiteMetadata,
  StudioWasm64ExtendedSuiteRuntime,
} from "./wasm64-extended-suite-types";

/** 확장 스위트 런타임을 동적 청크로 지연 로드한다 (`preferMemory64: true` 옵션 지원). */
export async function loadStudioWasm64ExtendedSuite(
  options?: import("./wasm64-extended-suite-types").LoadStudioWasm64ExtendedSuiteOptions,
): Promise<import("./wasm64-extended-suite-types").StudioWasm64ExtendedSuiteRuntime> {
  const mod = await import("./wasm64-extended-suite-loader");
  return mod.loadStudioWasm64ExtendedSuiteRuntime(options);
}

export {
  StudioWasm64HotpathPanel,
  type StudioWasm64HotpathPanelProps,
} from "./StudioWasm64HotpathPanel";

export {
  atrousDenoiseStepRgbaJs,
  createFastKernelsExtFromBytes,
  createFastKernelsExtJsFallbackRuntime,
  FAST_KERNELS_EXT_EXPECTED_ABI,
  FAST_KERNELS_EXT_EXPECTED_CAPS,
  FAST_KERNELS_EXT_EXPECTED_EXT_CAPS,
  hairlineDarkRidgeBinarizeU8Js,
  loadFastKernelsExtRuntime,
  STUDIO_WASM64_FAST_KERNELS_MEMORY64_URL,
  STUDIO_WASM64_FAST_KERNELS_URL,
  subinkAntibleedDilateU8Js,
  type FastKernelsExtBackend,
  type FastKernelsExtMetadata,
  type FastKernelsExtRuntime,
  type LoadFastKernelsExtOptions,
} from "./wasm64-fast-kernels-ext-loader";

export {
  createWave2KernelsFromBytes,
  createWave2KernelsJsFallbackRuntime,
  foleyBiquadFrictionBlockJs,
  loadWave2KernelsRuntime,
  photoSketchExtractLinesJs,
  STUDIO_WASM64_WAVE2_MEMORY64_URL,
  STUDIO_WASM64_WAVE2_URL,
  WAVE2_FOLEY_DEFAULT_SEED,
  WAVE2_FOLEY_MAX_SAMPLES,
  WAVE2_FOLEY_STATE_LEN,
  WAVE2_KERNELS_CAP_BIT,
  WAVE2_KERNELS_EXPECTED_ABI,
  WAVE2_KERNELS_EXPECTED_CAPS,
  WAVE2_KERNELS_EXPECTED_EXT_CAPS,
  WAVE2_KERNELS_EXPECTED_WAVE2_CAPS,
  WAVE2_PHOTO_SKETCH_MAX_RADIUS,
  WAVE2_XPBD_MAX_ITERATIONS,
  wetPaperCapillaryStepJs,
  xpbdClothDistanceStepJs,
  type LoadWave2KernelsOptions,
  type Wave2KernelsBackend,
  type Wave2KernelsMetadata,
  type Wave2KernelsRuntime,
} from "./wasm64-extended-kernels-loader";

export {
  createPersistentWasmTilePoolFromCoreBytes,
  createPersistentWasmTilePoolFromFastKernelsBytes,
  createRgbaScratchBufferPool,
  createWasmLinearMemoryViewCache,
  type PersistentTileCompositeStep,
  type PersistentTilePoolEngineKind,
  type PersistentWasmTilePool,
  type PersistentWasmTilePoolStats,
  type RgbaScratchBufferPool,
  type RgbaScratchBufferPoolStats,
  type WasmLinearMemoryViewCache,
} from "./wasm64-tile-scratch-pool";
