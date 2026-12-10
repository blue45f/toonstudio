import { Camera, OrthographicCamera, PerspectiveCamera, Ray, Vector3 } from "three";
import { STUDIO_BG3D_PLACEMENT_MAX_WORLD_COORDINATE, type StudioBg3dPlacementPointerTarget, type StudioBg3dPlacementPose } from "./studio-bg3d-placement-session";

export interface StudioBg3dPlacementNormalDrag {
  readonly anchor: Vector3;
  readonly normal: Vector3;
  readonly initialParameter: number | null;
  readonly initialClientY: number;
  readonly worldUnitsPerPixel: number;
}

/** 포인터 광선에 가장 가까운 법선 직선의 매개변수다. 거의 평행하면 값을 만들지 않는다. */
function rayAxisParameter(ray: Ray, anchor: Vector3, normal: Vector3): number | null {
  const direction = ray.direction.clone().normalize(), cosine = direction.dot(normal), denominator = 1 - cosine * cosine;
  if (!Number.isFinite(denominator) || denominator < 1e-4) return null;
  const difference = ray.origin.clone().sub(anchor);
  const parameter = (difference.dot(normal) - cosine * difference.dot(direction)) / denominator;
  return Number.isFinite(parameter) ? parameter : null;
}

export function beginStudioBg3dPlacementNormalDrag(input: {
  readonly placement: StudioBg3dPlacementPose; readonly ray: Ray; readonly camera: Camera; readonly clientY: number; readonly viewportHeight: number;
}): StudioBg3dPlacementNormalDrag | null {
  const { placement, ray, camera, clientY, viewportHeight } = input;
  if (!Number.isFinite(clientY) || !Number.isFinite(viewportHeight) || viewportHeight <= 0) return null;
  const anchor = new Vector3(...placement.worldPosition), normal = new Vector3(...placement.worldNormal).normalize();
  if (normal.lengthSq() < 1e-12) return null;
  let worldUnitsPerPixel: number;
  if (camera instanceof PerspectiveCamera) {
    const depth = -anchor.clone().applyMatrix4(camera.matrixWorldInverse).z;
    worldUnitsPerPixel = 2 * Math.max(camera.near, depth) * Math.tan(camera.fov * Math.PI / 360) / (camera.zoom * viewportHeight);
  } else if (camera instanceof OrthographicCamera) worldUnitsPerPixel = Math.abs(camera.top - camera.bottom) / (camera.zoom * viewportHeight);
  else return null;
  if (!Number.isFinite(worldUnitsPerPixel) || worldUnitsPerPixel <= 0) return null;
  return { anchor, normal, initialParameter: rayAxisParameter(ray, anchor, normal), initialClientY: clientY, worldUnitsPerPixel };
}

/** Shift를 누른 위치를 기준으로 삼아 진입 순간의 점프 없이 표면 수직으로만 이동한다. */
export function resolveStudioBg3dPlacementNormalDrag(drag: StudioBg3dPlacementNormalDrag, ray: Ray, clientY: number): StudioBg3dPlacementPointerTarget | null {
  const parameter = drag.initialParameter === null ? null : rayAxisParameter(ray, drag.anchor, drag.normal);
  if (drag.initialParameter !== null && parameter === null) return null;
  const distance = drag.initialParameter === null ? (drag.initialClientY - clientY) * drag.worldUnitsPerPixel : (parameter ?? 0) - drag.initialParameter;
  const point = drag.anchor.clone().addScaledVector(drag.normal, distance);
  if (!point.toArray().every(value => Number.isFinite(value) && Math.abs(value) <= STUDIO_BG3D_PLACEMENT_MAX_WORLD_COORDINATE)) return null;
  return { surfaceHit: { point: [point.x, point.y, point.z], normal: [drag.normal.x, drag.normal.y, drag.normal.z] } };
}
