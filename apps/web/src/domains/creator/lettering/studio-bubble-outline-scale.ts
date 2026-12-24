/** 직접 만든 말풍선 윤곽은 점의 좌표라 상자 크기만 바꾸면 따라오지 않는다. 같은 비율로 함께 옮긴다. */
import { hasCustomBubbleShape, normalizeCustomShapePoints } from "./studio-bubble-custom-shape";

import type { BubbleEl, El } from "../studio-element-model";

export function scaleBubbleOutline(points: readonly number[], scaleX: number, scaleY: number): number[] {
  return points.map((value, index) => Math.round(value * (index % 2 === 0 ? scaleX : scaleY) * 100) / 100);
}

/**
 * 상자를 이 비율로 바꿀 때 함께 바꿀 값. 직접 만든 윤곽이 없으면 비어 있다.
 * 정해 둔 꼬리 밑동 폭도 윤곽과 함께 커져야, 꺾인 꼬리를 바꿀 때 윤곽 속의 꼬리를 알아본다.
 */
export function scaledBubbleOutline(
  bubble: Pick<BubbleEl, "customShapePoints" | "tailBase" | "tailDirection">, scaleX: number, scaleY: number,
): Pick<BubbleEl, "customShapePoints" | "tailBase"> {
  const points = normalizeCustomShapePoints(bubble.customShapePoints);
  if (!points) return {};
  const isOnSide = bubble.tailDirection === "left" || bubble.tailDirection === "right";
  return {
    customShapePoints: scaleBubbleOutline(points, scaleX, scaleY),
    ...(bubble.tailBase === undefined ? {} : { tailBase: Math.round(bubble.tailBase * (isOnSide ? scaleY : scaleX) * 100) / 100 }),
  };
}

/** 직접 만든 테두리 안에서 글자가 줄어드는 말풍선인지. 글에 맞춰 상자를 키우면 그림이 한쪽으로 늘어나므로 크기를 그대로 둔다. */
export const shrinksTextInOwnOutline = ({ customShapePoints, autoShrinkText }: Pick<BubbleEl, "customShapePoints" | "autoShrinkText">): boolean =>
  autoShrinkText === true && hasCustomBubbleShape(customShapePoints);

/** 크기를 바꾸는 변경에 새 윤곽을 더한다. 윤곽까지 정해 온 변경은 그대로 둔다. */
export function withScaledBubbleOutline(target: El, patch: Partial<El>): Partial<El> {
  if (target.type !== "bubble" || Object.hasOwn(patch, "customShapePoints")) return patch;
  const { width = target.width, height = target.height } = patch as Partial<BubbleEl>;
  const [scaleX, scaleY] = [width / target.width, height / target.height];
  if (!(scaleX > 0 && scaleY > 0) || (scaleX === 1 && scaleY === 1)) return patch;
  return { ...scaledBubbleOutline(target, scaleX, scaleY), ...patch } as Partial<El>;
}
