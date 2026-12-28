/**
 * Renderer-neutral camera framing math for Studio's 3D background editor.
 *
 * The live R3F controller owns camera mutation. This module only validates one immutable camera
 * snapshot and returns a complete replacement view, so failed fit calculations cannot partially
 * move a mounted Three camera.
 */

import {
  isStudioBg3dCameraNearClip,
  isStudioBg3dCameraUpVectorValid,
  isStudioBg3dOrthographicHeight,
  resolveStudioBg3dCameraNearClip,
  resolveStudioBg3dCameraUpVector,
} from "./studio-bg3d-camera-orientation";
import { resolveStudioBg3dCaptureFrame } from "./studio-bg3d-capture-frame-geometry";

import type { StudioBg3dCameraSettings } from "./studio-bg3d-scene-document";

export type StudioBg3dCameraFramingVec3 = readonly [number, number, number];

export interface StudioBg3dCameraFramingBounds {
  readonly min: StudioBg3dCameraFramingVec3;
  readonly max: StudioBg3dCameraFramingVec3;
}

export interface StudioBg3dOrthographicFrustumAtZoomOne {
  readonly width: number;
  readonly height: number;
}

export interface FitStudioBg3dCameraToBoundsInput {
  readonly camera: StudioBg3dCameraSettings;
  readonly bounds: StudioBg3dCameraFramingBounds;
  /** CSS-pixel viewport width / height. */
  readonly viewportAspect: number;
  /** Fit inside the actual exported safe frame when the document requests a fixed output ratio. */
  readonly exportAspectRatio?: number | null;
  /** 삽입 프레임의 가로 1/3·중앙·2/3에 중심을 둔다. 생략하면 기존처럼 타깃을 물체 중심에 둔다. */
  readonly subjectAnchor?: "left" | "center" | "right";
  /** Required only for an orthographic camera. Values are measured before camera.zoom. */
  readonly orthographicFrustumAtZoomOne?: StudioBg3dOrthographicFrustumAtZoomOne;
  /** Multiplicative subject margin. One means the projected bounds may touch the limiting edge. */
  readonly padding?: number;
  /** Degenerate point-like bounds frame as a subject with at least this world-space radius. */
  readonly minimumRadius?: number;
  readonly minDistance?: number;
  readonly maxDistance?: number;
  readonly minZoom?: number;
  readonly maxZoom?: number;
}

export interface ResolveStudioBg3dOrthographicZoomInput {
  readonly currentZoom: number;
  /** Matches the current viewport API: values below one zoom in, values above one zoom out. */
  readonly distanceFactor: number;
  readonly minZoom?: number;
  readonly maxZoom?: number;
}

export const STUDIO_BG3D_CAMERA_MIN_ZOOM = 0.1;
export const STUDIO_BG3D_CAMERA_MAX_ZOOM = 100;
export const STUDIO_BG3D_CAMERA_MAX_WORLD_COORDINATE = 10_000;

const MIN_FOV_DEGREES = 10;
const MAX_FOV_DEGREES = 120;
const MIN_VIEWPORT_ASPECT = 0.1;
const MAX_VIEWPORT_ASPECT = 10;
const MIN_PADDING = 1;
const MAX_PADDING = 4;
const DEFAULT_MINIMUM_RADIUS = 0.25;
const MIN_MINIMUM_RADIUS = 0.001;
const MAX_MINIMUM_RADIUS = 1_000;
const DEFAULT_MIN_DISTANCE = 0.01;
const DEFAULT_MAX_DISTANCE = 10_000;
const MAX_ORTHOGRAPHIC_FRUSTUM_SPAN = 100_000;
const MIN_DIRECTION_LENGTH = 1e-6;
const MIN_LENS_MARGIN = 1e-6;
const MIN_ZOOM_FACTOR = 0.05;
const MAX_ZOOM_FACTOR = 20;

function finiteInRange(value: unknown, minimum: number, maximum: number): value is number {
  return typeof value === "number" && Number.isFinite(value) && value >= minimum && value <= maximum;
}

