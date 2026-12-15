import * as THREE from "three";
import { makeGeometry } from "../../studio-background-3d-primitives";
import { calculateStudioBg3dThreeWorldMatrix } from "../../bg3d/studio-bg3d-three-hierarchy";
import { collectStudioBg3dEffectivelyVisibleEntityIds, readStudioBg3dHiddenTagSet } from "../../contracts/studio-bg3d-hierarchy";
import type { StudioBg3dSceneDocument } from "../../contracts/studio-bg3d-scene-document";
import type { StudioShared3dCharacterStageTransform } from "../../workspace/shared-3d-scene-bridge";

export interface StoryNativeStageSupport {
  readonly nodeId: string;
  readonly point: readonly [number, number, number];
  readonly normal: readonly [number, number, number];
}

/**
 * 사용자가 선택한 기본 도형의 실제 메시에서 위를 향하는 접촉면을 찾는다.
 * 이름·가구 종류를 해석하거나 외부 모델의 AABB를 접촉면으로 대체하지 않는다.
 */
export function measureStoryNativeStageSupport(
  scene: StudioBg3dSceneDocument, nodeId: string, x: number, z: number,
): StoryNativeStageSupport | null {
  if (!Number.isFinite(x) || !Number.isFinite(z)) return null;
  const node = scene.nodes.find(({ id }) => id === nodeId);
  const visible = collectStudioBg3dEffectivelyVisibleEntityIds(scene.nodes, readStudioBg3dHiddenTagSet(scene));
  if (!node || node.kind !== "primitive" || !visible.has(nodeId) || node.materialOverride?.opacityMultiplier === 0) return null;
  const entities = scene.nodes.map((entry) => ({ id: entry.id, parentId: entry.parentId, ...entry.transform }));
  const matrix = calculateStudioBg3dThreeWorldMatrix(entities, nodeId);
  if (!matrix || !matrix.elements.every(Number.isFinite) || Math.abs(matrix.determinant()) < 1e-12) return null;
  const geometry = makeGeometry(node.primitiveKind);
  const material = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide });
  try {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.matrixAutoUpdate = false;
    mesh.matrix.copy(matrix);
    mesh.updateMatrixWorld(true);
    const bounds = new THREE.Box3().setFromObject(mesh);
    if (bounds.isEmpty() || ![bounds.min.y, bounds.max.y].every(Number.isFinite)) return null;
    const ray = new THREE.Raycaster(new THREE.Vector3(x, bounds.max.y + 0.01, z), new THREE.Vector3(0, -1, 0), 0, bounds.max.y - bounds.min.y + 0.02);
    const normalMatrix = new THREE.Matrix3().getNormalMatrix(matrix);
    for (const hit of ray.intersectObject(mesh, false)) {
      if (!hit.face) continue;
      const normal = hit.face.normal.clone().applyNormalMatrix(normalMatrix).normalize();
      if (![hit.point.x, hit.point.y, hit.point.z, normal.x, normal.y, normal.z].every(Number.isFinite) || normal.y < 0.25) continue;
      return { nodeId, point: [hit.point.x, hit.point.y, hit.point.z], normal: [normal.x, normal.y, normal.z] };
    }
    return null;
  } finally { geometry.dispose(); material.dispose(); }
}

/** 사용자가 지정한 루트 기준 접촉 높이만 보정하며 관절·원본 포즈는 바꾸지 않는다. */
export function placeStoryNativeStageOnSupport(
  transform: StudioShared3dCharacterStageTransform, support: StoryNativeStageSupport, contactOffsetY: number,
): StudioShared3dCharacterStageTransform | null {
  const y = support.point[1] - contactOffsetY;
  if (!Number.isFinite(contactOffsetY) || !Number.isFinite(y) || y < -10 || y > 10) return null;
  return { position: [transform.position[0], y, transform.position[2]], rotationY: transform.rotationY };
}
