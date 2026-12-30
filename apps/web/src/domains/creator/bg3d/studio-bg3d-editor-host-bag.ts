import type { Dispatch, LazyExoticComponent, MutableRefObject, ReactNode, RefObject, SetStateAction } from "react";
import type { ThreeEvent } from "@react-three/fiber";
import type { StudioBg3dShotBatchProgress } from "./studio-bg3d-shot-batch-export-run";
import type * as THREE from "three";

import type { useStudioBg3dSharedCharacterStatus } from "../scene-3d/useStudioBg3dSharedCharacterStatus";
import type { BgPrimitive, BgPrimitiveKind } from "../studio-background-3d-primitives";
import type { StudioToolHintSpec } from "../studio-tool-hints";
import type { StudioWebXrMode, StudioWebXrSessionController, StudioWebXrSessionState, StudioWebXrSupportSnapshot } from "../studio-webxr-session";
import type { StudioGeneric3dControlMode } from "../StudioGeneric3dModelModePanel";
import type { BgCompositeCategory } from "../workspace/background-3d-composites";
import type { BgCustomModelInstance } from "../workspace/background-3d-model";
import type {
  BgSceneTemplate,
  BgSceneTemplateCategory,
  instantiateSceneTemplate,
} from "../workspace/background-3d-scene-templates";
import type { BgSkyPreset } from "../workspace/background-3d-sky";
import type { StudioGeneric3dClassification, StudioGeneric3dModelManifest, StudioGeneric3dSourceFormat } from "../workspace/generic-3d-model-mode";
import type { StudioGeneric3dPoseProxy } from "../workspace/generic-3d-pose-proxy";
import type { StudioBg3dAssetLibraryPanelWithPresets } from "./StudioBg3dAssetLibraryPanelWithPresets";
import type { StudioBg3dRigBakeReader } from "./StudioBg3dCustomModelMesh";
import type { StudioBg3dPlacementRotationDirection } from "./StudioBg3dPlacementPointerController";
import type { StudioBg3dPlacementPreviewAsset } from "./StudioBg3dSceneNodes";
import type { StudioBg3dBabylonDiagnosticBackend, StudioBg3dBabylonDiagnosticState } from "./StudioBg3dViewPanel";
import type {
  BgPanelTab, CaptureState, LtEditorSection, LtUserPresetLibraryStatus, LtUserPresetNotice,
  ModelThumbnailGpuLease, StudioBackground3DProps, StudioBg3dPhysicsSession, TransformModeId, TransformSpace, ViewEditorSection,
} from "./StudioBackground3DTypes";
import type { StudioBg3dThreeJointDescriptor, StudioBg3dThreeMorphDescriptor } from "./studio-background-3d-rig";
import type { createStudioBg3dAssetPlacementActions } from "./studio-bg3d-asset-placement-actions";
import type { BgViewportApi } from "./studio-bg3d-camera-application";
import type { resolveStudioBg3dFocusSelection } from "./studio-bg3d-camera-selection";
import type { StudioBg3dCaptureAdapter } from "./studio-bg3d-capture-adapter";
import type { StudioBg3dCaptureBackgroundSnapshot } from "./studio-bg3d-capture-background";
import type { listStudioBg3dCaptureAspectPresets, resolveStudioBg3dCaptureFrame } from "./studio-bg3d-capture-frame-geometry";
import type { StudioBg3dCompositionGuideMode } from "./studio-bg3d-composition-guide";
import type { CustomModelMorphUpdateInput, CustomModelPoseUpdateInput } from "./studio-bg3d-custom-model-updaters";
import type { StudioBg3dDestructiveMutationGuard } from "./studio-bg3d-destructive-mutation-guard";
import type { StudioBg3dDeviceSignals, StudioBg3dResolvedDeviceQuality } from "./studio-bg3d-device-quality";
import type { StudioBg3dUnappliedDraftEntry } from "./studio-bg3d-draft-session";
import type { createStudioBg3dHistorySnapshot, StudioBg3dHistorySnapshot } from "./studio-bg3d-editor-derivations";
import type { StudioBg3dModelImportActions } from "./studio-bg3d-editor-model-import-actions";
import type {
  StudioBg3dAnimationPlayback, StudioBg3dConstraintLayer, StudioBg3dLtUserPresetMutationResult,
  StudioBg3dLtUserPresetMutationSuccess, StudioBg3dPoseLayer,
} from "./studio-bg3d-editor-runtime-bindings";
import type { createStudioBg3dGeneratedPartsCommand } from "./studio-bg3d-generated-parts-command";
import type { Studio3dGradeDocumentGesture, ensureStudio3dGradeHistory } from "./studio-bg3d-grade-history-bridge";
import type { StudioBg3dHistoryCommandTimeline } from "./studio-bg3d-history-command-adapter";
import type { StudioBg3dImmersiveStagePlan } from "./studio-bg3d-immersive-stage";
import type { StudioBg3dInferenceDragSession } from "./studio-bg3d-inference-drag";
import type { StudioBg3dInferenceVec3 } from "./studio-bg3d-inference-math";
import type { StudioBg3dInferencePlacementTargetLike } from "./studio-bg3d-inference-placement";
import type { StudioBg3dInferenceService } from "./studio-bg3d-inference-service";
import type { resolveStudioBg3dInsertBackgroundFromDocument } from "./studio-bg3d-insert-background-mode";
import type { StudioBg3dLtStylePatch } from "./studio-bg3d-lt-style-edit";
import type { StudioBg3dWebtoonAtmospherePreset, StudioBg3dWebtoonAtmospherePresetId } from "./studio-bg3d-lighting-studio";
import type { resolveStudioBg3dLtCaptureSize } from "./studio-bg3d-lt-capture-size";
import type { getProductStudioBg3dLtPresetSqliteRepository } from "./studio-bg3d-lt-preset-repository-loader";
import type { StudioBg3dLtPreset, StudioBg3dLtPresetPayload } from "./studio-bg3d-lt-presets";
import type { StudioBg3dLtStylePreviewHost } from "./studio-bg3d-lt-style-preview";
import type { StudioBg3dMeasurementDocument, StudioBg3dMeasurementInferenceReference, StudioBg3dMeasurementInferenceSuccess, StudioBg3dMeasurementVec3, StudioBg3dWorldMeasurement } from "./studio-bg3d-measurement";
import type { StudioBg3dMeasurementCommandResult } from "./studio-bg3d-measurement-command";
import type { StudioBg3dMissingTexturePorts } from "./studio-bg3d-missing-texture-host";
import type { StudioBg3dModalSession } from "./studio-bg3d-modal-operation-coordinator";
import type { StudioBg3dImportProgress } from "./studio-bg3d-model-import";
import type { Bg3dModelLibraryEntry, Bg3dVerifiedStoredRecord } from "./studio-bg3d-model-library-loader";
import type { StudioBg3dModelMaterialUpdate } from "./studio-bg3d-model-material-edit";
import type { StudioBg3dMaterialBackend } from "./studio-bg3d-model-material-variant";
import type { StudioBg3dModelRootCacheEntry } from "./studio-bg3d-model-runtime-admission";
import type { StudioBg3dModelThumbnailCaptureController } from "./studio-bg3d-model-thumbnail-capture";
import type { StudioBg3dMoodRig } from "./studio-bg3d-mood-rigs";
import type { StudioBg3dLayerListItem, StudioBg3dSnapSettings } from "./studio-bg3d-object-ops";
import type { StudioBg3dOutputPreviewPorts } from "./studio-bg3d-output-preview";
import type { StudioBg3dPhysicsTransformSample } from "./studio-bg3d-physics";
import type { StudioBg3dPhysicsGravityPreset, StudioBg3dPhysicsPhase } from "./studio-bg3d-physics-ui";
import type { StudioBg3dPhysicsTimelineWorkerSession } from "./studio-bg3d-physics-worker-client";
import type { StudioBg3dPlacementPointerTarget, StudioBg3dPlacementPose, StudioBg3dPlacementSessionState } from "./studio-bg3d-placement-session";
import type { createStudioBg3dPrimitiveEditHost } from "./studio-bg3d-primitive-edit-host";
import type { StudioBg3dProceduralInsertionPlan } from "./studio-bg3d-procedural-starter-pack";
import type { StudioBg3dReadinessSnapshot } from "./studio-bg3d-readiness-state";
import type { StudioBg3dPrimitiveGeometryPool } from "./studio-bg3d-render-optimization";
import type { StudioBg3dResourceRecoveryPorts } from "./studio-bg3d-resource-recovery-host";
import type { StudioBg3dRigSelectionState, resolveStudioBg3dRigSelection } from "./studio-bg3d-rig-selection";
import type { StudioBg3dRoomSpec } from "./studio-bg3d-room-builder";
import type {
  StudioBg3dBackgroundSettings, StudioBg3dCameraSettings, StudioBg3dJointAimConstraint, StudioBg3dLightingSettings,
  StudioBg3dModelAttachment, StudioBg3dMorphWeightOverride, StudioBg3dSceneDocument, StudioBg3dShot,
  StudioBg3dSixPassLtSettings, StudioBg3dSkyPresetId, StudioBg3dTwoBoneIkConstraint,
} from "./studio-bg3d-scene-document";
import type { StudioBg3dSceneOutlinerController } from "./studio-bg3d-scene-outliner-controller";
import type { planStudioBg3dSceneEntityRemoval } from "./studio-bg3d-scene-removal";
import type { StudioBg3dSectionCapSummary } from "./studio-bg3d-section-cap-coordination";
import type { StudioBg3dSectionPlaneState } from "./studio-bg3d-section-plane";
import type { StageNudgeAxis } from "./studio-bg3d-selection-nudge";
import type { StudioBg3dSemanticMaterialAssignment, StudioBg3dSemanticMaterialClassificationResult, StudioBg3dSemanticRenderPassResult } from "./studio-bg3d-semantic-materials";
import type { collectStudioBg3dShadowSceneBounds, fitStudioBg3dDirectionalShadowFrustum } from "./studio-bg3d-shadow-frustum";
import type {
  StudioBg3dSharedCharacterCaptureAuthorityInput, StudioBg3dSharedCharacterCaptureAuthorityLease,
  StudioBg3dSharedCharacterCaptureAuthorityLeaseResult, StudioBg3dSharedCharacterCaptureAuthorityVerificationResult,
} from "./studio-bg3d-shared-character-capture-authority";
import type { StudioBg3dSharedPlacementChange } from "./studio-bg3d-shared-stage-editor-session";
import type { createStudioBg3dShotAspectCommand } from "./studio-bg3d-shot-aspect-authoring";
import type { StudioBg3dShotBatchPass } from "./studio-bg3d-shot-batch-pass-catalog";
import type { StudioBg3dShotBatchRecoveryScope } from "./studio-bg3d-shot-batch-plan";
import type { StudioBg3dShotBatchRecoveryDegradedReason } from "./studio-bg3d-shot-batch-recovery-error";
import type { StudioBg3dShotBatchRecoverySession, StudioBg3dShotBatchRecoveryStore } from "./studio-bg3d-shot-batch-recovery-types";
import type { StudioStageImportSession } from "./studio-bg3d-stage-import";
import type { resolveStudioBg3dSunLightState, StudioBg3dSunRigConfig } from "./studio-bg3d-sun-rig";
import type { StudioBg3dTargetCut } from "./studio-bg3d-target-cut";
import type { StudioBg3dTemplateInstance } from "./studio-bg3d-template-instance";
import type { Bg3dTemplateLibraryEntry } from "./studio-bg3d-template-library-loader";
import type { StudioBg3dTemplateWorldBounds } from "./studio-bg3d-template-organizer-plans";
import type { Bg3dWallCutawayConfig } from "./studio-bg3d-wall-cutaway-runtime";
import type { StageFramingExportPort } from "./studio-stage-framing-export";
import type { StageShotFilePort } from "./studio-stage-shot-file";
import type { StageDialogueSequence } from "./studio-stage-dialogue-sequence";
import type { StageHandPropRequest } from "./studio-stage-hand-prop";
import type { StageHighFiveRequest } from "./studio-stage-high-five";
import type { StudioBg3dGroundResult } from "./studio-bg3d-ground-command";
import type { resolveBg3dTemplateMigrationDataPreservedNote, resolveBg3dTemplateMigrationErrorByCode } from "../status-i18n/studio-producer-error-i18n";
import type { resolveStudioBg3dHierarchy } from "../contracts/studio-bg3d-hierarchy";
import type { useStudioBg3dCameraNavigation } from "./useStudioBg3dCameraNavigation";
import type { StudioBg3dCanonicalDocumentSnapshot, StudioBg3dCanonicalDocumentState } from "./useStudioBg3dCanonicalDocumentState";
import type { studioBg3dCaptureCharacterAuthorityDraft, useStudioBg3dCutVrmSession } from "./useStudioBg3dCutVrmSession";
import type { useStudioBg3dDollyZoom } from "./useStudioBg3dDollyZoom";
import type { useStudioBg3dEngineRuntime } from "./useStudioBg3dEngineRuntime";
import type { StudioBg3dGlbTexturePaintHostBag } from "./useStudioBg3dGlbTexturePaintHost";
import type { useStudioBg3dInplaceTools } from "./useStudioBg3dInplaceTools";
import type { useStudioBg3dMaterialEditor } from "./useStudioBg3dMaterialEditor";
import type { useStudioBg3dModelFacingEditor } from "./useStudioBg3dModelFacingEditor";
import type { useStudioBg3dObjectClipboard } from "./useStudioBg3dObjectClipboard";
import type { StudioBg3dOutputScopePorts } from "./useStudioBg3dOutputScope";
import type { StudioBg3dPrimitivePaintHostBag } from "./useStudioBg3dPrimitivePaintHost";
import type { useStudioBg3dRecoveryQuality } from "./useStudioBg3dRecoveryQuality";
import type { useStudioBg3dSectionAuthoring } from "./useStudioBg3dSectionAuthoring";
import type { useStudioBg3dShotThumbnails } from "./useStudioBg3dShotThumbnails";
import type { StudioBg3dSkpInteractionPorts } from "./useStudioBg3dSkpInteractions";
import type { useStudioBg3dSmartPlacement } from "./useStudioBg3dSmartPlacement";
import type { StudioBg3dViewportHostRef } from "./useStudioBg3dViewportHost";
import type { useStudioStageFramingPreviews } from "./useStudioStageFramingPreviews";

