import * as THREE from "three";

import { costumeRegionKey } from "../contracts/character-document/character-garment-look";

import { isStudioAuthoredAttachment, STUDIO_VRM_CUSTOM_PART_OUTLINE_KEY } from "./studio-vrm-authored-attachment";
import {
  classifyMeshName,
  resolveCostumeMaterialBaseHex,
  tintColor,
  type CostumeSlot,
  type CostumeState,
} from "./studio-vrm-costume";

import type { VRM } from "@pixiv/three-vrm";

export interface StudioVrmCostumeMeshEntry {
  /** 직렬화·식별 키(노드 이름 우선, 비면 머티리얼 이름). */
  key: string;
  /** 표시용 이름. */
  label: string;
  slot: CostumeSlot;
  /** 원본 의상에 포함된 목 장식만 목을 덮는 옷 안에 가린다. */
  readonly neckwear?: boolean;
  mesh: THREE.Mesh;
}

// 원본 머티리얼 색(hex)을 메시별로 1회 캡처해 둔다(틴트는 항상 원본 기준 — 중첩 누적 방지).
const costumeBaseColorCache = new WeakMap<THREE.Material, string>();
// 장착 순서와 옷 갈아입기에 따라 생성 헤어의 명암 기준이 달라지지 않도록 최초 표시 상태만 기억한다.
const baseVisibility = new WeakMap<THREE.Mesh, boolean>();
export function studioVrmCostumeBaseVisibility(mesh: THREE.Mesh): boolean {
  return baseVisibility.get(mesh) ?? mesh.visible;
}

const isolatedCostumeMaterialMeshes = new WeakSet<THREE.Mesh>();
const appliedCostumeColors = new WeakMap<THREE.Material, { target: string; result: number }>();

function materialBaseHex(mat: THREE.Material): string {
  const cached = costumeBaseColorCache.get(mat);
  if (cached) return cached;
  const colored = mat as THREE.Material & {
    color?: THREE.Color;
    map?: THREE.Texture | null;
  };
  const currentHex = colored.color ? `#${colored.color.getHexString()}` : "#cccccc";
  const resolved = resolveCostumeMaterialBaseHex(currentHex, {
    hasMap: Boolean(colored.map),
    cached: null,
  });
  if (resolved.cacheable) {
    costumeBaseColorCache.set(mat, resolved.hex);
  }
  return resolved.hex;
}

/**
 * Clone materials lazily at the first recolor. Keeping the authored material on load preserves
 * VRoid/MToon textures and avoids a native-albedo flash followed by black garments.
 */
function isolateCostumeMaterialsForRecolor(mesh: THREE.Mesh): THREE.Material[] {
  let materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
  if (isolatedCostumeMaterialMeshes.has(mesh)) {
    return materials.filter((material): material is THREE.Material => Boolean(material));
  }
  const mannequinPoisoned = materials.some((material) => {
    const candidate = material as THREE.Material & { userData?: Record<string, unknown> };
    return candidate?.userData?.__vrmMannequinActive === true;
  });
  if (mannequinPoisoned) {
    return materials.filter((material): material is THREE.Material => Boolean(material));
  }
  materials = materials.map((material) => material.clone());
  mesh.material = Array.isArray(mesh.material) ? materials : materials[0]!;
  isolatedCostumeMaterialMeshes.add(mesh);
  return materials;
}

