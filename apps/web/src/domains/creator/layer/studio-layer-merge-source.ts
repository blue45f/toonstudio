import { elBounds } from "../workspace/element-geometry";
import { studioElementClipTree } from "./studio-clip-base";

import type { El } from "../studio-element-model";
import type { LayerGroup } from "./layers";
import type { StudioMergeBakeImageSource } from "./studio-layer-merge-bake";

/** 일반 병합과 확장 블렌드가 같은 요소 경계·회전·반전·불투명도·합성 모드·클리핑을 사용한다. */
export function createStudioLayerMergeSources(
  elements: readonly El[],
  ids: readonly string[],
  groups: readonly LayerGroup[],
): StudioMergeBakeImageSource[] {
  const clips = studioElementClipTree(elements, groups).items;
  return ids
    .map((id) => elements.findIndex((element) => element.id === id))
    .flatMap((index) => {
      const element = elements[index];
      if (!element) return [];
      const base = clips[index]?.base;
      const bounds = elBounds(element);
      return [{
        id: element.id,
        type: element.type,
        src: element.type === "image" ? element.src : undefined,
        x: bounds.x,
        y: bounds.y,
        width: Math.max(1, bounds.w),
        height: Math.max(1, bounds.h),
        opacity: element.opacity,
        rotation: "rotation" in element ? Number(element.rotation ?? 0) : 0,
        flipped: element.type === "image" ? element.flipped : undefined,
        flippedY: element.type === "image" ? element.flippedY : undefined,
        blendMode: element.blendMode,
        clipBelow: element.clipBelow,
        clipBase: base?.kind === "item" ? elements[base.index]?.id : undefined,
      }];
    });
}
