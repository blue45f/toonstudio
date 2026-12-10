import * as THREE from "three";
import { isStudioBg3dRendererHelper } from "./studio-bg3d-capture-exclusion";
import { StudioBg3dSectionGeometryError, STUDIO_BG3D_SECTION_TRIANGLE_LIMIT } from "./studio-bg3d-section-contours";
import type { StudioBg3dSectionSource } from "./studio-bg3d-section-mesh";

const ownedCaps = new WeakSet<THREE.Object3D>();
export function registerStudioBg3dSectionCapObject(object: THREE.Object3D): void { ownedCaps.add(object); }
export function isStudioBg3dSectionSource(object: THREE.Object3D): boolean {
  for (let current: THREE.Object3D | null = object; current; current = current.parent) {
    if (!current.visible || ownedCaps.has(current) || isStudioBg3dRendererHelper(current)) return false;
  }
  return true;
}
function sourceMeshes(scene: THREE.Scene, camera?: THREE.Camera): THREE.Mesh[] {
  const meshes: THREE.Mesh[] = []; let objects = 0;
  scene.traverseVisible((object) => {
    if (++objects > 50_000) throw new StudioBg3dSectionGeometryError("장면의 객체가 너무 많아 단면 채움을 중단했어요.");
    if (object instanceof THREE.Mesh && isStudioBg3dSectionSource(object) && (!camera || camera.layers.test(object.layers))) meshes.push(object);
  });
  return meshes;
}
function attributeVersion(attribute: THREE.BufferAttribute | THREE.InterleavedBufferAttribute | undefined): string {
  return attribute ? `${attribute.count}:${attribute instanceof THREE.InterleavedBufferAttribute ? attribute.data.version : attribute.version}` : "none";
}
/** 프레임마다 좌표 배열을 복사하지 않는다. 부모/포즈/인스턴스/가시성/재질 갱신을 모두 포함한다. */
export function studioBg3dSectionGeometrySignature(scene: THREE.Scene, camera?: THREE.Camera): string {
  scene.updateMatrixWorld(true);
  return `${camera?.layers.mask ?? "all"}\n` + sourceMeshes(scene, camera).map((mesh) => {
    const geometry = mesh.geometry, materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    return [mesh.uuid, geometry.uuid, attributeVersion(geometry.getAttribute("position")), attributeVersion(geometry.index ?? undefined),
      geometry.drawRange.start, geometry.drawRange.count, JSON.stringify(geometry.groups), mesh.matrixWorld.elements.join(","),
      mesh.morphTargetInfluences?.join(","), ...Object.values(geometry.morphAttributes).flat().map(attributeVersion),
      mesh instanceof THREE.SkinnedMesh ? mesh.skeleton.bones.map((bone) => bone.matrixWorld.elements.join(",")).join(";") : "",
      mesh instanceof THREE.InstancedMesh ? `${mesh.count}:${mesh.instanceMatrix.version}:${mesh.morphTexture?.version ?? 0}` : "",
      materials.map((material) => [material.uuid, material.visible, material.colorWrite, material.transparent, material.opacity, material.alphaTest, material.alphaHash, material.clippingPlanes?.length ?? 0,
        material.onBeforeCompile !== THREE.Material.prototype.onBeforeCompile, "map" in material ? Boolean(material.map) : false, "alphaMap" in material ? Boolean(material.alphaMap) : false,
        "displacementMap" in material ? Boolean(material.displacementMap) : false, "transmission" in material ? material.transmission : 0].join(":"))].join("|");
  }).join("\n");
}
function unsupportedMaterial(material: THREE.Material): boolean {
  return material instanceof THREE.ShaderMaterial || material instanceof THREE.RawShaderMaterial
    || material.onBeforeCompile !== THREE.Material.prototype.onBeforeCompile
    || ("displacementMap" in material && Boolean(material.displacementMap))
    || ("transmission" in material && typeof material.transmission === "number" && material.transmission > 0)
    || Boolean(material.clippingPlanes?.length)
    || (material.transparent && (material.opacity < 1 || ("map" in material && Boolean(material.map)) || ("alphaMap" in material && Boolean(material.alphaMap))))
    || ((material.alphaTest > 0 || material.alphaHash) && (("map" in material && Boolean(material.map)) || ("alphaMap" in material && Boolean(material.alphaMap))));
}
function ranges(mesh: THREE.Mesh): { start: number; count: number; material: THREE.Material }[] {
  const geometry = mesh.geometry, position = geometry.getAttribute("position"), length = geometry.index?.count ?? position?.count ?? 0;
  const draw = geometry.drawRange;
  if (!Number.isInteger(draw.start) || draw.start < 0 || (draw.count !== Infinity && (!Number.isInteger(draw.count) || draw.count < 0))) throw new StudioBg3dSectionGeometryError("메시의 그리기 범위가 올바르지 않아요.");
  const materials = mesh.material;
  const groups = Array.isArray(materials) ? geometry.groups.map((group) => ({ ...group, material: materials[group.materialIndex ?? 0] }))
    : [{ start: 0, count: length, material: materials }];
  return groups.flatMap((group) => {
    if (!group.material?.visible || !group.material.colorWrite || (group.material.transparent && group.material.opacity === 0)) return [];
    if (!Number.isInteger(group.start) || group.start < 0 || !Number.isInteger(group.count) || group.count < 0) throw new StudioBg3dSectionGeometryError("메시 재질 그룹의 범위가 올바르지 않아요.");
    const start = Math.max(group.start, draw.start), end = Math.min(length, group.start + group.count, draw.start + draw.count);
    return end - start < 3 ? [] : [{ start, count: Math.floor((end - start) / 3) * 3, material: group.material }];
  });
}

