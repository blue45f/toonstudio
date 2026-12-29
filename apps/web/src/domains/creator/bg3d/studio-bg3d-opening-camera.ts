import { jsonStructuresEqual } from "../contracts/studio-bg3d-scene-document-primitives";
import { stageFramingAspectRatio } from "./studio-bg3d-camera-composition";
import { sameStudioBg3dNavigationView } from "./studio-bg3d-camera-navigation-history";
import type { StudioBg3dEditorHostBag } from "./studio-bg3d-editor-host-bag";
import { DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT } from "./studio-bg3d-scene-document";
import { readUneditedStudioStageView } from "./studio-bg3d-stage-import";
import { readStudioBg3dViewportMutationRevision } from "./studio-bg3d-viewport-mutation";

export type StudioBg3dOpeningCameraHost = Pick<StudioBg3dEditorHostBag, "operation" | "physicsRuntimeSourceRef" | "viewportApiRef"
  | "pendingInitialCameraRef" | "modalAssetSessionRef"> & Partial<Pick<StudioBg3dEditorHostBag,
    "initialScene" | "initialDataUrl" | "openedUnappliedDraft" | "cameraFrameLocked" | "cameraLensGestureBeforeViewRef"
    | "canUndo" | "canRedo" | "historyRef" | "historyCommandTimelineRef" | "sharedCharacters" | "sharedCharacterCaptureElementIds"
    | "liveSharedSceneSession" | "transparentInsert" | "cutCopy">> & {
      readonly cameraNavigation?: { readonly state: Pick<StudioBg3dEditorHostBag["cameraNavigation"]["state"],
        "activeShotId" | "restoring" | "count" | "mapOpen"> };
      readonly dollyZoom?: Pick<StudioBg3dEditorHostBag["dollyZoom"], "isActive">;
    };

function readEmptyView(h: StudioBg3dOpeningCameraHost, awaitingViewport = false) {
  const live = h.physicsRuntimeSourceRef.current;
  const { document } = live;
  const page = h.liveSharedSceneSession;
  const navigation = h.cameraNavigation?.state;
  const timeline = h.historyCommandTimelineRef?.current;
  const defaults = DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT;
  return readUneditedStudioStageView({
    viewportApiRef: h.viewportApiRef, pendingInitialCameraRef: h.pendingInitialCameraRef,
    isFresh: () => h.operation === "insert" && !h.initialScene && !h.initialDataUrl && !h.openedUnappliedDraft
      && !h.cameraFrameLocked && !h.cameraLensGestureBeforeViewRef?.current && !h.dollyZoom?.isActive()
      && (awaitingViewport || !h.pendingInitialCameraRef.current) && !document.activeShotId && !navigation?.activeShotId
      && !navigation?.restoring && !navigation?.mapOpen && (navigation?.count ?? 0) <= 1
      && !h.canUndo && !h.canRedo && !timeline?.canUndo && !timeline?.canRedo && !timeline?.cursor
      && (h.historyRef?.current.length ?? 0) <= 1
      && !h.sharedCharacters?.length && !h.sharedCharacterCaptureElementIds?.length
      && !page?.enteringElementId && !page?.enteringCast && !page?.castBlocked && !page?.omittedCharacterCount && !page?.characters?.length
      && !document.pinnedVersionedCut && !document.sceneRecipe && !document.attachments.length
      && !h.transparentInsert && !document.output.transparentBackground
      && jsonStructuresEqual(document.background, defaults.background)
      && sameStudioBg3dNavigationView(document.camera, defaults.camera, 0),
  }, live, true);
}

/** 첫 소품과 첫 인물이 내려받기 전부터 유지한 빈 장면의 구도만 사용한다. */
export function captureStudioBg3dOpeningCamera(h: StudioBg3dOpeningCameraHost, options?: { readonly allowFirstMount: true }) {
  const viewport = h.viewportApiRef.current;
  const session = h.modalAssetSessionRef.current;
  // 요소에서 작업실을 열면 렌더러가 궤도 컨트롤보다 먼저 준비될 수 있다.
  // 대기 중인 기본 구도도 readUneditedStudioStageView가 렌즈까지 대조한다.
  const awaitingViewport = !viewport && options?.allowFirstMount === true;
  if ((!viewport && !awaitingViewport) || !session || !readEmptyView(h, awaitingViewport)) return null;
  const live = h.physicsRuntimeSourceRef.current;
  const timeline = h.historyCommandTimelineRef?.current;
  // 첫 마운트에서 대기 구도를 한 번 적용한 경우까지만 허용한다.
  const revision = viewport ? readStudioBg3dViewportMutationRevision(viewport) : h.pendingInitialCameraRef.current ? 1 : 0;
  const historyRevision = timeline?.revision;
  const crop = stageFramingAspectRatio({ sceneBaseDocument: live.document, cutCopy: h.cutCopy });
  return (host: StudioBg3dOpeningCameraHost) => {
    const current = host.viewportApiRef.current;
    if (!current || host.modalAssetSessionRef.current !== session || host.physicsRuntimeSourceRef.current !== live
      || (viewport && current !== viewport) || readStudioBg3dViewportMutationRevision(current) !== revision
      || host.historyCommandTimelineRef?.current !== timeline || timeline?.revision !== historyRevision
      || stageFramingAspectRatio({ sceneBaseDocument: live.document, cutCopy: host.cutCopy }) !== crop) return null;
    const frame = readEmptyView(host);
    return frame && { frame, crop };
  };
}
