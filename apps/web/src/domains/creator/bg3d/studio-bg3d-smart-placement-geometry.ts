import { Euler, Matrix4, Quaternion, Vector3 } from "three";
import { copyStudioBg3dMetricInstanceScale } from "./studio-bg3d-model-metric-policy";
import { STUDIO_BG3D_PLACEMENT_MAX_WORLD_COORDINATE, type StudioBg3dPlacementPose, type StudioBg3dPlacementSurfaceHit, type StudioBg3dPlacementVec3 } from "./studio-bg3d-placement-session";
import type { StudioBg3dPlacementPreviewAsset } from "./StudioBg3dSceneNodes";
import type { StudioBg3dPlacementMatrix, StudioBg3dSmartPlacementRequest, StudioBg3dSmartPlacementTransform } from "./studio-bg3d-smart-placement-types";

export const STUDIO_BG3D_PLACEMENT_SURFACE_GAP = 0.01;
const IDENTITY: StudioBg3dPlacementMatrix = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
const withinWorld = (values: readonly number[]) => values.every(value => Number.isFinite(value) && Math.abs(value) <= STUDIO_BG3D_PLACEMENT_MAX_WORLD_COORDINATE);
const tuple = (point: Vector3): StudioBg3dPlacementVec3 => Object.freeze([point.x, point.y, point.z] as const);

function matrixTuple(matrix: Matrix4): StudioBg3dPlacementMatrix {
  const e = matrix.elements;
  return Object.freeze([e[0], e[1], e[2], e[3], e[4], e[5], e[6], e[7], e[8], e[9], e[10], e[11], e[12], e[13], e[14], e[15]] as const);
}

export interface StudioBg3dSmartPlacementGeometry {
  readonly base: Matrix4;
  readonly inverseBase: Matrix4;
  readonly up: Vector3;
  readonly anchor: Vector3;
  readonly corners: readonly Vector3[];
  readonly initialHit: StudioBg3dPlacementSurfaceHit;
}

/** 거울과 전단이 있는 원본 행렬은 보존하되 특이 행렬·비유한 경계는 받지 않는다. */
export function createStudioBg3dSmartPlacementGeometry(request: Pick<StudioBg3dSmartPlacementRequest, "bounds" | "baseTransform">): StudioBg3dSmartPlacementGeometry | null {
  const { min, max } = request.bounds, elements = request.baseTransform ?? IDENTITY;
  if (min.length !== 3 || max.length !== 3 || !withinWorld([...min, ...max]) || min.some((value, i) => value > max[i])
    || Math.hypot(...max.map((value, i) => value - min[i])) < 1e-8 || elements.length !== 16 || !elements.every(Number.isFinite)
    || elements[3] !== 0 || elements[7] !== 0 || elements[11] !== 0 || elements[15] !== 1) return null;
  const base = new Matrix4().fromArray(elements), determinant = base.determinant();
  if (!Number.isFinite(determinant) || Math.abs(determinant) < 1e-12) return null;
  const inverseBase = base.clone().invert(), corners: Vector3[] = [];
  if (!inverseBase.elements.every(Number.isFinite)) return null;
  for (const x of [min[0], max[0]]) for (const y of [min[1], max[1]]) for (const z of [min[2], max[2]]) corners.push(new Vector3(x, y, z));
  const worldCorners = corners.map(point => point.clone().applyMatrix4(base));
  if (worldCorners.some(point => !withinWorld(point.toArray()))) return null;
  const up = new Vector3(0, 1, 0).transformDirection(base);
  if (up.lengthSq() < 1e-12) return null;
  const anchor = new Vector3((min[0] + max[0]) / 2, min[1], (min[2] + max[2]) / 2);
  const worldAnchor = anchor.clone().applyMatrix4(base), minimum = Math.min(...worldCorners.map(point => point.dot(up)));
  const initialContact = worldAnchor.clone().addScaledVector(up, minimum - worldAnchor.dot(up) - STUDIO_BG3D_PLACEMENT_SURFACE_GAP);
  if (!withinWorld(initialContact.toArray())) return null;
  return { base, inverseBase, up, anchor, corners, initialHit: Object.freeze({ point: tuple(initialContact), normal: tuple(up) }) };
}

