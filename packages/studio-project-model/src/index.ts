export {
  solidPaint, colorToRgba8, colorIRSchema, blendModeIRSchema, gradientStopIRSchema, paintIRSchema,
} from "./ir/color";
export type { ColorIR, BlendModeIR, GradientStopIR, PaintIR } from "./ir/color";
export {
  polylineToPath, pathBounds, pathToSvgData, pathVerbIRSchema, pathIRSchema,
} from "./ir/path";
export type { PathVerbIR, PathIR, PathBounds } from "./ir/path";
export {
  identityMat2d, translateMat2d, scaleMat2d, rotateMat2d, composeMat2d, applyMat2d,
  transformPathIR, transformSceneNodes,
} from "./ir/path-transform";
export type { Mat2d, TransformSceneNodesResult } from "./ir/path-transform";
export {
  createEmptyScene, findNode, listNodeIds, fillPathNodeIRSchema, strokePathNodeIRSchema,
  textNodeIRSchema, sceneNodeIRSchema, sceneIRSchema,
} from "./ir/scene";
export type {
  FillPathNodeIR, StrokePathNodeIR, TextNodeIR, SceneNodeIR, SceneIR,
} from "./ir/scene";
export {
  createEmptyRenderScene, sceneIRToRenderScene, isSceneNode, renderSceneContainsNonVector,
  renderSceneToSceneIR, collectRenderDocumentIds, isolationContextIRSchema, imageNodeIRSchema,
  rasterTileNodeIRSchema, externalTextureNodeIRSchema, renderNodeIRSchema, renderSceneIRSchema,
} from "./ir/render-scene";
export type {
  IsolationContextIR, ImageNodeIR, RasterTileNodeIR, ExternalTextureNodeIR, RenderNodeIR,
  RenderSceneIR,
} from "./ir/render-scene";
export {
  createPresentOnlyFrameGraph, textureHandleIRSchema, frameGraphPassKindSchema,
  frameGraphPassIRSchema, frameGraphIslandIRSchema, frameGraphIRSchema,
} from "./ir/frame-graph";
export type {
  TextureHandleIR, FrameGraphPassKind, FrameGraphPassIR, FrameGraphIslandIR, FrameGraphIR,
} from "./ir/frame-graph";
export { collectSceneFeatures, UnsupportedSceneFeatureError } from "./ir/scene-features";
export type { SceneFeature } from "./ir/scene-features";
export {
  shardNodeBounds, shardSceneByGrid, extractShardRectPixels, composeShardPixels,
  sceneNodeFragmentDigest, createSceneFragmentCache, encodeSceneToRenderJson,
} from "./ir/scene-sharding";
export type {
  ShardGridOptions, ShardRect, SceneShardIR, SceneShardingPlanIR, ShardPixels, SceneNodeFragment,
  SceneFragmentCacheMetrics, SceneFragmentCache, SceneFragmentCacheOptions,
} from "./ir/scene-sharding";
export {
  applyPressureCurve, rawInputSampleIRSchema, deviceCalibrationIRSchema, modeledSampleIRSchema,
  strokeIRSchema,
} from "./ir/stroke";
export type { RawInputSampleIR, DeviceCalibrationIR, ModeledSampleIR, StrokeIR } from "./ir/stroke";
export {
  evaluateDynamicMapping, dynamicInputIRSchema, dynamicMappingIRSchema, stabilizerGraphIRSchema,
  geometryGraphIRSchema, tipGraphIRSchema, mixingGraphIRSchema, brushOutputPolicyIRSchema,
  brushProgramIRSchema,
} from "./ir/brush";
export type {
  DynamicInputIR, DynamicMappingIR, StabilizerGraphIR, GeometryGraphIR, TipGraphIR, MixingGraphIR,
  BrushOutputPolicyIR, BrushProgramIR,
} from "./ir/brush";
export {
  validateEffectGraph, effectParamValueSchema, effectNodeIRSchema, effectGraphIRSchema,
} from "./ir/effect";
export type { EffectParamValue, EffectNodeIR, EffectGraphIR, EffectGraphIssue } from "./ir/effect";
export {
  validateComicGraph, panelsInReadingOrder, comicPanelIRSchema, comicBalloonIRSchema,
  comicToneIRSchema, comicEffectLineIRSchema, comicPageIRSchema, comicExportProfileIRSchema,
  comicGraphIRSchema,
} from "./ir/comic";
export type {
  ComicPanelIR, ComicBalloonIR, ComicToneIR, ComicEffectLineIR, ComicPageIR, ComicExportProfileIR,
  ComicGraphIR, ComicGraphIssue,
} from "./ir/comic";
export { lowerComicPageToScene } from "./ir/comic-lowering";
export type { ComicLoweringOptions, ComicLoweringResult } from "./ir/comic-lowering";
export {
  segmentForWrapping, wrapBalloonText, ellipseChordWidth, spikeBalloonOutline,
  cloudBalloonOutline, polygonBalloonBand, layoutBalloonLines, fitBalloonText,
  LINE_START_PROHIBITED, LINE_END_PROHIBITED,
} from "./ir/balloon-text-layout";
export type {
  WrapUnitKind, WrapUnit, WrapBalloonTextOptions, WrapBalloonTextResult, BalloonShape,
  BalloonOutlinePoint, BalloonBand, BalloonTextAlign, PlacedBalloonLine, BalloonRegionOptions,
  LayoutBalloonLinesOptions, FitBalloonTextOptions, FitBalloonTextResult,
} from "./ir/balloon-text-layout";
export {
  resolveAnimationSegmentEasing, sampleAnimationEasing, sampleAnimationKeyframeTrack,
  validateAnimationGraph, resolveExposedCel, animationCelIRSchema, animationLevelIRSchema,
  animationExposureIRSchema, animationEasingIRSchema, animationCurvePointsIRSchema,
  animationKeyframeIRSchema, ANIMATION_EASING_PRESETS, animationCameraTrackIRSchema,
  animationAudioTrackIRSchema, animationGraphIRSchema,
} from "./ir/animation";
export type {
  AnimationCelIR, AnimationLevelIR, AnimationExposureIR, AnimationEasingIR,
  AnimationCurvePointsIR, AnimationKeyframeIR, AnimationSegmentEasingIR, AnimationCameraTrackIR,
  AnimationAudioTrackIR, AnimationGraphIR, AnimationGraphIssue,
} from "./ir/animation";
export { sampleCameraAt, composeAnimationFrameNodes } from "./ir/animation-lowering";
export type { CameraSampleIR, AnimationFrameComposition } from "./ir/animation-lowering";
export {
  migrateLegacyAssetRendererSubstitution, computeAssetContentDigest, computeAssetStructuredDigest,
  assertAssetCapabilitiesKnown, parseAssetMetadata, sceneFeatureCapabilityVocabulary,
  ASSET_METADATA_LIMITS, assetKindIRSchema, assetSourceFormatIRSchema, assetCapabilityTokenSchema,
  assetContentDigestSchema, assetVersionIRSchema, assetSemverRangeIRSchema, assetLicenseIRSchema,
  assetProvenanceIRSchema, assetBlobReferenceIRSchema, assetNormalizedIrReferenceSchema,
  assetProviderRequirementIRSchema, assetRendererVariantIRSchema, assetDeviceProfileIRSchema,
  assetRealStrokePreviewIRSchema, assetVisualEquivalenceReportIRSchema, assetDependencyIRSchema,
  assetPreviewVariantIRSchema, assetPreviewVariantsIRSchema, assetProviderUnavailableIRSchema,
  assetReplacementEvidenceIRSchema, assetReplacementConditionIRSchema,
  assetMarketplaceMetadataIRSchema, assetMetadataIRSchema, AssetMetadataMigrationError,
  UnknownAssetCapabilityError,
} from "./ir/asset-metadata";
export type {
  AssetKindIR, AssetSourceFormatIR, AssetCapabilityToken, AssetContentDigest, AssetLicenseIR,
  AssetProvenanceIR, AssetBlobReferenceIR, AssetNormalizedIrReference, AssetProviderRequirementIR,
  AssetRendererVariantIR, AssetDeviceProfileIR, AssetRealStrokePreviewIR,
  AssetVisualEquivalenceReportIR, AssetDependencyIR, AssetPreviewVariantIR,
  AssetPreviewVariantsIR, AssetProviderUnavailableIR, AssetReplacementConditionIR,
  AssetMarketplaceMetadataIR, AssetMetadataIR,
} from "./ir/asset-metadata";
export {
  isSceneCommand, isComicPartialCommand, commandIRSchema, journalEntryIRSchema,
  snapshotSlotSchema, PROJECT_SNAPSHOT_VERSION, snapshotIRSchema,
} from "./ir/journal";
export type {
  CommandIR, SceneCommandIR, ComicPartialCommandIR, JournalEntryIR, SnapshotSlot, SnapshotIR,
} from "./ir/journal";
export { canonicalJson, crc32, fnv1a64Hex, sceneDigest } from "./ir/digest";
export { createProjectState, projectDigest } from "./ir/project-state";
export type { ProjectStateIR } from "./ir/project-state";
export { applyCommand, applyProjectCommand, CommandApplyError } from "./command/reducer";
export { MemoryJournalStore } from "./command/journal-store";
export type { JournalStore } from "./command/journal-store";
export { entryCrc, snapshotCrc, projectFromSnapshot, recoverProject } from "./command/recovery";
export type { RecoveryReport, RecoveredProject } from "./command/recovery";
export { CommandBus } from "./command/bus";
export type { CommandBusOptions, CommandBusListener } from "./command/bus";
export { InjectedStorageFault, FaultInjectingJournalStore } from "./testing/fault-injection";
export type { JournalFaultPlan } from "./testing/fault-injection";
export {
  STUDIO_SCOPE_LEVELS,
  isStudioScopeIdentity,
  validateStudioScopeRef,
  assertStudioScopeRef,
  createStudioScopeRef,
  studioScopeKey,
  studioScopeDepth,
  studioScopeContains,
  scopeRefSchema,
  scopeRefKey,
  scopeRefContains,
} from "./graph/scope-ref";
export type {
  StudioScopeLevel,
  StudioScopeRefV1,
  StudioScopeIssue,
  ScopeRef,
} from "./graph/scope-ref";
export {
  reviewAnchorKindSchema,
  reviewAnchorSchema,
} from "./graph/review";
export type {
  ReviewAnchorKind,
  ReviewAnchor,
} from "./graph/review";
export {
  isStudioRevisionImmutable, createStudioArtifact, createStudioArtifactRevision,
  deriveStudioArtifactRevision, assertStudioRevisionWritable, STUDIO_ARTIFACT_KINDS,
  STUDIO_REVISION_KINDS,
} from "./graph/artifact-revision";
export type {
  StudioArtifactKind, StudioRevisionKind, StudioArtifactV1, StudioArtifactRevisionV1,
  StudioRevisionTransitionInput,
} from "./graph/artifact-revision";
export {
  validateStudioProjectGraph, createStudioProjectGraph, addStudioArtifactToGraph,
  appendStudioRevisionToGraph, createProjectGraphV3, validateProjectGraphV3,
  addArtifactWithInitialRevision, appendRevision, STUDIO_PROJECT_NODE_KINDS,
  ProjectGraphInvariantError,
} from "./graph/project-graph";
export type {
  StudioProjectNodeKind, StudioProjectNodeV1, StudioAssetUsageV1, StudioTaskArtifactLinkV1,
  StudioReviewArtifactLinkV1, StudioReleaseLinkV1, StudioProjectGraphV1,
  StudioProjectGraphIssueCode, StudioProjectGraphIssue, ProjectGraphV3,
} from "./graph/project-graph";
export {
  externalFileProviderSchema, externalFileSyncModeSchema, externalFileBindingSchema,
} from "./graph/external-file-binding";
export type {
  ExternalFileProvider, ExternalFileSyncMode, ExternalFileBinding,
} from "./graph/external-file-binding";
export {
  createInMemoryStudioDocumentAuthority, StudioDocumentAuthorityConflictError,
} from "./authority/document-authority";
export type {
  StudioDocumentSnapshot, StudioTransactionCommand, StudioTransactionEnvelope,
  StudioPreparedTransaction, StudioTransactionReceipt, StudioDocumentAuthority,
  StudioDocumentAuthorityOptions,
} from "./authority/document-authority";
export {
  studioCapabilityDefinition, evaluateStudioCapability, evaluateStudioCapabilityLedger,
  assertStudioMarketingClaimAllowed, STUDIO_CAPABILITY_EVIDENCE_DIMENSIONS,
  STUDIO_COMPETITOR_CAPABILITY_CATALOG,
} from "./capability/capability-ledger";
export type {
  StudioCapabilityEvidenceDimension, StudioCapabilityEvidenceStatus, StudioCapabilityEvidence,
  StudioCapabilityDefinition, StudioCapabilityRecord, StudioCapabilityState,
  StudioCompetitorCapabilityId, StudioCapabilityEvaluation, StudioCapabilityLedgerEvaluation,
} from "./capability/capability-ledger";
export {
  summarizeStudioCompatibilityReport, validateStudioCompatibilityReport,
  assertStudioCompatibilityCommitAllowed, STUDIO_COMPATIBILITY_OUTCOMES,
} from "./interchange/compatibility-report";
export type {
  StudioCompatibilityOutcome, StudioCompatibilityItemV1, StudioCompatibilityReportV1,
  StudioCompatibilitySummary,
} from "./interchange/compatibility-report";
export {
  validateStudioAssetLockfile, assertStudioAssetLockfilePublishable, assetLockEntryKey,
} from "./assets/asset-lockfile";
export type {
  StudioAssetLockEntryV1, StudioAssetLockfileV1, StudioAssetLockfileIssue,
} from "./assets/asset-lockfile";
export {
  scopeContains, studioEntityIdSchema, sha256Schema, isoTimestampSchema, artifactKindSchema,
  revisionKindSchema, blobRoleSchema, projectAuthorityVersionSchema,
  capabilityStatusSchema, capabilityCheckSchema,
  capabilityEvidenceSchema, capabilityLedgerEntrySchema,
} from "./compat/project-graph";
export type {
  ArtifactKind, RevisionKind, BlobRole, ProjectAuthorityVersion,
  CapabilityLedgerEntry,
} from "./compat/project-graph";
export {
  deriveStudioReviewPageMapping, createStudioReviewSpatialAnchor,
  validateStudioReviewSpatialAnchor, studioReviewSourceReferenceSchema,
  studioReviewPageMappingSchema,
} from "./graph/review-source-map";
export type {
  StudioReviewSourceReference, StudioReviewPageMapping, StudioReviewMappedPage,
  StudioReviewMappingFailure, StudioReviewSpatialSelection, StudioReviewSpatialAnchor,
} from "./graph/review-source-map";
export { compareApprovedCuts, approvedCutChangeSchema } from "./graph/approved-cut-changes";
export type { ApprovedCutChangeKind, ApprovedCutChange } from "./graph/approved-cut-changes";
export {
  validateStudioReviewPenStrokes, STUDIO_REVIEW_PEN_MAX_STROKES,
  STUDIO_REVIEW_PEN_MAX_POINTS_PER_STROKE, STUDIO_REVIEW_PEN_MAX_JSON_BYTES, reviewPenPointSchema,
  reviewPenStrokeSchema, reviewPenStrokesSchema,
} from "./graph/review-pen";
export type { ReviewPenPoint, ReviewPenStroke } from "./graph/review-pen";
export {
  studioReviewTaskReferencesAreValid, studioReviewTaskReferenceSchema,
} from "./graph/review-task-reference";
export type { StudioReviewTaskReference } from "./graph/review-task-reference";
export {
  studioReviewRoleAssignmentCoversTask, studioReviewTaskAssignmentChoices,
  resolveStudioReviewTaskRoleSelections,
} from "./graph/review-task-role-assignment";
export type {
  StudioReviewTaskRoleChoice, StudioReviewTaskAssignmentInput,
} from "./graph/review-task-role-assignment";
export {
  studioReviewCompletionTaskIdSchema, studioReviewTaskCompletionReceiptSchema,
  studioReviewTaskCompletionContextSchema, studioReviewTaskCompletionInputSchema,
} from "./graph/review-task-completion";
export type {
  StudioReviewTaskCompletionReceipt, StudioReviewTaskCompletionContext,
  StudioReviewTaskCompletionInput,
} from "./graph/review-task-completion";
export {
  studioHandoffRecipientChoiceSchema, studioHandoffEnvelopePrepareSchema,
  studioHandoffEnvelopeCreateSchema, studioHandoffEnvelopeSchema,
  studioHandoffEnvelopeActionSchema, studioHandoffEnvelopeAcceptSchema,
  studioHandoffEnvelopeViewSchema, studioHandoffEnvelopeSummarySchema,
  studioHandoffEnvelopeListSchema,
} from "./graph/handoff-envelope";
export type {
  StudioHandoffEnvelope, StudioHandoffEnvelopePrepare, StudioHandoffEnvelopeCreate,
  StudioHandoffEnvelopeView, StudioHandoffEnvelopeAction, StudioHandoffEnvelopeList,
} from "./graph/handoff-envelope";
export {
  evaluateReviewPolicy, reviewPolicyPinSchema, reviewPolicyGroupSchema,
  reviewPolicyDefinitionSchema, reviewPolicyConfigureSchema, reviewPolicyVoteSchema,
  reviewPolicyCommandSchema, reviewPolicyExpectationSchema, reviewPolicyVoteRecordSchema,
  reviewPolicyGroupStateSchema, reviewPolicyRecordSchema, reviewPolicyResponseSchema,
} from "./graph/review-policy";
export type {
  ReviewPolicyPin, ReviewPolicyDefinition, ReviewPolicyCommand, ReviewPolicyExpectation,
  ReviewPolicyVoteRecord, ReviewPolicyRecord, ReviewPolicyResponse, ReviewPolicyGroupState,
} from "./graph/review-policy";
export {
  reviewPolicyHistoryQuerySchema, reviewPolicyHistoryEntrySchema,
  reviewPolicyHistoryResponseSchema,
} from "./graph/review-policy-history";
export type {
  ReviewPolicyHistoryQuery, ReviewPolicyHistoryResponse,
} from "./graph/review-policy-history";
export {
  reviewDeliveryPagePath, createReviewDeliveryManifest, REVIEW_DELIVERY_MAX_PAGES,
  REVIEW_DELIVERY_MAX_SOURCE_BYTES, reviewDeliveryId, reviewDeliveryState,
  reviewDeliveryProfileSchema, DEFAULT_REVIEW_DELIVERY_PROFILE, reviewDeliveryRightsSchema,
  reviewDeliveryPrepareSchema, reviewDeliveryActionSchema, reviewDeliveryAcceptSchema,
  reviewDeliverySourceSchema, reviewDeliveryManifestSchema, reviewDeliveryRecipientSchema,
  reviewDeliveryJobSchema, reviewDeliveryListSchema,
} from "./graph/review-delivery";
export type {
  ReviewDeliveryProfile, ReviewDeliveryRights, ReviewDeliveryPrepare, ReviewDeliveryAction,
  ReviewDeliveryAccept, ReviewDeliverySource, ReviewDeliveryManifest, ReviewDeliveryJob,
} from "./graph/review-delivery";
export {
  STUDIO_REVIEW_VOICE_NOTE_MAX_BYTES, STUDIO_REVIEW_VOICE_NOTE_MAX_DURATION_MS,
  STUDIO_REVIEW_VOICE_NOTE_DEFAULT_RETENTION_DAYS, studioReviewVoiceNoteContentTypeSchema,
  studioReviewVoiceNoteSubjectSchema, studioReviewVoiceNoteCreateSchema,
  studioReviewVoiceNoteSchema, studioReviewVoiceNoteViewSchema, studioReviewVoiceNoteListSchema,
  studioReviewVoiceNoteDeleteSchema, studioReviewVoiceNoteSignedReadSchema,
} from "./graph/review-voice-note";
export type {
  StudioReviewVoiceNoteContentType, StudioReviewVoiceNoteSubject, StudioReviewVoiceNoteCreate,
  StudioReviewVoiceNote, StudioReviewVoiceNoteView, StudioReviewVoiceNoteList,
  StudioReviewVoiceNoteDelete, StudioReviewVoiceNoteSignedRead,
} from "./graph/review-voice-note";
export {
  STUDIO_RECORDING_BOOTH_ASSET_MAX_BYTES, STUDIO_RECORDING_BOOTH_ASSET_MAX_DURATION_MS,
  studioRecordingBoothAssetContentTypeSchema, studioRecordingBoothAssetCreateSchema,
  studioRecordingBoothAssetSchema, studioRecordingBoothAssetViewSchema,
  studioRecordingBoothAssetListSchema, studioRecordingBoothAssetDeleteSchema,
  studioRecordingBoothAssetSignedReadSchema,
} from "./graph/recording-booth-asset";
export type {
  StudioRecordingBoothAssetContentType, StudioRecordingBoothAssetCreate,
  StudioRecordingBoothAsset, StudioRecordingBoothAssetView, StudioRecordingBoothAssetList,
  StudioRecordingBoothAssetDelete, StudioRecordingBoothAssetSignedRead,
} from "./graph/recording-booth-asset";
