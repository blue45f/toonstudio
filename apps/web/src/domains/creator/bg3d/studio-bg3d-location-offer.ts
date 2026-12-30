import { translateBilingualPair } from "@/shared/lib/i18n-bilingual-copy";
import { usesStudioBg3dSurfaceMaterialEditing } from "../contracts/studio-bg3d-material-dependencies";
import { copyStudioBg3dNavigationView, isFiniteStudioBg3dNavigationView, isStillStudioBg3dNavigationView, sameStudioBg3dNavigationView } from "./studio-bg3d-camera-navigation-history";
import type { StudioBg3dEditorHostBag } from "./studio-bg3d-editor-host-bag";
import {
  canSelectStudioBg3dBundledAsset, getStudioBg3dBundledAssetKind, STUDIO_BG3D_ENVIRONMENT_ASSETS,
  STUDIO_BG3D_HERO_V1_ENTRIES, type StudioBg3dEnvironmentAsset,
} from "./studio-bg3d-environment-catalog";
import { isStudioBg3dPhysicsTransientPhase } from "./studio-bg3d-physics-ui";
import { isStudioBg3dSceneEditReady } from "./studio-bg3d-scene-edit-readiness";
import { protectedStageReplacementIds } from "./studio-bg3d-selected-model-replacement";
import { readStudioBg3dViewportMutationRevision } from "./studio-bg3d-viewport-mutation";
import { isStageDialogueActorHash } from "./studio-stage-dialogue-acting";
import { stageWebtoonActorForHash } from "./studio-stage-model-identity";
import { stageLiveSelectionIssue } from "./studio-stage-selection";
import type { StudioBg3dLocationChange } from "./useStudioBg3dLocationChange";

export type StudioBg3dLocationHost = Pick<StudioBg3dEditorHostBag,
  "open" | "operation" | "cutWorkId" | "cutDocumentKey" | "sharedStageSessionScopeKey" | "cameraFrameLocked"
  | "isRestoringScene" | "isCapturing" | "isTransforming" | "isUploadingModel" | "isBatchRenderingShots" | "isQuadView"
  | "applyingTemplateId" | "deletingModelId" | "physicsInteractionLocked" | "frozenCut" | "sharedStageUpdateBlockedReason"
  | "modelRenderer" | "materialBackend" | "isMaterialBackendCurrent" | "recoveryQuality" | "isModalAssetSessionCurrent"
  | "liveSharedSceneSession" | "sharedCharacters" | "selectedIds" | "readyCloneIds" | "failedCloneIds" | "modelLibrary"
  | "physicsRuntimeSourceRef" | "physicsPhaseRef" | "destructiveMutationGuardRef" | "sceneRestoreAbortRef" | "captureInFlightRef"
  | "cameraLensGestureBeforeViewRef" | "ltGradeDocumentGestureRef" | "modelImportAbortRef" | "measurementActiveRef"
  | "immersiveSceneActive" | "immersiveTransitionActive"
  | "surfaceSnapArmedRef" | "placementSessionRef" | "selectedIdsRef" | "modalAssetSessionRef" | "pendingInitialCameraRef"
  | "viewportApiRef" | "viewportHostRef" | "modelRootCacheRef" | "modelLoadPendingRef" | "genericModelClassifications"
  | "attachmentByStorageModelIdRef" | "storageModelIdByAttachmentIdRef" | "commitImmediateHistoryTransition"
  | "replaceCanonicalDocumentState" | "setSelectedIds" | "setRefTick" | "setError" | "setGenericModelSourceFormats"
> & Partial<Pick<StudioBg3dEditorHostBag,
  "smartPlacement" | "objectClipboard" | "materialEditor" | "glbTexturePaint" | "primitiveTexturePaint" | "sectionAuthoring" | "cameraNavigation"
  | "captureRef" | "sharedCharacterCaptureElementIds" | "sharedCharacterStatuses" | "includeSharedCharactersInCapture"
  | "sharedStageMutationKind" | "sharedStageResolution" | "sharedStageMaterializationKind" | "sceneRecoveryError"
  | "acquireSharedCharacterCaptureAuthority" | "verifySharedCharacterCaptureAuthority" | "historyCommandTimelineRef"
  | "effectiveSelectedSharedCharacterElementId" | "canAdmitSceneNodes" | "initialScene" | "initialDataUrl"
  | "canUndo" | "canRedo" | "transparentInsert"
