import {
  BufferAttribute, Float16BufferAttribute, InstancedBufferAttribute, InstancedBufferGeometry, Material,
  Mesh, MeshPhysicalMaterial, MeshStandardMaterial, StaticDrawUsage, type BufferGeometry, type Object3D,
} from "three";

import { mergeStudioStaticSurfaces } from "../mesh-materials/studio-static-surfaces";
import { hasCanPrint, stageDisplayPalette } from "./studio-stage-display-palette";

type Surface = Mesh<BufferGeometry, MeshStandardMaterial>;

function canCombine(mesh: Mesh): mesh is Surface {
  const { material, geometry, matrixWorld } = mesh;
  // 탐사 드론 아랫면의 발광판 네 개는 같은 평면과 재질을 쓴다. 중앙 전면 렌즈는 별도로 정렬한다.
  const panel = material instanceof MeshPhysicalMaterial && /^Drone_ThrusterCore_[1-4]$/u.test(mesh.name)
    && material.name === "DroneV3_SensorLens";
  if (mesh.constructor !== Mesh || !mesh.visible || mesh.children.length || mesh.animations.length
    || mesh.morphTargetInfluences || mesh.customDepthMaterial || mesh.customDistanceMaterial
    || mesh.onBeforeRender !== Mesh.prototype.onBeforeRender || mesh.onAfterRender !== Mesh.prototype.onAfterRender
    || mesh.onBeforeShadow !== Mesh.prototype.onBeforeShadow || mesh.onAfterShadow !== Mesh.prototype.onAfterShadow
    || mesh.raycast !== Mesh.prototype.raycast || !matrixWorld.elements.every(Number.isFinite) || !(matrixWorld.determinant() > 0)
    || !(material instanceof MeshStandardMaterial) || (!panel && material.constructor !== MeshStandardMaterial)
    || !material.visible || (!panel && (material.transparent || material.opacity !== 1)) || material.vertexColors || material.wireframe
    || material.alphaTest || material.onBeforeCompile !== Material.prototype.onBeforeCompile
    || material.alphaMap || material.aoMap || material.bumpMap || material.displacementMap
    || (material.emissiveMap && material.emissiveMap !== material.map)
    || material.lightMap || material.metalnessMap || material.normalMap || material.roughnessMap || material.envMap
    || material.clippingPlanes || (!panel && !material.depthWrite) || !material.depthTest || !material.colorWrite) return false;
  const { attributes, index, drawRange } = geometry;
  const count = attributes.position?.count;
  if (!count || !attributes.normal || !index || index.count % 3 || !index.count
    || geometry instanceof InstancedBufferGeometry || geometry.groups.length || Object.keys(geometry.morphAttributes).length
    || drawRange.start !== 0 || (drawRange.count !== Infinity && drawRange.count !== index.count)
    || (material.map && !attributes.uv)) return false;
  return Object.entries(attributes).every(([name, attribute]) => (
    (name === "position" || name === "normal" || name === "uv")
    && attribute instanceof BufferAttribute && !(attribute instanceof InstancedBufferAttribute)
    && !(attribute instanceof Float16BufferAttribute) && attribute.array instanceof Float32Array
    && !attribute.normalized && attribute.count === count && attribute.itemSize === (name === "uv" ? 2 : 3)
    && attribute.usage === StaticDrawUsage
  ));
}

function drawKey(mesh: Surface) {
  const { material: m } = mesh;
  // 원래 텍스처가 있는 정밀형은 같은 재질끼리만 묶는다. 캔의 인쇄만 전용 배열로 모은다.
  // 발광 그림은 같은 재질을 공유하는 화면과 간판끼리만 묶는다.
  const map = m instanceof MeshPhysicalMaterial || m.emissiveMap ? m.uuid
    : !m.map ? "plain" : hasCanPrint(m.map) ? "print" : m.uuid;
  return [map, Boolean(mesh.geometry.attributes.uv), mesh.castShadow, mesh.receiveShadow, mesh.layers.mask,
    mesh.renderOrder, mesh.frustumCulled, m.side, m.shadowSide, m.flatShading, m.fog, m.toneMapped,
    m.blending, m.depthFunc, m.polygonOffset, m.polygonOffsetFactor, m.polygonOffsetUnits].join(":");
}

/** 승인한 정적 소품의 표시 전용 버퍼. 편집용 자식 경로와 원본 재질을 바꾸지 않는다. */
export function combineStageDisplaySurfaces(meshes: readonly Mesh[]) {
  const groups = new Map<string, Surface[]>();
  for (const mesh of meshes) {
    if (!canCombine(mesh)) continue;
    const key = drawKey(mesh);
    const group = groups.get(key);
    if (group) group.push(mesh);
    else groups.set(key, [mesh]);
  }

  const owned = new Set<{ dispose(): void }>();
  const combined = new Map<Mesh, readonly Surface[]>();
  const originals = new Set<Mesh>();
  const dispose = () => {
    for (const resource of owned) resource.dispose();
    owned.clear();
  };
  try {
    for (const parts of groups.values()) {
      if (parts.length < 2) continue;
      const merged = mergeStudioStaticSurfaces(parts, index => parts[index].matrixWorld);
      if (!merged) continue;
      owned.add(merged.geometry);
      merged.material = stageDisplayPalette(parts, merged.geometry, owned);
      for (const mesh of parts) originals.add(mesh);
      combined.set(merged, parts);
    }
  } catch (error) {
    dispose();
    throw error;
  }
  return { combined, originals, dispose };
}

/** 회전용 받침과 소품의 중심을 맞춘 다음 호출한다. 받침은 이때 아직 항등 변환이다. */
export function attachStageDisplaySurfaces(root: Object3D, stand: Object3D) {
  const meshes: Mesh[] = [];
  root.updateWorldMatrix(true, true);
  root.traverseVisible(object => {
    if (object instanceof Mesh) meshes.push(object);
  });
  const display = combineStageDisplaySurfaces(meshes);
  for (const mesh of display.originals) mesh.visible = false;
  for (const merged of display.combined.keys()) stand.add(merged);
  return () => {
    for (const merged of display.combined.keys()) merged.removeFromParent();
    for (const mesh of display.originals) mesh.visible = true;
    display.dispose();
  };
}