function finiteVec3InWorld(value: unknown): value is StudioBg3dCameraFramingVec3 {
  return Array.isArray(value) && value.length === 3 && value.every((component) => (
    finiteInRange(
      component,
      -STUDIO_BG3D_CAMERA_MAX_WORLD_COORDINATE,
      STUDIO_BG3D_CAMERA_MAX_WORLD_COORDINATE,
    )
  ));
}

function readBounds(bounds: StudioBg3dCameraFramingBounds): {
  readonly center: StudioBg3dCameraFramingVec3;
  readonly halfSize: StudioBg3dCameraFramingVec3;
  readonly radius: number;
} | null {
  if (
    typeof bounds !== "object" || bounds === null ||
    !finiteVec3InWorld(bounds.min) || !finiteVec3InWorld(bounds.max)
  ) return null;
  for (let index = 0; index < 3; index += 1) {
    if (bounds.min[index] > bounds.max[index]) return null;
  }
  const center: StudioBg3dCameraFramingVec3 = [
    (bounds.min[0] + bounds.max[0]) / 2,
    (bounds.min[1] + bounds.max[1]) / 2,
    (bounds.min[2] + bounds.max[2]) / 2,
  ];
  const halfSize: StudioBg3dCameraFramingVec3 = [
    (bounds.max[0] - bounds.min[0]) / 2,
    (bounds.max[1] - bounds.min[1]) / 2,
    (bounds.max[2] - bounds.min[2]) / 2,
  ];
  const radius = Math.hypot(...halfSize);
  if (!Number.isFinite(radius)) return null;
  return { center, halfSize, radius };
}

function dot(left: StudioBg3dCameraFramingVec3, right: StudioBg3dCameraFramingVec3): number {
  return left[0] * right[0] + left[1] * right[1] + left[2] * right[2];
}

function cross(
  left: StudioBg3dCameraFramingVec3,
  right: StudioBg3dCameraFramingVec3,
): StudioBg3dCameraFramingVec3 {
  return [
    left[1] * right[2] - left[2] * right[1],
    left[2] * right[0] - left[0] * right[2],
    left[0] * right[1] - left[1] * right[0],
  ];
}

/** The same orthonormal basis as lookAt, including a persisted Dutch roll. */
function projectBoundsCorners(
  camera: StudioBg3dCameraSettings,
  backward: StudioBg3dCameraFramingVec3,
  bounds: NonNullable<ReturnType<typeof readBounds>>,
  padding: number,
  minimumRadius: number,
) {
  const rightVector = cross(resolveStudioBg3dCameraUpVector(camera), backward);
  const rightLength = Math.hypot(...rightVector);
  const right: StudioBg3dCameraFramingVec3 = [
    rightVector[0] / rightLength, rightVector[1] / rightLength, rightVector[2] / rightLength,
  ];
  const up = cross(backward, right);
  const scale = padding * Math.max(1, minimumRadius / Math.max(bounds.radius, MIN_DIRECTION_LENGTH));
  const halfSize = bounds.radius < MIN_DIRECTION_LENGTH
    ? [minimumRadius * padding / Math.sqrt(3), minimumRadius * padding / Math.sqrt(3), minimumRadius * padding / Math.sqrt(3)]
    : bounds.halfSize.map((value) => value * scale);
  const corners: StudioBg3dCameraFramingVec3[] = [];
  for (const x of [-halfSize[0], halfSize[0]]) {
    for (const y of [-halfSize[1], halfSize[1]]) {
      for (const z of [-halfSize[2], halfSize[2]]) {
        const corner: StudioBg3dCameraFramingVec3 = [x, y, z];
        corners.push([dot(corner, right), dot(corner, up), dot(corner, backward)]);
      }
    }
  }
  return { corners, right };
}

