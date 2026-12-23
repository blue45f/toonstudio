import { isFlatTextPath, normalizeTextPath } from "./studio-text-path";

import type { El } from "../studio-element-model";

const hasAny = (list: readonly unknown[] | undefined) => (list?.length ?? 0) > 0;

/**
 * 캔버스 위에서 바로 고치지 못해 편집 창을 여는 글자. 캔버스 편집은 글자 하나에 입력 칸을 겹치는 방식이라,
 * 여러 조각으로 나눠 그리거나(세로쓰기·루비·구간 서식·글자 이동·도형 안) 곡선을 따라 그린 글자에는 겹칠 자리가 없다.
 */
export function studioTextNeedsEditDialog(el: El | null | undefined): boolean {
  if (el?.type === "bubble") return !!el.vertical;
  if (el?.type !== "text") return false;
  return !!el.vertical || !!el.flowShapeId || hasAny(el.rubySpans) || hasAny(el.rangeFormats) || hasAny(el.glyphOffsets)
    || (!!el.textPath && !isFlatTextPath(normalizeTextPath(el.textPath)));
}