/** 같은 월드 델타를 미리보기와 확정에 사용해 회전·배율 변화 뒤에도 접촉면을 유지한다. */
export function resolveStudioBg3dSmartPlacementTransform(source: StudioBg3dSmartPlacementGeometry, placement: StudioBg3dPlacementPose): StudioBg3dSmartPlacementTransform | null {
  const { worldNormal, worldPosition, yawDegrees, scaleFactor } = placement;
  if (!withinWorld([...worldNormal, ...worldPosition]) || !Number.isFinite(yawDegrees) || !Number.isFinite(scaleFactor) || scaleFactor <= 0) return null;
  const normal = new Vector3(...worldNormal); if (Math.abs(normal.length() - 1) > 1e-8) return null;
  const rotation = new Quaternion().setFromAxisAngle(normal, -yawDegrees * Math.PI / 180)
    .multiply(new Quaternion().setFromUnitVectors(source.up, normal));
  const world = new Matrix4().makeRotationFromQuaternion(rotation).multiply(new Matrix4().makeScale(scaleFactor, scaleFactor, scaleFactor)).multiply(source.base);
  const anchor = source.anchor.clone().applyMatrix4(world), corners = source.corners.map(point => point.clone().applyMatrix4(world));
  const minimum = Math.min(...corners.map(point => point.dot(normal)));
  const translation = new Vector3(...worldPosition).sub(anchor).addScaledVector(normal, anchor.dot(normal) - minimum + STUDIO_BG3D_PLACEMENT_SURFACE_GAP);
  world.premultiply(new Matrix4().makeTranslation(translation.x, translation.y, translation.z));
  if (!world.elements.every(Number.isFinite) || corners.some(point => !withinWorld(point.add(translation).toArray()))) return null;
  const delta = world.clone().multiply(source.inverseBase);
  return delta.elements.every(Number.isFinite) ? Object.freeze({ worldDelta: matrixTuple(delta), worldMatrix: matrixTuple(world), placement }) : null;
}

/** 등록된 미터 축척·접지 원점과 사용자 배율을 같은 식으로 계산한다. */
export function resolveStudioBg3dAssetPlacementTransform(asset: StudioBg3dPlacementPreviewAsset, placement: StudioBg3dPlacementPose): {
  readonly position: [number, number, number]; readonly rotation: [number, number, number]; readonly scale: [number, number, number];
} | null {
  const normal = new Vector3(...placement.worldNormal), factor = placement.scaleFactor;
  if (!Number.isFinite(factor) || factor <= 0 || Math.abs(normal.length() - 1) > 1e-8) return null;
  const orientation = new Quaternion().setFromAxisAngle(normal, -placement.yawDegrees * Math.PI / 180)
    .multiply(new Quaternion().setFromUnitVectors(new Vector3(0, 1, 0), normal));
  const insertion = new Vector3(...asset.localInsertionPoint).multiplyScalar(factor).applyQuaternion(orientation);
  const position = new Vector3(...placement.worldPosition).addScaledVector(normal, STUDIO_BG3D_PLACEMENT_SURFACE_GAP).sub(insertion), rotation = new Euler().setFromQuaternion(orientation, "XYZ");
  if (!withinWorld(position.toArray()) || !withinWorld(asset.size.map(value => value * factor))) return null;
  const contact = new Vector3(...placement.worldPosition).addScaledVector(normal, STUDIO_BG3D_PLACEMENT_SURFACE_GAP);
  for (const x of [-asset.size[0] / 2, asset.size[0] / 2]) for (const y of [0, asset.size[1]]) for (const z of [-asset.size[2] / 2, asset.size[2] / 2]) {
    if (!withinWorld(new Vector3(x, y, z).multiplyScalar(factor).applyQuaternion(orientation).add(contact).toArray())) return null;
  }
  try {
    const baseScale = copyStudioBg3dMetricInstanceScale(asset.instanceScale);
    const scale = copyStudioBg3dMetricInstanceScale([baseScale[0] * factor, baseScale[1] * factor, baseScale[2] * factor]);
    return { position: [position.x, position.y, position.z], rotation: [rotation.x, rotation.y, rotation.z], scale };
  } catch { return null; }
}
