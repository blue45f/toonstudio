import { IMAGE_ADJUSTMENT_RANGES } from "../filter/filters";
import { isEffectivelyLocked, type LayerGroup } from "../layer/layers";
import { hasActiveImageFilters } from "../render/studio-konva-filter-fields";
import { allFiltersResetPatch } from "../workspace/looks";

import type { ImageFilterFields } from "../render/studio-konva-filter-fields";
import type { El, ImageEl } from "../studio-element-model";

export type StudioImageToneKey = "brightness" | "contrast" | "saturation" | "hue";

/** 그림 하나를 고쳤을 때와 같은 범위와 간격. 공유 원고가 받는 범위이기도 하다. */
export const STUDIO_IMAGE_TONE_RANGES: Readonly<
  Record<StudioImageToneKey, { readonly min: number; readonly max: number; readonly step: number }>
> = {
  brightness: { min: -0.8, max: 0.8, step: 0.05 },
  contrast: { min: -80, max: 80, step: 1 },
  saturation: IMAGE_ADJUSTMENT_RANGES.saturation,
  hue: IMAGE_ADJUSTMENT_RANGES.hue,
};

/** 고른 그림 가운데 바꿀 수 있는 것과 잠겨서 두는 것의 수. 보정 레이어는 자기 그림이 없어 뺀다. */
export function studioMultiImageTargets(
  elements: readonly El[],
  selectedIds: readonly string[],
  groups: readonly LayerGroup[],
): { readonly targets: readonly ImageEl[]; readonly lockedCount: number } {
  const selected = new Set(selectedIds);
  const images = elements.filter((element): element is Extract<El, { type: "image" }> =>
    element.type === "image" && !element.adjustmentLayer && selected.has(element.id));
  const targets = images.filter((image) => !isEffectivelyLocked(image, groups));
  return { targets, lockedCount: images.length - targets.length };
}

/** 대상 그림이 함께 가진 값. 서로 다르면 첫 그림의 값을 대표로 쓴다. */
export function studioMultiImageTone(
  targets: readonly ImageEl[],
  key: StudioImageToneKey,
): { readonly value: number; readonly mixed: boolean } {
  const values = targets.map((image) => image[key] ?? 0);
  const value = values[0] ?? 0;
  return { value, mixed: values.some((other) => other !== value) };
}

/** 대상 그림에 같은 값을 적는다. 달라지는 그림이 없으면 null이다. */
export function patchStudioMultiImages(
  elements: readonly El[],
  targets: readonly ImageEl[],
  patch: Partial<ImageFilterFields>,
): El[] | null {
  const ids = new Set(targets.map(({ id }) => id));
  const entries = Object.entries(patch) as [keyof ImageFilterFields, unknown][];
  let changed = false;
  const next = elements.map((element) => {
    if (element.type !== "image" || !ids.has(element.id)) return element;
    const current: ImageFilterFields = element;
    if (entries.every(([key, value]) => current[key] === value)) return element;
    changed = true;
    return { ...element, ...patch };
  });
  return changed ? next : null;
}

/** 복사할 필터가 있는지. 조절했다가 모두 되돌린 그림에는 없고, 꺼 둔 스마트 필터는 있는 것으로 본다. */
export function hasCopyableFilters(filters: Partial<ImageFilterFields>): boolean {
  return hasActiveImageFilters(filters) || (filters.smartFilters?.entries.length ?? 0) > 0;
}

/** 그림 하나에 붙여 넣을 때처럼, 있던 필터를 비우고 복사한 필터만 남긴다. */
export function studioPastedFilterPatch(clipboard: Partial<ImageFilterFields>): Partial<ImageFilterFields> {
  return { ...allFiltersResetPatch(), ...clipboard };
}