/** 씬그래프를 순회해 의상 슬롯에 해당하는 메시를 수집한다(피부·얼굴·눈·머리 제외). */
export function collectStudioVrmCostumeMeshes(vrm: VRM): StudioVrmCostumeMeshEntry[] {
  const entries: StudioVrmCostumeMeshEntry[] = [];
  const seenKeys = new Set<string>();
  vrm.scene.traverse((obj) => {
    if (!(obj as THREE.Mesh).isMesh) return;
    const mesh = obj as THREE.Mesh;
    // 원본 의상 목록에는 아바타 자신의 메시만 넣는다. 본에 붙인 소품·옷장 의상(`prop:`·`wardrobe:` 아래)과
    // 스튜디오가 덧씌운 외곽선 셸(이름 없는 장면 소품 그룹 아래의 `<소품 ID>:outline` 포함)은 원본 의상이 아니므로
    // 목록·색 바꾸기·자동 숨김에서 뺀다.
    if (isStudioAuthoredAttachment(mesh) || mesh.userData[STUDIO_VRM_CUSTOM_PART_OUTLINE_KEY] === true) return;
    const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    const matNames = materials.map((m) => (m as THREE.Material | undefined)?.name)
      .filter(Boolean) as string[];
    const materialClasses = matNames.map((name) => classifyMeshName(name));
    const explicitMaterialSlot = materialClasses
      .find((entry) => entry.slot !== null && entry.protected === null)?.slot ?? null;
    const hasProtectedMaterial = materialClasses.some((entry) => entry.protected !== null);
    // Exporters sometimes name every primitive simply "Body". An explicit clothing material is
    // stronger evidence than that generic node name, but a truly mixed skin+cloth material array
    // remains protected because mesh-level visibility would hide skin with the outfit.
    const cls = explicitMaterialSlot && !hasProtectedMaterial
      ? { slot: explicitMaterialSlot, protected: null }
      : classifyMeshName(mesh.name, ...matNames);
    if (cls.slot === null || cls.protected !== null) return;
    const baseKey = mesh.name || matNames[0] || `mesh-${entries.length}`;
    let key = baseKey;
    let duplicateIndex = 2;
    while (seenKeys.has(key)) {
      key = `${baseKey}#${duplicateIndex}`;
      duplicateIndex += 1;
    }
    seenKeys.add(key);
    // Do not clone or cache materials while collecting. Recolor owns the isolation boundary.
    // MToon은 같은 메시에 원래 재질과 선화 재질을 함께 붙인다.
    const neckwear = cls.slot === "accessory" && matNames.length === materials.length && matNames.length > 0
      && matNames.every(name => /(?:^|_)AccessoryNeck_\d+_CLOTH(?: \(Outline\))?$/i.test(name));
    entries.push({ key, label: mesh.name || matNames[0] || "메시", slot: cls.slot, mesh, ...(neckwear && { neckwear }) });
  });
  return entries;
}

/** G09 원본 의상의 재질(프리미티브) 영역 하나. */
export interface StudioVrmCostumeRegionEntry {
  /** `<메시 키>#m<재질 번호>` — 문서 · 같은 색 비교의 키. */
  readonly key: string;
  readonly meshKey: string;
  readonly materialIndex: number;
  /** 재질 이름에서 만든 기본 이름(사용자 이름이 없을 때 쓴다). */
  readonly defaultLabel: string;
  readonly slot: CostumeSlot;
  /** 지금 재질의 원래 색(리컬러 전 기준색). */
  readonly baseHex: string;
}

/** 수집된 의상 메시의 재질마다 영역을 만든다. 재질이 하나인 메시도 영역 하나다. */
export function listStudioVrmCostumeRegions(entries: readonly StudioVrmCostumeMeshEntry[]): StudioVrmCostumeRegionEntry[] {
  return entries.flatMap((entry) => {
    const materials = Array.isArray(entry.mesh.material) ? entry.mesh.material : [entry.mesh.material];
    // MToon 외곽선 재질(VRM 0.x 는 같은 메시에 외곽선 재질을 함께 싣는다)은 칠할 영역이 아니다.
    return materials.flatMap((material, materialIndex) => material && (material as { isOutline?: boolean }).isOutline !== true ? [{
      key: costumeRegionKey(entry.key, materialIndex),
      meshKey: entry.key,
      materialIndex,
      defaultLabel: material.name || (materials.length > 1 ? `${entry.label} ${materialIndex + 1}` : entry.label),
      slot: entry.slot,
      baseHex: materialBaseHex(material),
    }] : []);
  });
}

