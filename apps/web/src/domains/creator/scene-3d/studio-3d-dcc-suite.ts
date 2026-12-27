/**
 * ToonStudio Hybrid 3D DCC Suite — Unified Master Gateway
 *
 * 2D 웹툰 작화와 3D DCC 저작을 완벽히 융합하는 3D 마스터 스위트 모듈입니다.
 */

export {
  EDGE_DETECTION_ALGORITHM_UI, extractStudio3DLineArt, extractVectorStrokesFromEdgeMask,
  generateMangaScreentone, getEdgeDetectionAlgorithmUi, resolveScaleNormalizedLineThickness,
} from "./studio-3d-line-art-extractor";
export type {
  EdgeDetectionAlgorithm, EdgeDetectionAlgorithmUi, ScreentoneOptions, ScreentonePattern,
  Studio3DLineArtExtractorOptions, Studio3DLineArtExtractorResult, VectorPathPoint, VectorStrokePath,
} from "./studio-3d-line-art-extractor";
export {
  Studio3DToonPassPipeline, TOON_PASS_TYPE_UI, TOON_RENDER_QUALITY_PRESET_UI, createCinematicActionProfile,
  createDefaultToonPipelineProfile, createMangaMonochromeProfile,
} from "./studio-3d-toon-pass-pipeline";
export type {
  LayerBlendMode, Studio3DToonPipelineProfile, ToonPassConfig, ToonPassType, ToonPassTypeUi,
  ToonRenderQualityPreset, ToonRenderQualityPresetUi,
} from "./studio-3d-toon-pass-pipeline";
export { Studio3DRoomBuildingKit, createLShapeRoom, createSimpleRectangularRoom, createWebtoonRoomPreset } from "./studio-3d-room-building-kit";
export type {
  CeilingSpec, CeilingStyle, DoorType, FlooringPattern, FlooringSpec, RoomBuildingConfig, RoomMeshBuffer,
  StairSpec, StairStyle, WallOpening, WallSegment, WebtoonRoomPreset, WindowType,
} from "./studio-3d-room-building-kit";
export { Studio3DModifierDAG, evaluateSingleModifier } from "./studio-3d-modifier-dag";
export type {
  ArrayParams, BevelParams, BooleanParams, CurveDeformParams, DecimateParams, DisplaceParams, LatticeParams,
  MirrorParams, ModifierNode, ModifierParamsMap, ModifierType, RawMeshData, ShrinkwrapParams,
  SimpleDeformParams, SmoothParams, SolidifyParams, SubdivisionParams, WeightedNormalParams, WeldParams,
  WireframeParams,
} from "./studio-3d-modifier-dag";
export { Studio3DInferenceEngine } from "./studio-3d-inference-engine";
export type {
  BoundingBox3DResult, InferenceCandidate, InferenceSnapResult, InferenceType, LineSegment3D,
  MeasurementResult, Point3D,
} from "./studio-3d-inference-engine";
export { Studio3DLinkedInkBridge } from "./studio-3d-linked-ink-bridge";
export type {
  CameraPerspectiveView, LinkedInkAnchor, LinkedInkStroke, RegenerationPolicy, StrokeDelta,
  StrokeHealthReport,
} from "./studio-3d-linked-ink-bridge";
export { Studio3DShotManager, createDefaultShotOverride } from "./studio-3d-shot-override-manager";
export type {
  CameraTransform, ContinuityWarning, LightingAtmosphere, NodeOverride, ShotType, Studio3DShotScene,
  StudioShotOverride,
} from "./studio-3d-shot-override-manager";
export { Studio3DRightsBOM } from "./studio-3d-rights-bom";
export type { CommercialAuditSummary, LicenseType, RightsRecord, RightsValidationResult, RightsValidationSeverity, UsageScope } from "./studio-3d-rights-bom";
export { Studio3DCharacterSceneMixer } from "./studio-3d-character-scene-mixer";
export type {
  AttachmentContract, ContactState, InteractionStance, LookAtTarget, MixedCharacterNode, MixedSceneConfig,
} from "./studio-3d-character-scene-mixer";
export {
  CURRENT_TOON3D_FORMAT_VERSION, createEmptyToon3DPackage, deserializeToon3DPackage, serializeToon3DPackage,
  validateToon3DPackage,
} from "./studio-3d-package";
export type { Toon3DManifest, Toon3DMaterialDef, Toon3DPackage, Toon3DSceneObject, Toon3DValidationIssue } from "./studio-3d-package";
export { Studio3DSpatialFxEngine } from "./studio-3d-spatial-fx";
export type {
  SfxTextPreset, SpatialImpactBurstConfig, SpatialSfxTypographyConfig, SpatialSpeedLineConfig,
  SpatialSpeedLineSegment,
} from "./studio-3d-spatial-fx";
export { ATMOSPHERE_PRESETS, Studio3DAtmosphereEngine } from "./studio-3d-atmosphere-weather";
export type {
  AtmosphereCloudConfig, AtmosphereFogConfig, AtmosphereLightingConfig, ParticleVertexData,
  PrecipitationConfig, PrecipitationKind, Studio3DAtmospherePreset, WeatherPresetId,
} from "./studio-3d-atmosphere-weather";
export { Studio3DProceduralCityscape } from "./studio-3d-procedural-cityscape";
export type { CityscapeBuildingConfig, CityscapeMeshData, CityscapeStreetConfig, CityscapeTheme } from "./studio-3d-procedural-cityscape";
export { CAMERA_TEMPO_EASING_UI, Studio3DCinematographyRail, getCameraTempoEasingUi } from "./studio-3d-cinematography-rail";
export type { CameraKeyframe, CameraTempoEasing, CameraTempoEasingUi, EvaluatedCameraFrame, WebtoonPanelShotProposal } from "./studio-3d-cinematography-rail";
export { Studio3DToonShaderGraph } from "./studio-3d-toon-shader-graph";
export type { CelRampKind, ShadingEvaluationInput, ShadingEvaluationResult, SpecularShapeKind, ToonShaderNodeConfig } from "./studio-3d-toon-shader-graph";
export { Studio3DClothHairDynamics } from "./studio-3d-cloth-hair-dynamics";
export type { CollisionCapsule, DistanceConstraint, ParticleState, SimulationConfig } from "./studio-3d-cloth-hair-dynamics";
export { Studio3DSpatialWebtoonArEngine } from "./studio-3d-spatial-webtoon-ar";
export type {
  ArAnchorPlacement, ArGroundShadowCatcherConfig, ArLightingEstimation, ArPlaneOrientation,
  UsdzQuickLookManifest,
} from "./studio-3d-spatial-webtoon-ar";
export { Studio3DSpatialWebtoonVrEngine } from "./studio-3d-spatial-webtoon-vr";
export type { TeleportArcResult, VrComicPanelTransform, VrStoryLayoutTopology, VrViewerState } from "./studio-3d-spatial-webtoon-vr";
export { Studio3DSpatialAudioEngine } from "./studio-3d-spatial-audio";
export type {
  DistanceModelKind, EvaluatedAcousticGain, SpatialAudioEmitterConfig, SpatialAudioListenerState,
  SpatialSfxPresetKind,
} from "./studio-3d-spatial-audio";
export { Studio3DSpatialHandTrackingEngine } from "./studio-3d-spatial-hand-tracking";
export type {
  HandJointPose, HandSkeletonFrame, Handedness, RecognizedGesture, TwoHandFramingBounds,
  TwoHandScaleInteraction,
} from "./studio-3d-spatial-hand-tracking";
export {
  SHAPER_ARCHETYPE_CATALOG, SHAPER_CEL_SHADING_PRESETS, SHAPER_GENRE_FILTERS, SHAPER_HAIR_SILHOUETTES,
  SHAPER_OUTFIT_SETS, Studio3DShaperToonMaker, buildShaperCharacterMannequinPrimitives,
  createDefaultShaperCustomizerState, findShaperArchetypeSpec,
} from "./studio-3d-sculpt-toon-maker";
export type {
  ArchetypeProportions, CharacterArchetype, ShaperArchetypeSpec, ShaperCelShadingPresetId,
  ShaperCelShadingPresetSpec, ShaperCharacterSceneBuildResult, ShaperGenreFilterId, ShaperHairSilhouetteId,
  ShaperHairSilhouetteSpec, ShaperOutfitSetId, ShaperOutfitSetSpec, ShaperWebtoonCustomizerState,
  StylingSlotSelection, SurfaceInkPoint, SurfaceInkStroke,
} from "./studio-3d-sculpt-toon-maker";
export { Studio3DEmotionFxEngine } from "./studio-3d-emotion-fx";
export type {
  BubbleShapeStyle, CreatorPlusEmotionPreset, EmoteSfxKind, FacialBlendshapeWeights, WorldSpace3DBubble,
  WorldSpaceEmoteSfx,
} from "./studio-3d-emotion-fx";
export { CUT_ASPECT_RATIO_UI, Studio3DStoryboardCutStrip, getCutAspectRatioUi } from "./studio-3d-storyboard-cut-strip";
export type { CutAspectRatio, CutAspectRatioUi, PsdLayerChannel, PsdMultiPassExportManifest, StoryboardCut } from "./studio-3d-storyboard-cut-strip";
export { Studio3DPropHandGripSolver } from "./studio-3d-prop-hand-grip-solver";
export type { CharacterSocketSlot, FingerJointFlexion, HandGripArchetype, HandGripPoseResult, PropItemDescriptor } from "./studio-3d-prop-hand-grip-solver";
export { CAMERA_LENS_PRESET_UI, Studio3DCameraPerspectiveLens, getCameraLensPresetUi } from "./studio-3d-camera-perspective-lens";
export type {
  CameraLensPreset, CameraLensPresetUi, LensOpticalParameters, PerspectiveGridLine, PerspectiveGuideMode,
  VanishingPoint2D,
} from "./studio-3d-camera-perspective-lens";
export { Studio3DSceneAutoCulling } from "./studio-3d-scene-auto-culling";
export type { ArchitecturalComponentRole, ArchitecturalElement, AtmosphereLightingProfile, TimeOfDayPreset } from "./studio-3d-scene-auto-culling";
export { Studio3DProceduralHairStrandGenerator } from "./studio-3d-procedural-hair-strand";
export type { GeneratedHairMeshBuffer, HairCrossSectionProfile, HairStrandGuide } from "./studio-3d-procedural-hair-strand";
export { Studio3DSceneDependencyGraph } from "./studio-3d-scene-dependency-graph";
export type { DependencyNode, NodeType } from "./studio-3d-scene-dependency-graph";
export {
  type GeometryAuthority,
  type FormatCompatibilityGrade,
  type GeometryAssetManifest,
  type CompatibilityLossReport,
  evaluateFormatCompatibility,
} from "./studio-3d-geometry-authority-manifest";
export { Studio3DEditableMesh } from "./studio-3d-editable-mesh";
export type { ElementType, HEEdge, HEFace, HEHalfEdge, HEVertex, MeshStats } from "./studio-3d-editable-mesh";
export {
  STUDIO_3D_ATTACHMENT_SOLVER_MAX_UNIFORM_SCALE, STUDIO_3D_ATTACHMENT_SOLVER_MAX_WORLD_DISTANCE,
  STUDIO_3D_ATTACHMENT_SOLVER_MIN_UNIFORM_SCALE, STUDIO_3D_ATTACHMENT_SOLVER_QUATERNION_EPSILON,
  STUDIO_3D_ATTACHMENT_SOLVER_SCALE_RELATIVE_EPSILON, solveStudio3dAttachment,
} from "./studio-3d-attachment-solver";
export type {
  Studio3dAttachmentSolveFailure, Studio3dAttachmentSolveFailureCode, Studio3dAttachmentSolveRequest,
  Studio3dAttachmentSolveResult, Studio3dAttachmentSolveSuccess,
} from "./studio-3d-attachment-solver";
export {
  SKP_INCH_TO_METER, SKP_INFINITE_LINE_SENTINEL_THRESHOLD, decomposeGlTFColumnMajorMatrix16,
  extractStudioBg3dSkpThumbnailSummary, restoreStudioBg3dSkpAnnotationsAndGuides,
  restoreStudioBg3dSkpInstancedHierarchy, restoreStudioBg3dSkpScenesToShots, restoreStudioBg3dSkpTags,
  skpDirectionZUpToYUp, skpPlaneZUpToMetersYUp, skpPointInchesZUpToMetersYUp,
} from "../bg3d/studio-bg3d-skp-full-scene-restorer";
export type {
  RestoreSkpScenesOptions, StudioBg3dRestoredSkpAnnotations, StudioBg3dRestoredSkpConstructionLine,
  StudioBg3dRestoredSkpConstructionPoint, StudioBg3dRestoredSkpDimension, StudioBg3dRestoredSkpHierarchy,
  StudioBg3dRestoredSkpInstanceNode, StudioBg3dRestoredSkpLeaderText, StudioBg3dRestoredSkpSceneShot,
  StudioBg3dRestoredSkpSectionPlane, StudioBg3dRestoredSkpStyle, StudioBg3dRestoredSkpTag,
  StudioBg3dSkpThumbnailSummary,
} from "../bg3d/studio-bg3d-skp-full-scene-restorer";
export {
  SKETCHUP_ARRAY_MAX_COUNT, computePolygonSignedArea2D, extrudeSketchUpFollowMe,
  extrudeSketchUpPolygonFaceWithHoleCut, generateSketchUpBulgeArc2D, generateSketchUpCircleOrPolygon,
  generateSketchUpLinearArray, generateSketchUpRadialArray, offsetSketchUpPolygon2D, parseSketchUpArrayInput,
} from "../bg3d/studio-bg3d-mesh-direct-modeling";
export type {
  SketchUpArrayMode, SketchUpArrayPlacement, SketchUpFollowMeInput, SketchUpFollowMeOutput,
  SketchUpMeshBuffer, SketchUpOffset2DResult, SketchUpParsedArrayCommand, SketchUpPushPullExtrusionInput,
  SketchUpPushPullExtrusionOutput, SketchUpVec2,
} from "../bg3d/studio-bg3d-mesh-direct-modeling";
export {
  clipConstructionLineToBounds, createSketchUpDimension3D, createSketchUpGuideLine,
  createSketchUpLeaderText3D, evaluateSketchUpSectionPlaneSignedDistance,
  intersectTrianglesWithSketchUpSectionPlane, parseSketchUpProtractorInput,
} from "../bg3d/studio-bg3d-mesh-guides-sections-dimensions";
export type {
  StudioSketchUpConstructionLine, StudioSketchUpConstructionPoint, StudioSketchUpDimension3D,
  StudioSketchUpLeaderText3D, StudioSketchUpSectionCutResult, StudioSketchUpSectionCutSegment,
  StudioSketchUpSectionPlane3D,
} from "../bg3d/studio-bg3d-mesh-guides-sections-dimensions";
export {
  SKP_EDGE_FLAG_HIDDEN, SKP_EDGE_FLAG_SMOOTH, SKP_EDGE_FLAG_SOFT, STUDIO_SKETCHUP_STYLE_PRESETS,
  computeSketchUpFaceUvBasis, decodeSketchUpEdgeFlagsByte, encodeSketchUpEdgeFlagsByte,
  evaluateSketchUpFaceUv, filterSketchUpDrawableEdges, isSketchUpDrawableEdge,
  resolveSketchUpStyleToBg3dSettings, solveSketchUpFourPinHomography,
} from "../bg3d/studio-bg3d-mesh-styles-uv-engine";
export type {
  SketchUpEdgeEntityLike, SketchUpEdgeFlags, SketchUpFaceStyleKind, SketchUpFaceUvBasis,
  SketchUpHomographyResult, SketchUpStyleConfig, SketchUpTexturePinPair,
} from "../bg3d/studio-bg3d-mesh-styles-uv-engine";
export {
  DEFAULT_SKETCHUP_SHADOW_INFO, applySketchUpShadowSettingsToLighting, buildSketchUpModelBytesFromSceneSpec,
  computeDayOfYear, computeSketchUpSolarPosition, exportSketchUpSceneToMultiCadFormat,
  metersYUpToSkpInchesZUp,
} from "../bg3d/studio-bg3d-mesh-shadow-and-exporter";
export type {
  SketchUpExportArtifact, SketchUpExportFormat, SketchUpExportSceneSpec, SketchUpExportableBoxSpec,
  SketchUpShadowInfoConfig, SketchUpSolarPositionResult,
} from "../bg3d/studio-bg3d-mesh-shadow-and-exporter";
export {
  IDENTITY_MAT4, STUDIO_PBD_CLOTH_DRAPE_WGSL, STUDIO_PBD_CLOTH_WGSL_ENTRY_POINTS,
  STUDIO_PBD_CLOTH_WGSL_PARAM_FIELDS, STUDIO_PBD_CLOTH_WGSL_WORKGROUP_SIZE, StudioPbdClothDrapeSolver,
  VECTOR_LINEART_MAX_NUMERIC_EDGE_KEY_VERTICES, buildPbdClothWebGpuSubstepPlan, colorConstraintBatches,
  computeClothVertexNormals, computeDihedralAngle, createClothGarmentMesh, createLookAtViewMatrix,
  createOrthographicProjectionMatrix, createPerspectiveProjectionMatrix, createVectorLineArtCubeMesh,
  createVectorLineArtCylinderMesh, extract3dVectorLineArt, invertMat4, makeVectorLineArtEdgeKey,
  multiplyMat4, packPbdClothUniforms, packPbdClothWebGpuBuffers,
} from "./vector-lineart";
export type {
  CameraBasis, CameraProjectionInput, ClothBendingConstraint, ClothBodyCollider, ClothCapsuleCollider,
  ClothConstraintBatch, ClothDistanceConstraint, ClothGarmentMeshData, ClothGarmentMeshOptions,
  ClothGarmentPreset, ClothPinMode, ClothSphereCollider, ClothVec3, IndexedTriangleMesh, NdcDepthRange,
  PbdClothDiagnostics, PbdClothSolverConfig, PbdClothWebGpuBufferBundle, PbdClothWebGpuPassDescriptor,
  ProjectedScreenPoint, ResolvedPbdClothSolverConfig, Studio3dVectorLineArtOptions,
  Studio3dVectorLineArtResult, VectorLineArtEdgeKind, VectorLineArtExtractionStats, VectorLineArtPoint,
  VectorLineArtPolyline, VectorLineArtSvgRenderMode, VectorLineArtVec3,
} from "./vector-lineart";

