/** 직접 만든 말풍선 윤곽은 점의 좌표라 상자 크기만 바꾸면 따라오지 않는다. 같은 비율로 함께 옮긴다. */
import { normalizeCustomShapePoints } from "./studio-bubble-custom-shape";

import type { BubbleEl, El } from "../studio-element-model";

export function scaleBubbleOutline(points: readonly number[], scaleX: number, scaleY: number): number[] {
  return points.map((value, index) => Math.round(value * (index % 2 === 0 ? scaleX : scaleY) * 100) / 100);
}

/** 크기를 바꾸는 변경에 새 윤곽을 더한다. 윤곽까지 정해 온 변경은 그대로 둔다. */
export function withScaledBubbleOutline(target: El, patch: Partial<El>): Partial<El> {
  if (target.type !== "bubble" || Object.hasOwn(patch, "customShapePoints")) return patch;
  const points = normalizeCustomShapePoints(target.customShapePoints);
  const { width = target.width, height = target.height } = patch as Partial<BubbleEl>;
  const [scaleX, scaleY] = [width / target.width, height / target.height];
  if (!points || !(scaleX > 0 && scaleY > 0) || (scaleX === 1 && scaleY === 1)) return patch;
  return { ...patch, customShapePoints: scaleBubbleOutline(points, scaleX, scaleY) } as Partial<El>;
}
