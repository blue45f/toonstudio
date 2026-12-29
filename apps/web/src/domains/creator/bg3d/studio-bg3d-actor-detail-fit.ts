import { Box3, Matrix4, Vector3 } from "three";

import { isStudioBg3dPerspectiveLockViewValid } from "../contracts/studio-bg3d-camera-perspective-lock";
import { resolveStudioBg3dMinimumOrbitDistance } from "./studio-bg3d-camera-application";
import { readStageCameraComposition, type StageCameraHost } from "./studio-bg3d-camera-composition";
import { STUDIO_BG3D_CAMERA_MAX_ZOOM } from "./studio-bg3d-camera-framing";
import { isFiniteStudioBg3dNavigationView } from "./studio-bg3d-camera-navigation-history";
import {
  createStudioBg3dCameraUpForDutchRoll, readStudioBg3dCameraDutchRollDegrees, resolveStudioBg3dCameraUpVector,
} from "./studio-bg3d-camera-orientation";
import { resolveStudioBg3dCaptureFrame } from "./studio-bg3d-capture-frame-geometry";
import type { StudioBg3dCameraSettings } from "./studio-bg3d-scene-document";

const tuple = (p: Vector3) => [p.x, p.y, p.z] as const;

export interface StageDetailAngle {
  readonly before: StudioBg3dCameraSettings;
  readonly after: StudioBg3dCameraSettings;
}

function lineOfSight(view: StudioBg3dCameraSettings) {
  return new Vector3(...view.position).sub(new Vector3(...view.target)).normalize();
}

// 손등이나 옆모습을 보던 각도는 다음 전신·얼굴 구도에 넘기지 않는다. 직접 돌린 방향은 유지한다.
function sceneAngle(view: StudioBg3dCameraSettings, previous?: StageDetailAngle): StudioBg3dCameraSettings {
  if (!previous || previous.after.projection !== view.projection
    || Boolean(previous.after.twoPointLocked) !== Boolean(view.twoPointLocked)
    || lineOfSight(view).distanceToSquared(lineOfSight(previous.after)) > 1e-10
    || Math.abs(readStudioBg3dCameraDutchRollDegrees(view) - readStudioBg3dCameraDutchRollDegrees(previous.after)) > 0.001) return view;
  return { ...view, position: previous.before.position, target: previous.before.target, up: previous.before.up };
}

function detailAngle(view: StudioBg3dCameraSettings, direction?: Vector3 | null): StudioBg3dCameraSettings | null {
  if (!direction) return null;
  const axis = direction.clone();
  // 수평으로 누를 때 손등을 놓치거나 몸 안을 향할 수 있는 급한 각도는 그대로 둔다.
  if (view.twoPointLocked) {
    if (Math.abs(axis.y) > 0.6) return null;
    axis.y = 0;
  }
  if (axis.lengthSq() < 0.01) return null;
  const pivot = new Vector3(...view.target);
  const distance = pivot.distanceTo(new Vector3(...view.position));
  const position = tuple(pivot.addScaledVector(axis.normalize(), distance));
  const aim = { ...view, position };
  const up = view.twoPointLocked ? view.up
    : createStudioBg3dCameraUpForDutchRoll(aim, readStudioBg3dCameraDutchRollDegrees(view)) ?? undefined;
  const camera = { ...aim, up };
  return isFiniteStudioBg3dNavigationView(camera) && isStudioBg3dPerspectiveLockViewValid(camera) ? camera : null;
}