>>;
type Host = StudioBg3dLocationHost;
type Location = { readonly asset: StudioBg3dEnvironmentAsset; readonly cardId: string };

export interface StudioBg3dInitialLocation {
  readonly key: string;
  readonly accepts: (modelId: string) => boolean;
  readonly place: (modelId: string, signal: AbortSignal) => Promise<boolean>;
}

// 복원 전용 ID·사용자 파일·소품은 후보가 아니다. 같은 장소의 모바일판과 원본은 카드 하나로 취급한다.
const locations = new Map<string, Location>();
for (const asset of STUDIO_BG3D_ENVIRONMENT_ASSETS) {
  if (getStudioBg3dBundledAssetKind(asset.id) !== "environment") continue;
  locations.set(asset.id, { asset, cardId: asset.id });
  const mobile = STUDIO_BG3D_HERO_V1_ENTRIES.find(entry => entry.desktopAsset.id === asset.id)?.mobileAsset;
  if (mobile && canSelectStudioBg3dBundledAsset(mobile.id)) locations.set(mobile.id, { asset: mobile, cardId: asset.id });
}

function allowedCard(h: Host, location: Location) {
  const card = locations.get(location.cardId)?.asset;
  const rows = h.modelLibrary.filter(row => row.id === location.cardId);
  const row = rows[0];
  return Boolean(card && rows.length === 1 && row?.source === "sample" && row.canUse
    && row.contentHash === card.sha256 && row.byteSize === card.byteSize && row.status === "catalog-ready");
}

/** 원고 인물은 로컬 모델로 바꾸지 않는다. 정확히 한 명을 그대로 담을 수 있는 연결만 받는다. */
function linkedActor(h: Host) {
  const session = h.liveSharedSceneSession;
  const actor = h.sharedCharacters?.[0];
  const original = session?.characters?.[0];
  const ids = h.sharedCharacterCaptureElementIds;
  const stage = h.sharedStageResolution;
  if (session?.castBlocked || session?.omittedCharacterCount || stage?.missingCharacterElementIds.length
    || stage?.replacedCharacterElementIds.length) return false;
  if (!actor) return original || session?.enteringElementId || ids?.length || stage?.linkedCharacterElementIds.length ? false : undefined;
  if (!original || !session || session.characters.length !== 1 || h.sharedCharacters.length !== 1
    || session.enteringElementId && session.enteringElementId !== actor.elementId
    || original.locked || actor.locked || original.elementId !== actor.elementId || original.scene !== actor.scene
    || original.runtimeKey !== actor.runtimeKey || original.modelRuntimeKey !== actor.modelRuntimeKey
    || original.sourceHash !== actor.sourceHash || actor.compatibility.previewOmissions.length
    || !h.includeSharedCharactersInCapture || ids?.length !== 1 || ids[0] !== actor.elementId
    || h.sharedCharacterStatuses?.[actor.runtimeKey] !== "ready" || h.sceneRecoveryError
    || h.sharedStageMaterializationKind !== "editable-lt-bundle") return false;
  if (h.sharedStageMutationKind === "refresh") {
    if (!stage || (stage.phase !== "ready" && stage.phase !== "live-update")
      || stage.linkedCharacterElementIds.length !== 1 || stage.linkedCharacterElementIds[0] !== actor.elementId) return false;
  } else if (h.sharedStageMutationKind !== "connect" || stage?.linkedCharacterElementIds.length
    || stage && stage.phase !== "unlinked" && stage.phase !== "ready") return false;
  return actor;
}

