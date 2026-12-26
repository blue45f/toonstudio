export {
  DEFAULT_LICENSE_POLICY,
  SCORE_WEIGHTS,
  capabilitySchema,
  computeProviderScore,
  determinismLevelSchema,
  evaluateLicenseGate,
  maturitySchema,
  providerDescriptorSchema,
  providerKindSchema,
  providerRuntimeSchema,
  qualityTierSchema,
} from "./descriptor";
export type {
  AxisScores,
  Capability,
  DeterminismLevel,
  LicenseGateResult,
  LicensePolicy,
  Maturity,
  ProviderDescriptor,
  ProviderKind,
  ProviderRuntime,
  QualityTier,
  ScoreAxis,
} from "./descriptor";
export {
  SKIA_CPU_REFERENCE_EXECUTION,
  SKIA_CPU_REFERENCE_FEATURE_CONTRACTS,
  SKIA_GPU_EXECUTION,
  SKIA_GPU_FEATURE_CONTRACTS,
  V13_RENDER_FEATURES,
  VELLO_CLASSIC_EXECUTION,
  VELLO_CLASSIC_FEATURE_CONTRACTS,
  VELLO_HYBRID_EXECUTION,
  VELLO_HYBRID_FEATURE_CONTRACTS,
  skiaMustCompleteFeature,
  supportForFeature,
  velloCanOwnFeature,
} from "./feature-contract";
export type {
  ProviderExecutionContract,
  ProviderFeatureConstraints,
  ProviderFeatureContract,
  ProviderSupportLevel,
  V13RenderFeature,
} from "./feature-contract";
export {
  VELLO_GAP_CHALLENGER_PROVIDER_ID,
  VELLO_GAP_COMPLETION_PROVIDER_ID,
  VELLO_GAP_REFERENCE_PROVIDER_ID,
  planVelloCapabilityGaps,
  validateVelloCapabilityGapCoverage,
} from "./capability-gap-plan";
export type {
  VelloCapabilityGapCoverageIssue,
  VelloCapabilityGapEntry,
  VelloCapabilityGapPlan,
  VelloCapabilityGapProvider,
} from "./capability-gap-plan";
export {
  chooseProviderHint,
  collectRenderFeatures,
  emptyWorkloadFingerprint,
  fingerprintRenderScene,
  isMixedGeneralWorkload,
  isPathHeavyWorkload,
} from "./workload-fingerprint";
export type {
  RenderWorkloadFingerprint,
  V13ProviderHint,
} from "./workload-fingerprint";
export {
  compileRenderIslands,
} from "./island-compiler";
export type {
  CompiledIslandPlan,
  CompiledRenderIsland,
} from "./island-compiler";
export {
  EngineCapabilityRegistry,
  ProviderRegistrationError,
  declareTrustedBootstrapProvider,
  trustedBootstrapAuditSchema,
} from "./registry";
export type {
  ProviderRegistrationAuthority,
  ProviderRegistrationErrorCode,
  RegisteredProvider,
  TrustedBootstrapAudit,
  TrustedBootstrapProvider,
} from "./registry";
export {
  COPY_COST_LADDER,
  HybridExecutionPlanner,
  PlanUnsatisfiableError,
  copyCostRank,
} from "./planner";
export type {
  CopyCost,
  IslandRequest,
  PlanMode,
  PlannedIsland,
  SurfacePlan,
  SurfacePlanRequest,
} from "./planner";
export {
  COST_MODEL_COEFFICIENTS,
  COST_MODEL_PROVENANCE,
  COST_MODEL_REFERENCE,
  COST_SHADOW_FINGERPRINT_FIELDS,
  costLaneForRuntime,
  estimateProviderCost,
  isUsableCostShadowFingerprint,
  laneCrossoverMegapixels,
  planWithCostShadow,
  presentedMegapixels,
} from "./planner-cost-shadow";
export type {
  CostCoefficientProvenance,
  CostLane,
  CostShadowFingerprint,
  CostShadowIslandRequest,
  CostShadowPlanRequest,
  CostShadowPlanResult,
  IslandCostShadowReceipt,
  LaneCostCoefficients,
  ProviderCostBreakdown,
  SurfaceCostShadowReceipt,
} from "./planner-cost-shadow";
export {
  CANDIDATE_MANIFEST_AUTHORITY,
  CANDIDATE_MANIFEST_CLAIM_SCOPE,
  CANDIDATE_MANIFEST_SCHEMA_VERSION,
  MINIMUM_ACTIVATION_SOAK_HOURS,
  MINIMUM_PRODUCT_WIDE_SOAK_HOURS,
  activationArtifactSchema,
  candidateEntrySchema,
  candidateLicenseDispositionFor,
  candidateLicenseDispositionSchema,
  candidateManifestSchema,
  findCandidate,
  loadCandidateManifest,
  parseCandidateManifest,
  providerActivationEvidenceSchema,
  providerActivationPolicySchema,
  validateProviderActivationEvidence,
} from "./manifest";
export type {
  ActivationArtifact,
  CandidateEntry,
  CandidateLicenseDisposition,
  CandidateManifest,
  CandidateSurveyEntry,
  CandidateSurveyManifest,
  ProviderActivationEvidence,
  ProviderActivationPolicy,
} from "./manifest";
// 발급 장부 자체는 꾸러미 밖으로 내보내지 않는다. 확인된 발급을 풀어 보는 이름만 드러낸다.
export { ProviderActivationError, resolveVerifiedProviderActivationDescriptor } from "./provider-activation-ledger";
export type { VerifiedProviderActivation } from "./provider-activation-ledger";
export {
  canvasKitImageFilterDescriptor,
  openCvImageWorkerDescriptor,
  registerFilterProviderTestFixtures,
  registerFilterProviders,
  wasmVipsPipelineDescriptor,
} from "./filter-providers";
export {
  EffectCompileError,
  compileEffectGraph,
} from "./effect-compiler";
export type {
  CompiledEffectGraph,
  EffectCompileMode,
  EffectCompileOptions,
  EffectNativeGroup,
} from "./effect-compiler";
export {
  ProviderBenchmarkRegistry,
  psnrToQualityAxis,
} from "./benchmark-registry";
export {
  DEFAULT_GATE_FUZZY_DELTA,
  DEFAULT_GATE_MISMATCH_PCT,
  DEFAULT_HYSTERESIS_MIN_GAIN_PCT,
  DEFAULT_HYSTERESIS_MIN_OBSERVED_FRAMES,
  HysteresisPolicy,
  ProviderCostModel,
  RemoteKillSwitch,
  WinnerCache,
  assertProfileText,
  createFuzzyNeighborhoodGate,
  deviceWorkloadPartitionKey,
  quantizePow2Bucket,
} from "./tournament";
export type {
  CostEstimate,
  CostSample,
  DeviceWorkloadProfile,
  HysteresisPerformanceInput,
  HysteresisPolicyOptions,
  HysteresisSwitchEligibility,
  MeasuredPercentiles,
  MemoryObservation,
  ProviderCostEvidence,
  SwitchDecision,
  SwitchHoldReason,
  VisualEquivalenceGate,
  VisualGateResult,
  WinnerCacheEntry,
} from "./tournament";
export {
  PromotionRegistry,
  SHADOW_SAMPLING_POLICIES,
  TournamentError,
  runShadowComparison,
  runTournament,
  shadowSamplingUnitInterval,
  shouldSampleShadowRender,
} from "./tournament-execution";
export type {
  PromotionEvidence,
  PromotionOutcome,
  RaceTiming,
  SceneFingerprint,
  ShadowComparisonOptions,
  ShadowComparisonReport,
  ShadowSamplingChannel,
  ShadowSamplingPolicy,
  ShadowSamplingRequest,
  TournamentCandidate,
  TournamentDecision,
  TournamentRequest,
  TournamentResult,
  TournamentStats,
} from "./tournament-execution";
export {
  DEFAULT_PROVIDER_QUARANTINE_POLICY,
  ProviderQuarantineRegistry,
} from "./provider-quarantine";
export type {
  ProviderHealthSnapshot,
  ProviderQuarantinePolicy,
  QuarantineRevivalEvidence,
  QuarantineRevivalOutcome,
} from "./provider-quarantine";
export {
  computeSceneFingerprint,
  quantizeFixedBucket,
  quantizeUnitRatioBucket,
} from "./scene-fingerprint";
export type {
  SceneFingerprintV12Metrics,
} from "./scene-fingerprint";
// 선택형 WGSL 생성기는 전용 진입점으로 불러와 일반 엔진 레지스트리의 초기 그래프에서 분리한다.
// "@toonstudio/studio-engine-registry/wgsl-variants" 경로는 기존 생성 API를 그대로 제공한다.
export {
  WgslVariantAdmissionError,
  assertWgslVariantAdmitted,
  evaluateWgslVariantAdmission,
} from "./wgsl-sandbox";
export type {
  WgslSandboxDeviceLimits,
  WgslVariantAdmissionIssue,
  WgslVariantAdmissionIssueCode,
  WgslVariantAdmissionRequest,
  WgslVariantAdmissionResult,
  WgslVariantDispatchPlan,
} from "./wgsl-sandbox";
export {
  WGSL_PIPELINE_CACHE_DEFAULT_OVERHEAD_BYTES,
  WgslPipelineCache,
  WgslPipelineCompileError,
  WgslPipelineInvalidatedError,
  WgslPipelineKeyCollisionError,
  WgslPipelineKilledError,
  createWgslPipelineCache,
  createWgslWebGpuPipelineCompiler,
  estimateWgslPipelineRetainedBytes,
} from "./wgsl-pipeline-cache";
export type {
  WgslComputePipelineDeviceLike,
  WgslPipelineCacheOptions,
  WgslPipelineCacheStats,
  WgslPipelineCompileContext,
  WgslPipelineCompiler,
  WgslPipelineDisposalReason,
  WgslPipelineRemoteControlEntry,
  WgslPipelineRemoteControlPolicy,
  WgslPipelineRemoteControlReceipt,
  WgslShaderCompilationMessageLike,
  WgslShaderModuleLike,
} from "./wgsl-pipeline-cache";
// The WESL variant compiler imports `*.wesl?raw` sources and the ESM-only `wesl` package, so it
// only loads under Vite. Keeping it out of this barrel lets tsx-run tooling (the brush verifier,
// benchmarks, migration scripts) import brush modules that reach this package through
// `@toonstudio/studio-brush-platform` — the static `wesl` import here was rejecting every one of
// them with ERR_PACKAGE_PATH_NOT_EXPORTED. Import it from
// "@toonstudio/studio-engine-registry/wesl-compile" instead.
export {
  DEFAULT_EXTERNAL_FILTER_BRIDGE_QUOTAS,
  EXTERNAL_FILTER_PROTOCOL,
  EXTERNAL_FILTER_PROTOCOL_VERSION,
  ExternalFilterBridge,
  ExternalFilterBridgeError,
  computeExternalFilterDescriptorFingerprint,
  connectExternalFilterBridge,
} from "./external-filter-bridge";
export type {
  ExternalFilterBridgeErrorCode,
  ExternalFilterBridgeErrorOptions,
  ExternalFilterBridgeMetrics,
  ExternalFilterBridgeOptions,
  ExternalFilterBridgeQuotas,
  ExternalFilterBridgeState,
  ExternalFilterCancelMessage,
  ExternalFilterCapabilityDescriptor,
  ExternalFilterClientHelloMessage,
  ExternalFilterClientMessage,
  ExternalFilterDeployment,
  ExternalFilterDisposeMessage,
  ExternalFilterExecuteRequest,
  ExternalFilterExecuteResult,
  ExternalFilterJsonValue,
  ExternalFilterLicenseDescriptor,
  ExternalFilterMessagePort,
  ExternalFilterProgress,
  ExternalFilterProviderAllowance,
  ExternalFilterProviderDescriptor,
  ExternalFilterRunMessage,
  ExternalFilterRuntime,
  ExternalFilterTransportEvent,
  ExternalFilterTransportListener,
} from "./external-filter-bridge";
// The renderer role ledger is documentation and test evidence, not runtime code. It stays out of
// this barrel so the Studio route bundle does not carry ~35 KiB of ledger notes; import it from
// "@toonstudio/studio-engine-registry/renderer-roles" (tests, the doc generator, CI gates).
