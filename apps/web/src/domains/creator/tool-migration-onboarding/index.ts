/**
 * 신규 작가 30초 정착 위자드(CSP · Procreate · Photoshop · Krita) +
 * 7대 WebGPU 브러시 질감 파이프라인 인스펙터 브리지 공개 진입점.
 */

export {
  STUDIO_QUICK_MIGRATE_APPLIED_EVENT,
  STUDIO_QUICK_MIGRATE_SHORTCUT_EVENT,
  TOOL_MIGRATOR_PROFILES,
  TOONSTUDIO_SPECTRAL_CANONICAL_BRUSHES,
  buildMigratedShortcutPlan,
  buildSampleBrushInputsForTool,
  dispatchMigratedShortcutProfile,
  getToolMigratorProfile,
  inspectImportedBrushFileMetadata,
  listToolMigratorProfiles,
  recommendSpectralBrushForFile,
  recommendSpectralBrushesForBatch,
} from "./tool-migrator-preset";
export type {
  BrushHeaderMetadataInspection,
  ImportedBrushFileFormat,
  ImportedBrushFileInput,
  MigratedShortcutDiffEntry,
  MigratedShortcutPlan,
  MigratorSourceToolId,
  SpectralBrushRecommendation,
  SpectralCanonicalBrushId,
  SpectralCanonicalBrushSpec,
  ToolMigratorProfile,
  ToolShortcutHighlight,
} from "./tool-migrator-preset";
export {
  TEXTURE_MAX_DEFAULT_RAKING_ELEVATION_DEG,
  TEXTURE_MAX_FRAME_BUDGET_MS,
  TEXTURE_MAX_INSPECTOR_PRESETS,
  TEXTURE_MAX_PRESSURE_THRESHOLD_MS,
  TEXTURE_MAX_QUALITY_TIER_LIMITS,
  TEXTURE_MAX_QUALITY_TIER_ORDER,
  TEXTURE_MAX_RECOVERY_HEADROOM_MS,
  TEXTURE_MAX_SEVERE_SPIKE_MS,
  buildImpastoParamsFromInspectorConfig,
  buildTextureMaxPipelineBadges,
  createBrushTextureMaxInspectorBridge,
  createTextureMax60fpsBudgetGuard,
  getTextureMaxInspectorPreset,
  listTextureMaxInspectorPresets,
  normalizeTextureMaxInspectorConfig,
} from "./brush-texture-max-inspector-bridge";
export type {
  BrushTextureMaxBridgeStepInput,
  BrushTextureMaxBridgeStepResult,
  BrushTextureMaxInspectorBridge,
  EffectiveTextureMaxPlan,
  FrameBudgetGuardOptions,
  FrameBudgetSnapshot,
  TextureMax60fpsBudgetGuard,
  TextureMaxGranulationPresetId,
  TextureMaxInspectorConfig,
  TextureMaxInspectorPresetId,
  TextureMaxInspectorPresetSpec,
  TextureMaxPaperTileSize,
  TextureMaxPipelineBadge,
  TextureMaxQualityBudgetLimits,
  TextureMaxQualityTier,
} from "./brush-texture-max-inspector-bridge";
export {
  StudioQuickMigrateWizard,
  type QuickMigrateAppliedBundle,
  type QuickMigrateWizardStep,
  type StudioQuickMigrateWizardProps,
} from "./StudioQuickMigrateWizard";
