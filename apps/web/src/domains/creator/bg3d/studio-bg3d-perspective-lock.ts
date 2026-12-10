import { PerspectiveCamera, type Camera } from "three";

export interface StudioBg3dPerspectiveOrbit {
  minPolarAngle?: number;
  maxPolarAngle?: number;
}
interface Limits { readonly camera: Camera; readonly minimum: number | undefined; readonly maximum: number | undefined }
const cameraLocks = new WeakMap<Camera, boolean>();
const ownedLimits = new WeakMap<StudioBg3dPerspectiveOrbit, Limits>();

/** 가져온 userData 대신 렌더러가 실제 적용한 카메라의 상태를 소유한다. */
export function recordStudioBg3dPerspectiveLock(camera: Camera, locked: boolean | undefined): void {
  if (locked === undefined) cameraLocks.delete(camera);
  else cameraLocks.set(camera, locked && camera instanceof PerspectiveCamera);
}
export function readStudioBg3dPerspectiveLock(camera: Camera): boolean | undefined { return cameraLocks.get(camera); }

export function releaseStudioBg3dPerspectiveOrbit(camera: Camera, controls: StudioBg3dPerspectiveOrbit | null | undefined): void {
  if (!controls) return;
  const previous = ownedLimits.get(controls); if (!previous || previous.camera !== camera) return;
  ownedLimits.delete(controls);
  if (previous.minimum === undefined) delete controls.minPolarAngle; else controls.minPolarAngle = previous.minimum;
  if (previous.maximum === undefined) delete controls.maxPolarAngle; else controls.maxPolarAngle = previous.maximum;
}

/** 매 프레임 Orbit.update 이전과 명시적 applyView에서 같은 수평 조건을 적용한다. */
export function synchronizeStudioBg3dPerspectiveOrbit(camera: Camera, controls: StudioBg3dPerspectiveOrbit | null | undefined): void {
  if (!controls) return;
  const previous = ownedLimits.get(controls);
  if (previous && previous.camera !== camera) releaseStudioBg3dPerspectiveOrbit(previous.camera, controls);
  if (readStudioBg3dPerspectiveLock(camera) !== true || !(camera instanceof PerspectiveCamera)) { releaseStudioBg3dPerspectiveOrbit(camera, controls); return; }
  if (!ownedLimits.has(controls)) ownedLimits.set(controls, { camera, minimum: controls.minPolarAngle, maximum: controls.maxPolarAngle });
  controls.minPolarAngle = Math.PI / 2; controls.maxPolarAngle = Math.PI / 2;
}
