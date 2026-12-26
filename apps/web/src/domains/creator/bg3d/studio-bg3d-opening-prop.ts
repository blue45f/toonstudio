import { Euler, Vector3, type Object3D } from "three";
import { jsonStructuresEqual } from "../contracts/studio-bg3d-scene-document-primitives";
import type { BgCustomModelInstance } from "../workspace/background-3d-model";
import type { StudioBg3dPlacementPreviewAsset } from "./StudioBg3dSceneNodes";
import { stageFramingAspectRatio } from "./studio-bg3d-camera-composition";
import { fitStudioBg3dCameraToBounds } from "./studio-bg3d-camera-framing";
import { isFiniteStudioBg3dNavigationView, sameStudioBg3dNavigationView } from "./studio-bg3d-camera-navigation-history";
import type { StudioBg3dEditorHostBag } from "./studio-bg3d-editor-host-bag";
import { frameStudioBg3dPlacedEnvironmentCamera } from "./studio-bg3d-environment-camera";
import { canSelectStudioBg3dBundledAsset, getStudioBg3dEnvironmentAsset } from "./studio-bg3d-environment-catalog";
import { DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT, type StudioBg3dModelAttachment } from "./studio-bg3d-scene-document";
import { readUneditedStudioStageView } from "./studio-bg3d-stage-import";
import { readStudioBg3dViewportMutationRevision } from "./studio-bg3d-viewport-mutation";

type Host = Pick<StudioBg3dEditorHostBag, "operation" | "physicsRuntimeSourceRef" | "viewportApiRef"
  | "pendingInitialCameraRef" | "modalAssetSessionRef"> & Partial<Pick<StudioBg3dEditorHostBag,
    "initialScene" | "initialDataUrl" | "openedUnappliedDraft" | "cameraFrameLocked" | "cameraLensGestureBeforeViewRef"
    | "canUndo" | "canRedo" | "historyRef" | "historyCommandTimelineRef" | "sharedCharacters" | "sharedCharacterCaptureElementIds"
    | "liveSharedSceneSession" | "transparentInsert" | "cutCopy">> & {
      readonly cameraNavigation?: { readonly state: Pick<StudioBg3dEditorHostBag["cameraNavigation"]["state"],
        "activeShotId" | "restoring" | "count" | "mapOpen"> };
      readonly dollyZoom?: Pick<StudioBg3dEditorHostBag["dollyZoom"], "isActive">;
    };

function readEmptyView(h: Host) {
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
      && !h.pendingInitialCameraRef.current && !document.activeShotId && !navigation?.activeShotId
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

/** 내려받기 시작부터 배치 확정까지 사용자가 유지한 빈 장면에서만 구도를 제안한다. */
export function captureStudioBg3dOpeningProp(h: Host, id: string) {
  const asset = getStudioBg3dEnvironmentAsset(id);
  if (asset?.kind !== "prop" || asset.id !== id || !canSelectStudioBg3dBundledAsset(id)) return null;
  const viewport = h.viewportApiRef.current;
  const session = h.modalAssetSessionRef.current;
  if (!viewport || !session || !readEmptyView(h)) return null;
  const live = h.physicsRuntimeSourceRef.current;
  const timeline = h.historyCommandTimelineRef?.current;
  const revision = readStudioBg3dViewportMutationRevision(viewport);
  const historyRevision = timeline?.revision;
  const crop = stageFramingAspectRatio({ sceneBaseDocument: live.document, cutCopy: h.cutCopy });
  return (host: Host, preview: StudioBg3dPlacementPreviewAsset, model: BgCustomModelInstance,
    root: Object3D | undefined, attachment: Pick<StudioBg3dModelAttachment, "source" | "hash" | "byteSize">) => {
    if (!root || model.modelId !== id || preview.modelId !== id || attachment.source !== "bundled"
      || attachment.hash !== asset.sha256 || attachment.byteSize !== asset.byteSize
      || host.modalAssetSessionRef.current !== session || host.physicsRuntimeSourceRef.current !== live
      || host.viewportApiRef.current !== viewport || readStudioBg3dViewportMutationRevision(viewport) !== revision
      || host.historyCommandTimelineRef?.current !== timeline || timeline?.revision !== historyRevision
      || stageFramingAspectRatio({ sceneBaseDocument: live.document, cutCopy: host.cutCopy }) !== crop) return null;
    const frame = readEmptyView(host);
    if (!frame) return null;

    // 고스트는 이미 미터 환산을 마쳤다. 배치 중 조절한 배율만 더하고, 소품과 함께 구도를
    // 회전시켜 대각선으로 놓아도 축 정렬 경계의 빈 모서리 때문에 멀어지지 않게 한다.
    const camera = frameStudioBg3dPlacedEnvironmentCamera(asset.camera, frame.view, {
      position: [0, 0, 0], rotation: [0, 0, 0], scale: model.scale,
    }, root);
    if (!camera) return null;
    const [x, y, z] = preview.localInsertionPoint;
    const [w, height, depth] = preview.size;
    const scale = new Vector3(...model.scale).divide(new Vector3(...(preview.instanceScale ?? [1, 1, 1])));
    const local = fitStudioBg3dCameraToBounds({
      camera, viewportAspect: frame.viewportAspect, exportAspectRatio: crop, minimumRadius: 0.02,
      bounds: {
        min: new Vector3(x - w / 2, y, z - depth / 2).multiply(scale).toArray(),
        max: new Vector3(x + w / 2, y + height, z + depth / 2).multiply(scale).toArray(),
      },
    });
    if (!local) return null;
    const rotation = new Euler(...model.rotation);
    const origin = new Vector3(...model.position);
    const world = (point: readonly [number, number, number]) => new Vector3(...point).applyEuler(rotation).add(origin).toArray();
    const after = {
      ...local, position: world(local.position), target: world(local.target),
      up: new Vector3(...(local.up ?? [0, 1, 0])).applyEuler(rotation).toArray(),
    };
    return isFiniteStudioBg3dNavigationView(after) ? { before: live.document.camera, after } : null;
  };
}