/** 수집된 의상 메시에 표시/숨김·리컬러 상태를 적용한다. 재질 영역 색(`regions`)이 메시 색보다 우선한다. */
export function applyStudioVrmCostumeState(
  entries: StudioVrmCostumeMeshEntry[],
  state: CostumeState,
) {
  for (const entry of entries) {
    if (!baseVisibility.has(entry.mesh)) baseVisibility.set(entry.mesh, entry.mesh.visible);
    entry.mesh.visible = !state.hidden.includes(entry.key);
    const meshTarget = state.recolor[entry.key];
    const regionCount = Array.isArray(entry.mesh.material) ? entry.mesh.material.length : 1;
    const regionTargets = Array.from({ length: regionCount }, (_, index) => state.regions?.[costumeRegionKey(entry.key, index)]);
    const target = meshTarget ?? (regionTargets.some((region) => region?.color) ? "region" : undefined);
    // PSD 영역 마스크가 사용자 이름을 레이어 이름으로 쓴다(색이 없는 영역도 이름은 붙는다).
    (Array.isArray(entry.mesh.material) ? entry.mesh.material : [entry.mesh.material]).forEach((material, index) => {
      if (material) material.userData.studioCostumeRegionLabel = regionTargets[index]?.label;
    });
    if (!target && !isolatedCostumeMaterialMeshes.has(entry.mesh)) {
      const nativeMaterials = Array.isArray(entry.mesh.material)
        ? entry.mesh.material
        : [entry.mesh.material];
      for (const material of nativeMaterials) {
        const candidate = material as (THREE.Material & {
          userData?: Record<string, unknown>;
        }) | undefined;
        if (candidate?.userData?.__vrmCostumeRecolorApplied === true) {
          candidate.userData.__vrmCostumeRecolorApplied = false;
        }
      }
      continue;
    }

    const materials = target
      ? isolateCostumeMaterialsForRecolor(entry.mesh)
      : (Array.isArray(entry.mesh.material) ? entry.mesh.material : [entry.mesh.material]);

    materials.forEach((m, index) => {
      const mat = m as (THREE.Material & {
        color?: THREE.Color;
        userData: Record<string, unknown>;
      }) | undefined;
      if (!mat || !mat.color) return;
      if (mat.userData.__vrmMannequinActive === true) return;
      const color = regionTargets[index]?.color ?? meshTarget;

      if (color) {
        const base = materialBaseHex(mat);
        mat.color.set(tintColor(base, color));
        appliedCostumeColors.set(mat, { target: color, result: mat.color.getHex() });
        mat.userData.__vrmCostumeRecolorApplied = true;
        mat.needsUpdate = true;
        return;
      }

      if (mat.userData.__vrmCostumeRecolorApplied === true) {
        const base = materialBaseHex(mat);
        mat.color.set(base);
        appliedCostumeColors.delete(mat);
        mat.userData.__vrmCostumeRecolorApplied = false;
        mat.needsUpdate = true;
      }
    });
  }
}

/** 옷장 자동 숨김까지 반영한 최종 상태와 대조한다. GLB에 담긴 임의의 userData는 적용 증거로 쓰지 않는다. */
export function isStudioVrmCostumeStateApplied(
  entries: readonly StudioVrmCostumeMeshEntry[],
  state: CostumeState,
): boolean {
  const meshes = new Set([...state.hidden, ...Object.keys(state.recolor)]);
  const regions = new Set(Object.keys(state.regions ?? {}));
  for (const { key, mesh } of entries) {
    if (mesh.visible === state.hidden.includes(key)) return false;
    meshes.delete(key);
    const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    if (!materials.length && Object.hasOwn(state.recolor, key)) return false;
    for (const [index, material] of materials.entries()) {
      const regionKey = costumeRegionKey(key, index);
      const region = state.regions?.[regionKey];
      if (region) {
        if (!material || material.userData.studioCostumeRegionLabel !== region.label) return false;
        regions.delete(regionKey);
      }
      const target = region?.color ?? state.recolor[key];
      if (!target) continue;
      const applied = appliedCostumeColors.get(material);
      if (!applied || applied.target !== target || !("color" in material)
        || !(material.color instanceof THREE.Color) || material.color.getHex() !== applied.result) return false;
    }
  }
  return meshes.size === 0 && regions.size === 0;
}
