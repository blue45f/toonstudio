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
  WasmCubeLut3dOptions,
  WasmDelaunayResult,
  WasmDodgeBurnKernelMode,
  WasmDodgeBurnOptions,
  WasmDodgeBurnTonalRange,
  WasmHealCloneOptions,
  WasmLiquifyFieldOptions,
  WasmRasterAdjustmentKind,
  WasmSmudgeStrokeOptions,
  WasmStabilizerMode,
} from "./wasm64-extended-suite-types";

export {
  attachStudioWasmDrawingToolsFromBytes,
  getStudioWasmDrawingToolsTelemetry,
  isStudioWasmDrawingToolsAccelerationEnabled,
  resetStudioWasmDrawingToolsBridge,
  setStudioWasmDrawingToolsAccelerationEnabled,
  tryWasmCubeLut3dInPlace,
  tryWasmDelaunayTriangulate2d,
  tryWasmDodgeBurnStrokeInPlace,
  tryWasmHealCloneDabsInPlace,
  tryWasmLiquifyFieldInPlace,
  tryWasmRasterAdjustmentInPlace,
  tryWasmScanFloodRegionMask,
  tryWasmSmudgeStrokeInPlace,
  tryWasmStabilizeStrokeSamples,
  warmStudioWasmDrawingToolsRuntime,
  type StudioWasmDrawingToolsTelemetry,
} from "./studio-wasm64-drawing-tools-bridge";
export {
  tryWasmAlphaLockRgba, tryWasmBoxBlurRgbF32, tryWasmCielabToSrgbBatch, tryWasmColorRangeMaskRedmean,
  tryWasmColorToAlphaInPlace, tryWasmComputeHistogram256, tryWasmExpandDihedralSymmetryPoints,
  tryWasmGeometricDistortRgba, tryWasmGrabCutSegment, tryWasmLassoPolygonMask, tryWasmMeshLiquifyPoints,
  tryWasmMixPigmentsKm38, tryWasmQuantizeImageTraceLayers, tryWasmRgbLut256InPlace,
  tryWasmShrinkSelectionMask, tryWasmSmoothPolylineAroundAnchor, tryWasmSoftFalloffStampRgba,
  tryWasmSpatialPixelFilterRgba, tryWasmSrgbToCielabBatch, tryWasmTonalColorOpInPlace,
} from "./studio-wasm64-production-drawing-bridge";
export {
  tryWasmApplyCrossMediaRgba, tryWasmApplyImpastoSobelReliefRgba, tryWasmAutoSealPinholesAndTrimBleed,
  tryWasmCompositeDualBrushF32, tryWasmDepositImpastoBristleRidge, tryWasmGenerateDualBrushTextureTile,
  tryWasmScanPinholeAndColorBleed, tryWasmSimulateCapillarySoakRgba,
} from "./studio-wasm64-natural-media-bridge";
export {
  HALFTONE_ROT_FLAG_ALPHA_MASK, HALFTONE_ROT_FLAG_INVERT, HALFTONE_ROT_FLAG_MONO,
  HALFTONE_ROT_PATTERN_CIRCLE, HALFTONE_ROT_PATTERN_CROSS, HALFTONE_ROT_PATTERN_DIAMOND,
  HALFTONE_ROT_PATTERN_LINE, HALFTONE_ROT_PATTERN_STAR, POLYLINE_ERASE_FLAG_CLOSED,
  POLYLINE_ERASE_FLAG_REFER_OTHER, POLYLINE_ERASE_FLAG_SELF_INTERSECT, POLYLINE_ERASE_FLAG_TARGET,
  getHotpathAcceleratorAvailability, tryWasmCompositeRgbaFixedSimd, tryWasmCrc32IeeeU8,
  tryWasmExtractLtLineartFromGbuffer, tryWasmGaussianBlurRgba, tryWasmHairlineDarkRidgeBinarizeU8,
  tryWasmHalftoneRotScreenU8, tryWasmKuwaharaInkSmoothRgba, tryWasmMeijsterEdt2dSqF32,
  tryWasmPackbitsRleDecode, tryWasmPackbitsRleEncode, tryWasmPhotoSketchExtractLines,
  tryWasmPolylineIntersectEraseSpansF32, tryWasmRcasSharpenTileRgba, tryWasmRgbaToCmykGcrU8,
  tryWasmSdfGapCloseFloodFillU8, tryWasmSolveCcdSpineIk3d, tryWasmSolveFingerFabrikChain,
  tryWasmSolveTwoBoneIk3d, tryWasmStampSoftDabRgbaSimd, tryWasmSubinkAntibleedDilateU8,
  tryWasmUnsharpMaskRgba, tryWasmVectorSimplifyRdp, tryWasmVectorSmoothChaikin,
  tryWasmWebtoonDedupTilesFnv64, tryWasmWebtoonPlanSmartSlices, tryWasmWetPaperCapillaryStep,
  tryWasmXorTileDeltaBytes, tryWasmXpbdClothDistanceStep,
} from "./studio-wasm64-hotpath-accelerators";
export type { HotpathAcceleratorAvailability, WasmPolylineEraseSpansResult, WasmWebtoonDedupTilesResult } from "./studio-wasm64-hotpath-accelerators";
export { tryWasmWarpMeshRigidMls } from "./studio-wasm64-warp-mesh-accelerator";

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

export type {
  FastKernelsExtBackend,
  FastKernelsExtMetadata,
  FastKernelsExtRuntime,
  LoadFastKernelsExtOptions,
} from "./wasm64-fast-kernels-ext-loader";

export async function loadFastKernelsExtRuntime(
  options?: import("./wasm64-fast-kernels-ext-loader").LoadFastKernelsExtOptions,
): Promise<import("./wasm64-fast-kernels-ext-loader").FastKernelsExtRuntime> {
  const mod = await import("./wasm64-fast-kernels-ext-loader");
  return mod.loadFastKernelsExtRuntime(options);
}

export type {
  LoadWave2KernelsOptions,
  Wave2KernelsBackend,
  Wave2KernelsMetadata,
  Wave2KernelsRuntime,
} from "./wasm64-extended-kernels-loader";

export async function loadWave2KernelsRuntime(
  options?: import("./wasm64-extended-kernels-loader").LoadWave2KernelsOptions,
): Promise<import("./wasm64-extended-kernels-loader").Wave2KernelsRuntime> {
  const mod = await import("./wasm64-extended-kernels-loader");
  return mod.loadWave2KernelsRuntime(options);
}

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

export {
  ADAPTIVE_ACCELERATOR_TIERS,
  ADAPTIVE_TASK_KINDS,
  DEFAULT_HARDWARE_CAPABILITY_PROFILE,
  FRAME_BUDGET_120HZ_MS,
  FRAME_BUDGET_60HZ_MS,
  TASK_ACCELERATOR_AFFINITY,
  Wasm64AdaptiveLoadBalancer,
  createWasm64AdaptiveLoadBalancer,
  type AdaptiveAcceleratorTier,
  type AdaptiveLoadBalancerConfig,
  type AdaptiveLoadBalancerTelemetry,
  type AdaptiveRouteDecision,
  type AdaptiveRouteOptions,
  type AdaptiveRouteReason,
  type AdaptiveTaskKind,
  type FrameTelemetrySample,
  type HardwareCapabilityProfile,
  type MemoryPressureLevel,
  type SystemPressureUpdate,
  type ThermalPressureLevel,
} from "./wasm64-adaptive-load-balancer";
