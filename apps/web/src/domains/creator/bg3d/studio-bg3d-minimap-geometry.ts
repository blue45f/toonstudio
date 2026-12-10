import { Box3, BufferGeometry, InstancedMesh, InterleavedBufferAttribute, Matrix4, Mesh, Object3D, SkinnedMesh, Vector3 } from "three";
import { isStudioBg3dCaptureExcludedObject } from "./studio-bg3d-capture-exclusion";
import { isFiniteStudioBg3dNavigationView } from "./studio-bg3d-camera-navigation-history";
import type { StudioBg3dCameraSettings } from "./studio-bg3d-scene-document";

export interface StudioBg3dMinimapFootprint {
  readonly id: string;
  readonly min: readonly [number, number, number];
  readonly max: readonly [number, number, number];
}
export interface StudioBg3dMinimapSnapshot { readonly footprints: readonly StudioBg3dMinimapFootprint[]; readonly truncated: boolean; }
export interface StudioBg3dMinimapFrame { readonly minX: number; readonly minZ: number; readonly span: number; }
const MAX_FOOTPRINTS = 512;
const localBounds = new WeakMap<BufferGeometry, { version: number; bounds: Box3 }>();

function geometryBounds(geometry: BufferGeometry): Box3 | null {
  const position = geometry.getAttribute("position"); if (!position || position.count === 0) return null;
  const version = position instanceof InterleavedBufferAttribute ? position.data.version : position.version;
  const cached = localBounds.get(geometry); if (cached?.version === version) return cached.bounds;
  // 경계 상자는 이동용 윤곽이다. 상부 래스터나 삼각형 단면을 계산하지 않는다.
  const bounds = new Box3(), point = new Vector3();
  for (let i = 0; i < position.count; i += 1) bounds.expandByPoint(point.fromBufferAttribute(position, i));
  if (bounds.isEmpty() || ![...bounds.min.toArray(), ...bounds.max.toArray()].every(Number.isFinite)) return null;
  localBounds.set(geometry, { version, bounds }); return bounds;
}

/** 현재 부모 가시성, 월드 변환과 InstancedMesh의 개별 변환을 반영한다. */
export function collectStudioBg3dMinimapSnapshot(root: Object3D): StudioBg3dMinimapSnapshot {
  root.updateWorldMatrix(true, true);
  const footprints: StudioBg3dMinimapFootprint[] = [], matrix = new Matrix4(), instance = new Matrix4(), world = new Box3();
  let truncated = false;
  const add = (object: Object3D, bounds: Box3, transform: Matrix4, index = 0) => {
    if (footprints.length >= MAX_FOOTPRINTS) { truncated = true; return; }
    world.copy(bounds).applyMatrix4(transform);
    if (world.isEmpty() || ![...world.min.toArray(), ...world.max.toArray()].every(Number.isFinite)) return;
    footprints.push({ id: `${object.uuid}:${index}`, min: [world.min.x, world.min.y, world.min.z], max: [world.max.x, world.max.y, world.max.z] });
  };
  const visit = (object: Object3D): void => {
    if (!object.visible || isStudioBg3dCaptureExcludedObject(object)) return;
    if (footprints.length >= MAX_FOOTPRINTS) { truncated = true; return; }
    if (object instanceof Mesh) {
      const materials = Array.isArray(object.material) ? object.material : [object.material];
      if (materials.some(material => material.visible && material.colorWrite && (!material.transparent || material.opacity > 0))) {
        const bounds = object instanceof SkinnedMesh && object.boundingBox ? object.boundingBox : geometryBounds(object.geometry);
        if (bounds && object instanceof InstancedMesh) {
          for (let i = 0; i < object.count; i += 1) {
            if (footprints.length >= MAX_FOOTPRINTS) { truncated = true; break; }
            object.getMatrixAt(i, instance); matrix.multiplyMatrices(object.matrixWorld, instance); add(object, bounds, matrix, i);
          }
        } else if (bounds) add(object, bounds, object.matrixWorld);
      }
    }
    for (const child of object.children) visit(child);
  };
  visit(root); return { footprints, truncated };
}

export function resolveStudioBg3dMinimapFrame(snapshot: StudioBg3dMinimapSnapshot | null, view: StudioBg3dCameraSettings): StudioBg3dMinimapFrame {
  let minX = Math.min(view.position[0], view.target[0]), maxX = Math.max(view.position[0], view.target[0]);
  let minZ = Math.min(view.position[2], view.target[2]), maxZ = Math.max(view.position[2], view.target[2]);
  for (const footprint of snapshot?.footprints ?? []) {
    minX = Math.min(minX, footprint.min[0]); maxX = Math.max(maxX, footprint.max[0]);
    minZ = Math.min(minZ, footprint.min[2]); maxZ = Math.max(maxZ, footprint.max[2]);
  }
  const span = Math.max(8, maxX - minX, maxZ - minZ) * 1.2;
  return { minX: (minX + maxX - span) / 2, minZ: (minZ + maxZ - span) / 2, span };
}

/** 카메라와 표적에 같은 XZ 이동을 적용해 높이, 기울기, 회전과 렌즈를 유지한다. */
export function moveStudioBg3dCameraOnMinimap(view: StudioBg3dCameraSettings, x: number, z: number): StudioBg3dCameraSettings | null {
  const dx = x - view.position[0], dz = z - view.position[2];
  const next: StudioBg3dCameraSettings = { ...view, position: [x, view.position[1], z], target: [view.target[0] + dx, view.target[1], view.target[2] + dz] };
  return isFiniteStudioBg3dNavigationView(next) ? next : null;
}

/** 클릭으로 정한 카메라 위치를 유지하고 시선의 방위각만 바꾼다. */
export function pointStudioBg3dCameraOnMinimap(view: StudioBg3dCameraSettings, x: number, z: number): StudioBg3dCameraSettings | null {
  const dx = x - view.position[0], dz = z - view.position[2], length = Math.hypot(dx, dz);
  if (!Number.isFinite(length) || length < 1e-8) return null;
  const radius = Math.hypot(view.target[0] - view.position[0], view.target[2] - view.position[2]);
  const next: StudioBg3dCameraSettings = { ...view, target: [view.position[0] + dx / length * radius, view.target[1], view.position[2] + dz / length * radius] };
  return isFiniteStudioBg3dNavigationView(next) ? next : null;
}

export function turnStudioBg3dCameraOnMinimap(view: StudioBg3dCameraSettings, radians: number): StudioBg3dCameraSettings | null {
  if (!Number.isFinite(radians)) return null;
  const x = view.target[0] - view.position[0], z = view.target[2] - view.position[2];
  if (Math.hypot(x, z) < 1e-8) return isFiniteStudioBg3dNavigationView(view) ? view : null;
  return pointStudioBg3dCameraOnMinimap(view, view.position[0] + x * Math.cos(radians) - z * Math.sin(radians), view.position[2] + z * Math.cos(radians) + x * Math.sin(radians));
}
