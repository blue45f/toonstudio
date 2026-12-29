import { Vector3 } from "three";

import { jsonStructuresEqual } from "../contracts/studio-bg3d-scene-document-primitives";
import { readStudioBg3dObjectWorldBounds } from "./studio-bg3d-camera-application";
import { stageFramingAspectRatio } from "./studio-bg3d-camera-composition";
import { fitStudioBg3dCameraToBounds, type FitStudioBg3dCameraToBoundsInput } from "./studio-bg3d-camera-framing";
import { STAGE_CAMERA_LENS_SPECS } from "./studio-bg3d-camera-matrix";
import { isStillStudioBg3dNavigationView, sameStudioBg3dNavigationView } from "./studio-bg3d-camera-navigation-history";
import { readStudioBg3dSelectionBounds } from "./studio-bg3d-camera-selection";
import { mountedLinkedStageActor } from "./studio-bg3d-location-linked-actor";
import { DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT } from "./studio-bg3d-scene-document";
import { readStudioBg3dTemplateStaticModelWorldBounds } from "./studio-bg3d-template-organizer-bounds";
import { readStudioBg3dViewportMutationRevision } from "./studio-bg3d-viewport-mutation";
import type { StudioStageInitialCamera } from "./studio-bg3d-stage-import";
import type { StudioStageActorCatalogEntry } from "./studio-stage-actor-catalog";
import type { FloorPropHost } from "./studio-stage-floor-prop-arrival";

const standardFov = STAGE_CAMERA_LENS_SPECS.find(lens => lens.id === "standard")?.fovDeg;
const surfaceElevation = 12 * Math.PI / 180;

/** 처음 잡은 전신 구도에서만 책상 상판과 벤치 좌판이 보이도록 시점을 살짝 높인다. */
function fitFloorProp(entry: StudioStageActorCatalogEntry, input: FitStudioBg3dCameraToBoundsInput) {
  const fitted = fitStudioBg3dCameraToBounds(input);
  const { camera, bounds } = input;
  if (!fitted || (entry.id !== "stage-prop-school-desk" && entry.id !== "stage-prop-neon-bench")
    || standardFov === undefined || camera.orthographicHeight !== undefined || !sameStudioBg3dNavigationView(camera, {
      ...DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT.camera,
      position: camera.position, target: camera.target, fovDegrees: standardFov,
    }, 0)) return fitted;

  const target = new Vector3(...fitted.target);
  const direction = new Vector3(...fitted.position).sub(target);
  const distance = direction.length();
  direction.normalize();
  if (Math.abs(direction.y) > Math.sin(2 * Math.PI / 180)) return fitted;
  const raised = new Vector3(direction.x, 0, direction.z).setLength(Math.cos(surfaceElevation));
  raised.y = Math.sin(surfaceElevation);

  // 좌우 방향은 그대로다. 여덟 모서리 중 카메라에 가장 많이 다가오는 거리만큼
  // 물러나면 좁은 세로 컷에서도 인물과 가구의 가로 여백이 줄지 않는다.
  const delta = raised.clone().sub(direction);
  const half = new Vector3(...bounds.max).sub(new Vector3(...bounds.min)).multiplyScalar(0.5);
  const approach = half.x * Math.abs(delta.x) + half.y * Math.abs(delta.y) + half.z * Math.abs(delta.z);
  return fitStudioBg3dCameraToBounds({
    ...input, camera: { ...camera, position: target.addScaledVector(raised, distance).toArray(), target: fitted.target },
    minDistance: distance + approach,
  }) ?? fitted;
}

/** 내려받기 전의 미편집 구도만 맡는다. 구도가 바뀌어도 가구 자체는 그대로 놓는다. */
export function captureArrivingFloorPropCamera(h: FloorPropHost, entry: StudioStageActorCatalogEntry): StudioStageInitialCamera | undefined {
  const viewport = h.viewportApiRef?.current;
  const scene = h.physicsRuntimeSourceRef?.current;
  const timeline = h.historyCommandTimelineRef?.current;
  const actor = h.sharedCharacters?.[0];
  if (!entry.besideCast || !viewport || !scene?.document?.camera || !timeline || !actor?.sourceHash || actor.locked) return;
  const baseline = timeline.readState();
  const { document } = baseline;
  if (baseline.primitives.length || baseline.customModels.length || baseline.sharedPlacement
    || !jsonStructuresEqual({ ...document, camera: scene.document.camera }, scene.document)
    || document.activeShotId || document.shots?.length || document.pinnedVersionedCut
    || document.sceneRecipe || document.nodes.length || document.attachments.length) return;
  const linked = { elementId: actor.elementId, sourceHash: actor.sourceHash, placementHash: actor.placementHash };
  const root = mountedLinkedStageActor(h, linked);
  const frame = viewport.readFramingState?.();
  const opening = h.readOpeningCamera?.();
  if (!root || !frame || (h.readOpeningCamera && !opening)
    || !isStillStudioBg3dNavigationView(document.camera, frame.view)
    || !isStillStudioBg3dNavigationView(scene.document.camera, frame.view)
    || !isStillStudioBg3dNavigationView(frame.view, opening ?? DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT.camera)) return;

  const page = h.liveSharedSceneSession;
  const revision = readStudioBg3dViewportMutationRevision(viewport);
  const historyRevision = timeline.revision;
  const readCrop = () => stageFramingAspectRatio({ sceneBaseDocument: document, cutCopy: h.cutCopy });
  const crop = readCrop();
  const untouched = () => {
    const navigation = h.cameraNavigation?.state;
    return h.operation === "insert" && !h.initialScene && !h.initialDataUrl && !h.openedUnappliedDraft
      && !h.cameraFrameLocked && !h.cameraLensGestureBeforeViewRef?.current && !h.dollyZoom?.isActive()
      && !h.pendingInitialCameraRef?.current && !navigation?.activeShotId && !navigation?.restoring
      && !navigation?.mapOpen && (navigation?.count ?? 0) <= 1
      && !h.canUndo && !h.canRedo && !timeline.canUndo && !timeline.canRedo && timeline.cursor === 0
      && h.historyCommandTimelineRef?.current === timeline && timeline.revision === historyRevision
      && h.liveSharedSceneSession === page && h.physicsRuntimeSourceRef?.current === scene
      && h.viewportApiRef?.current === viewport && readStudioBg3dViewportMutationRevision(viewport) === revision
      && readCrop() === crop && h.sharedCharacters?.length === 1 && h.sharedCharacters[0].placementHash === linked.placementHash;
  };
  if (!untouched()) return;
  return {
    ...frame.view,
    fitArrivingFloorProp(model, cached, current) {
      if (!untouched() || !isStillStudioBg3dNavigationView(current.view, frame.view)
        || cached.record.contentHash !== "sha256:" + entry.sha256 || cached.record.byteSize !== entry.byteLength
        || mountedLinkedStageActor(h, linked) !== root) return null;
      // 이 시점에는 가구 복제본이 아직 없다. 원본 루트에 최종 배치 변환을 한 번만 적용해 잰다.
      const person = readStudioBg3dObjectWorldBounds(root, { visibleOnly: true });
      const prop = readStudioBg3dTemplateStaticModelWorldBounds(cached.root, model);
      const bounds = readStudioBg3dSelectionBounds([person, prop], value => value);
      if (!bounds) return null;
      return fitFloorProp(entry, {
        camera: current.view, bounds, viewportAspect: current.viewportAspect, exportAspectRatio: crop,
        orthographicFrustumAtZoomOne: current.orthographicFrustumAtZoomOne, padding: 1.12, minimumRadius: 0.02,
      });
    },
  };
}
