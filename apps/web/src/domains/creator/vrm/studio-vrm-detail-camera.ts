import { PerspectiveCamera, Vector3 } from "three";

import { frameStudioVrmCamera, type StudioVrmDetailAngle } from "./studio-vrm-camera-fit";
import { restorePerspectiveCamera, type OrbitLike } from "./StudioVrmPoserTypes";

import type { StudioVrmCameraSettings } from "./studio-vrm-scene-document";
import type { VRM } from "@pixiv/three-vrm";
import type { Camera, Quaternion } from "three";

export type StudioVrmDetailPreset =
  | "closeup" | "hairFront" | "hairProfile" | "hairBack" | "inspectLeftHand" | "inspectRightHand"
  | "inspectTorso" | "inspectTorsoBack" | "inspectLowerBody" | "inspectFeet";

export interface StudioVrmDetailCamera {
  readonly active: boolean;
  inspect(id: StudioVrmDetailPreset, onReturn: () => void, angle?: StudioVrmDetailAngle, fit?: "if-wider"): boolean;
  restore(): boolean;
}

interface Inspection {
  readonly original: StudioVrmCameraSettings;
  readonly rotation: Quaternion;
  readonly zoom: number;
  readonly min: number | undefined;
  readonly max: number | undefined;
  readonly onReturn: () => void;
}

function readPerspective(camera: Camera, orbit: OrbitLike): StudioVrmCameraSettings | null {
  if (!(camera instanceof PerspectiveCamera)) return null;
  const target = orbit?.target ?? camera.position.clone().add(camera.getWorldDirection(new Vector3()));
  return {
    projection: "perspective",
    position: [camera.position.x, camera.position.y, camera.position.z],
    target: [target.x, target.y, target.z], up: [camera.up.x, camera.up.y, camera.up.z],
    fovDegrees: camera.fov, near: camera.near, far: camera.far,
  };
}

// 이전 드래그의 관성이 복귀 직후 카메라를 다시 움직이지 않도록 잔여 이동량을 비운다.
function settleOrbit(orbit: NonNullable<OrbitLike>) {
  if (!orbit.enableDamping) return;
  orbit.enableDamping = false;
  try { orbit.update?.(); }
  finally { orbit.enableDamping = true; }
}

/**
 * 한 뷰포트에서만 유효한 부위 확인용 카메라. 렌더 카메라만 움직이고 원고·공유·재편집은
 * 진입 직전의 구도를 읽는다. 다른 부위를 연달아 둘러봐도 돌아갈 지점은 하나다.
 */
export function createStudioVrmDetailCamera(
  camera: Camera, orbit: OrbitLike, vrm: VRM | null, invalidate: () => void,
) {
  let session: Inspection | null = null;
  let disposed = false;
  function restore(): boolean {
    if (!session || !(camera instanceof PerspectiveCamera) || !orbit) return false;
    const { original, rotation, zoom, min, max, onReturn } = session;
    session = null;
    settleOrbit(orbit);
    orbit.minDistance = min;
    orbit.maxDistance = max;
    camera.zoom = zoom;
    restorePerspectiveCamera(camera, orbit, original, invalidate);
    // 궤도 좌표의 왕복 변환에서 생기는 오차와 기울기를 원래 값으로 되돌린다.
    camera.position.set(...original.position);
    camera.up.set(...original.up);
    camera.quaternion.copy(rotation);
    camera.updateMatrixWorld();
    onReturn();
    return true;
  }
  function inspect(id: StudioVrmDetailPreset, onReturn: () => void, angle?: StudioVrmDetailAngle, fit?: "if-wider"): boolean {
    if (disposed || !vrm || !(camera instanceof PerspectiveCamera) || !orbit?.target
      || orbit.enabled === false || orbit.autoRotate || !Number.isFinite(camera.aspect) || camera.aspect <= 0) return false;
    const original = session?.original ?? readPerspective(camera, orbit);
    if (!original || ![...original.position, ...original.target, ...original.up, original.fovDegrees,
      original.near, original.far, camera.zoom, ...camera.quaternion.toArray()].every(Number.isFinite)) return false;
    const next = session ?? {
      original, rotation: camera.quaternion.clone(), zoom: camera.zoom,
      min: orbit.minDistance, max: orbit.maxDistance, onReturn,
    };
    // 경계를 먼저 검증해 본이 없는 모델에서는 화면도 조작 범위도 변하지 않게 한다.
    const candidate = new PerspectiveCamera().copy(camera, false);
    const target = orbit.target.clone();
    const limits = { target, minDistance: orbit.minDistance, maxDistance: orbit.maxDistance };
    if (!frameStudioVrmCamera(candidate, limits, () => undefined, id, vrm, camera.aspect, "detail", angle)) return false;
    // 프리셋 이름이 그대로여도 휠·핀치·렌즈 조절로 충분히 가까워졌다면 직접 잡은 구도를 보존한다.
    if (fit === "if-wider") {
      const height = (view: PerspectiveCamera, center: Vector3) =>
        view.position.distanceTo(center) * 2 * Math.tan(view.getEffectiveFOV() * Math.PI / 360);
      if (session || height(camera, orbit.target) <= height(candidate, target) * 1.1) return false;
    }
    const settings = readPerspective(candidate, limits);
    if (!settings) return false;
    session = next;
    settleOrbit(orbit);
    orbit.minDistance = limits.minDistance;
    orbit.maxDistance = limits.maxDistance;
    camera.zoom = candidate.zoom;
    restorePerspectiveCamera(camera, orbit, settings, invalidate);
    return true;
  }
  return {
    get active() { return session !== null; },
    inspect,
    restore,
    readCamera: () => session?.original ?? readPerspective(camera, orbit),
    dispose: () => { disposed = true; restore(); },
  };
}
