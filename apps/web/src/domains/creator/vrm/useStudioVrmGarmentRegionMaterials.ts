/**
 * 절차형 의상 재질에 장착 상태(옷 색 · 원단 · 부위별 색 · 무늬)를 제자리에서 입힌다(G09).
 *
 * 색 · 원단 · 영역만 바뀔 때 지오메트리 · 스켈레톤을 다시 만들면 현재 포즈가 새 바인드 포즈가 된다. 그래서 재질만
 * 갱신한다. 사용자 이미지 무늬는 디코드가 끝나면 한 번 더 적용한다.
 */
import { useThree } from "@react-three/fiber";
import { useLayoutEffect } from "react";

import { createStudioVrmGarmentWeaveNormalTexture, syncStudioVrmGarmentOutlineColor } from "./studio-vrm-custom-part-material";
import { STUDIO_VRM_CUSTOM_PART_OUTLINE_KEY } from "./studio-vrm-authored-attachment";
import { applyGarmentRegionMaterial, type GarmentPatternTiles, type GarmentRegionMaterialTarget } from "./studio-vrm-garment-region-material";
import { isStudioVrmMtoonMaterial } from "./studio-vrm-mtoon-brand";

import type { WardrobeEquip } from "./studio-vrm-wardrobe";
import type { MToonMaterial } from "@pixiv/three-vrm";
import type * as THREE from "three";

/** 의상 오브젝트 아래 모든 본 재질과 그 재질을 쓰는 지오메트리 · 재질 번호(외곽선 메시는 뺀다). */
export function collectGarmentRegionMaterialTargets(objects: readonly THREE.Object3D[]): GarmentRegionMaterialTarget[] {
  const targets: GarmentRegionMaterialTarget[] = [];
  const seen = new Set<MToonMaterial>();
  for (const root of objects) {
    root.traverse((object) => {
      const mesh = object as THREE.Mesh;
      if (!mesh.isMesh || mesh.userData[STUDIO_VRM_CUSTOM_PART_OUTLINE_KEY] === true) return;
      const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      materials.forEach((material, materialIndex) => {
        const mtoon = material as MToonMaterial;
        if (!isStudioVrmMtoonMaterial(mtoon) || mtoon.isOutline === true || seen.has(mtoon)) return;
        seen.add(mtoon);
        targets.push({ material: mtoon, geometry: mesh.geometry, materialIndex });
      });
    });
  }
  return targets;
}

export function useStudioVrmGarmentRegionMaterials(
  entries: readonly { readonly object: THREE.Object3D }[],
  equip: WardrobeEquip,
): void {
  const invalidate = useThree(state => state.invalidate);
  useLayoutEffect(() => {
    const targets = collectGarmentRegionMaterialTargets(entries.map((entry) => entry.object))
      .filter((target) => target.material.userData.studioVrmGarmentPart || target.material.userData.studioVrmGarmentSourcePart);
    if (targets.length === 0) return;
    let cancelled = false;
    const paint = () => {
      if (cancelled) return;
      const tiles: GarmentPatternTiles = new Map();
      const fabricChanged = targets.some(target => target.material.userData.studioVrmGarmentFabricId !== equip.fabricId);
      const replacementWeave = fabricChanged ? createStudioVrmGarmentWeaveNormalTexture(equip.fabricId) : null;
      const retiredTextures = new Set<THREE.Texture>();
      let replacementUsed = false;
      for (const target of targets) {
        const previousWeave = target.material.normalMap;
        const nextWeave = fabricChanged ? replacementWeave : previousWeave as THREE.DataTexture | null;
        applyGarmentRegionMaterial(target, equip, nextWeave, { onImageReady: paint, tiles });
        if (replacementWeave && target.material.normalMap === replacementWeave) replacementUsed = true;
        if (previousWeave && previousWeave !== target.material.normalMap) retiredTextures.add(previousWeave);
      }
      const primary = targets[0]?.material;
      if (primary) for (const entry of entries) syncStudioVrmGarmentOutlineColor(entry.object, primary);
      retiredTextures.forEach(texture => texture.dispose());
      if (replacementWeave && !replacementUsed) replacementWeave.dispose();
      invalidate();
    };
    paint();
    return () => { cancelled = true; };
  }, [entries, equip, invalidate]);
}
