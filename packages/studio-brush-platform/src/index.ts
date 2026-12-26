export {
  BRUSH_PREVIEW_DEFAULTS,
  BrushPreviewError,
  renderBrushPreview,
} from "./brush-preview";
export type {
  BrushPreviewEngine,
  BrushPreviewEngines,
  BrushPreviewErrorCode,
  BrushPreviewResult,
  BrushPreviewRouting,
  BrushPreviewSource,
  RenderBrushPreviewOptions,
} from "./brush-preview";
export {
  modelRawInput,
} from "./input";
export type {
  InputModelOptions,
} from "./input";
export {
  applyStabilizer,
  pathEndpointKinkAngle,
  pathJitterEnergy,
} from "./stabilizer";
export {
  effectiveSizeAt,
  strokeOutlinePath,
} from "./geometry";
export {
  INK_MESH_COMMIT,
  INK_MESH_DELTA_PROTOCOL,
  InkMeshError,
  applyInkStrokeMeshDelta,
  createEmptyInkStrokeMeshReplica,
  inkMeshBoundaryLoops,
  loadInkMeshGenerator,
} from "./ink-mesh";
export type {
  InProgressInkStroke,
  InkMeshBrushParams,
  InkMeshDeltaOperation,
  InkMeshGenerator,
  InkMeshIncrementalMetrics,
  InkMeshInputPoint,
  InkMeshSessionBackend,
  InkMeshSessionState,
  InkStrokeMesh,
  InkStrokeMeshDelta,
  InkStrokeMeshReplica,
} from "./ink-mesh";
export {
  STUDIO_LIVE_INK_MESH_PRESSURE_TO_SIZE,
  clampInkMeshTiltRad,
  inkMeshBrushParamsFromStudioBrushTip,
  inkMeshInputPointFromModeledSample,
  inkMeshOrientationRadFromStudioLivePose,
  inkMeshTiltRadFromAltitudeDeg,
  inkMeshTiltRadFromAltitudeRad,
  inkMeshTiltRadFromStudioLivePose,
  normalizedInkMeshOrientationRad,
} from "./ink-mesh-derivation";
export type {
  StudioLiveInkBrushTipInput,
  StudioLiveInkPoseChannels,
} from "./ink-mesh-derivation";
export {
  InkMeshPathError,
  inkStrokeMeshToPathIR,
} from "./ink-mesh-path";
export type {
  InkMeshPathConversion,
  InkMeshPathLoop,
} from "./ink-mesh-path";
export {
  BrushCompileError,
  BrushProviderRequiredError,
  CenterlineRefitError,
  compileMeshBrush,
  compileVectorBrush,
  flattenCenterline,
  refitSettledCenterline,
} from "./compile";
export type {
  CenterlineFitEngine,
  CenterlineRefitFailureReason,
  CompiledMeshBrush,
  CompiledMeshBrushSession,
  CompiledVectorBrush,
  SettledCenterlineRefitOptions,
  SettledCenterlineRefitResult,
} from "./compile";
export {
  HOKUSAI_EVALUATED_SETTINGS,
  HOKUSAI_INPUT_NAMES,
  HOKUSAI_PARSED_INERT_SETTINGS,
  HOKUSAI_UNDRIVEN_INPUTS,
  compileRasterBrush,
  renderCompiledBrushStroke,
  standardZigzagStrokeSamples,
} from "./raster-compile";
export type {
  CompiledRasterBrush,
  HokusaiBrushLike,
  HokusaiBrushSettings,
  HokusaiCanvasLike,
  HokusaiModuleLike,
  HokusaiSettingValue,
  MybCurvePoint,
  RasterStrokeSample,
  RenderCompiledBrushStrokeOptions,
  RenderCompiledBrushStrokeResult,
} from "./raster-compile";
export {
  LIBMYPAINT_MAX_SURFACE_DIMENSION,
  LIBMYPAINT_MAX_SURFACE_PIXELS,
  LIBMYPAINT_PRIME_DTIME_SECONDS,
  applyMybSettings,
  columnInkProfile,
  createLibMypaintIncrementalStrokeSession,
  frameInkStats,
  pearsonCorrelation,
  renderLibMypaintStroke,
} from "./libmypaint";
export type {
  ApplyMybSettingsResult,
  FrameInkStats,
  LibMypaintBrushDocument,
  LibMypaintCurvePoint,
  LibMypaintDirtyFrame,
  LibMypaintIncrementalAppendResult,
  LibMypaintIncrementalStrokeOptions,
  LibMypaintIncrementalStrokeSession,
  LibMypaintSettingDocument,
  RenderLibMypaintStrokeOptions,
  RenderLibMypaintStrokeResult,
} from "./libmypaint";
export {
  googleInkMeshProviderDescriptor,
  hokusaiProviderDescriptor,
  perfectFreehandProviderDescriptor,
  registerBrushPlatformProviders,
} from "./providers";
export {
  DEFAULT_STUDIO_STROKE_BUDGET,
  STUDIO_CAUSAL_WATERCOLOR_DAB_RESIDENT_BYTES,
  STUDIO_DYNAMIC_BRUSH_DAB_RESIDENT_BYTES,
  STUDIO_STROKE_BUDGET_PROFILES,
  isWithinStrokeFrameBudget,
  planStrokeAcceptedPrefixChunks,
  resolveStrokeDabCapacity,
} from "./stroke-budget";
export type {
  StrokeAcceptedPrefixInput,
  StrokeAcceptedPrefixPlan,
  StrokeBudget,
  StrokeDabCapacityInput,
  StrokeFrameBudgetInput,
  StrokeSpillPolicy,
  StudioStrokeBudgetProfileId,
} from "./stroke-budget";
export {
  NATURAL_MEDIA_FULLSIZE_DAB_MAX_PX,
  NATURAL_MEDIA_FULLSIZE_DAB_MIN_PX,
  NATURAL_MEDIA_FULLSIZE_HOKUSAI_ADVANTAGE_GATE,
  NATURAL_MEDIA_FULLSIZE_MAX_COVERAGE_RATIO,
  NATURAL_MEDIA_FULLSIZE_MAX_FRAME_BYTES,
  NATURAL_MEDIA_FULLSIZE_MAX_PROCESS_RSS_BYTES,
  NATURAL_MEDIA_FULLSIZE_MIN_COVERAGE_RATIO,
  NATURAL_MEDIA_FULLSIZE_MIN_PRESSURE_CORRELATION,
  NATURAL_MEDIA_FULLSIZE_MIN_PROFILE_CORRELATION,
  NATURAL_MEDIA_FULLSIZE_SCHEMA_VERSION,
  NaturalMediaBenchmarkResultError,
  finalizeNaturalMediaFullsizeBenchmark,
  naturalMediaCorrelation,
  naturalMediaPercentile,
  parseNaturalMediaFullsizeBenchmarkResult,
  summarizeNaturalMediaPressureFidelity,
} from "./natural-media-fullsize-benchmark";
export type {
  NaturalMediaBenchmarkEngine,
  NaturalMediaBenchmarkFrame,
  NaturalMediaBenchmarkMemory,
  NaturalMediaBenchmarkMemorySnapshot,
  NaturalMediaBenchmarkTiming,
  NaturalMediaBrushComparison,
  NaturalMediaEngineEvidence,
  NaturalMediaFullsizeBenchmarkDraft,
  NaturalMediaFullsizeBenchmarkResult,
  NaturalMediaNoSilentLoss,
  NaturalMediaPressureFidelity,
  NaturalMediaPressureSample,
} from "./natural-media-fullsize-benchmark";
export {
  BRUSH_WASM_MEMORY64_FLAG,
  createStudioBrushWasm64AcceleratorFromBytes,
  createStudioBrushWasm64AcceleratorFromExports,
  getStudioBrushWasm64Accelerator,
  registerStudioBrushWasm64Accelerator,
} from "./wasm64-brush-kernel-bridge";
export type {
  CreateStudioBrushWasm64AcceleratorOptions,
  StudioBrushWasm64Accelerator,
  StudioBrushWasm64ScratchStats,
} from "./wasm64-brush-kernel-bridge";
export {
  getStudioBrushNaturalMediaWasm64,
  registerStudioBrushNaturalMediaWasm64,
} from "./wasm64-natural-media-accelerator";
export type {
  StudioBrushNaturalMediaWasm64,
} from "./wasm64-natural-media-accelerator";
export {
  createStudioBrushNaturalMediaWasm64FromBytes,
} from "./wasm64-natural-media-loader";
export {
  PROMOTED_DAB_STRIDE_F32,
  PROMOTED_STROKE_TILE_F32_LEN,
  PROMOTED_TILE_DIM,
  PROMOTED_WET_TILE_F32_LEN,
  executePromotedBrushTilePass,
  getLastLabKernelPromotionReport,
  getPromotedProductionBrushBackend,
  mixPigmentsKm38,
  packPromotedBrushDabs,
  registerPromotedProductionBrushBackend,
  verifyLabKernelPromotionGate,
} from "./lab-to-service-promotion";
export type {
  LabKernelPromotionGateReport,
  PromotedDepositionModel,
  PromotedLabBrushDab,
  PromotedWasm64BrushBackend,
} from "./lab-to-service-promotion";
export {
  INK_PRESSURE_CURVE_IDS,
  INK_PRESSURE_CURVE_PRESETS,
  evaluatePressureStrokeWidthPx,
  getInkPressureCurvePreset,
  processStabilizedInkStroke,
  stabilizationPercentToGraphConfig,
} from "./pressure-stabilization-presets";
export type {
  InkPressureCurveId,
  InkPressureCurvePreset,
  SimplePointerStrokePoint,
  StabilizedInkStrokeSegmentPoint,
} from "./pressure-stabilization-presets";
export {
  CIE_1931_D65_WEIGHTS_X,
  CIE_1931_D65_WEIGHTS_Y,
  CIE_1931_D65_WEIGHTS_Z,
  SPECTRAL_38BAND_BASIS,
  SPECTRAL_38BAND_COUNT,
  SPECTRAL_38BAND_MIN_NM,
  SPECTRAL_38BAND_STEP_NM,
  compositeFiniteLayerKm38OverSubstrate,
  compressDisplayP3ToLinearSrgbOklabSoftKnee,
  displayP3LinearToLinearSrgbUnclamped,
  evaluateFiniteLayerKmReflectance,
  linearRgbToSpectralReflectance38,
  linearSrgbToOklab,
  mixSpectral38BandKubelkaMunk,
  mixSpectral38BandSrgb8,
  oklabDeltaE,
  oklabHueAngleDeg,
  oklabHueDifferenceDeg,
  oklabToLinearSrgbUnclamped,
  sampleWetPigmentPickupSafe,
  spectralLinearToSrgb01,
  spectralReflectance38ToLinearRgb,
  spectralSrgbToLinear01,
} from "./pigment/spectral-38band-km";
export type {
  FiniteLayerKmGlazeInput,
  OklabColor,
  Spectral38KmMixInput,
  Spectral38KmMixOutput,
  SpectralRgb01,
  WetPigmentPickupSafeInput,
} from "./pigment/spectral-38band-km";
export {
  SPECTRAL_38BAND_KM_WGSL_SNIPPET,
} from "./pigment/spectral-38band-km-wgsl";
export {
  BRUSH_XYTP_STRIDE,
  STYLUS_SPSC_CACHE_LINE_BYTES,
  STYLUS_SPSC_DATA_BYTE_OFFSET,
  STYLUS_SPSC_READ_BYTE_OFFSET,
  STYLUS_SPSC_WRITE_BYTE_OFFSET,
  StudioSpscStylusRing,
  createNormalizedBrushDepositionState,
  createOneEuroCentripetalConfig,
  createStudioBrushWorkflowWasm64FromBytes,
  createStudioBrushWorkflowWasm64FromExports,
  discreteCurvatureVariationEnergy,
  filter1EuroCentripetalSplineSoA,
  filter1EuroCentripetalSplineTs,
  getStudioBrushWorkflowWasm64,
  integrateNormalizedBrushDepositionSoA,
  registerStudioBrushWorkflowWasm64,
  resetNormalizedBrushDepositionState,
} from "./extreme-brush-hotpath";
export type {
  DecodedHlcStrokeChunkMeta,
  NormalizedBrushDepositionState,
  OneEuroCentripetalConfig,
  StudioBrushWorkflowWasm64Bridge,
  StudioBrushWorkflowWasm64Stats,
} from "./extreme-brush-hotpath";
export {
  COW_TILE_DIM,
  COW_TILE_PIXELS,
  HLC_STROKE_CRC_BYTES,
  HLC_STROKE_HEADER_BYTES,
  StudioHlcStrokeSyncArena,
  StudioStrokeWashCowTileArena,
  decodeHlcStrokeLeb128SoA,
  encodeHlcStrokeLeb128SoA,
  packHlc64,
} from "./extreme-brush-cow-hlc";
export type {
  CowTileSnapshot,
  ImmutableCowTilePage,
  MaterialDomainStrokeOp,
} from "./extreme-brush-cow-hlc";
export {
  TSHB_BATCH_HEADER_BYTES,
  TSHB_ENTRY_HEADER_BYTES,
  TSHB_MAX_BATCH_FRAMES,
  decodeTshbStrokeBatch,
  encodeTshbStrokeBatch,
} from "./extreme-brush-tshb-batch";
export type {
  DecodedTshbStrokeBatchItem,
  TshbStrokeBatchItem,
} from "./extreme-brush-tshb-batch";
export {
  TSCR_STREAM_HEADER_BYTES,
  TSCR_SYNC_DIFF_MAX_BYTES,
  TSCR_UPDATE_MAX_BYTES,
  TSHT_CRC_BYTES,
  TSHT_HEADER_BYTES,
  decodeTscrStrokeEnvelope,
  decodeTshtStrokeTombstone,
  encodeTscrStrokeEnvelope,
  encodeTshtStrokeTombstone,
  unpackTscrStrokeFrame,
} from "./extreme-brush-tscr-stream";
export type {
  TshtStrokeTombstoneItem,
  UnpackedTscrStrokePayload,
} from "./extreme-brush-tscr-stream";
