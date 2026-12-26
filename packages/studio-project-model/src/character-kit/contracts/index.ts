/**
 * contracts barrel. 다른 디렉터리는 `../contracts` 또는 개별 파일(`../contracts/slots`)로 import한다.
 * 변경은 core(char-core)만 한다(0단계 동결). 2026-10-23 CORE-1: 레시피 v3 계약(화풍·색 채널·커스터마이즈·내 룩·키트 v2)을 더했다.
 * `kit-skeleton.ts`·`kit-provenance.ts`의 공개 상수는 기존 경로대로 `character-kit.ts`가 다시 내보낸다.
 */
export { CUSTOMIZATION_KINDS } from "./apply-plan";
export type {
  ApplyPlan, ApplyPlanAccessory, ApplyPlanPart, ApplyReceipt, CustomizationKind, ProportionReceipt,
  UnsupportedCustomization, UnsupportedSlot,
} from "./apply-plan";
export {
  ART_STYLE_IDS, ART_STYLE_LABELS_KO, ART_STYLE_RESERVED_IDS, EYE_FAMILIES, HAIR_SPECULAR_BANDS, LINE_METHODS,
  LOOK_GROUPS, LOOK_SHADE_GROUPS, LOOK_V2_IDENTITY, PAPER_KINDS, PROPORTION_KEYS, PROPORTION_RANGES,
  STYLE_APPLY_SCOPE_LABELS_KO, STYLE_FIGURES, TONE_KINDS, artStylePackSchema, clampProportion, cloneLook, isArtStyleId,
  isLookV2Identity, lookSchema, mergeLook, proportionSchema, shadeTintSchema,
} from "../../character-style/art-style";
export type {
  ArtStyleId, ArtStylePack, EyeFamily, Look, LookGroup, LookPatch, LookShadeGroup, PaperKind, Proportion,
  ProportionKey, ReservedArtStyleId, ShadeTint, StyleApplyScope, StyleFigure, ToneKind,
} from "../../character-style/art-style";
export { ENGINE_BACKENDS, ENGINE_BACKEND_LABELS_KO, isEngineBackend } from "./backend";
export type { EngineBackend } from "./backend";
export {
  FINGER_BONE_NAMES, HUMANOID_BONE_NAMES, HUMANOID_BONE_PARENTS, IK_CHAINS, IK_CHAIN_IDS, JOINT_LIMITS_DEG,
  LEFT_FINGER_BONE_NAMES, POSE_SCOPES, POSE_SCOPE_LABELS_KO, REQUIRED_HUMANOID_BONES, RIGHT_FINGER_BONE_NAMES,
  boneAncestors, bonesInScope, isHumanoidBoneName,
} from "./bones";
export type { HumanoidBoneName, IkChainId, JointLimit, PoseScope } from "./bones";
export {
  BUST_FRAMING, CAMERA_FRAMING_MODES, CAPTURE_PROFILE_ID, DEFAULT_FRAMING, FACE_FRAMING, THUMBNAIL_SIZES,
  createEmptyRaster, estimateCaptureBytes,
} from "./capture";
export type {
  CameraFraming, CameraFramingMode, CaptureProfileId, CaptureProvenance, CaptureRequest, CaptureResult, CapturedDepth,
  CapturedRaster, HairLayerSupport, HairOwnership, ThumbnailEntry, ThumbnailRequest, ThumbnailSize,
} from "./capture";
export { PRESET_REQUIREMENT_PATTERN, catalogInvariants, createPresetCatalog } from "./catalog";
export type { PresetCatalog, PresetEntry, RecipePatch } from "./catalog";
export {
  DATE_PATTERN, HEX_COLOR_PATTERN, KIT_ALLOWED_EXTENSIONS, KIT_ALLOWED_LICENSES, KIT_ASSET_ROOT, KIT_BASE_IDS,
  KIT_BASE_MESH_SPECS, KIT_BODY_NODE, KIT_BONE_MAP, KIT_BUDGET, KIT_CURRENT_VERSION, KIT_DEFAULT_BASE_ID,
  KIT_DEFAULT_ID, KIT_DEFAULT_SLOTS, KIT_END_BONES, KIT_EYE_FACS_UNITS, KIT_FAILURE_CODES, KIT_FORBIDDEN_EXTENSIONS,
  KIT_HEAD_ATTACHED_BODY_KEYS, KIT_HEAD_NODE, KIT_HIDEABLE_REGION_IDS, KIT_HYPER3D_EVIDENCE_PREFIX, KIT_ID_PATTERN,
  KIT_JOINT_COUNT, KIT_MANIFEST_FILENAME, KIT_MORPH_COVERAGE, KIT_MORPH_NAMES, KIT_MOUTH_FACS_UNITS, KIT_PART_SLOTS,
  KIT_PART_SLOT_REQUIRED_ROLES, KIT_PART_SLOT_ROLES, KIT_PORTRAIT_VERSION, KIT_REGION_IDS, KIT_REGION_TO_BODY_REGION,
  KIT_REQUIRED_JOINT_OFFSET_MORPHS, KIT_REQUIRED_PRESETS, KIT_ROLE_TINT_RULES, KIT_ROOT_JOINT, KIT_SCHEMA_ID,
  KIT_SKELETON_JOINTS, KIT_SKELETON_PARENTS, KIT_SLOT_AXES, KIT_SWEPT_HAIR_VERSION, MATERIAL_NAME_PATTERN,
  NODE_NAME_PATTERN, SHA256_HEX, isKitBaseId, isKitPartSlot, kitBaseSchema, kitFileSchema, kitGeometryKey,
  kitJointOffsetsSchema, kitManifestFilename, kitManifestObjectSchema, kitManifestSchema, kitMaterialSchema,
  kitMeshSchema, kitPartSchema, kitPartVariantSchema, kitRegionRangeSchema, kitSkeletonSchema, kitSourceSchema,
  parseKitManifest,
} from "./character-kit";
export type {
  KitBase, KitBaseId, KitBaseMeshSpec, KitFailureCode, KitHideableRegionId, KitIssue, KitJointOffsets, KitManifest,
  KitMaterial, KitMesh, KitPart, KitPartPlan, KitPartSlot, KitPartVariant, KitPlan, KitRegionId, KitRegionRange,
  KitSkeleton, KitSource, ParseKitManifestResult,
} from "./character-kit";
export {
  KIT_V2_BUDGET, KIT_V2_PART_SLOT_ROLES, KIT_V2_SCHEMA_ID, KIT_V2_SLOT_LAYERS, kitManifestV2ObjectSchema,
  kitManifestV2Schema, kitV2AnchorSchema, kitV2BaseSchema, kitV2HeadRegionMaskSchema, kitV2MaterialSchema,
  kitV2MeshSchema, kitV2PartSchema, kitV2PartVariantSchema, kitV2TintSchema, kitV2Uv1Schema, parseAnyKitManifest,
  parseKitManifestV2, readKitPlanV2Custom,
} from "./character-kit-contracts";
export type {
  KitManifestV2, KitPlanV2CustomView, KitPlanV2FileView, KitV2Base, KitV2Material, KitV2Mesh, KitV2Part,
  KitV2PartVariant, KitV2Uv1, ParseAnyKitManifestResult, ParseKitManifestV2Result,
} from "./character-kit-contracts";
export {
  DEFAULT_KIT_V2_CATALOG_SUMMARY, KIT_V2_ALLOWED_EXTENSIONS, KIT_V2_ARCHETYPE_IDS, KIT_V2_ARCHETYPE_PRESETS,
  KIT_V2_ARCHETYPE_PRESET_LIST, KIT_V2_FORBIDDEN_EXTENSIONS, KIT_V2_GARMENT_GENRES, KIT_V2_HAND_POSE_IDS,
  KIT_V2_HAND_POSE_LABELS_KO, KIT_V2_WEBTOON_ID, KIT_V2_WEBTOON_SCHEMA_ID, archetypePresetToBodyParams,
  isKitV2ArchetypeId, parseWebtoonKitV2Manifest, summarizeWebtoonKitV2Catalog, webtoonKitV2ManifestSchema,
} from "./character-kit-archetypes";
export type {
  KitV2ArchetypeId, KitV2ArchetypePreset, KitV2GarmentGenreSummary, KitV2HandPoseId, ParseWebtoonKitV2ManifestResult,
  WebtoonKitV2CatalogSummary, WebtoonKitV2Manifest,
} from "./character-kit-archetypes";
export {
  CHARACTER_LOOK_FILE_SUFFIX, CHARACTER_LOOK_FORMAT, CHARACTER_LOOK_ID_PATTERN, CHARACTER_LOOK_NAME_MAX,
  CHARACTER_LOOK_SEED_MAX, LOOK_LOCK_GROUPS, LOOK_LOCK_LABELS_KO, LOOK_PAYLOAD_SECTIONS, LOOK_SCOPES,
  LOOK_SCOPE_LABELS_KO, LOOK_SCOPE_SECTIONS, characterLookSchemaFor, isCharacterLookFormat,
} from "../../character-style/character-look";
export type { CharacterLookEnvelope, LookLockGroup, LookPayloadSection, LookScope } from "../../character-style/character-look";
export {
  LOOK_CHANNEL_DOMAIN, LOOK_SLOT_DOMAIN, OUTFIT_CHANNEL_KEYS, applyCharacterLook, characterLookPayloadSchema,
  characterLookSchema, extractCharacterLook, lookPartScopeInDomain, parseCharacterLook,
} from "./character-look-recipe";
export type {
  ApplyCharacterLookResult, CharacterLook, CharacterLookMeta, CharacterLookPayload, ParseCharacterLookResult,
} from "./character-look-recipe";
export {
  BASE_CHANNEL_KEYS, CHANNEL_FAMILY, CHANNEL_KEYS, CHANNEL_LABELS_KO, CHANNEL_RULES, DERIVED_CHANNEL_KEYS,
  REGION_CHANNEL_KEYS, channelColorOrigin, channelColorsSchema, channelParent, collectManuscriptHexColors,
  deriveChannelHex, isBaseChannelKey, isChannelKey, pickBaseChannelColors, resolveChannelColor, resolveChannelColors,
} from "../../character-style/color-channels";
export type {
  BaseChannelColors, BaseChannelKey, ChannelColorInput, ChannelColorOrigin, ChannelColors, ChannelKey, ChannelRule,
  DerivedChannelKey, RegionChannelKey,
} from "../../character-style/color-channels";
export {
  ACCESSORY_ANCHORS, ACCESSORY_ANCHOR_BONES, ACCESSORY_ANCHOR_LABELS_KO, ACCESSORY_INSTANCE_ID_PATTERN,
  DEFAULT_ACCESSORY_OFFSET, DEFAULT_HAIR_COLOR, HAIR_ACCENT_MODES, LAYER_CHANNEL_MAP, MAX_EXTRA_ACCESSORIES,
  MAX_SHAPES_PER_SCOPE, PART_SCOPES, PATTERN_KINDS, PATTERN_LABELS_KO, WARDROBE_LAYERS, WARDROBE_LAYER_LABELS_KO,
  WARDROBE_LAYER_ROLE, WARDROBE_LAYER_SLOT, accessoryInstanceIdSchema, accessoryInstanceSchema, accessoryOffsetSchema,
  createDefaultHairColor, createDefaultWardrobe, hairColorIsActive, hairColorSchema, isAccessoryInstanceId,
  isLayerPreset, isPartScope, layerChannel, nextAccessoryInstanceId, partParamsSchema, partScopeSchema,
  partShapeValuesSchema, shapeNameSchema, styleFaceBindingSchema, surfacePatternSchema, surfaceSchema, surfacesSchema,
  wardrobeSchema,
} from "./customization";
export type {
  AccessoryAnchor, AccessoryInstance, AccessoryInstanceId, AccessoryOffset, FixedPartScope, HairAccentMode, HairColor,
  PartParams, PartScope, PartShapeValues, PatternKind, StyleFaceBinding, Surface, SurfacePattern, Surfaces, Wardrobe,
  WardrobeLayer,
} from "./customization";
export {
  BACKEND_BLOCK_CODES, DUO_PARTNER_EXPRESSIONS, DUO_PARTNER_STANCES, ENGINE_INIT_TIMEOUT_MS, ENGINE_LANES,
  HAND_PROP_IDS, HEAD_PROP_IDS, NO_CUSTOM_CAPABILITIES, SFX_STAMP_IDS, STAGE_PROP_IDS, WEBGPU_MIN_LIMITS,
  customReasonKey,
} from "./engine";
export type {
  BackendBlockCode, BackendDecision, CharacterEngine, CharacterEngineFactory, CharacterPickOptions, CharacterSource,
  CustomCapabilities, CustomCapabilityTopic, DuoPartnerAttachment, DuoPartnerExpressionPreset, DuoPartnerHandPropSpec,
  DuoPartnerStance, EngineAdapterInfo, EngineCaps, EngineDiagnostics, EngineFactoryOptions, EngineLane,
  EngineLaneStatus, EngineSession, EngineStatus, GpuAdapterProbe, GpuProbe, HandPropAttachment, HandPropId,
  HandPropSide, HeadPropAttachment, HeadPropId, HudSample, JointDragHandle, PickHit, SfxStampAttachment, SfxStampId,
  SourceCapabilities, StagePropAttachment, StagePropId,
} from "./engine";
export { describeDetail, failVisible, isLabFailure } from "./errors";
export type { LabFailure } from "./errors";
export { commandCoalesceKey } from "./events";
export type { LabCommand, LabCommandType, LabEvent, LabEventType, RecipeCommand } from "./events";
export {
  DEFAULT_EYE_GAZE, EYE_GAZE_LIMIT_DEG, eyeAnglesFromDirection, eyeAnglesQuaternion, eyeGazeSchema, resolveEyeGaze,
} from "./eye-gaze";
export type { EyeAngles, EyeGaze, EyeGazeReading } from "./eye-gaze";
export { FACS_LABELS_KO, FACS_UNITS, clampExpression, isFacsUnit } from "./expression";
export type { ExpressionPreset, ExpressionWeights, FacsUnit } from "./expression";
export {
  MATERIAL_PRESET_IDS, PART_ROLES, PART_ROLE_CHANNELS, PART_ROLE_LABELS_KO, PART_ROLE_SHADE_GROUP, RECIPE_COLOR_KEYS,
  allocatePartIds, allocatePartIdsByRole, countTriangles, isPartRole, meshPartChannel, rolePartId,
  validateMeshPartData,
} from "./mesh-data";
export type {
  BoneData, BoneRestOffsets, CapsuleCollider, ChainAnchor, ChainRole, HumanoidModelData, MaterialPresetId,
  MeshPartData, MorphDelta, MorphJointOffsets, PartIdPalette, PartRole, RecipeColorKey, SkeletonData,
} from "./mesh-data";
export {
  ALL_FACS_MORPH_NAMES, BLENDER_SHAPE_KEY_ALIASES, FACS_SHAPE_KEY_ALIASES, SHAPE_NAME_MAX_LENGTH, SHAPE_NAME_PATTERN,
  allParamMorphNames, expressionToMorphWeights, facsMorphName, isMorphTargetName, isShapeName, paramMorphName,
  paramToMorphWeights, parseExtendedMorphName, parseMorphTargetName, parseShapeMorphName, shapeMorphName,
  shapeToMorphWeights,
} from "./morph-names";
export type {
  FacsMorphTargetName, MorphSign, MorphTargetName, ParamMorphTargetName, ParsedExtendedMorphName,
  ParsedMorphTargetName, ParsedShapeMorphName, ShapeMorphTargetName,
} from "./morph-names";
export { BODY_REGIONS, EMPTY_OUTFIT_RESULT, bodyRegionIndex } from "./outfit-port";
export type {
  BodyRegion, BodySurface, GarmentSelection, OutfitBuildContext, OutfitBuildResult, OutfitBuilderPort, ScalpSurface,
  SurfaceSample,
} from "./outfit-port";
export {
  AUTHORED_HAIR_MESH_PATTERN, CHARACTER_PACKAGE_ASSET_ROOT, CHARACTER_PACKAGE_INDEX_FILENAME, CHARACTER_PACKAGE_KIND,
  CHARACTER_PACKAGE_MANIFEST_FILENAME, CHARACTER_PACKAGE_SCHEMA_VERSION, OUTLINE_MESH_SUFFIX, PACKAGE_FILE_ROLES,
  characterPackageIndexEntrySchema, characterPackageIndexSchema, characterPackageManifestSchema, isPreviewFileRole,
  parseAuthoredHairMeshName, parseCharacterPackageManifest, slotCapabilityMapSchema, slotCapabilitySchema,
} from "./package-manifest";
export type {
  AuthoredPackagePlan, CharacterPackageIndex, CharacterPackageIndexEntry, CharacterPackageManifest, PackageFileEntry,
  PackageFileRole, ParseManifestResult,
} from "./package-manifest";
export {
  DEFAULT_BRUSH, DEFAULT_SUBLAYER_ORDER, PAINTABLE_PART_ROLES, PAINT_LAYER_DEFAULT_SIZE, PAINT_SUBLAYER_INDICES,
  PAINT_TILE_SIZE, isPaintSublayerIndex, isValidSublayerOrder,
} from "./paint";
export type {
  BrushDab, BrushSettings, PaintLayer, PaintPartSublayerState, PaintSublayerIndex, PaintSublayerOrder,
  PaintSublayerSlotState, PaintUndoTile, PaintUndoToken,
} from "./paint";
export {
  BODY_PARAM_KEYS, BODY_PARAM_LABELS_KO, FACE_PARAM_KEYS, FACE_PARAM_LABELS_KO, PARAM_MAX, PARAM_MIN, clampParam,
  isBodyParamKey, isFaceParamKey, isParamKey, normalizeParamValues,
} from "./params";
export type { BodyParamKey, FaceParamKey, ParamKey, ParamValues } from "./params";
export {
  ALL_RENDER_PASS_IDS, RENDER_PASS_IDS, RENDER_PASS_LABELS_KO, STYLE_RENDER_PASS_IDS, decodeIdPixel, encodeIdPixel,
  isRenderPassId, resolveSupportedPasses, unsupportedPasses,
} from "./passes";
export type { BaseRenderPassId, RasterPassId, RenderPassId, StyleRenderPassId } from "./passes";
export { PHYSICS_PROVIDER_IDS, PHYSICS_PROVIDER_LABELS_KO, SETTLE_DEFAULTS, isPhysicsProviderId } from "./physics";
export type {
  PhysicsProvider, PhysicsProviderFactory, PhysicsProviderId, PhysicsStatus, SettleReceipt,
} from "./physics";
export {
  CHAIN_HIT_RADIUS_DEFAULTS, CHAIN_PARAMS_STRIDE, CHAIN_PARAM_DEFAULTS, DETERMINISM_SCOPES, PHYSICS_BUDGET,
} from "./physics-chain";
export type {
  CapsuleSet, ChainDef, ChainJointDef, ChainModel, ChainParams, ChainState, ClothModel, DeterminismScope,
  PhysicsReceipt, WindInput,
} from "./physics-chain";
export { IDENTITY_QUAT, ZERO_VEC3, isUnitQuat } from "./pose";
export type { HandPosePair, HandPosePreset, IkGoal, Pose, PosePreset, Quat, Vec2, Vec3 } from "./pose";
export {
  BLENDER_HAIR_STYLE_IDS, MIN_PRESETS_PER_SLOT, SLOT_PRESET_IDS, allVocabularyPresetIds, isVocabularyPresetId,
} from "./preset-vocabulary";
export type {
  AccessoryStyleId, BodyTypeId, BottomStyleId, EarStyleId, ExpressionPresetName, EyesStyleId, FaceShapeId, HairStyleId,
  HandPosePresetName, IrisStyleId, MouthStyleId, NoseStyleId, PosePresetName, ShoesStyleId, SlotPresetIds, TopStyleId,
} from "./preset-vocabulary";
export {
  CHARACTER_ID_PATTERN, DEFAULT_RECIPE_COLORS, HEX_COLOR, KIT_DEFAULT_TOON, PATCH_PART_SLOTS, RECIPE_COLOR_KEY_LIST,
  RECIPE_MIN_SUPPORTED_VERSION, RECIPE_SUPPORTED_VERSIONS, RECIPE_V3_ONLY_FIELDS, RECIPE_VERSION, SHA256_PATTERN,
  applyKitToonDefaults, bodyParamsSchema, characterRecipeSchema, characterRecipeSchemaV1, characterRecipeSchemaV2,
  createDefaultRecipe, createDefaultRecipeStyle, createKitDefaultRecipe, describeRecipeIssues, expressionWeightsSchema,
  faceParamsSchema, handPoseSchema, hexColorSchema, migrateRecipeV1ToV2, migrateRecipeV2ToV3, paintLayerRecordSchema,
  paintLayersArraySchema, paintStateSchemaV3, paintSublayerIndexSchema, paintSublayerOrderSchema,
  paintSublayerPartRecordSchema, paintSublayerSlotRecordSchema, paramValuesSchema, parseRecipe, poseSchema,
  presetIdSchema, quatSchema, recipeColorsSchema, recipeDigest, recipePatchSchema, recipeSourceSchema,
  recipeSourceSchemaV1, recipeStyleSchema,
} from "./recipe";
export type {
  CharacterRecipe, CharacterRecipeV1, CharacterRecipeV2, PaintLayerRecord, PaintStateV3, PaintSublayerPartRecord,
  PaintSublayerSlotRecord, ParseRecipeResult, PatchPartSlot, RecipeColors, RecipeSlots, RecipeSource, RecipeStyle,
} from "./recipe";
export {
  DEFAULT_SHADING, QUALITY_PRESETS, QUALITY_PRESET_LABELS_KO, SHADING_MODES, TONE_MAPPINGS, applyQualityPreset,
  mergeShadingProfile, recipeLookSchema, shadingProfileSchema, shadingProfileSchemaV2, upgradeShadingV2,
} from "./shading";
export type {
  QualityPresetId, ShadingMode, ShadingProfile, ShadingProfilePatch, ShadingProfileV2, ToneMapping,
} from "./shading";
export {
  ALL_AVAILABLE_CAPABILITIES, ALL_UNAVAILABLE_CAPABILITIES, APPEARANCE_SLOT_KINDS, CHARACTER_SLOT_KINDS, SLOT_GROUPS,
  SLOT_GROUP_LABELS_KO, SLOT_LABELS_KO, isPresetId, isSlotKind, makePresetId, presetName, presetSlot,
} from "./slots";
export type { PresetId, SlotCapability, SlotCapabilityMap, SlotCapabilityStatus, SlotGroup, SlotKind } from "./slots";
export { INITIAL_HISTORY, createInitialLabState } from "./state";
export type { ApplyPlanner, HistoryInfo, LabState, LabStore } from "./state";
export {
  HAND_LANDMARK_COUNT, HAND_LANDMARK_NAMES, LANDMARK_APPLY_SCOPES, LANDMARK_VISIBILITY_MIN, MEDIAPIPE_MODELS,
  POSE_LANDMARK_COUNT, POSE_LANDMARK_NAMES, VISION_LOAD_TIMEOUT_MS, isModelPinned, landmarkIndex,
} from "./vision";
export type {
  EmbedderPort, Embedding, HandLandmarkName, LandmarkApplyScope, PoseLandmark, PoseLandmarkName, VisionModelId,
  VisionStatus,
} from "./vision";
