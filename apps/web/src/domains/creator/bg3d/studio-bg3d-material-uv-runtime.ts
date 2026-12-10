import * as THREE from "three";
import { cloneStudioMToonTextureSnapshot } from "../mesh-materials/studio-mtoon-texture-snapshot";
import { synchronizeStudioMToonMaterialOverride } from "../mesh-materials/studio-mtoon-instance-materials";
import { normalizeStudioBg3dMaterialUvTransform } from "../contracts/studio-bg3d-material-uv";
import type { StudioBg3dMaterialUvTransform } from "./studio-bg3d-scene-document-types";

// 환경·matcap 맵은 UV 공간이 아니므로 포함하지 않는다. UV1/UV2 채널은 원본 channel을 잇는다.
const UV_MAP_KEYS = [
  "map", "alphaMap", "aoMap", "lightMap", "bumpMap", "normalMap", "displacementMap",
  "emissiveMap", "roughnessMap", "metalnessMap", "clearcoatMap", "clearcoatRoughnessMap",
  "clearcoatNormalMap", "iridescenceMap", "iridescenceThicknessMap", "sheenColorMap",
  "sheenRoughnessMap", "specularMap", "specularColorMap", "specularIntensityMap",
  "transmissionMap", "thicknessMap", "anisotropyMap", "shadeMultiplyTexture",
  "shadingShiftTexture", "rimMultiplyTexture", "outlineWidthMultiplyTexture", "uvAnimationMaskTexture",
] as const;

/** 호출자는 편집 클론 재질만 전달한다. 원본 Texture/Source/image를 수정·dispose하지 않는다. */
export function applyStudioBg3dMaterialUvTransform(
  root: THREE.Object3D,
  transform: StudioBg3dMaterialUvTransform | undefined,
): () => void {
  if (!transform) return () => {};
  const uv = normalizeStudioBg3dMaterialUvTransform(transform);
  if (!uv) throw new Error("텍스처 UV 크기·위치·회전 범위가 올바르지 않아요.");
  const adjustment = new THREE.Matrix3().setUvTransform(uv.offset[0], uv.offset[1], uv.scale[0], uv.scale[1], THREE.MathUtils.degToRad(uv.rotationDegrees), 0.5, 0.5);
  const ownedBySource = new Map<THREE.Texture, THREE.Texture>();
  const bindings: { material: THREE.Material; key: string; source: THREE.Texture; owned: THREE.Texture }[] = [];
  const visited = new Set<THREE.Material>();
  let released = false;
  const restore = () => {
    if (released) return;
    released = true;
    const changed = new Set<THREE.Material>();
    for (const { material, key, source, owned } of bindings.reverse()) {
      if (Reflect.get(material, key) !== owned) continue;
      Reflect.set(material, key, source); changed.add(material); material.needsUpdate = true;
    }
    try { for (const material of changed) synchronizeStudioMToonMaterialOverride(material); }
    finally { for (const owned of ownedBySource.values()) owned.dispose(); }
  };
  try {
    root.traverse(object => {
      if (!(object instanceof THREE.Mesh || object instanceof THREE.Line || object instanceof THREE.Points || object instanceof THREE.Sprite)) return;
      for (const material of Array.isArray(object.material) ? object.material : [object.material]) {
        if (visited.has(material)) continue;
        visited.add(material);
        let changed = false;
        for (const key of UV_MAP_KEYS) {
          const source: unknown = Reflect.get(material, key);
          if (!(source instanceof THREE.Texture) || source.mapping !== THREE.UVMapping) continue;
          let owned = ownedBySource.get(source);
          if (!owned) {
            owned = cloneStudioMToonTextureSnapshot(source);
            // 원본의 KHR_texture_transform·수동 행렬에 추가 변환을 합성한다.
            owned.matrix.premultiply(adjustment); ownedBySource.set(source, owned);
          }
          bindings.push({ material, key, source, owned }); Reflect.set(material, key, owned); changed = true;
        }
        if (changed) { synchronizeStudioMToonMaterialOverride(material); material.needsUpdate = true; }
      }
    });
  } catch (error) { restore(); throw error; }
  return restore;
}

/** 표면 페인트도 렌더된 좌표·래핑을 따른다. 기존 획의 좌하단 UV 규약은 그대로 둔다. */
export function resolveStudioBg3dUvPaintPoint(hit: {
  readonly object: THREE.Object3D; readonly face?: { materialIndex?: number } | null;
  readonly uv?: THREE.Vector2; readonly uv1?: THREE.Vector2;
}): THREE.Vector2 | null {
  if (!(hit.object instanceof THREE.Mesh)) return null;
  const material = Array.isArray(hit.object.material) ? hit.object.material[hit.face?.materialIndex ?? 0] : hit.object.material;
  const map: unknown = material ? Reflect.get(material, "map") : null;
  if (!(map instanceof THREE.Texture) || map.mapping !== THREE.UVMapping) return null;
  const uv = map.channel === 0 ? hit.uv : map.channel === 1 ? hit.uv1 : undefined;
  if (!uv) return null;
  const point = map.transformUv(uv.clone());
  if (map.flipY) point.y = 1 - point.y;
  return Number.isFinite(point.x) && Number.isFinite(point.y) ? point : null;
}
