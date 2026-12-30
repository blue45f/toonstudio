import { BufferAttribute, InstancedMesh, Mesh, SkinnedMesh, Vector3, type Box3, type Matrix4, type Object3D } from "three";

import { measureStudioBg3dModelBounds } from "./studio-bg3d-model-bounds";
import {
  isStudioBg3dArtworkPropHeight, readStudioBg3dModelMetricPolicy, STUDIO_BG3D_ARTWORK_PROP_KEY,
} from "./studio-bg3d-model-metric-policy";
import { STUDIO_BG3D_AUTO_FIT_TARGET_SIZE } from "./studio-bg3d-model-scale-contract";

const measured = new WeakMap<Mesh, {
  readonly root: Object3D; readonly geometry: Mesh["geometry"];
  readonly position: BufferAttribute; readonly data: BufferAttribute["array"]; readonly version: number;
  readonly matrix: Matrix4; readonly bounds: Box3;
}>();

/** 최초 반입과 일반 배치는 매번 실측한다. 편집기 캐시의 정적 원본만 손 도구에서 반복해서 읽는다. */
function originalBounds(root: Object3D, mesh: Mesh) {
  const geometry = mesh.geometry, position = geometry.getAttribute("position");
  if (root.parent || mesh.parent !== root || !(position instanceof BufferAttribute) || geometry.morphAttributes.position?.length) {
    return measureStudioBg3dModelBounds(root);
  }
  root.updateWorldMatrix(false, true);
  const previous = measured.get(mesh);
  if (previous && previous.root === root && previous.geometry === geometry
    && previous.position === position && previous.data === position.array && previous.version === position.version
    && previous.matrix.equals(mesh.matrixWorld)) return previous.bounds;
  const bounds = measureStudioBg3dModelBounds(root);
  measured.set(mesh, { root, geometry, position, data: position.array, version: position.version, matrix: mesh.matrixWorld.clone(), bounds });
  return bounds;
}

/** 원화 소품의 표식과 실제 형상을 함께 확인한다. 이 표식은 이용 권리의 근거가 아니다. */
export function readStudioBg3dArtworkPropMesh(
  root: Object3D,
  space: "source" | { readonly normalizationScale: number; readonly cacheOriginalBounds?: boolean },
): Mesh | null {
  const marker: unknown = root.userData[STUDIO_BG3D_ARTWORK_PROP_KEY];
  if (!marker || typeof marker !== "object" || !("version" in marker) || marker.version !== 1
    || !readStudioBg3dModelMetricPolicy(marker) || !("heightMetres" in marker) || !isStudioBg3dArtworkPropHeight(marker.heightMetres)
    || root.children.length !== 1 || root.animations.length) return null;
  const mesh = root.children[0];
  if (!(mesh instanceof Mesh) || mesh instanceof InstancedMesh || mesh instanceof SkinnedMesh
    || mesh.children.length || mesh.animations.length || mesh.morphTargetInfluences?.length || !mesh.geometry.index
    || !mesh.geometry.getAttribute("position") || !mesh.geometry.getAttribute("uv") || !mesh.geometry.getAttribute("normal")) return null;
  // 재질 처리 시점에는 GLB 원본 크기다. 배치할 때만 2m로 정규화한 캐시의 역배율을 적용한다.
  const scale = space === "source" ? 1 : space.normalizationScale;
  if (!Number.isFinite(scale) || scale < 0.001 || scale > 1000
    || root.scale.toArray().some(value => value !== scale)) return null;
  const bounds = space !== "source" && space.cacheOriginalBounds ? originalBounds(root, mesh) : measureStudioBg3dModelBounds(root);
  const size = bounds.getSize(new Vector3()).divideScalar(scale);
  const center = bounds.getCenter(new Vector3()).divideScalar(scale);
  if (space !== "source" && Math.abs(Math.max(size.x, size.y, size.z) * scale - STUDIO_BG3D_AUTO_FIT_TARGET_SIZE) > 1e-6) return null;
  return size.toArray().every(value => Number.isFinite(value) && value > 0)
    && Math.abs(center.x) <= 1e-6 && Math.abs(center.z) <= 1e-6 && Math.abs(bounds.min.y / scale) <= 1e-6
    && Math.abs(size.y - marker.heightMetres) <= 1e-6 ? mesh : null;
}