/** 화면 네 변에 닿는 실제 정점을 구한다. 월드 상자의 빈 모서리 때문에 손이 작아지지 않게 한다. */
export function createStageActorDetailFit(
  h: StageCameraHost, padding: number, direction?: Vector3 | null, previous?: StageDetailAngle,
) {
  const setup = readStageCameraComposition(h);
  if (!setup?.framing) return null;
  const { view: live, viewportAspect, orthographicFrustumAtZoomOne: frustum } = setup.framing;
  // 평행 카메라가 돌려주는 50°는 표시용 값이다. 원근 투영으로 돌아갈 때 쓸 원고의 화각을 보존한다.
  const fovDegrees = h.sceneBaseDocument?.camera?.fovDegrees;
  const current = live.projection === "orthographic" && fovDegrees !== undefined ? { ...live, fovDegrees } : live;
  if (!isFiniteStudioBg3dNavigationView(current) || !isStudioBg3dPerspectiveLockViewValid(current)) return null;
  const original = sceneAngle(current, previous);
  const angled = detailAngle(original, direction);
  const view = angled ?? original;
  const fit = setup.fit;
  const frame = resolveStudioBg3dCaptureFrame({
    viewportWidth: viewportAspect * 1000, viewportHeight: 1000,
    aspectRatio: h.sceneBaseDocument?.output?.exportAspectRatio,
  });
  if (!frame || !isFiniteStudioBg3dNavigationView(view) || !isStudioBg3dPerspectiveLockViewValid(view)) return null;
  const { scaleX, scaleY } = frame;
  const eye = new Vector3(...view.position), pivot = new Vector3(...view.target);
  const world = new Matrix4().lookAt(eye, pivot, new Vector3(...resolveStudioBg3dCameraUpVector(view)));
  const basis = world.clone().transpose();
  const ortho = view.projection === "orthographic";
  const tangent = ortho ? 0 : Math.tan(view.fovDegrees * Math.PI / 360) / (view.zoom ?? 1);
  const sx = view.lensShift?.[0] ?? 0, sy = view.lensShift?.[1] ?? 0;
  const shiftX = 2 * sx * tangent * viewportAspect, shiftY = -2 * sy * tangent;
  const halfX = tangent * viewportAspect / (scaleX * padding);
  const halfY = tangent / (scaleY * padding);

  const bounds = new Box3(), point = new Vector3();
  let left = Infinity, right = -Infinity, bottom = Infinity, top = -Infinity;
  let back = Infinity, front = -Infinity;
  function include(vertex: Vector3) {
    bounds.expandByPoint(vertex);
    const { x, y, z } = point.copy(vertex).applyMatrix4(basis);
    // 화면 오른쪽 경계는 x - 카메라X <= (카메라Z - z) * (shiftX + halfX)다.
    // 카메라 위치와 무관한 항만 모으면 한 번의 순회로 네 측면의 제약을 모두 구할 수 있다.
    left = Math.min(left, x + z * (shiftX - halfX));
    right = Math.max(right, x + z * (shiftX + halfX));
    bottom = Math.min(bottom, y + z * (shiftY - halfY));
    top = Math.max(top, y + z * (shiftY + halfY));
    back = Math.min(back, z);
    front = Math.max(front, z);
  }

  function camera(): StudioBg3dCameraSettings | null {
    // 기존 구도 계산의 월드·렌즈·절두체 제한과 같은 입력만 허용한다.
    if (bounds.isEmpty() || bounds.min.distanceToSquared(bounds.max) <= 1e-12) return null;
    const baseline = fit(view, { min: tuple(bounds.min), max: tuple(bounds.max) }, padding);
    if (!baseline) return null;
    const focusZ = (front + back) / 2;
    const nearest = front + resolveStudioBg3dMinimumOrbitDistance(view.nearClip);
    let x = (left + right) / 2, y = (bottom + top) / 2;
    let cameraZ: number;
    let lens = baseline;
    if (ortho) {
      if (!frustum || !(right > left && top > bottom)) return null;
      const width = (right - left) * scaleX * padding;
      const height = (top - bottom) * scaleY * padding;
      const zoom = Math.min(frustum.width / width, frustum.height / height);
      // 픽셀 절두체에서 손을 확대하면 줌 상한을 넘는다. 이때만 장면 단위 높이로 바꾼다.
      const capped = zoom > STUDIO_BG3D_CAMERA_MAX_ZOOM;
      const spanY = capped ? Math.max(height, width / viewportAspect) : frustum.height / zoom;
      const spanX = capped ? spanY * viewportAspect : frustum.width / zoom;
      lens = capped ? { ...baseline, zoom: STUDIO_BG3D_CAMERA_MAX_ZOOM, orthographicHeight: spanY * STUDIO_BG3D_CAMERA_MAX_ZOOM }
        : { ...baseline, zoom };
      x -= sx * spanX;
      y += sy * spanY;
      cameraZ = Math.max(nearest, focusZ + eye.distanceTo(pivot));
    } else {
      cameraZ = Math.max(nearest, (right - left) / (2 * halfX), (top - bottom) / (2 * halfY));
      x -= shiftX * cameraZ;
      y -= shiftY * cameraZ;
    }
    const at = (depth: number) => tuple(point.set(x, y, depth).applyMatrix4(world));
    const result = { ...lens, position: at(cameraZ), target: at(focusZ) };
    return isFiniteStudioBg3dNavigationView(result) && isStudioBg3dPerspectiveLockViewValid(result) ? result : null;
  }
  return { include, camera, original, angleApplied: angled !== null };
}
