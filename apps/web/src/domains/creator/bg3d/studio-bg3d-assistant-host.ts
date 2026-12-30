import type { StudioBg3dLtStylePatch } from "./studio-bg3d-lt-style-edit";
import type { StudioBg3dOutputPreviewPorts } from "./studio-bg3d-output-preview";
import type { StageNudgeAxis } from "./studio-bg3d-selection-nudge";
import type { StageDialogueSequence } from "./studio-stage-dialogue-sequence";
import type { StageFramingExportPort } from "./studio-stage-framing-export";
import type { StageShotFilePort } from "./studio-stage-shot-file";
import type { StudioBg3dAssistantStep, StudioBg3dAssistantStyleInput } from "./studio-bg3d-scene-assistant";
import type { StageCameraHost } from "./studio-bg3d-camera-composition";
import type { StudioBg3dAssistantAssetItem as AssistantAsset } from "./StudioBg3dSceneAssistantChrome";
import type { StudioBg3dAssistantReadinessHostLike } from "./StudioBg3dAssistantReadinessBanner";
import type { StudioBg3dBackgroundSettings, StudioBg3dSceneDocument, StudioBg3dShot } from "./studio-bg3d-scene-document";
import type { StudioBg3dCompositionGuideMode } from "./studio-bg3d-composition-guide";
import type { StudioBg3dWebtoonAtmospherePreset, StudioBg3dWebtoonAtmospherePresetId } from "./studio-bg3d-lighting-studio";
import type { StudioStageCharacterCaptureHost } from "./StudioStageCharacterCapture";
import type { StudioStageSpawnerHostLike } from "./studio-stage-actor-spawner";
import type { StudioUnifiedStageHostLike } from "./studio-unified-stage-inspector-types";
import type { StudioBg3dOutputScopePorts } from "./useStudioBg3dOutputScope";
import type { StudioBg3dShotThumbnails } from "./useStudioBg3dShotThumbnails";

type AssistantSceneNode = {
  readonly id: string;
  readonly name?: string;
  readonly modelId?: string;
  readonly parentId?: string | null;
  readonly position?: readonly [number, number, number];
  readonly rotation?: readonly [number, number, number];
  readonly visible?: boolean;
  readonly locked?: boolean;
};
type AssistantBooleanSetter = (next: boolean | ((current: boolean) => boolean)) => void;

/** 배치 명령은 첫 다운로드 전에 동기적으로 세션을 연다. 검증에서 거절되면 앞선 세션을 건드리지 않는다. */
export function trackAssistantStageImport(
  download: { readonly current: { readonly controller: AbortController } | null },
  insert: () => Promise<boolean>,
) {
  const previous = download.current;
  const pending = insert();
  const started = download.current;
  return {
    pending,
    cancel: () => {
      if (started && started !== previous && download.current === started) started.controller.abort();
    },
  };
}

export type TrackAssistantStageImport = (insert: () => Promise<boolean>) => ReturnType<typeof trackAssistantStageImport>;

