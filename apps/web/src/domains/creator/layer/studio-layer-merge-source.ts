import { elBounds } from "../workspace/element-geometry";

import type { El } from "../studio-element-model";
import type { StudioMergeBakeImageSource } from "./studio-layer-merge-bake";

/** 일반 병합과 확장 블렌드가 같은 요소 경계·회전·반전·불투명도를 사용한다. */
export function createStudioLayerMergeSources(
  elements: readonly El[],
  ids: readonly string[],
): StudioMergeBakeImageSource[] {
  return ids
    .map((id) => elements.find((element) => element.id === id))
    .filter((element): element is El => Boolean(element))
    .map((element) => {
      const bounds = elBounds(element);
      return {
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
      };
    });
}