type StateSetter<T> = Dispatch<SetStateAction<T>>;

export interface StudioBg3dImmediateHistoryOptions {
  readonly preserveBeforeCamera?: boolean;
  readonly commandId?: string;
  readonly label?: string;
  readonly source?: "canvas" | "inspector" | "keyboard" | "menu" | "palette" | "system";
  readonly selectionAfter?: ReadonlySet<string>;
}

export type StudioBg3dTemplateSource = BgSceneTemplate | Bg3dTemplateLibraryEntry;

export interface StudioBg3dTemplateInstanceSummary {
  readonly id: string; readonly label: string; readonly sourceKind: StudioBg3dTemplateInstance["sourceKind"];
  readonly nodeCount: number; readonly lockedNodeCount: number; readonly selected: boolean;
  readonly resetAvailable: boolean; readonly sourceAvailable: boolean;
}
export interface StudioBg3dStaticModelBatch {
  readonly key: string; readonly modelId: string; readonly sourceRoot: THREE.Object3D; readonly instances: readonly BgCustomModelInstance[];
}
export interface StudioBg3dShotBatchRecoverySummaryState {
  readonly completedShots: number; readonly totalShots: number; readonly mode: "durable" | "memory";
  readonly downloadRequested?: boolean; readonly degradedReason?: StudioBg3dShotBatchRecoveryDegradedReason | null;
}
export interface StudioBg3dNoticeMessage { readonly tone: "info" | "error" | "success"; readonly message: string; }
export interface StudioBg3dOrbitControlHandle { enabled: boolean; }

export interface StudioBg3dTemplateOrganizerHost {
  readonly templateInstances?: readonly StudioBg3dTemplateInstance[];
  readonly modalAssetSessionRef?: RefObject<StudioBg3dModalSession | null>;
  readonly isModalAssetSessionCurrent?: (session: StudioBg3dModalSession) => boolean;
  readonly ltInsertSceneEpochRef?: RefObject<number>;
  readonly physicsRuntimeSourceRef: RefObject<StudioBg3dCanonicalDocumentSnapshot>;
  readonly templateOrganizationBlockedReason?: string | null;
  readonly resolveTemplateInstanceSource: (instance: StudioBg3dTemplateInstance) => StudioBg3dTemplateSource | null;
  readonly instantiateSceneTemplate: typeof instantiateSceneTemplate;
  readonly readStudioBg3dTemplateNodeWorldBounds: (nodeId: string) => StudioBg3dTemplateWorldBounds | null;
  readonly createStudioBg3dHistorySnapshot: typeof createStudioBg3dHistorySnapshot;
  readonly planStudioBg3dSceneEntityRemoval: typeof planStudioBg3dSceneEntityRemoval;
  readonly commitImmediateHistoryTransition: (
    primitives: readonly BgPrimitive[], customModels: readonly BgCustomModelInstance[], document: StudioBg3dSceneDocument,
    before?: StudioBg3dHistorySnapshot,
    options?: StudioBg3dImmediateHistoryOptions,
  ) => void;
  readonly replaceCanonicalDocumentState: StudioBg3dCanonicalDocumentState["replaceCanonicalDocumentState"];
  readonly commitSceneEntityRemoval: (plan: Extract<ReturnType<typeof planStudioBg3dSceneEntityRemoval>, { ok: true }>) => void;
  readonly selectTemplateInstances: (instances: readonly StudioBg3dTemplateInstance[]) => void;
  readonly setSelectedIds: StateSetter<Set<string>>;
  readonly setIsTransforming: StateSetter<boolean>;
  readonly setError: (error: string | null) => void;
}