function readLensMargins(
  lensShift: StudioBg3dCameraSettings["lensShift"],
  frame: { readonly scaleX: number; readonly scaleY: number },
  anchor: FitStudioBg3dCameraToBoundsInput["subjectAnchor"],
) {
  if (
    lensShift !== undefined && (!Array.isArray(lensShift) || lensShift.length !== 2 ||
    !finiteInRange(lensShift[0], -2, 2) || !finiteInRange(lensShift[1], -2, 2))
  ) return null;
  if (anchor !== undefined && anchor !== "left" && anchor !== "center" && anchor !== "right") return null;
  // 뷰포트 NDC에서 렌즈 이동은 -2·sx다. 가로 위치를 지정한 경우만 이를 평행이동으로 상쇄한다.
  const shift = (lensShift?.[0] ?? 0) * 2;
  const halfWidth = 1 / frame.scaleX;
  const x = anchor === "left" ? -halfWidth / 3 : anchor === "right" ? halfWidth / 3 : 0;
  const horizontal = anchor === undefined ? halfWidth - Math.abs(shift) : halfWidth;
  const offset = anchor === undefined ? 0 : shift + x;
  const vertical = 1 / frame.scaleY - Math.abs(lensShift?.[1] ?? 0) * 2;
  return horizontal - Math.abs(x) > MIN_LENS_MARGIN && vertical > MIN_LENS_MARGIN
    ? { left: horizontal + x, right: horizontal - x, offset, vertical }
    : null;
}

function readDirection(
  position: StudioBg3dCameraFramingVec3,
  target: StudioBg3dCameraFramingVec3,
): { readonly unit: StudioBg3dCameraFramingVec3; readonly distance: number } | null {
  const x = position[0] - target[0];
  const y = position[1] - target[1];
  const z = position[2] - target[2];
  const distance = Math.hypot(x, y, z);
  if (!Number.isFinite(distance) || distance < MIN_DIRECTION_LENGTH) return null;
  return { unit: [x / distance, y / distance, z / distance], distance };
}

function positionedAlongDirection(
  center: StudioBg3dCameraFramingVec3,
  direction: StudioBg3dCameraFramingVec3,
  distance: number,
): StudioBg3dCameraFramingVec3 | null {
  const position: StudioBg3dCameraFramingVec3 = [
    center[0] + direction[0] * distance,
    center[1] + direction[1] * distance,
    center[2] + direction[2] * distance,
  ];
  return finiteVec3InWorld(position) ? position : null;
}

function freezeView(
  camera: StudioBg3dCameraSettings,
  position: StudioBg3dCameraFramingVec3,
  target: StudioBg3dCameraFramingVec3,
  zoom: number,
): StudioBg3dCameraSettings {
  const lensShift = camera.lensShift
    ? Object.freeze([camera.lensShift[0], camera.lensShift[1]] as const)
    : undefined;
  const up = camera.up
    ? Object.freeze([camera.up[0], camera.up[1], camera.up[2]] as const)
    : undefined;
  return Object.freeze({
    position: Object.freeze([...position] as [number, number, number]),
    target: Object.freeze([...target] as [number, number, number]),
    fovDegrees: camera.fovDegrees,
    projection: camera.projection === "orthographic" ? "orthographic" : "perspective",
    zoom,
    ...(camera.orthographicHeight !== undefined ? { orthographicHeight: camera.orthographicHeight } : {}),
    ...(lensShift ? { lensShift } : {}),
    ...(camera.nearClip !== undefined ? { nearClip: camera.nearClip } : {}),
    ...(up ? { up } : {}),
    ...(camera.twoPointLocked !== undefined ? { twoPointLocked: camera.twoPointLocked } : {}),
  });
}

function readZoomBounds(
  minZoomValue: number | undefined,
  maxZoomValue: number | undefined,
): { readonly minZoom: number; readonly maxZoom: number } | null {
  const minZoom = minZoomValue ?? STUDIO_BG3D_CAMERA_MIN_ZOOM;
  const maxZoom = maxZoomValue ?? STUDIO_BG3D_CAMERA_MAX_ZOOM;
  if (
    !finiteInRange(minZoom, STUDIO_BG3D_CAMERA_MIN_ZOOM, STUDIO_BG3D_CAMERA_MAX_ZOOM) ||
    !finiteInRange(maxZoom, STUDIO_BG3D_CAMERA_MIN_ZOOM, STUDIO_BG3D_CAMERA_MAX_ZOOM) ||
    minZoom > maxZoom
  ) return null;
  return { minZoom, maxZoom };
}

/**
 * Converts the distance-factor convention used by the current perspective dolly buttons into an
 * orthographic camera.zoom value. Invalid snapshots fail closed; valid results are bounded.
 */
