import { Box3, Matrix4, OrthographicCamera, PerspectiveCamera, Vector3 } from "three";
import type { OrbitControls } from "three/addons/controls/OrbitControls.js";

import type { CompositionCameraSnapshot } from "../ai/studio-composition-generation-brief";
import { cameraPresetDirection } from "./perspective/studio-mannequin-camera-presets";
import type { StudioMannequinVec3 } from "./studio-mannequin-model";
import { fitStudioMannequinCameraToBounds, type StudioMannequinBoundsFrame } from "./studio-mannequin-camera-framing";
import type { StudioMannequinSceneFigure } from "./studio-mannequin-scene-figure";
import { captureDrawingPair } from "./studio-mannequin-stage-descriptor";
import type { MannequinStageSource } from "./studio-mannequin-stage-handoff";

export function fitMannequinView(
  camera: PerspectiveCamera | OrthographicCamera, target: Vector3, box: Box3,
  direction: StudioMannequinVec3 | undefined, onlyIfClipped: boolean,
  fovDeg: number, aspect: number, minDistance = 0.5,
) {
  if (box.isEmpty() || (onlyIfClipped && studioMannequinBoundsFitCamera(camera, box))) return null;
  const current = camera.position.clone().sub(target);
  return fitStudioMannequinCameraToBounds({
    bounds: { min: box.min.toArray(), max: box.max.toArray() },
    viewDirection: direction ?? (current.lengthSq() > 1e-9 ? current.toArray() : cameraPresetDirection("home")),
    fovDeg, aspect, minDistance,
  });
}

/** 전신 구도를 계산할 때와 같은 월드 좌표를 장면에 넘긴다. */
export function readMannequinStageFigures(
  figures: readonly StudioMannequinSceneFigure[], palette: MannequinStageSource["palette"],
  camera: PerspectiveCamera | OrthographicCamera, target: Vector3, fovDegrees: number, framed: boolean,
): MannequinStageSource {
  for (const figure of figures) figure.root.updateMatrixWorld(true);
  const drawings = captureDrawingPair(figures);
  const bodies = figures.map((figure, index) => ({ meshes: figure.bodyMeshes(), figure: drawings[index] }));
  const bounds = framed ? readStudioMannequinFramingBounds(figures, null).box : undefined;
  return { bodies, palette, view: readMannequinStageView(camera, target, fovDegrees, bounds) };
}

/** 화면의 위쪽을 보존한다. 정수직에서 월드 Y축으로 시점을 재구성하면 좌우가 뒤집힐 수 있다. */
export function readMannequinStageView(
  camera: PerspectiveCamera | OrthographicCamera, target: Vector3, fovDegrees: number, fullBodyBounds?: Box3,
): MannequinStageSource["view"] {
  const height = camera instanceof OrthographicCamera ? camera.top - camera.bottom : undefined;
  const aspect = camera instanceof OrthographicCamera
    ? (camera.right - camera.left) / (camera.top - camera.bottom) : camera.aspect;
  // 가로로 긴 작업창에서 전신 자동 구도를 쓸 때만 양옆의 빈 공간을 덜어 낸다.
  // 카메라를 직접 맞추거나 얼굴을 확대한 경우에는 원본 화면 전체를 전달한다.
  let framedAspect = aspect;
  if (fullBodyBounds && !fullBodyBounds.isEmpty()) {
    const projected = screenBounds(camera, fullBodyBounds);
    const edge = Math.max(Math.abs(projected.min.x), Math.abs(projected.max.x));
    if (edge > 0 && edge < 1 && projected.min.z >= -1 && projected.max.z <= 1) {
      framedAspect *= Math.min(1, edge / 0.88);
    }
  }
  const ray = target.clone().sub(camera.position).normalize();
  const up = Math.abs(ray.dot(camera.up)) > 0.9999
    ? new Vector3(0, 1, 0).applyQuaternion(camera.quaternion) : camera.up;
  return {
    position: camera.position.toArray(), target: target.toArray(), fovDegrees,
    sourceFrame: {
      aspect: framedAspect, projection: height === undefined ? "perspective" : "orthographic",
      zoom: camera.zoom, nearClip: camera.near, up: up.toArray(),
      ...(height === undefined ? {} : { orthographicHeight: height }),
    },
  };
}

/** 선택한 얼굴은 머리의 실제 위치와 바라보는 방향을 쓴다. 나머지 구도는 모든 인물을 담는다. */
export function readStudioMannequinFramingBounds(
  figures: readonly Pick<StudioMannequinSceneFigure, "bodyMeshes">[],
  portrait: Pick<StudioMannequinSceneFigure, "joints" | "bodyMeshes" | "spec"> | null,
) {
  const box = new Box3();
  const head = portrait?.joints().get("head");
  if (portrait && head) {
    for (const mesh of portrait.bodyMeshes()) {
      if (mesh.parent === head) box.expandByObject(mesh);
    }
    if (box.isEmpty()) {
      // 반입한 스킨은 제어 관절의 자식이 아니다. 매 프레임 정점을 읽지 않고 정규화한 머리 관절을 기준으로 잡는다.
      const unit = portrait.spec().headUnit;
      box.setFromCenterAndSize(new Vector3(0, 0.4 * unit, 0), new Vector3(unit, 1.3 * unit, unit));
      box.applyMatrix4(head.matrixWorld);
    }
    // 눈이 화면 중앙보다 조금 위에 오도록 턱 아래에 목과 어깨가 보일 여유를 둔다.
    box.min.y -= (box.max.y - box.min.y) * 0.28;
    const { x, y, z } = head.getWorldDirection(new Vector3());
    return { box, faceDirection: [x, y, z] as const };
  }
  for (const figure of figures) {
    for (const mesh of figure.bodyMeshes()) box.expandByObject(mesh);
  }
  return { box, faceDirection: null };
}

