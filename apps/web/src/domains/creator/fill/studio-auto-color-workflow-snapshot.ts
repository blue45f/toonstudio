import { isEffectivelyHidden, isEffectivelyLocked } from "../studio-layers";
import { hasActiveImageFilters } from "../render/studio-konva-filter-fields";
import { studioAutoColorLayerPairUnsupportedReason } from "./studio-auto-color-layer-pair-commit";
import { studioAutoColorPairCopy } from "./studio-auto-color-layer-pair-copy";
import type { StudioAutoColorLayerPairHostModel } from "./useStudioAutoColorLayerPairHost";
import type { StudioAutoColorWorkflowImage, StudioAutoColorWorkflowRecipe, StudioAutoColorWorkflowSourceOption } from "./studio-auto-color-workflow-contract";

function copyValue(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(copyValue);
  if (value && typeof value === "object") {
    if (Object.getPrototypeOf(value) !== Object.prototype) return structuredClone(value);
    return Object.fromEntries(Object.entries(value).map(([key, entry]) => [key, copyValue(entry)]));
  }
  return value;
}
/** 불변 문자열(src 포함)은 그대로 참조하고 가변 metadata만 복사한다. */
export function snapshotStudioAutoColorImage(image: StudioAutoColorWorkflowImage): StudioAutoColorWorkflowImage {
  const snapshot = { ...image };
  for (const [key, value] of Object.entries(image)) {
    if (value && typeof value === "object") Reflect.set(snapshot, key, copyValue(value));
  }
  return snapshot;
}
function sameValue(left: unknown, right: unknown): boolean {
  if (Object.is(left, right)) return true;
  if (!left || !right || typeof left !== "object" || typeof right !== "object") return false;
  if (Object.getPrototypeOf(left) !== Object.getPrototypeOf(right)) return false;
  if (left instanceof Date && right instanceof Date) return left.getTime() === right.getTime();
  const keys = Object.keys(left);
  return keys.length === Object.keys(right).length
    && keys.every(key => Object.hasOwn(right, key) && sameValue(Reflect.get(left, key), Reflect.get(right, key)));
}
export function sameStudioAutoColorImage(left: StudioAutoColorWorkflowImage, right: StudioAutoColorWorkflowImage, allowNewContent = false): boolean {
  const keys = Object.keys(left).filter(key => !allowNewContent || key !== "src");
  const otherKeys = Object.keys(right).filter(key => !allowNewContent || key !== "src");
  return keys.length === otherKeys.length && keys.every(key =>
    Object.hasOwn(right, key) && sameValue(Reflect.get(left, key), Reflect.get(right, key)));
}
export function studioAutoColorWorkflowInputKey(recipe: StudioAutoColorWorkflowRecipe): string {
  return JSON.stringify([recipe.sourceLayerId, recipe.character.kind,
    recipe.character.kind === "image" ? recipe.character.layerId : null,
    recipe.splitBackground, recipe.splitBackground ? recipe.backgroundLayerId ?? null : null]);
}
export function studioAutoColorWorkflowGroupKey(
  model: StudioAutoColorLayerPairHostModel, images: readonly StudioAutoColorWorkflowImage[],
): string {
  const ids = [...new Set(images.map(image => image.groupId).filter(id => id !== undefined))].sort();
  return JSON.stringify(ids.map(id => {
    const group = model.groups.find(value => value.id === id);
    return [id, group?.hidden ?? false, group?.locked ?? false];
  }));
}
export function studioAutoColorWorkflowImageReason(model: StudioAutoColorLayerPairHostModel, image: StudioAutoColorWorkflowImage): string | null {
  const policy = model.inspectorInteractionPolicy;
  if (policy.page.disabled) return policy.page.reason || studioAutoColorPairCopy("permission");
  if (isEffectivelyLocked(image, model.groups)) return studioAutoColorPairCopy("hintLocked");
  const index = model.elements.findIndex(element => element.id === image.id);
  if (index < 0 || model.elements[index + 1]?.clipBelow) return studioAutoColorPairCopy("clipped");
  return studioAutoColorLayerPairUnsupportedReason(image, hasActiveImageFilters(image)
    || (model.selected?.id === image.id && model.selectedImageHasActiveFilters));
}
export function studioAutoColorWorkflowSourceOptions(model: StudioAutoColorLayerPairHostModel): StudioAutoColorWorkflowSourceOption[] {
  return model.elements.filter((element): element is StudioAutoColorWorkflowImage => element.type === "image").map(image => {
    const unavailableReason = studioAutoColorWorkflowImageReason(model, image);
    return {
      id: image.id, name: image.name || image.id, contentKey: image.src,
      hidden: isEffectivelyHidden(image, model.groups), unavailableReason,
      geometryKey: JSON.stringify([image.x, image.y, image.width, image.height, image.rotation ?? 0,
        image.skewX ?? 0, image.skewY ?? 0, image.flipped ?? false, image.flippedY ?? false,
        image.opacity ?? 1, image.blendMode ?? "source-over", image.groupId ?? null, image.frameClipId ?? null,
        image.noClip ?? false, isEffectivelyLocked(image, model.groups), unavailableReason]),
    };
  });
}