export function resolveStudioBg3dOrthographicZoom(
  input: ResolveStudioBg3dOrthographicZoomInput,
): number | null {
  if (typeof input !== "object" || input === null) return null;
  const zoomBounds = readZoomBounds(input.minZoom, input.maxZoom);
  if (
    !zoomBounds ||
    !finiteInRange(input.currentZoom, zoomBounds.minZoom, zoomBounds.maxZoom) ||
    !finiteInRange(input.distanceFactor, MIN_ZOOM_FACTOR, MAX_ZOOM_FACTOR)
  ) return null;
  const zoom = input.currentZoom / input.distanceFactor;
  if (!Number.isFinite(zoom) || zoom <= 0) return null;
  return Math.min(zoomBounds.maxZoom, Math.max(zoomBounds.minZoom, zoom));
}

/**
 * Fits one world-space AABB without changing view direction, projection, FOV, or lens shift.
 * Fits all eight corners in the camera's actual image plane. A sphere fit wastes most of a portrait
 * frame around a tall subject, or a landscape frame around a wide room. Corner projection retains
 * that useful screen space while accounting for each corner's depth, camera roll and lens shift.
 */
export function fitStudioBg3dCameraToBounds(
  input: FitStudioBg3dCameraToBoundsInput,
): StudioBg3dCameraSettings | null {
  if (typeof input !== "object" || input === null) return null;
  const camera = input.camera;
  if (
    typeof camera !== "object" || camera === null ||
    !finiteVec3InWorld(camera.position) || !finiteVec3InWorld(camera.target) ||
    !finiteInRange(camera.fovDegrees, MIN_FOV_DEGREES, MAX_FOV_DEGREES) ||
    (camera.projection !== undefined &&
      camera.projection !== "perspective" && camera.projection !== "orthographic") ||
    !finiteInRange(
      camera.zoom ?? 1,
      STUDIO_BG3D_CAMERA_MIN_ZOOM,
      STUDIO_BG3D_CAMERA_MAX_ZOOM,
    ) ||
    (camera.nearClip !== undefined && !isStudioBg3dCameraNearClip(camera.nearClip)) ||
    (camera.orthographicHeight !== undefined && !isStudioBg3dOrthographicHeight(camera.orthographicHeight)) ||
    (camera.up !== undefined && !isStudioBg3dCameraUpVectorValid(camera.up, camera)) ||
    !finiteInRange(input.viewportAspect, MIN_VIEWPORT_ASPECT, MAX_VIEWPORT_ASPECT)
  ) return null;

  const bounds = readBounds(input.bounds);
  const direction = readDirection(camera.position, camera.target);
  const captureFrame = resolveStudioBg3dCaptureFrame({
    viewportWidth: input.viewportAspect * 1_000,
    viewportHeight: 1_000,
    aspectRatio: input.exportAspectRatio,
  });
  const lensMargins = captureFrame ? readLensMargins(camera.lensShift, captureFrame, input.subjectAnchor) : null;
  const zoomBounds = readZoomBounds(input.minZoom, input.maxZoom);
  const padding = input.padding ?? 1.15;
  const minimumRadius = input.minimumRadius ?? DEFAULT_MINIMUM_RADIUS;
  const minDistance = input.minDistance ?? DEFAULT_MIN_DISTANCE;
  const maxDistance = input.maxDistance ?? DEFAULT_MAX_DISTANCE;
  if (
    !bounds || !direction || !lensMargins || !zoomBounds ||
    !finiteInRange(padding, MIN_PADDING, MAX_PADDING) ||
    !finiteInRange(minimumRadius, MIN_MINIMUM_RADIUS, MAX_MINIMUM_RADIUS) ||
    !finiteInRange(minDistance, DEFAULT_MIN_DISTANCE, DEFAULT_MAX_DISTANCE) ||
    !finiteInRange(maxDistance, DEFAULT_MIN_DISTANCE, DEFAULT_MAX_DISTANCE) ||
    minDistance > maxDistance
  ) return null;

  const { corners, right } = projectBoundsCorners(camera, direction.unit, bounds, padding, minimumRadius);
  const near = resolveStudioBg3dCameraNearClip(camera.nearClip);
  // 얇은 피사체도 OrbitControls가 적용 직후 거리를 늘려 가로 위치를 바꾸지 않게 한다.
  const nearSafeDistance = Math.max(near + Math.max(...corners.map((corner) => corner[2])),
    input.subjectAnchor === undefined ? 0 : near * 1.01);
  if (!Number.isFinite(nearSafeDistance) || nearSafeDistance > maxDistance) return null;
  const projection = camera.projection === "orthographic" ? "orthographic" : "perspective";
  const currentZoom = camera.zoom ?? 1;
  const fittedView = (distance: number, zoom: number, offset: number) => {
    const target = offset === 0 ? bounds.center : positionedAlongDirection(bounds.center, right, -offset);
    if (!target) return null;
    const position = positionedAlongDirection(target, direction.unit, distance);
    return position ? freezeView(camera, position, target, zoom) : null;
  };

  if (projection === "perspective") {
    const verticalTangent = Math.tan((camera.fovDegrees * Math.PI) / 360) / currentZoom;
    const horizontalTangent = verticalTangent * input.viewportAspect;
    const offsetTangent = horizontalTangent * lensMargins.offset;
    const usableVerticalTangent = verticalTangent * lensMargins.vertical;
    const requiredDistance = Math.max(nearSafeDistance, ...corners.map(([x, y, z]) => {
      // 중심을 지나는 광선에서 각 모서리까지의 가로 편차는 깊이 z에 따라 달라진다.
      const dx = x + z * offsetTangent;
      const side = dx < 0 ? lensMargins.left : lensMargins.right;
      return z + Math.max(Math.abs(dx) / (horizontalTangent * side), Math.abs(y) / usableVerticalTangent);
    }));
    if (!Number.isFinite(requiredDistance) || requiredDistance > maxDistance) return null;
    const distance = Math.max(minDistance, requiredDistance);
    return fittedView(distance, currentZoom, distance * offsetTangent);
  }

  const frustum = input.orthographicFrustumAtZoomOne;
  if (
    typeof frustum !== "object" || frustum === null ||
    !finiteInRange(frustum.width, MIN_DIRECTION_LENGTH / (camera.orthographicHeight !== undefined ? MAX_VIEWPORT_ASPECT : 1),
      MAX_ORTHOGRAPHIC_FRUSTUM_SPAN * (camera.orthographicHeight !== undefined ? MAX_VIEWPORT_ASPECT : 1)) ||
    !finiteInRange(frustum.height, MIN_DIRECTION_LENGTH, MAX_ORTHOGRAPHIC_FRUSTUM_SPAN)
  ) return null;
  const horizontalSpan = Math.max(...corners.map((corner) => Math.abs(corner[0]))) * 2;
  const verticalSpan = Math.max(...corners.map((corner) => Math.abs(corner[1]))) * 2;
  const horizontal = Math.min(lensMargins.left, lensMargins.right);
  // 화면 크기가 바뀐 직후에는 캡처가 현재 뷰포트 비율로 직교 폭을 다시 맞춘다.
  const anchored = input.subjectAnchor !== undefined;
  const height = anchored ? camera.orthographicHeight ?? frustum.height : frustum.height;
  const width = anchored && (camera.orthographicHeight !== undefined || Math.abs(frustum.width / frustum.height - input.viewportAspect) > 1e-6)
    ? height * input.viewportAspect : frustum.width;
  const requiredZoom = Math.min(
    horizontalSpan > 0 ? (width * horizontal) / horizontalSpan : zoomBounds.maxZoom,
    verticalSpan > 0 ? (height * lensMargins.vertical) / verticalSpan : zoomBounds.maxZoom,
  );
  // Zooming farther out than the supported minimum is the only bounded case that cannot fit.
  if (!Number.isFinite(requiredZoom) || requiredZoom < zoomBounds.minZoom) return null;
  const zoom = Math.min(requiredZoom, zoomBounds.maxZoom);
  const distance = Math.max(direction.distance, minDistance, nearSafeDistance);
  if (!Number.isFinite(distance) || distance > maxDistance) return null;
  return fittedView(distance, zoom, width * lensMargins.offset / (2 * zoom));
}