/** 화면, 캡처와 장면 배치가 동일한 타깃을 쓰도록 두 투영과 조작기를 함께 맞춘다. */
export function applyStudioMannequinCameraFrame(
  frame: StudioMannequinBoundsFrame,
  perspective: PerspectiveCamera,
  orthographic: OrthographicCamera,
  target: Vector3,
  controls: OrbitControls | null,
) {
  target.set(...frame.target);
  for (const camera of [perspective, orthographic]) {
    camera.position.set(...frame.position);
    camera.lookAt(target);
  }
  orthographic.zoom = 1;
  if (controls) {
    // 좁은 세로 화면에서 망원으로 두 인물을 잡을 때 기본 거리 제한으로 잘리지 않게 한다.
    controls.maxDistance = Math.max(12, frame.distance);
    controls.target.copy(target);
    controls.update();
  }
}

export function updateMannequinOrthographicFrustum(
  camera: OrthographicCamera, target: Vector3, fovDegrees: number, aspect: number,
): void {
  const distance = camera.position.distanceTo(target);
  const halfHeight = Math.max(0.2, distance * Math.tan(fovDegrees * Math.PI / 360));
  const halfWidth = halfHeight * aspect;
  camera.left = -halfWidth;
  camera.right = halfWidth;
  camera.top = halfHeight;
  camera.bottom = -halfHeight;
  camera.updateProjectionMatrix();
}

/** 각도만으로 복원할 수 없는 손 이동·확대와 조작기의 중심을 화면 좌표가 아닌 월드 좌표로 보관한다. */
export function captureMannequinStoryboardCamera(
  camera: PerspectiveCamera | OrthographicCamera, target: Vector3,
  perspective: PerspectiveCamera, orthographic: OrthographicCamera,
) {
  const frame: StudioMannequinBoundsFrame = {
    position: camera.position.toArray(), target: target.toArray(), distance: camera.position.distanceTo(target),
  };
  const fov = perspective.fov;
  const zoom = camera.zoom;
  return (controls: OrbitControls | null) => {
    perspective.fov = fov;
    applyStudioMannequinCameraFrame(frame, perspective, orthographic, target, controls);
    camera.zoom = zoom;
    perspective.updateProjectionMatrix();
    updateMannequinOrthographicFrustum(orthographic, target, fov, perspective.aspect);
  };
}

function screenBounds(camera: PerspectiveCamera | OrthographicCamera, bounds: Box3): Box3 {
  camera.updateWorldMatrix(true, false);
  const projection = new Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
  return bounds.clone().applyMatrix4(projection);
}

/** 월드 경계 여덟 꼭짓점이 현재 카메라의 가로·세로·깊이 안에 모두 들어오는지 확인한다. */
export function studioMannequinBoundsFitCamera(camera: PerspectiveCamera | OrthographicCamera, bounds: Box3): boolean {
  const screen = screenBounds(camera, bounds);
  return screen.min.x >= -1 && screen.max.x <= 1 && screen.min.y >= -1 && screen.max.y <= 1
    && screen.min.z >= -1 && screen.max.z <= 1;
}

/** 원고 PNG를 그리는 카메라의 방향과 투영을 읽는다. 직교 카메라에는 화각이 없다. */
export function readStudioMannequinCaptureCamera(
  camera: PerspectiveCamera | OrthographicCamera,
  fullBody: boolean,
): CompositionCameraSnapshot {
  const towardCamera = camera.getWorldDirection(new Vector3()).negate();
  const deg = 180 / Math.PI;
  const rounded = (value: number) => Math.round(value * 10) / 10 || 0;
  const orientation = {
    azimuthDegrees: rounded((Math.atan2(towardCamera.x, towardCamera.z) * deg + 360) % 360) % 360,
    elevationDegrees: rounded(Math.atan2(towardCamera.y, Math.hypot(towardCamera.x, towardCamera.z)) * deg),
    framing: fullBody ? "full-body" as const : "as-framed" as const,
  };
  if (camera instanceof OrthographicCamera) {
    return { ...orientation, projection: "orthographic", verticalSpanM: Number(((camera.top - camera.bottom) / camera.zoom).toFixed(4)) };
  }
  return { ...orientation, projection: "perspective", fovDegrees: rounded(camera.getEffectiveFOV()) };
}