export interface StudioBg3dSceneAssistantHost extends StudioBg3dAssistantReadinessHostLike, StudioStageCharacterCaptureHost, StageFramingExportPort, StageShotFilePort,
  Omit<StageCameraHost, "sceneBaseDocument" | "sharedCharacters"> {
  readonly open: boolean;
  readonly operation?: "insert" | "update";
  readonly sharedStageSessionScopeKey?: string;
  readonly cutWorkId?: string | null;
  readonly cutTeamDocument?: boolean;
  readonly recoveryScope?: import("./studio-bg3d-shot-batch-plan").StudioBg3dShotBatchRecoveryScope | null;
  readonly objectClipboard?: Pick<import("./useStudioBg3dObjectClipboard").StudioBg3dObjectClipboard,
    "ready" | "disabled" | "busy" | "captureSelection" | "placeSelection">;
  readonly cutDocumentKey?: string | null;
  readonly frozenCut?: boolean;
  readonly selectedIdsRef?: StudioStageSpawnerHostLike["selectedIdsRef"];
  readonly getSelectedCustomModel?: StudioStageSpawnerHostLike["getSelectedCustomModel"];
  readonly liveSharedSceneSession?: { readonly enteringElementId?: string };
  readonly primitives?: readonly AssistantSceneNode[];
  readonly customModels?: StudioStageSpawnerHostLike["customModels"];
  readonly genericModelClassifications?: StudioStageSpawnerHostLike["genericModelClassifications"];
  readonly sharedCharacters?: StageCameraHost["sharedCharacters"];
  readonly selectedModelCacheEntry?: StudioStageSpawnerHostLike["selectedModelCacheEntry"];
  readonly selectedModelJoints?: StudioStageSpawnerHostLike["selectedModelJoints"];
  readonly selectedModelMorphTargets?: StudioUnifiedStageHostLike["selectedModelMorphTargets"];
  readonly updateCustomModelMorph?: StudioUnifiedStageHostLike["updateCustomModelMorph"];
  readonly finishStageFaceGesture?: StudioUnifiedStageHostLike["finishStageFaceGesture"];
  readonly updateCustomModelPose?: StudioStageSpawnerHostLike["updateCustomModelPose"];
  readonly finishStageHandGesture?: StudioStageSpawnerHostLike["finishStageHandGesture"];
  readonly updateCustomModelTransform?: StudioStageSpawnerHostLike["updateCustomModelTransform"];
  readonly changeSelectedGenericModelClassification?: StudioStageSpawnerHostLike["changeSelectedGenericModelClassification"];
  readonly addComposite?: StudioStageSpawnerHostLike["addComposite"];
  readonly commitStageFormation?: StudioStageSpawnerHostLike["commitStageFormation"];
  readonly commitStageBodyProportions?: (request: import("./studio-stage-body-fit").StageBodyFitRequest) => boolean;
  readonly commitStageHandProp?: (request: import("./studio-stage-hand-prop").StageHandPropRequest) => boolean;
  readonly commitStageHighFive?: (request: import("./studio-stage-high-five").StageHighFiveRequest) => boolean;
  readonly commitStagePairGaze?: import("./studio-stage-pair-gaze").StagePairGazeCommand;
  readonly getCustomModels?: StudioStageSpawnerHostLike["getCustomModels"];
  readonly physicsRuntimeSourceRef?: StudioStageSpawnerHostLike["physicsRuntimeSourceRef"];
  readonly commitSharedCharacterTransform?: StudioStageSpawnerHostLike["commitSharedCharacterTransform"];
  readonly sharedCharacterCaptureElementIds?: readonly string[];
  readonly sharedCharacterGroundings?: import("./studio-unified-stage-inspector-types").StudioUnifiedStageHostLike["sharedCharacterGroundings"];
  readonly selectedIds?: ReadonlySet<string>;
  readonly effectivelyVisibleLayerIds?: ReadonlySet<string>;
  readonly layerListItems?: readonly { readonly id: string; readonly label: string }[];
  readonly nudgeSceneSelection?: (axis: StageNudgeAxis, direction: -1 | 1) => void;
  readonly selectSceneEntity?: (id: string, multi: boolean) => void;
  readonly setSelectedIds?: (ids: Set<string>) => void;
  readonly setSelectedSharedCharacterElementId?: (id: string | null) => void;
  readonly isTransforming?: boolean;
  readonly modelLibrary?: readonly AssistantAsset[];
  readonly canUndo?: boolean;
  readonly canRedo?: boolean;
  readonly doUndo?: () => void;
  readonly doRedo?: () => void;
  readonly physicsInteractionLocked?: boolean;
  readonly beginStageImport?: StudioStageSpawnerHostLike["beginStageImport"];
  readonly trackStageImport?: TrackAssistantStageImport;
  readonly captureStageTemplateSwitch?: StudioStageSpawnerHostLike["captureStageTemplateSwitch"];
  readonly transformMode?: "translate" | "rotate" | "scale";
  readonly lineArtPreview?: boolean;
  readonly ltLineSettings?: StudioBg3dAssistantStyleInput["ltLineSettings"];
  readonly ltToneSettings?: StudioBg3dAssistantStyleInput["ltToneSettings"];
  readonly transparentInsert?: boolean;
  readonly outputScope?: StudioBg3dOutputScopePorts;
  readonly compositionGuideMode?: StudioBg3dCompositionGuideMode;
  readonly setCompositionGuideMode?: (mode: StudioBg3dCompositionGuideMode) => void;
  readonly setAssistantStep?: (step: StudioBg3dAssistantStep | null) => void;
  readonly actorDetailPreview?: import("./studio-bg3d-actor-detail").StageActorDetailPreview | null;
  readonly setActorDetailPreview?: (preview: import("./studio-bg3d-actor-detail").StageActorDetailPreview | null) => void;
  readonly cameraFrameLocked?: boolean;
  readonly captureCurrentFraming?: () => void;
  readonly saveActingFraming?: (keys: readonly [string, string]) => boolean;
  readonly recallActingFraming?: (shotId: string) => boolean;
  readonly saveDialogueSequence?: (sequence: StageDialogueSequence) => boolean;
  readonly savedShots?: readonly StudioBg3dShot[];
  readonly outputPreview?: StudioBg3dOutputPreviewPorts;
  readonly framingPreviews?: Pick<StudioBg3dShotThumbnails, "images" | "remove"> & {
    readonly request: (shotId: string) => void;
    readonly makePhotos?: (job: import("./studio-stage-framing-photos").StageFramingPhotoRequest) => Promise<number>;
    readonly isCaptureOwner?: () => boolean;
  };
  readonly shotThumbnails?: Pick<StudioBg3dShotThumbnails, "images" | "remove">;
  readonly setCameraFrameLocked?: (locked: boolean) => void;
  readonly sceneBaseDocument?: Pick<StudioBg3dSceneDocument, "background" | "lighting"> & StageCameraHost["sceneBaseDocument"];
  readonly updateLightingSettings?: (patch: Partial<StudioBg3dSceneDocument["lighting"]>) => void;
  readonly updateBackgroundSettings?: (patch: Partial<StudioBg3dBackgroundSettings>) => void;
  readonly finishLtDocumentGesture?: () => void;
  readonly updateBackgroundTransparency?: (transparent: boolean) => void;
  readonly ltExportAspectRatio?: number | null;
  readonly targetCut?: import("./studio-bg3d-target-cut").StudioBg3dTargetCut | undefined;
  readonly updateLtExportAspectRatio?: (aspectRatio: number | null) => void;
  readonly placementSessionRef?: StudioStageSpawnerHostLike["placementSessionRef"];
  readonly placementTokenSequenceRef?: StudioStageSpawnerHostLike["placementTokenSequenceRef"];
  readonly placementActive?: boolean;
  readonly placementSession?: { readonly phase?: string };
  readonly isCapturing?: boolean;
  readonly captureInFlightRef?: { readonly current: boolean };
  readonly renderingThumbnail?: boolean;
  readonly isRestoringScene?: boolean;
  readonly isUploadingModel?: boolean;
  readonly isBatchRenderingShots?: boolean;
  readonly applyingTemplateId?: string | null;
  readonly deletingModelId?: string | null;
  readonly insertBlocked?: boolean;
  readonly immersiveSceneActive?: boolean;
  readonly sharedStageUpdateBlockedReason?: string | null;
  readonly groundSelectionDisabledReason?: string | null;
  readonly focusSelectionDisabledReason?: string | null;
  readonly setError?: (message: string | null) => void;
  readonly error?: string | null; readonly sixPassLtInsertUnavailableReason?: string | null;
  readonly librarySaveNotice?: string | null;
  readonly addSceneTemplate: (templateId: string) => boolean;
  locationChange?: import("./useStudioBg3dLocationChange").StudioBg3dLocationChange;
  initialLocation?: import("./studio-bg3d-location-offer").StudioBg3dInitialLocation;
  readLocationAlignment?: () => import("./studio-bg3d-location-offer").StudioBg3dLocationAlignment | undefined;
  readonly addCustomModelToScene: (modelId: string) => Promise<boolean>;
  readonly readPropSwap?: () => import("./studio-stage-prop-swap-offer").StagePropSwapOffer | undefined;
  readonly addPrimitive: (kind: "box" | "cylinder" | "plane" | "sphere") => void;
  readonly applyCameraPreset: (presetId: string) => void;
  readonly zoomCameraBy: (factor: number) => void;
  readonly setTransformMode: (mode: "translate" | "rotate" | "scale") => void;
  readonly setLineArtPreview: AssistantBooleanSetter;
  readonly updateLtStyle: (patch: StudioBg3dLtStylePatch) => void;
  readonly groundSelectedEntity: () => void;
  readonly focusSelectedEntity: () => void;
  readonly duplicateSelected: () => void;
  readonly deleteSelected: () => void;
  readonly handleSaveToLibrary: () => void;
  readonly cutCopy?: import("../workspace/shared-3d-insert-contract").StudioBg3dCutCopy | null;
  readonly handleInsert: () => void | Promise<void>;
  readonly insertWithOutputLine?: (settings: Record<string, unknown>) => void | Promise<void>;
  readonly activeWebtoonAtmosphereId?: StudioBg3dWebtoonAtmospherePresetId | null;
  readonly applyWebtoonAtmospherePreset?: (
    preset: StudioBg3dWebtoonAtmospherePreset | StudioBg3dWebtoonAtmospherePresetId,
  ) => void;
  readonly importMarketplaceModelFiles?: StudioStageSpawnerHostLike["importMarketplaceModelFiles"];
  readonly handlePanelTabChange?: (tab: StudioBg3dDetailTab) => void;
  readonly setActivePanelTab: (tab: string) => void;
  readonly setModelsPanelActivated: (active: boolean) => void;
  readonly setViewEditorSection: (section: string) => void;
  readonly setLtEditorSection: (section: string) => void;
  readonly [key: string]: unknown;
}

