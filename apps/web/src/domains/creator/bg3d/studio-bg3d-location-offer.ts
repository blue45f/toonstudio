import { translateBilingualPair } from "@/shared/lib/i18n-bilingual-copy";
import { usesStudioBg3dSurfaceMaterialEditing } from "../contracts/studio-bg3d-material-dependencies";
import { copyStudioBg3dNavigationView, isFiniteStudioBg3dNavigationView, sameStudioBg3dNavigationView } from "./studio-bg3d-camera-navigation-history";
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
>>;
type Host = StudioBg3dLocationHost;
type Location = { readonly asset: StudioBg3dEnvironmentAsset; readonly cardId: string };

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

function currentRoom(h: Host, selected: ReadonlySet<string>) {
  if (selected?.size !== 1) return;
  const live = h.physicsRuntimeSourceRef?.current;
  const room = live?.customModels.find(model => selected.has(model.id));
  const location = room && locations.get(room.modelId);
  if (!location || !room || room.locked || h.frozenCut || h.sharedCharacters?.length || h.liveSharedSceneSession?.enteringElementId
    || h.sharedStageUpdateBlockedReason || live.primitives.length || live.customModels.length > 3) return;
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
  return { live, room, location };
}

function ready(h: Host) {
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

export function offerStudioBg3dLocationChange(h: Host): StudioBg3dLocationChange | undefined {
  const source = currentRoom(h, h.selectedIds);
  if (!source) return;
  const { live, room, location } = source;
  const cameraLocked = Boolean(h.cameraFrameLocked);
  const accepts = (id: string) => {
    const next = locations.get(id);
    return Boolean(next && next.cardId !== location.cardId && allowedCard(h, next));
  };
  return {
    key: JSON.stringify([live.revision, room.id, room.modelId, cameraLocked]),
    name: room.name || location.asset.name,
    actorCount: live.customModels.length - 1,
    cameraLocked,
    accepts,
    async replace(id, signal) {
      const destination = locations.get(id);
      const session = h.modalAssetSessionRef.current;
      const viewport = h.viewportApiRef.current;
      const cameraRevision = readStudioBg3dViewportMutationRevision(viewport);
      const ref = h.physicsRuntimeSourceRef;
      if (signal.aborted || !session || !destination || changing.has(ref) || !accepts(id)
        || !canSelectStudioBg3dBundledAsset(id) || !ready(h)) return false;
      const selection = h.selectedIdsRef.current;
      const view = copyStudioBg3dNavigationView(viewport?.readView() ?? h.pendingInitialCameraRef.current ?? live.document.camera);
      const backend = h.materialBackend, renderer = h.modelRenderer;
      const snapshot = () => JSON.stringify([h.cutWorkId, h.cutDocumentKey, h.sharedStageSessionScopeKey, h.operation,
        live.revision, live.customModels.map(model => [model.id, model.modelId, model.position, model.rotation, model.scale, model.name])]);
      const original = snapshot();
      const isCurrent = () => !signal.aborted && h.isModalAssetSessionCurrent(session) && h.modalAssetSessionRef.current === session
        && h.physicsRuntimeSourceRef === ref && ref.current === live && snapshot() === original
        && h.selectedIdsRef.current === selection && h.modelRenderer === renderer && h.materialBackend === backend
        && Boolean(h.cameraFrameLocked) === cameraLocked && h.viewportApiRef.current === viewport
        && readStudioBg3dViewportMutationRevision(viewport) === cameraRevision
        && sameStudioBg3dNavigationView(view, viewport?.readView() ?? h.pendingInitialCameraRef.current ?? live.document.camera)
        && ready(h) && accepts(id) && currentRoom(h, selection)?.room === room;
      if (!isFiniteStudioBg3dNavigationView(view) || !isCurrent()) return false;
      changing.add(ref);
      try {
        const { changeStudioBg3dLocation } = await import("./studio-bg3d-location-change");
        return isCurrent() && await changeStudioBg3dLocation(h, {
          live, room, destination: destination.asset, view, cameraLocked, session, signal, isCurrent,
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