type StudioBg3dSharedCharacterStatusMap = ReturnType<typeof useStudioBg3dSharedCharacterStatus>["sharedCharacterStatuses"];
type StudioBg3dSharedCharacterStatusValue = Parameters<ReturnType<typeof useStudioBg3dSharedCharacterStatus>["updateSharedCharacterStatus"]>[1];
type StudioBg3dCutVrmSessionBag = ReturnType<typeof useStudioBg3dCutVrmSession>;
type StudioBg3dSmartPlacementHookResult = ReturnType<typeof useStudioBg3dSmartPlacement>;
type StudioBg3dTransformPatch = Partial<Pick<BgPrimitive, "position" | "rotation" | "scale">>;
type StudioBg3dCustomTransformPatch = Partial<Pick<BgCustomModelInstance, "position" | "rotation" | "scale">>;
type StudioBg3dEditorPropFields = Omit<
  StudioBackground3DProps,
  "open" | "operation" | "seedSceneTemplateId" | "seedPrimitiveKind" | "sharedCharactersLinkedToOtherBackgroundCount" | "sharedSceneSession"
>;

export type StudioBg3dEditorRenderer = THREE.WebGLRenderer & {
  readonly isWebGLRenderer?: boolean;
  readonly isWebGPURenderer?: boolean;
};

