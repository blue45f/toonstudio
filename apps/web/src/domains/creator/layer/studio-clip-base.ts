import { studioClipBaseIndexes } from "@toonstudio/contracts/studio-clip-run";

import type { El } from "../studio-element-model";

function isClippedToBelow(element: El): boolean {
  if (element.type === "adjustment") return element.clipToBelow === true;
  if (element.type === "image" && element.clipBelow === undefined) return element.adjustmentLayer?.scope === "clip-previous";
  return element.clipBelow === true;
}

/** 요소마다 알파를 빌려 오는 클리핑 기준의 위치. 규칙은 `studioClipBaseIndexes`에 있다. */
export function studioElementClipBases(elements: readonly El[]): readonly (number | null)[] {
  return studioClipBaseIndexes(elements.map((element) => ({
    clipped: isClippedToBelow(element), groupId: element.groupId ?? null,
  })));
}

/**
 * 요소의 위치를 받아, 그 요소를 자를 기준 요소와 위치를 돌려주는 함수를 만든다. 자르지 않고 그려야 하면 null이다.
 *
 * 숨긴 기준은 쓰지 않는다. 보정 레이어에는 자기 그림이 없으므로 기준으로 그릴 수 없다. 접어 넣은 합성 결과를 기준으로 삼는 일은
 * `buildStudioLiveAdjustmentRenderTree`가 맡는다.
 */
export function createStudioClipBaseResolver(
  elements: readonly El[],
  visible: (element: El) => boolean,
): (index: number) => { readonly element: El; readonly index: number } | null {
  const bases = studioElementClipBases(elements);
  return (index) => {
    const base = bases[index] ?? null;
    const element = base === null ? undefined : elements[base];
    if (base === null || element === undefined || !visible(element)) return null;
    const hasOwnPixels = element.type !== "adjustment" && !(element.type === "image" && element.adjustmentLayer !== undefined);
    return hasOwnPixels ? { element, index: base } : null;
  };
}
