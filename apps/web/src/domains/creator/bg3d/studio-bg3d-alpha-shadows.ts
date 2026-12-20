/** 표시용 BLEND를 바꾸지 않고 그림자에는 첫 가시 표면 규칙을 적용한다. */
import * as THREE from "three";
import { isStudioBg3dAlphaGeometryMaterial, studioBg3dGeometryAlphaCutoff } from "./studio-bg3d-alpha-geometry";

const owned = new WeakMap<THREE.Mesh, { depth: THREE.Material; distance: THREE.Material }>();

export function isStudioBg3dAlphaShadowOwner(mesh: THREE.Mesh): boolean {
  const entry = owned.get(mesh);
  return Boolean(entry && entry.depth === mesh.customDepthMaterial && entry.distance === mesh.customDistanceMaterial);
}

export function installStudioBg3dAlphaShadows(root: THREE.Object3D): () => void {
  const disposals: (() => void)[] = [];
  try {
    root.traverse((object) => {
      if (!(object instanceof THREE.Mesh)) return;
      const materials: THREE.Material[] = Array.isArray(object.material) ? object.material : [object.material];
      if (!materials.some((material) => isStudioBg3dAlphaGeometryMaterial(material) && studioBg3dGeometryAlphaCutoff(material) > 0)) return;
      // 캐시 원본이나 사용자 정의 그림자 셰이더를 대체하지 않는다.
      if (object.customDepthMaterial || object.customDistanceMaterial || owned.has(object)) throw new Error("투명 표면의 사용자 정의 그림자 재질을 함께 적용할 수 없어요.");
      const depth = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking });
      const distance = new THREE.MeshDistanceMaterial();
      const previous = object.onBeforeShadow;
      const before: typeof object.onBeforeShadow = (...args) => {
        previous.apply(object, args);
        // WebGPU는 조명별로 공유하는 노드 재질을 넘기고 원본 표면에서 그림자를 계산한다.
        // 이 재질에 WebGL 전용 깊이·거리 값을 쓰면 다른 물체의 그림자까지 바뀐다.
        const renderer = args[0], target = args[5];
        if (renderer && "isWebGPURenderer" in renderer && renderer.isWebGPURenderer === true
          && target && "isShadowPassMaterial" in target && target.isShadowPassMaterial === true
          && "isNodeMaterial" in target && target.isNodeMaterial === true && isStudioBg3dAlphaShadowOwner(object)) return;
        let material: THREE.Material | THREE.Material[] = object.material;
        if (Array.isArray(material)) {
          // Three의 콜백 선언은 Object3D Group이지만 실제 값은 BufferGeometry의 재질 그룹이다.
          const group: unknown = args[6];
          if (group === null || typeof group !== "object" || !("materialIndex" in group)
            || typeof group.materialIndex !== "number" || !Number.isSafeInteger(group.materialIndex)
            || group.materialIndex < 0 || group.materialIndex >= material.length) {
            throw new Error("그림자 표면의 재질 그룹 인덱스가 올바르지 않아요.");
          }
          const source = material[group.materialIndex];
          if (!source) throw new Error("그림자 표면의 재질 슬롯이 없어요.");
          material = source;
        }
        if (!material) throw new Error("그림자 표면의 재질 슬롯이 없어요.");
        // WebGLShadowMap이 map/alphaMap/side를 현재 슬롯에서 복사한 뒤 호출한다.
        if (target !== depth && target !== distance) throw new Error("그림자 재질 소유권이 바뀌었어요.");
        target.alphaTest = studioBg3dGeometryAlphaCutoff(material);
        target.opacity = target.alphaTest > 0 ? material.opacity : 1;
      };
      object.customDepthMaterial = depth; object.customDistanceMaterial = distance;
      object.onBeforeShadow = before; owned.set(object, { depth, distance });
      disposals.push(() => {
        if (object.customDepthMaterial === depth) object.customDepthMaterial = undefined;
        if (object.customDistanceMaterial === distance) object.customDistanceMaterial = undefined;
        if (object.onBeforeShadow === before) object.onBeforeShadow = previous;
        if (owned.get(object)?.depth === depth) owned.delete(object);
        depth.dispose(); distance.dispose();
      });
    });
  } catch (error) {
    for (const dispose of disposals.reverse()) dispose();
    throw error;
  }
  return () => { for (const dispose of disposals.splice(0).reverse()) dispose(); };
}
