/**
 * PSD 의상 부위 마스크 캡처(G09). 부위마다 「가림을 반영한 마스크」를 다른 마스크와 같은 방식(나머지 그리기는
 * 홀드아웃, 선 숨김)으로 그리고, 번호 패스 하나로 합친다.
 *
 * 부위 = 절차형 의상의 색 영역(재질의 `colorRegion`) 또는 원본 의상의 재질(프리미티브). 부모 밑색 마스크(상의 ·
 * 하의 · 신발) 하나에 부위가 둘 이상일 때만 의미가 있으므로, 그런 부모의 부위만 그린다.
 */
import { STUDIO_VRM_CUSTOM_PART_OUTLINE_KEY } from "../../vrm/studio-vrm-authored-attachment";
import { collectStudioVrmCostumeMeshes } from "../../vrm/studio-vrm-costume-runtime";
import { WARDROBE_SLOT_LABELS } from "../../vrm/studio-vrm-wardrobe";
import { GARMENT_REGION_LABELS } from "../../vrm/studio-vrm-wardrobe-regions";

import {
  CHARACTER_PSD_MAX_GARMENT_REGIONS,
  combineCharacterGarmentRegionMasks,
  type CharacterGarmentRegionLegendEntry,
  type CharacterPsdGarmentRegionMask,
} from "./character-psd-garment-regions";

import type { CharacterMaskTarget } from "./character-sculpt-mask-scope";
import type { GarmentColorRegionId } from "../../contracts/character-document/character-garment-look";
import type { GarmentPart, WardrobeSlot } from "../../vrm/studio-vrm-wardrobe";
import type { VRM } from "@pixiv/three-vrm";
import type * as THREE from "three";

const WARDROBE_ROOT = /^wardrobe:(outer|top|bottom|shoes):/u;
const SLOT_MASK: Readonly<Record<WardrobeSlot, CharacterPsdGarmentRegionMask>> = {
  outer: "mask-top", top: "mask-top", bottom: "mask-bottom", shoes: "mask-shoes",
};
const COSTUME_MASK: Readonly<Record<string, CharacterPsdGarmentRegionMask>> = {
  outer: "mask-top", tops: "mask-top", onepiece: "mask-top", innerwear: "mask-top", bottoms: "mask-bottom", shoes: "mask-shoes",
};

export interface CharacterGarmentRegionGroup {
  readonly mask: CharacterPsdGarmentRegionMask;
  readonly label: string;
  readonly targets: readonly CharacterMaskTarget[];
}

function visibleInScene(object: THREE.Object3D): boolean {
  for (let node: THREE.Object3D | null = object; node; node = node.parent) if (!node.visible) return false;
  return true;
}

function materialsOf(mesh: THREE.Mesh): readonly (THREE.Material | undefined)[] {
  return Array.isArray(mesh.material) ? mesh.material : [mesh.material];
}

function addTarget(groups: Map<string, { mask: CharacterPsdGarmentRegionMask; label: string; slots: Map<THREE.Mesh, Set<number> | null> }>,
  id: string, mask: CharacterPsdGarmentRegionMask, label: string, mesh: THREE.Mesh, slot: number | null) {
  const group = groups.get(id) ?? { mask, label, slots: new Map() };
  if (slot === null) group.slots.set(mesh, null);
  else if (group.slots.get(mesh) !== null) group.slots.set(mesh, new Set([...(group.slots.get(mesh) ?? []), slot]));
  groups.set(id, group);
}

/** 보이는 의상 메시를 부위로 묶는다. 부모 마스크에 부위가 하나뿐이면 그 부모는 뺀다. */
export function collectCharacterGarmentRegionGroups(vrm: VRM, garmentRoots: readonly THREE.Object3D[]): CharacterGarmentRegionGroup[] {
  const groups = new Map<string, { mask: CharacterPsdGarmentRegionMask; label: string; slots: Map<THREE.Mesh, Set<number> | null> }>();
  for (const root of garmentRoots) {
    root.traverse((object) => {
      const mesh = object as THREE.Mesh;
      if (!mesh.isMesh || mesh.userData[STUDIO_VRM_CUSTOM_PART_OUTLINE_KEY] === true || !visibleInScene(mesh)) return;
      let found: WardrobeSlot | null = null;
      for (let node: THREE.Object3D | null = mesh; node && !found; node = node.parent) found = (WARDROBE_ROOT.exec(node.name)?.[1] as WardrobeSlot | undefined) ?? null;
      if (!found) return;
      const slot: WardrobeSlot = found;
      const materials = materialsOf(mesh);
      materials.forEach((material, index) => {
        if (!material || (material as { isOutline?: boolean }).isOutline === true) return;
        const part = (material.userData.studioVrmGarmentSourcePart ?? material.userData.studioVrmGarmentPart) as GarmentPart | undefined;
        const region: GarmentColorRegionId = part?.colorRegion ?? "body";
        addTarget(groups, `w:${slot}:${region}`, SLOT_MASK[slot], `${WARDROBE_SLOT_LABELS[slot]} · ${GARMENT_REGION_LABELS[region]}`,
          mesh, Array.isArray(mesh.material) ? index : null);
      });
    });
  }
  for (const entry of collectStudioVrmCostumeMeshes(vrm)) {
    const mask = COSTUME_MASK[entry.slot];
    if (!mask || !visibleInScene(entry.mesh)) continue;
    const materials = materialsOf(entry.mesh);
    materials.forEach((material, index) => {
      if (!material || (material as { isOutline?: boolean }).isOutline === true) return;
      const label = (material.userData.studioCostumeRegionLabel as string | undefined) || material.name || entry.label;
      addTarget(groups, `c:${entry.key}:${index}`, mask, `원본 · ${label}`.slice(0, 80), entry.mesh, Array.isArray(entry.mesh.material) ? index : null);
    });
  }
  const perMask = new Map<CharacterPsdGarmentRegionMask, number>();
  for (const group of groups.values()) perMask.set(group.mask, (perMask.get(group.mask) ?? 0) + 1);
  return [...groups.values()]
    .filter((group) => (perMask.get(group.mask) ?? 0) >= 2)
    .slice(0, CHARACTER_PSD_MAX_GARMENT_REGIONS)
    .map((group) => ({
      mask: group.mask,
      label: group.label,
      targets: [...group.slots].map(([mesh, slots]) => ({ mesh, slots })),
    }));
}

/**
 * 부위 마스크를 그려 번호 패스와 범례를 만든다. `renderMask` 는 다른 마스크와 같은 격리 렌더 후 알파만 남긴 RGBA
 * 를 돌려준다. 부위가 없거나 모두 보이지 않으면 null.
 */
export async function captureCharacterGarmentRegionPass(
  groups: readonly CharacterGarmentRegionGroup[],
  pixelCount: number,
  renderMask: (targets: readonly CharacterMaskTarget[]) => Promise<Uint8ClampedArray>,
): Promise<{ readonly rgba: Uint8ClampedArray; readonly legend: readonly CharacterGarmentRegionLegendEntry[] } | null> {
  if (groups.length === 0) return null;
  const masks: Uint8ClampedArray[] = [];
  for (const group of groups) masks.push(await renderMask(group.targets));
  const rgba = combineCharacterGarmentRegionMasks(masks, pixelCount);
  const present = new Set<number>();
  for (let i = 0; i < rgba.length; i += 4) if (rgba[i + 3]! > 0) present.add(rgba[i]!);
  const legend = groups.flatMap((group, index) => present.has(index + 1) ? [{ index: index + 1, mask: group.mask, label: group.label }] : []);
  return legend.length > 0 ? { rgba, legend } : null;
}
