import { Vector3 } from "three";
import { resolveStudioBg3dMinimumOrbitDistance } from "./studio-bg3d-camera-application";
import { isFiniteStudioBg3dNavigationView } from "./studio-bg3d-camera-navigation-history";
import { isStudioBg3dCameraNearClip, isStudioBg3dCameraUpVectorValid } from "./studio-bg3d-camera-orientation";
import { isStudioBg3dPerspectiveLockViewValid } from "../contracts/studio-bg3d-camera-perspective-lock";
import type { StudioBg3dCameraSettings } from "./studio-bg3d-scene-document";

export type StudioBg3dDollyPoint = readonly [number, number, number];

/** 고정점의 깊이 평면을 유지하며 시선 축으로만 이동한다. 화면 가장자리의 고정점도 움직이지 않는다. */
export function composeStudioBg3dDollyZoom(
  before: StudioBg3dCameraSettings,
  anchor: StudioBg3dDollyPoint,
  fovDegrees: number,
): StudioBg3dCameraSettings | null {
  if (before.projection === "orthographic" || !isFiniteStudioBg3dNavigationView(before)
    || !isStudioBg3dPerspectiveLockViewValid(before) || (before.up !== undefined && !isStudioBg3dCameraUpVectorValid(before.up, before))
    || (before.nearClip !== undefined && !isStudioBg3dCameraNearClip(before.nearClip))
    || !Number.isFinite(fovDegrees) || fovDegrees < 10 || fovDegrees > 120
    || before.fovDegrees < 10 || before.fovDegrees > 120
    || !anchor.every(value => Number.isFinite(value) && Math.abs(value) <= 10_000)) return null;
  const eye = new Vector3(...before.position), direction = new Vector3(...before.target).sub(eye);
  const distance = direction.length(); direction.normalize();
  const depth = new Vector3(...anchor).sub(eye).dot(direction);
  const minimum = resolveStudioBg3dMinimumOrbitDistance(before.nearClip);
  const ratio = Math.tan(before.fovDegrees * Math.PI / 360) / Math.tan(fovDegrees * Math.PI / 360);
  if (depth < minimum || depth * ratio < minimum || distance * ratio < minimum
    || distance * ratio > 10_000 || !Number.isFinite(ratio)) return null;
  const position = eye.addScaledVector(direction, depth * (1 - ratio));
  const target = new Vector3(...before.target).addScaledVector(direction, (depth - distance) * (1 - ratio));
  if (![...position.toArray(), ...target.toArray()].every(value => Number.isFinite(value) && Math.abs(value) <= 10_000)) return null;
  if (Math.abs(before.fovDegrees - fovDegrees) < 1e-9) return before;
  return { ...before, fovDegrees, position: [position.x, position.y, position.z], target: [target.x, target.y, target.z] };
}

export function studioBg3dDollyDragFov(fovDegrees: number, deltaY: number, viewportHeight: number): number | null {
  if (![fovDegrees, deltaY, viewportHeight].every(Number.isFinite) || viewportHeight <= 0 || fovDegrees < 10 || fovDegrees > 120) return null;
  const halfTangent = Math.tan(fovDegrees * Math.PI / 360) * Math.exp(Math.max(-8, Math.min(8, -2 * deltaY / viewportHeight)));
  return Math.max(10, Math.min(120, Math.atan(halfTangent) * 360 / Math.PI));
}