function currentRoom(h: Host, selected: ReadonlySet<string>) {
  if (selected?.size !== 1) return;
  const live = h.physicsRuntimeSourceRef?.current;
  const room = live?.customModels.find(model => selected.has(model.id));
  const location = room && locations.get(room.modelId);
  if (!location || !room || room.locked || h.frozenCut
    || h.sharedStageUpdateBlockedReason || live.primitives.length || live.customModels.length > 3) return;
  const linked = linkedActor(h);
  if (linked === false || linked && live.customModels.length !== 1) return;
  const attachment = h.attachmentByStorageModelIdRef.current.get(room.modelId);
  if (!attachment || attachment.source !== "bundled" || attachment.hash !== location.asset.sha256
    || usesStudioBg3dSurfaceMaterialEditing(live.document.materialEditing, room, attachment.hash)
    || protectedStageReplacementIds(live, true).has(room.id) || !allowedCard(h, location)) return;

  // 한 공간의 독립 인물만 자동으로 이동한다. 고정 소품이나 다른 공간을 가릴 수 있으면 일반 추가를 유지한다.
  const ids = new Set<string>();
  for (const model of live.customModels) {
    const bound = h.attachmentByStorageModelIdRef.current.get(model.modelId);
    const node = live.document.nodes.find(item => item.id === model.id);
    if (!bound || h.storageModelIdByAttachmentIdRef.current.get(bound.id) !== model.modelId
      || node && (node.kind !== "model" || node.attachmentId !== bound.id || node.locked || node.parentId || node.linkedSourceId)
      || !h.readyCloneIds.has(model.id) || h.failedCloneIds.has(model.id)
      || model.parentId || model.linkedSourceId || model.handGrip || model.animation
      || model.constraints?.enabled || model.componentRef || model.visible === false
      || model !== room && !isStageDialogueActorHash(bound.hash) && !stageWebtoonActorForHash(bound.hash)) return;
    ids.add(model.id);
  }
  if (stageLiveSelectionIssue(live, ids)) return;
  return { live, room, location, linked };
}

/** 빈 장면에는 원고 연결 한 개만 허용한다. 전송 중인 상대역이나 남아 있는 문서 노드는 덮지 않는다. */
function emptyRoom(h: Host, selected: ReadonlySet<string>) {
  const live = h.physicsRuntimeSourceRef?.current;
  if (!live || selected?.size !== 0 || live.primitives.length || live.customModels.length
    || live.document.nodes.length || live.document.attachments.length || h.frozenCut || h.sharedStageUpdateBlockedReason
    || h.liveSharedSceneSession?.enteringCast?.guests.length || !h.canAdmitSceneNodes) return;
  const linked = linkedActor(h);
  if (!linked || h.effectiveSelectedSharedCharacterElementId != null
    && h.effectiveSelectedSharedCharacterElementId !== linked.elementId) return;
  return { live, linked, room: undefined, location: undefined };
}

export function isStudioBg3dModelChangeReady(h: Host) {
  return isStudioBg3dSceneEditReady(h) && h.isMaterialBackendCurrent() && !h.isCapturing && !h.isTransforming
    && !h.isUploadingModel && !h.isBatchRenderingShots && !h.isQuadView && !h.applyingTemplateId && !h.deletingModelId
    && !h.physicsInteractionLocked && !isStudioBg3dPhysicsTransientPhase(h.physicsPhaseRef.current)
    && !h.destructiveMutationGuardRef.current.blocksClose && !h.sceneRestoreAbortRef.current && !h.captureInFlightRef.current
    // 이전 장면으로 예약된 렌즈·보정 이력이 교체 뒤에 적용되지 않게 한다.
    && !h.cameraLensGestureBeforeViewRef.current && !h.ltGradeDocumentGestureRef?.current && !h.cameraNavigation?.state.restoring
    && !h.modelImportAbortRef.current && !h.measurementActiveRef.current && !h.immersiveSceneActive && !h.immersiveTransitionActive
    && !h.objectClipboard?.isBusy() && !h.sectionAuthoring?.busy && !h.glbTexturePaint?.paintActive && !h.primitiveTexturePaint?.paintActive
    && (!h.materialEditor || h.materialEditor.mode === "none")
    && !h.surfaceSnapArmedRef.current && !h.smartPlacement?.active && h.placementSessionRef.current.phase !== "preview";
}