export type StudioBg3dDetailTab = "templates" | "models" | "view" | "lt";

export function readAssistantHostSnapshot(h: StudioBg3dSceneAssistantHost): string {
  const selectedId = h.selectedCustomModel?.modelId;
  return [
    selectedId ? h.modelLibrary?.find(row => row.id === selectedId)?.contentHash : "",
    selectedId ? h.attachmentByStorageModelIdRef?.current.get(selectedId)?.hash : "",
    h.selectedModelCacheEntry?.record.contentHash ?? "",
    h.open ? 1 : 0,
    h.sharedStageSessionScopeKey, h.operation, h.cutWorkId, h.cutDocumentKey, h.cutTeamDocument,
    h.recoveryScope?.workId, h.recoveryScope?.authUserId, h.objectClipboard?.ready, h.objectClipboard?.disabled, h.objectClipboard?.busy,
    h.frozenCut ? 1 : 0, h.cutCopy?.source.bundleId ?? "", h.cutCopy?.frameId ?? "",
    h.isCapturing ? 1 : 0,
    h.renderingThumbnail ? 1 : 0,
    h.isRestoringScene ? 1 : 0,
    h.isUploadingModel ? 1 : 0,
    h.isBatchRenderingShots ? 1 : 0,
    h.framingExportIssue ?? "",
    h.shotBatchBlockedReason ?? "",
    h.includeSharedCharactersInCapture ? 1 : 0,
    h.targetHasLinkedCharacters ? 1 : 0,
    h.applyingTemplateId ?? "",
    h.deletingModelId ?? "",
    h.insertBlocked ? 1 : 0,
    h.canUndo ? 1 : 0,
    h.canRedo ? 1 : 0,
    h.physicsInteractionLocked ? 1 : 0,
    h.immersiveSceneActive ? 1 : 0,
    h.sharedStageUpdateBlockedReason ?? "",
    h.primitives?.length ?? 0,
    (h.primitives ?? []).map(node => [node.id, node.name, node.parentId, node.visible, node.locked,
      h.effectivelyVisibleLayerIds?.has(node.id), h.selectedIds?.has(node.id) ? node.position : null,
      h.selectedIds?.has(node.id) ? node.rotation : null].join(":")).join(","),
    h.customModels?.length ?? 0,
    (h.customModels ?? []).map(node => [node.id, node.modelId, node.name, node.visible, node.locked,
      node.parentId, node.handGrip?.side, h.effectivelyVisibleLayerIds?.has(node.id), node.position, h.selectedIds?.has(node.id) ? node.rotation : null,
      h.selectedIds?.has(node.id) ? node.scale : null,
      h.selectedIds?.has(node.id) && node.bodyProportions ? JSON.stringify(node.bodyProportions) : null,
      node.modelId && h.genericModelClassifications?.get(node.modelId),
      h.readyCloneIds?.has(node.id), h.failedCloneIds?.has(node.id)].join(":")).join(","),
    h.sharedCharacterCaptureElementIds?.join(",") ?? "",
    h.effectiveSelectedSharedCharacterElementId ?? "",
    h.isTransforming ? 1 : 0,
    (h.sharedCharacters ?? []).map(actor => [actor.runtimeKey, actor.placementHash, actor.label, actor.locked,
      actor.heldArtwork?.propNodeId, actor.heldArtwork?.side, actor.heldArtwork?.hash,
      h.sharedCharacterStatuses?.[actor.runtimeKey]].join(":")).join(","),
    h.selectedIds?.size ?? 0,
    [...(h.selectedIds ?? [])].sort().join(","),
    h.modelLibrary?.length ?? 0,
    h.genericModelClassifications?.size ?? 0,
    h.transformMode ?? "",
    h.actorDetailPreview?.shot ?? "",
    h.lineArtPreview ? 1 : 0,
    JSON.stringify(h.ltLineSettings),
    h.ltToneSettings?.mode, h.ltToneSettings?.type, h.ltToneSettings?.opacity,
    h.transparentInsert ? 1 : 0,
    h.outputScope?.settings ? [h.outputScope.settings.mode, h.outputScope.settings.nodeIds,
      h.outputScope.missingCount, h.outputScope.disabled, h.outputScope.error].join(":") : "",
    h.cameraFrameLocked ? 1 : 0,
    h.compositionGuideMode ?? "none",
    h.sceneBaseDocument?.background?.skyPresetId ?? "",
    h.sceneBaseDocument?.background?.mode ?? "",
    h.sceneBaseDocument?.background?.stageScenery ?? "plain",
    JSON.stringify(h.sceneBaseDocument?.lighting?.environment ?? null),
    h.ltExportAspectRatio ?? "",
    h.savedShots?.map(({ id, name, camera, dialogue, output }) =>
      [id, name, camera?.projection, camera?.fovDegrees, camera?.position, camera?.target, Boolean(camera),
        dialogue?.subject, dialogue?.firstOnLeft, JSON.stringify(dialogue?.actorKeys), output?.exportAspectRatio].join(":")).join(",") ?? "",
    h.outputPreview?.snapshot.phase, h.outputPreview?.snapshot.styleRequest, h.outputPreview?.unavailable,
    h.framingPreviews?.images.map(image => image.url).join(",") ?? "",
    h.shotThumbnails?.images.map(image => image.url + Number(image.stale)).join(",") ?? "",
    h.placementActive ? 1 : 0,
    h.placementSession?.phase ?? "",
    h.groundSelectionDisabledReason ?? "",
    h.focusSelectionDisabledReason ?? "",
    h.error ?? h.sixPassLtInsertUnavailableReason ?? "",
    h.readinessState?.phase ?? "",
    h.readinessState?.stage ?? "",
    h.readinessState?.selectedEngine ?? "",
  ].join("|");
}
