import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";

const identity = new THREE.Matrix4();

/** 같은 정점 형식과 렌더 설정을 확인한 정적 메시만 결합한다. 원본이나 공유 재질에는 쓰지 않는다. */
export function mergeStudioStaticSurfaces(
  surfaces: readonly THREE.Mesh<THREE.BufferGeometry, THREE.Material>[],
  transformAt: (index: number) => THREE.Matrix4,
) {
  // 공유 원본을 복제한 뒤 다시 합치지 않고 병합 버퍼에서 각 부품의 정점 구간만 변환한다.
  const geometry = mergeGeometries(surfaces.map(surface => surface.geometry), false);
  if (!geometry) return null;
  const { position, normal, tangent } = geometry.attributes;
  let offset = 0;
  for (const [index, surface] of surfaces.entries()) {
    const end = offset + surface.geometry.attributes.position.count;
    const transform = transformAt(index);
    if (!transform.equals(identity)) {
      new THREE.BufferAttribute(position.array.subarray(offset * 3, end * 3), 3).applyMatrix4(transform);
      if (normal) new THREE.BufferAttribute(normal.array.subarray(offset * 3, end * 3), 3)
        .applyNormalMatrix(new THREE.Matrix3().getNormalMatrix(transform));
      if (tangent) new THREE.BufferAttribute(tangent.array.subarray(offset * 4, end * 4), 4).transformDirection(transform);
    }
    offset = end;
  }
  const first = surfaces[0];
  const mesh = new THREE.Mesh(geometry, first.material);
  mesh.layers.mask = first.layers.mask;
  mesh.castShadow = first.castShadow;
  mesh.receiveShadow = first.receiveShadow;
  mesh.frustumCulled = first.frustumCulled;
  mesh.renderOrder = first.renderOrder;
  return mesh;
}