const changing = new WeakSet<Host["physicsRuntimeSourceRef"]>();

/** 첫 장소를 받는 중에 초기 구도가 뒤늦게 끼어들지 않게 한다. */
export function readStudioBg3dOpeningActor(h: Host) {
  if (h.operation !== "insert" || !h.liveSharedSceneSession?.enteringElementId
    || changing.has(h.physicsRuntimeSourceRef) || !isStudioBg3dModelChangeReady(h)) return;
  return emptyRoom(h, h.selectedIdsRef.current)?.linked;
}

export function offerStudioBg3dInitialLocation(h: Host): StudioBg3dInitialLocation | undefined {
  const source = emptyRoom(h, h.selectedIds);
  return source && locationOperation(h, source);
}

export function offerStudioBg3dLocationChange(h: Host): StudioBg3dLocationChange | undefined {
  const source = currentRoom(h, h.selectedIds);
  if (!source) return;
  const { key, accepts, place } = locationOperation(h, source);
  return {
    key, accepts, replace: place, name: source.room.name || source.location.asset.name,
    actorCount: source.linked ? 1 : source.live.customModels.length - 1,
    keepLinkedActor: Boolean(source.linked), cameraLocked: Boolean(h.cameraFrameLocked),
  };
}

export interface StudioBg3dLocationAlignment {
  readonly key: string;
  readonly move: (signal: AbortSignal) => Promise<boolean>;
}

/** 한 인물과 한 장소인 경우에만 배경을 옮긴다. 선택 표식은 그대로 둔다. */
export function offerStudioBg3dLocationAlignment(h: Host): StudioBg3dLocationAlignment | undefined {
  const models = h.physicsRuntimeSourceRef?.current?.customModels;
  const model = models?.[0];
  if (!model || models.length !== 1 || h.sharedCharacters?.length !== 1) return;
  const source = currentRoom(h, new Set([model.id]));
  if (!source?.linked) return;
  const { linked } = source;
  const action = locationOperation(h, source, true);
  return {
    key: JSON.stringify([h.cutWorkId, h.cutDocumentKey, linked.runtimeKey, linked.placementHash,
      model.id, model.modelId, model.position, model.rotation, model.scale]),
    move: signal => action.place(model.modelId, signal),
  };
}

type LocationTarget = NonNullable<ReturnType<typeof currentRoom | typeof emptyRoom>>;