export type StudioBg3dEditorHostBag = StudioBg3dEditorPropFields & Omit<StudioBg3dCutVrmSessionBag, "restore"> & ReturnType<typeof useStudioBg3dSharedCharacterStatus> & {
  LazyStudioBg3dAssetLibraryPanel?: LazyExoticComponent<typeof StudioBg3dAssetLibraryPanelWithPresets>;
  recoveryQuality?: ReturnType<typeof useStudioBg3dRecoveryQuality>;
  gradeHistoryRef?: MutableRefObject<ReturnType<typeof ensureStudio3dGradeHistory> | null>;
  ltGradeDocumentGestureRef?: MutableRefObject<Studio3dGradeDocumentGesture | null>;
  ltGradeDocumentGestureTimerRef?: MutableRefObject<ReturnType<typeof setTimeout> | null>;
  ltGradeDocumentLatestRef?: MutableRefObject<StudioBg3dSceneDocument | null>;
  gizmoDragBeforeHistoryRef?: MutableRefObject<StudioBg3dHistorySnapshot | null>;
  objectInsertSeedKeyRef?: MutableRefObject<string | null>;
  stableFallbackLabelByEntityId?: Map<string, string>;
  mainCameraNode?: ReactNode;
  immersiveCameraNode?: ReactNode;
  mainScenePresentationNode?: ReactNode;
  hidePlacementTools?: boolean;
  actorDetailPreview?: import("./studio-bg3d-actor-detail").StageActorDetailPreview | null;
  setActorDetailPreview?: (preview: import("./studio-bg3d-actor-detail").StageActorDetailPreview | null) => void;
  hideCompositionGuides?: boolean;
  showSceneParts?: (ids: readonly string[]) => void;
  open: boolean; operation: "insert" | "update"; seedSceneTemplateId: string | null; seedPrimitiveKind: BgPrimitiveKind | null;
  sharedCharactersLinkedToOtherBackgroundCount: number;
  liveSharedSceneSession: StudioBackground3DProps["sharedSceneSession"];
  sharedSceneSession: StudioBackground3DProps["sharedSceneSession"];
  resolveBg3dTemplateMigrationDataPreservedNote: typeof resolveBg3dTemplateMigrationDataPreservedNote;
  resolveBg3dTemplateMigrationErrorByCode: typeof resolveBg3dTemplateMigrationErrorByCode;
  primitiveGeometryPool: StudioBg3dPrimitiveGeometryPool;
  adaptiveDprScale: number; setAdaptiveDprScale: StateSetter<number>;
  frameTimeStore: import("./bg3d-frame-time-store").Bg3dFrameTimeStore;
  wallCutawayConfig: Bg3dWallCutawayConfig; setWallCutawayConfig: StateSetter<Bg3dWallCutawayConfig>;
  sectionCapSummary: StudioBg3dSectionCapSummary | null; setSectionCapSummary: StateSetter<StudioBg3dSectionCapSummary | null>;
  sharedCharacterCaptureAuthorityDraft: ReturnType<typeof studioBg3dCaptureCharacterAuthorityDraft> | null;
  sharedCharacterCaptureAuthorityPayloadKey: string | null;
  sharedCharacterCaptureAuthorityRef: MutableRefObject<StudioBg3dSharedCharacterCaptureAuthorityInput | null>;
  sharedCharacterCaptureAuthorityPayloadKeyRef: MutableRefObject<string | null>;
  sharedCharacterCaptureAuthorityRevisionRef: MutableRefObject<number>;
  sharedCharacterCaptureStatusFenceRef: MutableRefObject<StudioBg3dSharedCharacterStatusMap>;
  primitives: BgPrimitive[]; setPrimitives: StateSetter<BgPrimitive[]>;
  customModels: BgCustomModelInstance[]; setCustomModels: StateSetter<BgCustomModelInstance[]>;
  sceneBaseDocument: StudioBg3dSceneDocument; setSceneBaseDocument: StateSetter<StudioBg3dSceneDocument>;
  canonicalRevision: number; replaceCanonicalDocumentState: StudioBg3dCanonicalDocumentState["replaceCanonicalDocumentState"];
  physicsRuntimeSourceRef: StudioBg3dCanonicalDocumentState["liveSceneRef"];
  selectedIds: Set<string>; setSelectedIds: StateSetter<Set<string>>;
  stageCastFrameHint: import("./studio-stage-cast-placement").StageCastFrameHint | null;
  setStageCastFrameHint: (hint: import("./studio-stage-cast-placement").StageCastFrameHint | null) => void;
  transformMode: TransformModeId; setTransformMode: StateSetter<TransformModeId>;
  transformSpaceOverride: TransformSpace | null; setTransformSpaceOverride: StateSetter<TransformSpace | null>;
  lineArtPreview: boolean; setLineArtPreview: StateSetter<boolean>;
  magicLayerEnabled: boolean; setMagicLayerEnabled: StateSetter<boolean>;
  isTransforming: boolean; setIsTransforming: StateSetter<boolean>;
  isQuadView: boolean; setIsQuadView: StateSetter<boolean>;
  webXrSupport: StudioWebXrSupportSnapshot | null; setWebXrSupport: StateSetter<StudioWebXrSupportSnapshot | null>;
  webXrSessionState: StudioWebXrSessionState; setWebXrSessionState: StateSetter<StudioWebXrSessionState>;
  webXrController: StudioWebXrSessionController | null; setWebXrController: StateSetter<StudioWebXrSessionController | null>;
  webXrRendererLifetimeRetained: boolean; setWebXrRendererLifetimeRetained: StateSetter<boolean>;
  webXrBridgeGeneration: number; setWebXrBridgeGeneration: StateSetter<number>;
  webXrCanvasGeneration: number; setWebXrCanvasGeneration: StateSetter<number>;
  immersiveStagePlan: Extract<StudioBg3dImmersiveStagePlan, { ok: true }> | null;
  setImmersiveStagePlan: StateSetter<Extract<StudioBg3dImmersiveStagePlan, { ok: true }> | null>;
  webXrSessionStateRef: MutableRefObject<StudioWebXrSessionState>;
  webXrControllerRef: MutableRefObject<StudioWebXrSessionController | null>;
  webXrRestoreCameraRef: MutableRefObject<StudioBg3dCameraSettings | null>;
  webXrCleanupPromiseRef: MutableRefObject<Promise<void> | null>;
  webXrRendererRecreationPendingRef: MutableRefObject<boolean>;
  webXrCloseRequestedRef: MutableRefObject<boolean>;
  webXrOpenRef: MutableRefObject<boolean>;
  webXrMountedRef: MutableRefObject<boolean>;
  viewTopRef: RefObject<HTMLDivElement | null>; viewFrontRef: RefObject<HTMLDivElement | null>;
  viewRightRef: RefObject<HTMLDivElement | null>; viewPerspRef: RefObject<HTMLDivElement | null>;
  mainOrbitControlsRef?: MutableRefObject<StudioBg3dOrbitControlHandle | null>;
  isCapturing: boolean; setIsCapturing: StateSetter<boolean>;
  renderingThumbnail: boolean; setRenderingThumbnail: StateSetter<boolean>;
  error: string | null; setError: StateSetter<string | null>;
  librarySaveNotice: string | null; setLibrarySaveNotice: StateSetter<string | null>;
  activePanelTab: BgPanelTab; setActivePanelTab: StateSetter<BgPanelTab>;
  modelsPanelActivated: boolean; setModelsPanelActivated: StateSetter<boolean>;
  viewEditorSection: ViewEditorSection; setViewEditorSection: StateSetter<ViewEditorSection>;
  babylonDiagnosticState: StudioBg3dBabylonDiagnosticState; setBabylonDiagnosticState: StateSetter<StudioBg3dBabylonDiagnosticState>;
  babylonDiagnosticAbortRef: MutableRefObject<AbortController | null>; babylonDiagnosticGenerationRef: MutableRefObject<number>;
  physicsPhase: StudioBg3dPhysicsPhase; setPhysicsPhase: StateSetter<StudioBg3dPhysicsPhase>;
  physicsDurationSeconds: 2 | 4 | 8; setPhysicsDurationSeconds: StateSetter<2 | 4 | 8>;
  physicsGravityPreset: StudioBg3dPhysicsGravityPreset; setPhysicsGravityPreset: StateSetter<StudioBg3dPhysicsGravityPreset>;
  physicsGroundEnabled: boolean; setPhysicsGroundEnabled: StateSetter<boolean>;
  physicsProgress: number; setPhysicsProgress: StateSetter<number>;
  physicsCurrentSeconds: number; setPhysicsCurrentSeconds: StateSetter<number>;
  physicsError: string | null; setPhysicsError: StateSetter<string | null>;
  physicsPreviewRevision: number; setPhysicsPreviewRevision: StateSetter<number>;
  ltEditorSection: LtEditorSection; setLtEditorSection: StateSetter<LtEditorSection>;
  ltPresetPanelActivated: boolean; setLtPresetPanelActivated: StateSetter<boolean>;
  ltUserPresetRepository: ReturnType<typeof getProductStudioBg3dLtPresetSqliteRepository>;
  ltUserPresetHydrationGenerationRef: MutableRefObject<number>; ltUserPresetMutationGenerationRef: MutableRefObject<number>;
  ltUserPresetPayload: StudioBg3dLtPresetPayload; setLtUserPresetPayload: StateSetter<StudioBg3dLtPresetPayload>;
  ltUserPresetLibraryStatus: LtUserPresetLibraryStatus; setLtUserPresetLibraryStatus: StateSetter<LtUserPresetLibraryStatus>;
  ltUserPresetNotice: LtUserPresetNotice | null; setLtUserPresetNotice: StateSetter<LtUserPresetNotice | null>;
  ltPreferredPresetId: string | null; setLtPreferredPresetId: StateSetter<string | null>;
  ltManagedUserPresetId: string | null; setLtManagedUserPresetId: StateSetter<string | null>;
  ltDeleteConfirmId: string | null; setLtDeleteConfirmId: StateSetter<string | null>;
  ltUserPresetName: string; setLtUserPresetName: StateSetter<string>;
  ltUserPresetDescription: string; setLtUserPresetDescription: StateSetter<string>;
  viewportHinted: boolean; setViewportHinted: StateSetter<boolean>;
  canUndo: boolean; setCanUndo: StateSetter<boolean>; canRedo: boolean; setCanRedo: StateSetter<boolean>;
  shotNameDraft: string; setShotNameDraft: StateSetter<string>;
  shotBatchExcludedIds: Set<string>; setShotBatchExcludedIds: StateSetter<Set<string>>;
  shotBatchPasses: Set<StudioBg3dShotBatchPass>; setShotBatchPasses: StateSetter<Set<StudioBg3dShotBatchPass>>;
  shotBatchIncludeLayeredPsd: boolean; setShotBatchIncludeLayeredPsd: StateSetter<boolean>;
  shotBatchIncludeContactSheet: boolean; setShotBatchIncludeContactSheet: StateSetter<boolean>;
  shotBatchExportHeight: "per-shot" | number; setShotBatchExportHeight: StateSetter<"per-shot" | number>;
  shotBatchProgress: StudioBg3dShotBatchProgress | null; setShotBatchProgress: StateSetter<StudioBg3dShotBatchProgress | null>;
  shotBatchRecoverySummary: StudioBg3dShotBatchRecoverySummaryState | null; setShotBatchRecoverySummary: StateSetter<StudioBg3dShotBatchRecoverySummaryState | null>;
  isBatchRenderingShots: boolean;
  compositeCategory: BgCompositeCategory | null; setCompositeCategory: StateSetter<BgCompositeCategory | null>;
  sceneTemplateCategory: BgSceneTemplateCategory | null; setSceneTemplateCategory: StateSetter<BgSceneTemplateCategory | null>;
  roomBuilderSpec: StudioBg3dRoomSpec; setRoomBuilderSpec: StateSetter<StudioBg3dRoomSpec>;
  sunRigConfig: StudioBg3dSunRigConfig; setSunRigConfig: StateSetter<StudioBg3dSunRigConfig>;
  sectionPlane: StudioBg3dSectionPlaneState; setSectionPlane: StateSetter<StudioBg3dSectionPlaneState>;
  scaleGuideVisible: boolean; setScaleGuideVisible: StateSetter<boolean>;
  measurementDocument: StudioBg3dMeasurementDocument;
  measurementActive: boolean; setMeasurementActive: StateSetter<boolean>;
  measurementStartWorld: StudioBg3dMeasurementVec3 | null; setMeasurementStartWorld: StateSetter<StudioBg3dMeasurementVec3 | null>;
  measurementDraft: StudioBg3dWorldMeasurement | null; setMeasurementDraft: StateSetter<StudioBg3dWorldMeasurement | null>;
  measurementInference: StudioBg3dMeasurementInferenceSuccess | null; setMeasurementInference: StateSetter<StudioBg3dMeasurementInferenceSuccess | null>;
  measurementLockedLengthMeters: number | null; setMeasurementLockedLengthMeters: StateSetter<number | null>;
  measurementStatus: string; setMeasurementStatus: StateSetter<string>; measurementActiveRef: MutableRefObject<boolean>;
  snapSettings: StudioBg3dSnapSettings; setSnapSettings: StateSetter<StudioBg3dSnapSettings>;
  surfaceSnapArmed: boolean; setSurfaceSnapArmed: StateSetter<boolean>;
  surfaceSnapAlignNormal: boolean; setSurfaceSnapAlignNormal: StateSetter<boolean>;
  surfaceSnapStatus: StudioBg3dNoticeMessage | null; setSurfaceSnapStatus: StateSetter<StudioBg3dNoticeMessage | null>;
  layerQuery: string; setLayerQuery: StateSetter<string>;
  modelLibrary: Bg3dModelLibraryEntry[]; setModelLibrary: StateSetter<Bg3dModelLibraryEntry[]>;
  modelLibraryStatus: "idle" | "loading" | "ready" | "degraded" | "error"; setModelLibraryStatus: StateSetter<"idle" | "loading" | "ready" | "degraded" | "error">;
  genericModelSourceFormats: ReadonlyMap<string, StudioGeneric3dSourceFormat>; setGenericModelSourceFormats: StateSetter<ReadonlyMap<string, StudioGeneric3dSourceFormat>>;
  genericModelClassifications: ReadonlyMap<string, StudioGeneric3dClassification>; setGenericModelClassifications: StateSetter<ReadonlyMap<string, StudioGeneric3dClassification>>;
  genericModelControlMode: StudioGeneric3dControlMode; setGenericModelControlMode: StateSetter<StudioGeneric3dControlMode>;
  genericModelSelectedProxyId: string | null; setGenericModelSelectedProxyId: StateSetter<string | null>;
  placementSession: StudioBg3dPlacementSessionState; setPlacementSession: StateSetter<StudioBg3dPlacementSessionState>;
  placementPreviewAsset: StudioBg3dPlacementPreviewAsset | null; setPlacementPreviewAsset: StateSetter<StudioBg3dPlacementPreviewAsset | null>;
  placementSessionRef: MutableRefObject<StudioBg3dPlacementSessionState>; placementTokenSequenceRef: MutableRefObject<number>;
  modelRenderer: StudioBg3dEditorRenderer | null; setModelRenderer: StateSetter<StudioBg3dEditorRenderer | null>;
  modelRendererRef: MutableRefObject<StudioBg3dEditorRenderer | null>;
  isUploadingModel: boolean; setIsUploadingModel: StateSetter<boolean>;
  modelImportProgress: StudioBg3dImportProgress | null; setModelImportProgress: StateSetter<StudioBg3dImportProgress | null>;
  modelImportAbortRef: MutableRefObject<AbortController | null>;
  modelThumbnailCaptureControllerRef: MutableRefObject<StudioBg3dModelThumbnailCaptureController | null>;
  modelThumbnailCaptureAbortRef: MutableRefObject<AbortController | null>;
  modelThumbnailCaptureEpochRef: MutableRefObject<number>; modelThumbnailGpuLeaseRef: MutableRefObject<ModelThumbnailGpuLease | null>;
  modelAnimationTimeReadersRef: MutableRefObject<Map<string, () => number>>; modelRigBakeReadersRef: MutableRefObject<Map<string, StudioBg3dRigBakeReader>>;
  registerModelAnimationTime: (id: string, reader: (() => number) | null) => void;
  registerModelRigBake: (id: string, reader: StudioBg3dRigBakeReader | null) => void;
  finishModelAnimation: (id: string, timeSeconds: number) => void;
  poseJointSelection: StudioBg3dRigSelectionState | null; setPoseJointSelection: StateSetter<StudioBg3dRigSelectionState | null>;
  ikEndJointSelection: { readonly modelId: string; readonly jointKey: string } | null; setIkEndJointSelection: StateSetter<{ readonly modelId: string; readonly jointKey: string } | null>;
  morphTargetSelection: { readonly modelId: string; readonly key: string } | null; setMorphTargetSelection: StateSetter<{ readonly modelId: string; readonly key: string } | null>;
  deletingModelId: string | null; setDeletingModelId: StateSetter<string | null>;
  isRestoringScene: boolean; setIsRestoringScene: StateSetter<boolean>; sceneRestoreAbortRef: MutableRefObject<AbortController | null>;
  templateLibrary: Bg3dTemplateLibraryEntry[]; setTemplateLibrary: StateSetter<Bg3dTemplateLibraryEntry[]>;
  templateLibraryStatus: "idle" | "loading" | "ready" | "error"; setTemplateLibraryStatus: StateSetter<"idle" | "loading" | "ready" | "error">;
  templateLibraryNotice: { readonly tone: "success" | "error"; readonly message: string } | null;
  setTemplateLibraryNotice: StateSetter<{ readonly tone: "success" | "error"; readonly message: string } | null>;
  templateLibraryLoadRevision: number; setTemplateLibraryLoadRevision: StateSetter<number>;
  isSavingTemplate: boolean; setIsSavingTemplate: StateSetter<boolean>; applyingTemplateId: string | null; setApplyingTemplateId: StateSetter<string | null>;
  sceneRecoveryError: string | null; setSceneRecoveryError: StateSetter<string | null>;
  failedCloneIds: Set<string>; setFailedCloneIds: StateSetter<Set<string>>;
  readyCloneIds: Set<string>; setReadyCloneIds: StateSetter<Set<string>>;
  excludedBatchKeys: Set<string>; setExcludedBatchKeys: StateSetter<Set<string>>;
  captureRef: MutableRefObject<CaptureState>; modalDialogRef: RefObject<HTMLDivElement | null>; modalRootRef: RefObject<HTMLElement | null>;
  viewportApiRef: MutableRefObject<BgViewportApi | null>; pendingInitialCameraRef: MutableRefObject<StudioBg3dCameraSettings | null>;
  readOpeningCamera?: () => StudioBg3dCameraSettings | undefined;
  /** 저장된 장면 없이 새로 열 때의 장면과, 그 비율을 정한 컷. */
  openingScene?: StudioBg3dSceneDocument | undefined; targetCut?: StudioBg3dTargetCut | undefined;
  hasUnappliedUpdate?: () => boolean;
  cameraLensGestureBeforeViewRef: MutableRefObject<StudioBg3dCameraSettings | null>;
  cameraLensGestureLatestViewRef: MutableRefObject<StudioBg3dCameraSettings | null>;
  cameraLensGestureTimerRef: MutableRefObject<ReturnType<typeof setTimeout> | null>;
  viewportHostRef: StudioBg3dViewportHostRef; viewportBoxSize: { width: number; height: number } | null;
  setViewportBoxSize: StateSetter<{ width: number; height: number } | null>;
  primitiveObjectsRef: MutableRefObject<Map<string, THREE.Group>>; surfaceSnapArmedRef: MutableRefObject<boolean>;
  dragInitialSelectedTransformsRef: MutableRefObject<Map<string, { worldMatrix: THREE.Matrix4 }>>;
  dragInitialFirstTransformRef: MutableRefObject<{ worldMatrix: THREE.Matrix4 } | null>; panelScrollRef: RefObject<HTMLDivElement | null>;
  modelRootCacheRef: MutableRefObject<Map<string, StudioBg3dModelRootCacheEntry>>;
  modelLoadPendingRef: MutableRefObject<Map<string, Promise<StudioBg3dModelRootCacheEntry>>>;
  attachmentByStorageModelIdRef: MutableRefObject<Map<string, StudioBg3dModelAttachment>>;
  storageModelIdByAttachmentIdRef: MutableRefObject<Map<string, string>>;
  componentActiveRef: MutableRefObject<boolean>; modalAssetSessionRef: MutableRefObject<StudioBg3dModalSession | null>;
  captureInFlightRef: MutableRefObject<boolean>; invalidateModelThumbnailCaptures: () => Promise<void> | null;
  ltInsertAbortRef: MutableRefObject<AbortController | null>; aiMethodReferenceAbortRef: MutableRefObject<AbortController | null>;
  ltInsertSceneEpochRef: MutableRefObject<number>; ltMagicSelectionEpochRef: MutableRefObject<number>;
  ltMagicCaptureGenerationRef: MutableRefObject<number>; ltInsertRestoreLineArtPreviewRef: MutableRefObject<boolean | null>;
  destructiveMutationGuardRef: MutableRefObject<StudioBg3dDestructiveMutationGuard>;
  shotBatchAbortRef: MutableRefObject<AbortController | null>; shotBatchRecoveryRef: MutableRefObject<StudioBg3dShotBatchRecoverySession | null>;
  shotBatchRecoveryScopeRef: MutableRefObject<{ readonly controller: AbortController; readonly scope: StudioBg3dShotBatchRecoveryScope } | null>;
  shotBatchRecoveryStoreRef: MutableRefObject<StudioBg3dShotBatchRecoveryStore | null>; shotBatchAuthorizationEpochRef: MutableRefObject<number>;
  physicsPhaseRef: MutableRefObject<StudioBg3dPhysicsPhase>; physicsAbortRef: MutableRefObject<AbortController | null>;
  physicsAnimationFrameRef: MutableRefObject<number | null>; physicsGenerationRef: MutableRefObject<number>;
  physicsPlaybackStartedAtRef: MutableRefObject<number>; physicsPlaybackOffsetRef: MutableRefObject<number>;
  physicsLastUiUpdateRef: MutableRefObject<number>; physicsLastFrameTimestampRef: MutableRefObject<number>;
  latestPhysicsSamplesRef: MutableRefObject<readonly StudioBg3dPhysicsTransformSample[]>;
  physicsSessionRef: MutableRefObject<StudioBg3dPhysicsSession | null>;
  physicsWorkerSessionRef: MutableRefObject<StudioBg3dPhysicsTimelineWorkerSession | null>;
  physicsStartButtonRef: RefObject<HTMLButtonElement | null>; physicsTransportActionRef: RefObject<HTMLButtonElement | null>;
  shouldTransferPhysicsFocusRef: MutableRefObject<boolean>; handleViewportReady: (api: BgViewportApi | null) => void;
  refTick: number; setRefTick: StateSetter<number>;
  historyRef: MutableRefObject<StudioBg3dHistorySnapshot[]>; historyIndexRef: MutableRefObject<number>;
  historyCommandTimelineRef: MutableRefObject<StudioBg3dHistoryCommandTimeline | null>;
  updateSharedCharacterStatus: (runtimeKey: string, status: StudioBg3dSharedCharacterStatusValue) => void;
  sixPassLtUnavailableReason: string | null; sixPassLtInsertUnavailableReason: string | null;
  unappliedDraftOwnerKey?: string; unappliedDraftEligible: boolean; openedUnappliedDraft: StudioBg3dUnappliedDraftEntry | null;
  draftSourceSession: StudioBackground3DProps["sharedSceneSession"];
  materialBackend: StudioBg3dMaterialBackend; isMaterialBackendCurrent: () => boolean;
  smartPlacement: StudioBg3dSmartPlacementHookResult["controller"];
  selectedSmartPlacementPreview: StudioBg3dSmartPlacementHookResult["preview"];
  beginSelectedSmartPlacement: StudioBg3dSmartPlacementHookResult["beginSelection"];
  smartPlacementDisabledReason: StudioBg3dSmartPlacementHookResult["disabledReason"];
  smartPlacementViewportLabel: StudioBg3dSmartPlacementHookResult["viewportLabel"];
  placementPointerHandlers: {
    readonly onMove: (target: StudioBg3dPlacementPointerTarget, shiftKey: boolean) => void;
    readonly onCommit: (target?: StudioBg3dPlacementPointerTarget, shiftKey?: boolean, repeat?: boolean) => void;
    readonly onCancel: () => void;
    readonly onRotate: (direction: StudioBg3dPlacementRotationDirection) => void;
    readonly onScale: (factor: number) => void;
    readonly readPlacement: () => StudioBg3dPlacementPose | null;
    readonly excludedNodeIds: ReadonlySet<string>;
  };
  beginStageImport: () => StudioStageImportSession | null;
  trackStageImport: import("./studio-bg3d-assistant-host").TrackAssistantStageImport;
  captureStageTemplateSwitch: NonNullable<import("./studio-stage-actor-spawner").StudioStageSpawnerHostLike["captureStageTemplateSwitch"]>;
  canRecastStageFamily: (ids: readonly string[]) => boolean;
  handleDeleteModelFromLibrary: StudioBg3dModelImportActions["handleDeleteModelFromLibrary"];
  handleUploadModelFiles: StudioBg3dModelImportActions["handleUploadModelFiles"];
  importMarketplaceModelFiles: StudioBg3dModelImportActions["importModelFiles"];
  inplaceTools: ReturnType<typeof useStudioBg3dInplaceTools>;
  inferenceService: StudioBg3dInferenceService; inferenceDrag: StudioBg3dInferenceDragSession; inferencePointerToolActive: boolean;
  handleInferenceCameraChange: (camera: THREE.Camera | null) => void; pickInferencePoint: (point: StudioBg3dInferenceVec3) => void;
  inferPlacementTarget: <T extends StudioBg3dInferencePlacementTargetLike>(target: T) => T;
  glbTexturePaint: StudioBg3dGlbTexturePaintHostBag;
  handleModelTexturePaintPointer: StudioBg3dGlbTexturePaintHostBag["handleModelTexturePaintPointer"];
  materialEditor: ReturnType<typeof useStudioBg3dMaterialEditor>;
  modelFacingEditor: ReturnType<typeof useStudioBg3dModelFacingEditor>;
  skpInteractions: StudioBg3dSkpInteractionPorts; outputScope: StudioBg3dOutputScopePorts;
  primitiveTexturePaint: StudioBg3dPrimitivePaintHostBag;
  handlePrimitiveTexturePaintPointer: StudioBg3dPrimitivePaintHostBag["handlePrimitiveTexturePaintPointer"];
  missingTextures: StudioBg3dMissingTexturePorts; resourceRecovery: StudioBg3dResourceRecoveryPorts;
  sectionAuthoring: ReturnType<typeof useStudioBg3dSectionAuthoring>; objectClipboard: ReturnType<typeof useStudioBg3dObjectClipboard>;
  dollyZoom: ReturnType<typeof useStudioBg3dDollyZoom>; cameraNavigation: ReturnType<typeof useStudioBg3dCameraNavigation>;
  shotThumbnails: ReturnType<typeof useStudioBg3dShotThumbnails>; framingPreviews: ReturnType<typeof useStudioStageFramingPreviews>;
  outputPreview: StudioBg3dOutputPreviewPorts; castLeadGeneration: number; retryCastLead: (runtimeKey: string) => void;
  outlinerController: StudioBg3dSceneOutlinerController; handleOpenPrecisionModeler?: () => void;
  captureBackgroundSnapshot: StudioBg3dCaptureBackgroundSnapshot | null; setCaptureBackgroundSnapshot: StateSetter<StudioBg3dCaptureBackgroundSnapshot | null>;
  deviceSignals: StudioBg3dDeviceSignals; setDeviceSignals: StateSetter<StudioBg3dDeviceSignals>;
  proceduralStarterDisabledReason: string | null;
  savedShots: readonly StudioBg3dShot[]; shotBatchSelectedIds: string[]; selectedShotBatchPasses: StudioBg3dShotBatchPass[];
  skyPresetId: StudioBg3dSkyPresetId; insertBackgroundIntent: ReturnType<typeof resolveStudioBg3dInsertBackgroundFromDocument>; transparentInsert: boolean;
  deviceQuality: StudioBg3dResolvedDeviceQuality; engineRuntime: ReturnType<typeof useStudioBg3dEngineRuntime>;
  readinessState: StudioBg3dReadinessSnapshot; hasCloneFailure: boolean; hasPendingClone: boolean;
  hasPendingSharedCharacter: boolean; hasUnavailableSharedCharacter: boolean;
  sharedStageUpdateBlockedReason: string | null; physicsInteractionLocked: boolean;
  transformSpace: TransformSpace; insertBlocked: boolean;
  magicLayerEffectivelyVisibleIds: ReadonlySet<string>; magicLayerSelectedPrimitive: BgPrimitive | null;
  magicLayerLensShift: StudioBg3dCameraSettings["lensShift"]; magicLayerUnavailableReason: string | null; shotBatchBlockedReason: string | null;
  firstSelectedId: string | undefined; selectedPrimitive: BgPrimitive | null; selectedCustomModel: BgCustomModelInstance | null;
  selectedEntity: BgPrimitive | BgCustomModelInstance | null; selectedModelCacheEntry: StudioBg3dModelRootCacheEntry | null;
  selectedSemanticMaterials: StudioBg3dSemanticMaterialClassificationResult | null; selectedSemanticAssignments: readonly StudioBg3dSemanticMaterialAssignment[];
  selectedCharacterPassPlan: StudioBg3dSemanticRenderPassResult | null; selectedBackgroundPassPlan: StudioBg3dSemanticRenderPassResult | null;
  selectedModelAnimations: NonNullable<StudioBg3dModelRootCacheEntry["animations"]>;
  selectedModelJoints: StudioBg3dThreeJointDescriptor[];
  selectedGenericModelManifest: StudioGeneric3dModelManifest | null; selectedGenericModelProxies: readonly StudioGeneric3dPoseProxy[];
  effectiveGenericModelProxyId: string | null; selectedJointByKey: Map<string, StudioBg3dThreeJointDescriptor>;
  selectedPoseRigSelection: ReturnType<typeof resolveStudioBg3dRigSelection>;
  selectedPoseJointKey: string; selectedPoseCanonicalKey: string; selectedPoseJoint: StudioBg3dPoseLayer["joints"][number] | undefined;
  selectedAimConstraints: readonly StudioBg3dJointAimConstraint[]; selectedTwoBoneIkConstraints: readonly StudioBg3dTwoBoneIkConstraint[];
  selectedHasEffectiveRigConstraint: boolean; selectedRigBakeDisabledReason: string | null;
  selectedAimConstraint: StudioBg3dJointAimConstraint | undefined; selectedIkProtectedJointKeys: Set<string>;
  selectedAimSuppressedByIk: boolean; selectedIkEndCandidates: StudioBg3dThreeJointDescriptor[];
  savedIkEndJointKey: string; requestedIkEndJointKey: string; selectedIkEndJointKey: string;
  selectedIkRigSelection: ReturnType<typeof resolveStudioBg3dRigSelection>;
  selectedIkEndJoint: StudioBg3dThreeJointDescriptor | undefined; selectedIkMiddleJoint: StudioBg3dThreeJointDescriptor | undefined;
  selectedIkUpperJoint: StudioBg3dThreeJointDescriptor | undefined; selectedTwoBoneIkConstraint: StudioBg3dTwoBoneIkConstraint | undefined;
  selectedIkChainKeys: Set<string>; selectedIkHasOverlap: boolean; selectedIkLimitReached: boolean;
  selectedIkWorldMatrix: THREE.Matrix4 | null; selectedIkSourceRoot: THREE.Object3D | null; selectedIkTransformSupported: boolean;
  selectedIkDefaultTarget: [number, number, number]; selectedIkDefaultPole: [number, number, number];
  selectedPoseEulerDegrees: [number, number, number]; selectedModelMorphTargets: readonly StudioBg3dThreeMorphDescriptor[];
  selectedMorphTargetCandidateKey: string | null; selectedMorphTargetKey: string | null;
  selectedMorphOverride: StudioBg3dMorphWeightOverride | undefined;
  selectedAnimationClip: NonNullable<StudioBg3dModelRootCacheEntry["animations"]>[number] | null; selectedAnimationDuration: number;
  selectedIsLocked: boolean; selectedEntities: Array<BgPrimitive | BgCustomModelInstance>; canGroundSelection: boolean;
  selectedPlaceableModels: BgCustomModelInstance[]; canPlaceSelectedModelRecipe: boolean;
  groundSelectionDisabledReason: string | null; centerGroundSelectionDisabledReason: string | null;
  snapSettingsSummary: string; quadViewHint: StudioToolHintSpec; snapToggleHint: StudioToolHintSpec;
  lineArtPreviewHint: StudioToolHintSpec; surfaceSnapHint: StudioToolHintSpec;
  layerListItems: StudioBg3dLayerListItem[]; sceneHierarchy: ReturnType<typeof resolveStudioBg3dHierarchy>;
  effectivelyVisibleLayerIds: Set<string>; surfaceSnapDisabledReason: string | null; measurementDisabledReason: string | null;
  focusSelectionIds: readonly string[]; focusSelectionDisabledReason: ReturnType<typeof resolveStudioBg3dFocusSelection>["disabledReason"];
  physicsSelectionUnavailableReason: string | null; filteredLayerItems: StudioBg3dLayerListItem[];
  ltLineSettings: StudioBg3dSceneDocument["output"]["line"]; ltToneSettings: StudioBg3dSceneDocument["output"]["tone"];
  hasFilledOutput: boolean; appliedLtPreset: StudioBg3dLtPreset | null; appliedLtPresetId: string;
  appliedMoodRig: StudioBg3dMoodRig | null; managedLtUserPreset: StudioBg3dLtPresetPayload["presets"][number] | null;
  ltExportAspectRatio: number | null;
  ltCaptureSafeFrame: ReturnType<typeof resolveStudioBg3dCaptureFrame>;
  ltCaptureSizePreview: ReturnType<typeof resolveStudioBg3dLtCaptureSize>;
  ltCaptureAspectPresets: ReturnType<typeof listStudioBg3dCaptureAspectPresets>;
  ltCaptureAspectPresetId: string; ltCaptureAspectLabel: string;
  placementActive: boolean; immersiveSceneActive: boolean; immersiveTransitionActive: boolean;
  effectiveIsQuadView: boolean; mainViewTrackRef: RefObject<HTMLDivElement | null>;
  bg3dFrameLoop: "always" | "demand"; isMainOrtho: boolean; currentFocalLengthMm: number; twoPointPerspectiveActive: boolean;
  sunLightState: ReturnType<typeof resolveStudioBg3dSunLightState>; selectedSky: BgSkyPreset;
  panoramaRotation: number; renderedSkyPresetId: StudioBg3dSkyPresetId; renderedPanoramaRotation: number;
  renderedBackgroundSettings: StudioBg3dBackgroundSettings; fogNear: number; fogFar: number; fogSliderMax: number;
  primitiveById: Map<string, BgPrimitive>; customModelById: Map<string, BgCustomModelInstance>;
  sharedCharacterGroundSurfaceRevision: string; staticModelBatches: StudioBg3dStaticModelBatch[];
  batchedNodeIds: Set<string>; shadowSceneBounds: ReturnType<typeof collectStudioBg3dShadowSceneBounds>; shadowMapSize: number;
  keyShadowFit: ReturnType<typeof fitStudioBg3dDirectionalShadowFrustum>;
  fillShadowFit: ReturnType<typeof fitStudioBg3dDirectionalShadowFrustum>;
  webXrDisabledReason: string | null; mainCameraNearClip: number; mainCameraFarClip: number;
  mainCameraMaxOrbitDistance: number; mainCameraUp: [number, number, number];
  updateSharedCharacterStatusWithCaptureFence: (runtimeKey: string, status: StudioBg3dSharedCharacterStatusValue) => void;
  acquireSharedCharacterCaptureAuthority: () => StudioBg3dSharedCharacterCaptureAuthorityLeaseResult | null;
  verifySharedCharacterCaptureAuthority: (
    lease: StudioBg3dSharedCharacterCaptureAuthorityLease,
    checkpoint: "raster" | "receipt",
  ) => StudioBg3dSharedCharacterCaptureAuthorityVerificationResult | null;
  isModalAssetSessionCurrent: (session: StudioBg3dModalSession) => boolean;
  getModelThumbnailCaptureController: (
    CaptureController: typeof StudioBg3dModelThumbnailCaptureController,
  ) => StudioBg3dModelThumbnailCaptureController;
  acquireModelThumbnailGpuLease: () => ModelThumbnailGpuLease | null;
  startModelThumbnailCaptureBatch: (records: readonly Bg3dVerifiedStoredRecord[], session: StudioBg3dModalSession) => void;
  invalidateModalAssetSession: () => void; cancelSurfaceSnap: (message?: string) => void;
  resetWebXrPresentationUi: () => void; finishWebXrControllerCleanup: (cleanup: Promise<void>) => void;
  disposeCurrentWebXrControllerGeneration: () => void;
  handleWebXrControllerReady: (controller: StudioWebXrSessionController | null) => void;
  handleWebXrSessionStateChange: (nextState: StudioWebXrSessionState) => void;
  generateId: () => string; handleSaveSceneAsTemplate: () => Promise<boolean>;
  handleDeleteTemplate: (templateId: string) => Promise<void>;
  commitImmediateHistoryTransition: (
    primitives: readonly BgPrimitive[], customModels: readonly BgCustomModelInstance[], document: StudioBg3dSceneDocument,
    before?: StudioBg3dHistorySnapshot,
    options?: StudioBg3dImmediateHistoryOptions,
  ) => void;
  recordSharedPlacementHistory: (change: StudioBg3dSharedPlacementChange) => boolean;
  doUndo: () => void; doRedo: () => void; canAdmitSceneNodes: (additionalNodeCount: number) => boolean;
  addPrimitive: (kind: BgPrimitiveKind) => void; addGeneratedParts: ReturnType<typeof createStudioBg3dGeneratedPartsCommand>;
  addComposite: (presetId: string) => void; addProceduralStarterAsset: (assetId: string) => StudioBg3dProceduralInsertionPlan;
  addSceneTemplate: (templateId: string) => boolean; addRoomBuild: ({ autoCutaway }?: { autoCutaway?: boolean }) => false | BgPrimitive[];
  applyRoomBuilderPreset: (presetId: string) => void; handleRoomBuilderSpecChange: (next: StudioBg3dRoomSpec) => void;
  commitSceneEntityRemoval: StudioBg3dTemplateOrganizerHost["commitSceneEntityRemoval"];
  removeSceneEntities: (entityIds: ReadonlySet<string>, label?: string) => boolean;
  nudgeSceneSelection: (axis: StageNudgeAxis, direction: -1 | 1) => void;
  deleteSelected: () => void; deleteSelectedCustomModel: () => void; deleteSelectedEntity: () => void;
  duplicateSelected: () => void; duplicateSelectedLinked: () => void; duplicateSelectedCustomModel: () => void;
  templateInstances: readonly StudioBg3dTemplateInstance[]; selectTemplateInstances: (instances: readonly StudioBg3dTemplateInstance[]) => void;
  resolveTemplateInstanceSource: (instance: StudioBg3dTemplateInstance) => StudioBg3dTemplateSource | null;
  instantiateSceneTemplate: typeof instantiateSceneTemplate;
  readStudioBg3dTemplateNodeWorldBounds: (nodeId: string) => StudioBg3dTemplateWorldBounds | null;
  createStudioBg3dHistorySnapshot: typeof createStudioBg3dHistorySnapshot;
  planStudioBg3dSceneEntityRemoval: typeof planStudioBg3dSceneEntityRemoval;
  templateInstanceSummaries: StudioBg3dTemplateInstanceSummary[]; templateOrganizationBlockedReason: string | null;
  templateOrganizerActionPending?: boolean;
  selectTemplateInstance: (instanceId: string) => void; selectAllTemplateInstances: () => void;
  groundTemplateInstance: (instanceId: string) => void; arrangeAllTemplateInstances: () => void;
  resetTemplateInstance: (instanceId: string) => void; resetAllTemplateInstances: () => void;
  deleteTemplateInstance: (instanceId: string) => void; deleteAllTemplateInstances: () => void;
  selectedIdsRef: MutableRefObject<Set<string>>; undoRef: MutableRefObject<() => void>; redoRef: MutableRefObject<() => void>;
  deleteSelectedRef: MutableRefObject<() => void>; addPrimitiveRef: MutableRefObject<(kind: BgPrimitiveKind) => void>;
  addSceneTemplateRef: MutableRefObject<(templateId: string) => void>;
  ensureModelRootCached: (
    requestedId: string, session: StudioBg3dModalSession, isOperationCurrent: () => boolean, signal: AbortSignal,
  ) => Promise<Bg3dVerifiedStoredRecord | null>;
  modelPlacementName?: typeof import("./studio-bg3d-import-source-binding").studioBg3dPlacementName;
  publishPlacementSession: (next: StudioBg3dPlacementSessionState) => void;
  locationChange?: import("./useStudioBg3dLocationChange").StudioBg3dLocationChange;
  readPropSwap?: () => import("./studio-stage-prop-swap-offer").StagePropSwapOffer | undefined;
  initialLocation?: import("./studio-bg3d-location-offer").StudioBg3dInitialLocation;
  readLocationAlignment?: () => import("./studio-bg3d-location-offer").StudioBg3dLocationAlignment | undefined;
  addCustomModelToScene: (modelId: string) => Promise<boolean>; applyUserTemplate: (entry: Bg3dTemplateLibraryEntry, mode?: "verified-scene") => Promise<boolean>;
  moveCustomModelPlacement: ReturnType<typeof createStudioBg3dAssetPlacementActions>["move"];
  commitCustomModelPlacement: ReturnType<typeof createStudioBg3dAssetPlacementActions>["commit"];
  cancelCustomModelPlacement: ReturnType<typeof createStudioBg3dAssetPlacementActions>["cancel"];
  rotateCustomModelPlacement: ReturnType<typeof createStudioBg3dAssetPlacementActions>["rotate"];
  scaleCustomModelPlacement: ReturnType<typeof createStudioBg3dAssetPlacementActions>["scale"];
  offsetCustomModelPlacement: ReturnType<typeof createStudioBg3dAssetPlacementActions>["offset"];
  applyMultiSelectDelta: (finalCommit: boolean) => void;
  updateTransform: (id: string, patch: StudioBg3dTransformPatch, options?: { readonly snap?: boolean }) => void;
  getCustomModels: () => readonly BgCustomModelInstance[]; getSelectedCustomModel: () => BgCustomModelInstance | null;
  updateCustomModelTransform: (
    id: string,
    patchOrField: StudioBg3dCustomTransformPatch | "position" | "rotation" | "scale",
    optionsOrAxis?: { readonly snap?: boolean } | 0 | 1 | 2,
    axisValue?: number,
  ) => void;
  updateCustomModelMaterial: (id: string, update: StudioBg3dModelMaterialUpdate, atomic?: boolean) => void;
  updateCustomModelAnimation: (
    id: string, update: StudioBg3dAnimationPlayback | null | ((current: StudioBg3dAnimationPlayback) => StudioBg3dAnimationPlayback),
  ) => void;
  commitStageHighFive: (request: StageHighFiveRequest) => boolean;
  commitStagePairGaze: import("./studio-stage-pair-gaze").StagePairGazeCommand;
  commitStageDialogueFrame: (request: import("./studio-stage-dialogue-frame").StageDialogueFrameRequest) => boolean;
  commitStageBodyProportions: (request: import("./studio-stage-body-fit").StageBodyFitRequest) => boolean;
  commitStageHandProp: (request: StageHandPropRequest) => boolean;
  updateCustomModelPose: (id: string, update: CustomModelPoseUpdateInput, edit?: "hand-drag") => boolean;
  updateCustomModelMorph: (id: string, update: CustomModelMorphUpdateInput, edit?: "expression" | "expression-drag") => boolean;
  stageCharacterGesture?: {
    readonly kind: "face" | "hand";
    readonly id: string;
    readonly before: StudioBg3dHistorySnapshot;
    readonly current: StudioBg3dCanonicalDocumentSnapshot;
  } | null;
  finishStageFaceGesture?: (id?: string) => void;
  finishStageHandGesture?: (id?: string) => void;
  updateCustomModelConstraints: (
    id: string, update: StudioBg3dConstraintLayer | null | ((current: StudioBg3dConstraintLayer) => StudioBg3dConstraintLayer),
  ) => void;
  reparentSceneEntity: (id: string, nextParentId: string | null) => void;
  bakeCustomModelRigConstraints: (id: string) => void;
  updateColor: (id: string, color: string) => void; applySurfacePreset: (id: string, presetId: string | null) => void;
  togglePrimitiveFlag: (id: string, key: "visible" | "locked") => void;
  toggleCustomModelFlag: (id: string, key: "visible" | "locked") => void;
  renameBgObject: (id: string, kind: "primitive" | "model") => void;
  groundSelectedEntity: () => StudioBg3dGroundResult;
  hasGroundTarget: boolean;
  placeSelectedModelRecipe: () => void; centerAndGroundSelectedEntity: () => void;
  commitCameraViewCommand: (beforeView: StudioBg3dCameraSettings, nextView: StudioBg3dCameraSettings) => boolean;
  zoomCameraBy: (factor: number) => void; applyCameraPreset: (presetId: string) => void; focusSelectedEntity: () => void;
  registerPrimitiveRef: (id: string, group: THREE.Group | null) => void;
  changeSelectedGenericModelClassification: (classification: StudioGeneric3dClassification) => void;
  changeGenericModelControlMode: (mode: StudioGeneric3dControlMode) => void;
  selectGenericModelProxy: (proxyId: string) => void;
  commitSelectedPoseOverride: (next: Omit<StudioBg3dPoseLayer["joints"][number], "jointKey"> | null) => void;
  commitSelectedAimConstraint: (next: Omit<StudioBg3dJointAimConstraint, "jointKey"> | null) => void;
  commitSelectedTwoBoneIkConstraint: (next: Omit<StudioBg3dTwoBoneIkConstraint, "endJointKey"> | null) => void;
  cameraLensInteractionLocked: () => boolean;
  commitCameraLensView: (beforeView: StudioBg3dCameraSettings, nextDocument: StudioBg3dSceneDocument) => boolean;
  finishCameraLensGesture: () => void;
  previewCameraLens: (patch: (view: StudioBg3dCameraSettings) => Partial<StudioBg3dCameraSettings>) => void;
  updateCameraLens: (patch: (view: StudioBg3dCameraSettings) => Partial<StudioBg3dCameraSettings>, exportAspectRatio?: number | null) => boolean;
  applyTwoPointPerspective: () => void; resetTwoPointPerspective: () => void;
  readCurrentCanonicalScene: (purpose?: "precision-modeler" | "shot") => StudioBg3dSceneDocument | null;
  readCurrentCanonicalSceneForShot: () => StudioBg3dSceneDocument | null;
  editShotAspect: ReturnType<typeof createStudioBg3dShotAspectCommand>;
  commitAppliedShot: (beforeDocument: StudioBg3dSceneDocument, appliedDocument: StudioBg3dSceneDocument, options?: { readonly preserveEditingState?: boolean }) => boolean;
  captureCurrentShot: () => void; captureCurrentFraming: () => void;
  saveActingFraming: (keys: readonly [string, string]) => boolean;
  recallActingFraming: (shotId: string) => boolean;
  saveDialogueSequence: (sequence: StageDialogueSequence) => boolean;
  applySavedShot: (shotId: string) => void; duplicateActiveShot: () => void;
  moveSavedShot: (shotId: string, targetIndex: number) => void; removeSavedShot: (shotId: string) => void;
  updateBackgroundTransparency: (transparent: boolean) => void;
  exportSavedShotsAsZip: () => Promise<void>; framingExportIssue: string | null; exportMarkedFramingAsZip: StageFramingExportPort["exportMarkedFramingAsZip"];
  exportCurrentSceneFile: StageShotFilePort["exportCurrentSceneFile"];
  onCaptureUpdate: (state: CaptureState, cleanupAdapter?: StudioBg3dCaptureAdapter | null) => void;
  requestModalDismiss: () => void; requestUserClose: () => Promise<true | void>;
  handleSaveToLibrary: () => Promise<void>; handleUseAsAiMethodReference: () => Promise<void>;
  cutCopy: import("../workspace/shared-3d-insert-contract").StudioBg3dCutCopy | null;
  setCutCopy: (choice: StudioBg3dEditorHostBag["cutCopy"]) => void;
  insertCutCopy: (choice: NonNullable<StudioBg3dEditorHostBag["cutCopy"]>) => Promise<void>;
  handleInsert: () => Promise<void>; insertWithOutputLine: (lineOverride: Partial<StudioBg3dSceneDocument["output"]["line"]>) => Promise<void>;
  handlePanelTabChange: (nextTab: BgPanelTab) => void;
  reportLtUserPresetMutationFailure: (result: StudioBg3dLtUserPresetMutationResult) => result is StudioBg3dLtUserPresetMutationSuccess;
  persistLtUserPresetMutation: (result: StudioBg3dLtUserPresetMutationSuccess, successMessage: string) => boolean;
  currentLtUserPresetDraft: (id: string) => { id: string; name: string; description: string; line: StudioBg3dSceneDocument["output"]["line"]; tone: StudioBg3dSceneDocument["output"]["tone"] };
  saveCurrentLtAsUserPreset: () => void; updateManagedLtUserPreset: () => void;
  renameManagedLtUserPreset: () => void; deleteManagedLtUserPreset: () => void;
  applyLtPreset: (presetId: string) => void; updateSixPassLt: (settings: StudioBg3dSixPassLtSettings | null) => boolean;
  updateLtStyle: (patch: StudioBg3dLtStylePatch, atmosphere?: StudioBg3dWebtoonAtmospherePresetId | null) => void;
  updateLtLineSettings: (patch: Partial<StudioBg3dSceneDocument["output"]["line"]>) => void;
  updateLtToneSettings: (patch: Partial<StudioBg3dSceneDocument["output"]["tone"]>) => void;
  ltStylePreview: StudioBg3dLtStylePreviewHost | null;
  updateLtExportHeight: (exportHeight: number) => void; updateLtExportAspectRatio: (ratio: number | null) => void;
  finishLtDocumentGesture: () => void;
  updateBackgroundSettings: (patch: Partial<StudioBg3dBackgroundSettings>) => void;
  updateLightingSettings: (patch: Partial<StudioBg3dLightingSettings>) => void;
  updateRenderExposure: (exposure: number) => void;
  applyMoodRig: (rigId: string) => void; applySunRigConfig: (patch: Partial<StudioBg3dSunRigConfig>) => void;
  activeWebtoonAtmosphereId: StudioBg3dWebtoonAtmospherePresetId | null;
  applyWebtoonAtmospherePreset: (preset: StudioBg3dWebtoonAtmospherePreset | StudioBg3dWebtoonAtmospherePresetId) => void;
  setMeasurementDocument: (next: StudioBg3dMeasurementDocument, expectedCurrent: StudioBg3dMeasurementDocument) => StudioBg3dMeasurementCommandResult;
  cancelMeasurement: (message?: string) => void; measurementInferenceReferences: () => StudioBg3dMeasurementInferenceReference[];
  resolveMeasurementCandidate: (point: StudioBg3dMeasurementVec3) => void;
  updateMeasurementPreview: (point: StudioBg3dMeasurementVec3) => void;
  pickMeasurementPoint: (point: StudioBg3dMeasurementVec3, lockedLengthMeters?: number) => void;
  cancelMeasurementStep: () => void; handleMeasurementSurfacePreview: (event: ThreeEvent<PointerEvent>) => void;
  handleMeasurementLengthLockChange: (meters: number | null) => void;
  toggleMeasurement: () => void; toggleSurfaceSnap: () => void;
  handleSurfaceSnapPick: (targetId: string, event: ThreeEvent<MouseEvent>) => boolean;
  transitionPhysicsPhase: (next: StudioBg3dPhysicsPhase) => void; hideOnTab: (tab: BgPanelTab) => boolean;
  cancelPhysicsAnimationFrame: () => void; updatePhysicsProgress: (currentSeconds: number, durationSeconds: number, timestamp: number, force?: boolean) => void;
  restorePhysicsInitialPose: () => void; resetPhysicsPreview: () => void; failPhysicsPreview: (message: string) => void;
  physicsPlaybackFrame: (timestamp: number) => void; startPhysicsPlayback: (session: StudioBg3dPhysicsSession, offsetSeconds?: number) => void;
  pausePhysicsPreview: () => void; resumePhysicsPreview: () => void;
  startPhysicsPreview: () => Promise<void>; handleStartPhysicsPreview: () => void; bakePhysicsPreview: () => void;
  runBabylonDiagnostic: (backend: StudioBg3dBabylonDiagnosticBackend) => Promise<void>;
  selectSceneEntity: (id: string, isMulti: boolean) => void;
  updateModelCloneStatuses: (ids: readonly string[], status: "pending" | "ready" | "failed") => void;
  startStudioBg3dWebXr: (mode: StudioWebXrMode) => void; endStudioBg3dWebXr: () => void;
  sceneContent?: ReactNode; commonOrbitControls?: ReactNode;
  primitiveEditHost?: ReturnType<typeof createStudioBg3dPrimitiveEditHost>;
  cameraFrameLocked?: boolean; setCameraFrameLocked?: (locked: boolean) => void;
  compositionGuideMode?: StudioBg3dCompositionGuideMode; setCompositionGuideMode?: (mode: StudioBg3dCompositionGuideMode) => void;
  placeCustomModelWithRecipe: (modelId: string, recipe: string, options?: { frameEmptyScene: boolean; indoorLighting?: boolean }) => Promise<boolean>;
};
