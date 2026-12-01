/**
 * ToonStudio 3D 형태 편집기 · 등방 외곽선 NPR 셰이더 · 다중 3D 파이프라인 · 부품 BOM 공개 배럴.
 */

export {
  VIEWPORT_ASPECT_PRESETS,
  WEBTOON_NPR_STYLE_PRESETS,
  buildSrgbToonGradientRampBytes,
  computeIsotropicOutlineContract,
  delightRgbAlbedos,
  linearToSrgbByte,
  quantizeToneRank,
  srgbByteToLinear,
  unifyVrmMtoonOutlineMaterials,
  type AspectRatioPreset,
  type AspectRatioPresetId,
  type DelightAlbedoOptions,
  type DelightAlbedoResult,
  type IsotropicOutlineContractInput,
  type IsotropicOutlineContractResult,
  type IsotropicTslPipelineContract,
  type MToonOutlineWidthModeValue,
  type OutlineAngleMeasurement,
  type UnifyVrmMtoonOutlineOptions,
  type UnifyVrmMtoonOutlineResult,
  type VrmMtoonLikeMaterial,
  type VrmSceneNodeLike,
  type WebtoonNprPresetId,
  type WebtoonNprStylePreset,
} from "./isotropic-npr-ink-contract";

export {
  CLEAN_HUMAN_KITBASH_CATALOG,
  buildKitbashRightsBomCertificate,
  evaluateParametricOperationGraph,
  validateManifoldMeshTopology,
  type IndexedMesh3d,
  type KitbashBomEntryInput,
  type KitbashCatalogPart,
  type KitbashGenreId,
  type KitbashProvenanceKind,
  type KitbashRightsBomCertificate,
  type ManifoldValidationReport,
  type Parametric3dOperation,
  type ParametricGraphEvaluationResult,
  type TriangleIndices,
  type Vec3Tuple,
} from "./parametric-3d-kitbash-editor";

export {
  DEFAULT_3D_PROVIDER_ADAPTERS,
  GLBFORGE_QUALITY_PROFILES,
  WEBTOON_ESSENTIAL_30_POSES,
  assertManifestFreeOfSecrets,
  buildMultiCutBatchExtractionManifest,
  buildPartSegmentationManifest,
  evaluateGlbForgeBudget,
  planAndEvaluate3dAssetPipeline,
  type Asset3dProviderId,
  type AssetKind,
  type AssetPartSegment,
  type BatchRenderPassId,
  type GlbAssetMetricsInput,
  type GlbForgeEvaluationResult,
  type GlbForgePrescription,
  type GlbForgeProfileId,
  type GlbForgeQualityProfile,
  type MultiCutBatchExtractionInput,
  type MultiCutBatchExtractionManifest,
  type MultiCutFrustumManifestItem,
  type Pipeline3dPlanInput,
  type Pipeline3dPlanResult,
  type ProviderAdapterCapability,
  type WebtoonPoseCatalogEntry,
  type WebtoonPoseCategoryId,
} from "./multi-provider-3d-asset-pipeline";

export {
  Studio3dModelingNprPanel,
  type Studio3dModelingNprPanelProps,
  type Studio3dPanelTabId,
} from "./Studio3dModelingNprPanel";

export {
  AssetPipelineTabSection,
  KitbashEditorTabSection,
  PoseAndMultiCutTabSection,
  type AssetPipelineTabSectionProps,
  type KitbashEditorTabSectionProps,
  type PoseAndMultiCutTabSectionProps,
} from "./Studio3dKitbashAndPipelineSections";