function locationOperation(h: Host, source: LocationTarget, realign = false): StudioBg3dInitialLocation {
  const { live, room, location, linked } = source;
  const cameraLocked = Boolean(h.cameraFrameLocked);
  const mutation = h.sharedStageMutationKind;
  const selectedActor = h.effectiveSelectedSharedCharacterElementId;
  const actorKey = linked && [linked.elementId, linked.runtimeKey, linked.placementHash, mutation, selectedActor];
  const accepts = (id: string) => {
    const next = locations.get(id);
    if (!next || !allowedCard(h, next)) return false;
    return realign ? !!linked && id === room?.modelId : next.cardId !== location?.cardId;
  };
  return {
    key: JSON.stringify([live.revision, room?.id, room?.modelId, cameraLocked, actorKey]),
    accepts,
    async place(id, signal) {
      const destination = locations.get(id);
      const session = h.modalAssetSessionRef.current;
      const viewport = h.viewportApiRef.current;
      const cameraRevision = readStudioBg3dViewportMutationRevision(viewport);
      const ref = h.physicsRuntimeSourceRef;
      if (signal.aborted || !session || !destination || changing.has(ref) || !accepts(id)
        || !canSelectStudioBg3dBundledAsset(id) || !isStudioBg3dModelChangeReady(h)) return false;
      const selection = h.selectedIdsRef.current;
      const currentView = viewport?.readView();
      const authority = linked && h.acquireSharedCharacterCaptureAuthority?.();
      if (linked && (!currentView || !authority?.ok || !h.historyCommandTimelineRef)) return false;
      const lease = authority?.ok ? authority.lease : undefined;
      const timeline = h.historyCommandTimelineRef?.current;
      const revision = timeline?.revision;
      const pageSession = h.liveSharedSceneSession;
      const currentLink = () => {
        const now = room ? currentRoom(h, realign ? new Set([room.id]) : selection) : emptyRoom(h, selection);
        if (!now || now.room !== room) return false;
        if (!linked) return !now.linked;
        const identity = lease?.snapshot.expectedCharacters[0];
        return Boolean(lease && now.linked && now.linked.scene === linked.scene && h.liveSharedSceneSession === pageSession
          && now.linked.runtimeKey === linked.runtimeKey && now.linked.placementHash === linked.placementHash
          && now.linked.elementId === linked.elementId && h.sharedStageMutationKind === mutation
          && selectedActor === h.effectiveSelectedSharedCharacterElementId
          && timeline === h.historyCommandTimelineRef?.current && timeline?.revision === revision
          && lease.captureElementIds.length === 1 && lease.captureElementIds[0] === linked.elementId
          && lease.snapshot.expectedCharacters.length === 1 && identity?.elementId === linked.elementId
          && identity.placementHash === linked.placementHash && identity.modelRuntimeKey === linked.modelRuntimeKey
          && identity.sourceHash === linked.sourceHash && identity.runtimeKey === linked.runtimeKey
          && h.verifySharedCharacterCaptureAuthority?.(lease, "receipt")?.ok);
      };
      const view = copyStudioBg3dNavigationView(currentView ?? h.pendingInitialCameraRef.current ?? live.document.camera);
      const sameView = () => {
        const observed = viewport?.readView();
        if (linked) return !!observed && isStillStudioBg3dNavigationView(view, observed);
        return sameStudioBg3dNavigationView(view, observed ?? h.pendingInitialCameraRef.current ?? live.document.camera);
      };
      const backend = h.materialBackend, renderer = h.modelRenderer;
      const snapshot = () => JSON.stringify([h.cutWorkId, h.cutDocumentKey, h.sharedStageSessionScopeKey, h.operation,
        live.revision, live.customModels.map(model => [model.id, model.modelId, model.position, model.rotation, model.scale, model.name])]);
      const original = snapshot();
      const isCurrent = () => !signal.aborted && h.isModalAssetSessionCurrent(session) && h.modalAssetSessionRef.current === session
        && h.physicsRuntimeSourceRef === ref && ref.current === live && snapshot() === original
        && h.selectedIdsRef.current === selection && h.modelRenderer === renderer && h.materialBackend === backend
        && Boolean(h.cameraFrameLocked) === cameraLocked && h.viewportApiRef.current === viewport
        && readStudioBg3dViewportMutationRevision(viewport) === cameraRevision
        && sameView()
        && isStudioBg3dModelChangeReady(h) && accepts(id) && currentLink();
      if (!isFiniteStudioBg3dNavigationView(view) || !isCurrent() || !room && !h.canAdmitSceneNodes?.(1)) return false;
      changing.add(ref);
      try {
        const { changeStudioBg3dLocation } = await import("./studio-bg3d-location-change");
        return isCurrent() && await changeStudioBg3dLocation(h, {
          live, room, destination: destination.asset, view, linked, cameraLocked: cameraLocked || !!linked, session, signal, isCurrent, realign,
        });
      } catch {
        if (isCurrent()) h.setError(translateBilingualPair("StudioBg3dLocationChange",
          "장소의 원본이나 인물의 발 위치를 확인할 수 없어 원래 장면을 유지했어요.",
          "The location or actor marks could not be verified. The scene is unchanged."));
        return false;
      } finally {
        changing.delete(ref);
      }
    },
  };
}
