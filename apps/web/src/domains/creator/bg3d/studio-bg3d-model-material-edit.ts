import type { BgCustomModelInstance } from "../workspace/background-3d-model";
import type { BgPrimitive } from "../workspace/background-3d-metadata";
import { DEFAULT_STUDIO_BG3D_MATERIAL_OVERRIDE, normalizeStudioBg3dMaterialOverride, type StudioBg3dMaterialOverride } from "./studio-bg3d-scene-document";

export type StudioBg3dModelMaterialUpdate = StudioBg3dMaterialOverride | null
  | ((current: StudioBg3dMaterialOverride) => StudioBg3dMaterialOverride);

export function updateStudioBg3dModelMaterial(
  live: { readonly primitives: readonly BgPrimitive[]; readonly customModels: readonly BgCustomModelInstance[] },
  id: string,
  update: StudioBg3dModelMaterialUpdate,
): BgCustomModelInstance[] | null {
  const model = live.customModels.find(entry => entry.id === id);
  if (!model) return null;
  const entities = new Map([...live.primitives, ...live.customModels].map(entry => [entry.id, entry]));
  const visited = new Set<string>();
  let target: BgPrimitive | BgCustomModelInstance = model;
  for (;;) {
    if (target.locked || visited.has(target.id)) return null;
    if (!target.parentId) break;
    visited.add(target.id);
    const parent = entities.get(target.parentId);
    if (!parent) return null;
    target = parent;
  }
  const requested = typeof update === "function"
    ? update(model.materialOverride ?? DEFAULT_STUDIO_BG3D_MATERIAL_OVERRIDE)
    : update;
  const materialOverride = requested === null ? undefined : normalizeStudioBg3dMaterialOverride(requested) ?? undefined;
  if (requested && (!materialOverride || (requested.uvTransform && !materialOverride.uvTransform))) return null;
  if (JSON.stringify(materialOverride) === JSON.stringify(model.materialOverride)) return null;
  return live.customModels.map(entry => entry.id === id ? { ...entry, materialOverride } : entry);
}