export function collectStudioBg3dSectionGeometry(scene: THREE.Scene, camera?: THREE.Camera): { sources: StudioBg3dSectionSource[]; skipped: number; warnings: string[] } {
  scene.updateMatrixWorld(true);
  const sources: StudioBg3dSectionSource[] = [], warnings = new Set<string>(); let triangles = 0, skipped = 0;
  const point = new THREE.Vector3(), matrix = new THREE.Matrix4(), instanceMatrix = new THREE.Matrix4();
  for (const mesh of sourceMeshes(scene, camera)) {
    const geometry = mesh.geometry, position = geometry.getAttribute("position"), groups = ranges(mesh);
    if (!position || position.itemSize < 3 || !groups.length) continue;
    const count = mesh instanceof THREE.InstancedMesh ? mesh.count : 1;
    if (!Number.isInteger(count) || count < 0 || (mesh instanceof THREE.InstancedMesh && count > mesh.instanceMatrix.count)) throw new StudioBg3dSectionGeometryError("인스턴스 개수가 올바르지 않아요.");
    const triangleCount = groups.reduce((sum, range) => sum + range.count / 3, 0);
    triangles += triangleCount * count;
    if (triangles > STUDIO_BG3D_SECTION_TRIANGLE_LIMIT) throw new StudioBg3dSectionGeometryError("단면 채움은 장면 전체 100,000개 삼각형까지 계산해요.");
    if (groups.some((group) => unsupportedMaterial(group.material))) {
      skipped += count; warnings.add("반투명·텍스처 구멍·재질별 절단·셰이더 변형 표면은 내부 채움을 생략해요."); continue;
    }
    const morphProxy = mesh instanceof THREE.InstancedMesh && mesh.morphTexture ? new THREE.Mesh(geometry, mesh.material) : null;
    for (let instance = 0; instance < count; instance += 1) {
      matrix.copy(mesh.matrixWorld);
      if (mesh instanceof THREE.InstancedMesh) {
        mesh.getMatrixAt(instance, instanceMatrix); matrix.multiply(instanceMatrix);
        if (morphProxy) mesh.getMorphAt(instance, morphProxy);
      }
      if (!matrix.elements.every(Number.isFinite) || Math.abs(matrix.determinant()) < 1e-14) { skipped += 1; warnings.add("크기가 0이거나 좌표가 유효하지 않은 메시의 채움을 생략해요."); continue; }
      const output = new Float64Array(triangleCount * 9); let cursor = 0;
      for (const range of groups) for (let i = range.start; i < range.start + range.count; i += 1) {
        const vertex = geometry.index?.getX(i) ?? i;
        if (!Number.isInteger(vertex) || vertex < 0 || vertex >= position.count) throw new StudioBg3dSectionGeometryError("메시의 정점 인덱스가 올바르지 않아요.");
        (morphProxy ?? mesh).getVertexPosition(vertex, point).applyMatrix4(matrix);
        output[cursor++] = point.x; output[cursor++] = point.y; output[cursor++] = point.z;
      }
      sources.push({ triangles: output, name: mesh.name || "메시" });
    }
  }
  return { sources, skipped, warnings: [...warnings] };
}
