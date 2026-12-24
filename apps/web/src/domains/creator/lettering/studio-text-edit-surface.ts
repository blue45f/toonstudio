import { studioTextNeedsLines } from "./studio-element-lines";
import { isFlatTextPath, normalizeTextPath } from "./studio-text-path";

import type { El } from "../studio-element-model";

/**
 * 캔버스 위에서 바로 고치지 못해 편집 창을 여는 글자. 캔버스 편집은 글자 하나에 입력 칸을 겹치는 방식이라,
 * 여러 조각으로 나눠 그리거나(세로쓰기·루비·구간 서식·글자 이동·도형 안) 곡선을 따라 그린 글자에는 겹칠 자리가 없다.
 */
export function studioTextNeedsEditDialog(el: El | null | undefined): boolean {
  if (el?.type !== "text" && el?.type !== "bubble") return false;
  if (el.vertical || studioTextNeedsLines(el)) return true;
  return el.type === "text" && (!!el.flowShapeId || (!!el.textPath && !isFlatTextPath(normalizeTextPath(el.textPath))));
}
