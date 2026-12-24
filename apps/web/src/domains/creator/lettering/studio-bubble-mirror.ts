/** 뒤집은 말풍선의 꼬리 값. 말풍선 하나 뒤집기와 페이지 반전 복사가 함께 쓴다. */
import { normalizeExtraTails, type BubbleTailDirection, type BubbleTailSpec } from "./studio-bubble-path";

import type { BubbleEl } from "../studio-element-model";

export type BubbleMirrorAxis = "horizontal" | "vertical";

const OPPOSITE_EDGE: Record<BubbleMirrorAxis, Partial<Record<BubbleTailDirection, BubbleTailDirection>>> = {
  horizontal: { left: "right", right: "left" },
  vertical: { top: "bottom", bottom: "top" },
};
const OTHER_SIDE = { left: "right", right: "left", center: "center" } as const;

/** 소수 찌꺼기와 -0이 남으면 그대로인 값도 바뀐 것처럼 저장된다. */
const tidy = (value: number): number => Math.round(value * 100) / 100 + 0;

export const mirroredTailEdge = (edge: BubbleTailDirection, axis: BubbleMirrorAxis): BubbleTailDirection => OPPOSITE_EDGE[axis][edge] ?? edge;
/** 꼬리가 난 변은 그대로이고 그 변 위의 자리가 뒤집히는지. 아니면 맞은편 변의 같은 자리로 간다. */
export const tailSlidesWhenMirrored = (edge: BubbleTailDirection, axis: BubbleMirrorAxis): boolean => OPPOSITE_EDGE[axis][edge] === undefined;
export const mirroredTailRatio = (ratio: number | undefined): number =>
  tidy(1 - Math.min(1, Math.max(0, Number.isFinite(ratio) ? ratio! : 0.35)));
export const mirroredTailBend = (bend: number): number => tidy(-bend);
export const mirroredTailSide = (tail: BubbleEl["tail"]): "left" | "right" => (tail === "right" ? "left" : "right");

export function mirroredExtraTails(tails: unknown, axis: BubbleMirrorAxis): BubbleTailSpec[] {
  return normalizeExtraTails(tails).map((tail) => (tailSlidesWhenMirrored(tail.direction, axis)
    ? { ...tail, ratio: mirroredTailRatio(tail.ratio), side: OTHER_SIDE[tail.side], bend: mirroredTailBend(tail.bend ?? 0) }
    : { ...tail, direction: mirroredTailEdge(tail.direction, axis) }));
}

type TailedBubble = Pick<BubbleEl, "tail" | "tailDirection" | "tailXRatio" | "tailBend" | "extraTails" | "tailAnchorPoint" | "extraTailAnchorPoints">;

/**
 * 페이지를 좌우로 뒤집은 사본에서 달라지는 꼬리 값. 꼬리가 향하도록 정해 둔 점도 함께 뒤집는다.
 *
 * 위아래 변의 꼬리는 화자 쪽(`tail`)만 바꾸면 자리와 방울이 흐르는 쪽까지 뒤집힌다. 자리까지 바꾸면 도로 제자리로 온다.
 */
export function bubbleTailsOnMirroredPage(bubble: TailedBubble, pageWidth: number): Partial<BubbleEl> {
  const edge = bubble.tailDirection ?? "bottom";
  const across = ({ x, y }: { readonly x: number; readonly y: number }) => ({ x: pageWidth - x, y });
  const patch: Partial<BubbleEl> = {};
  if (!tailSlidesWhenMirrored(edge, "horizontal")) patch.tailDirection = mirroredTailEdge(edge, "horizontal");
  else {
    if (bubble.tail !== "none") patch.tail = mirroredTailSide(bubble.tail);
    // 꺼 둔 꼬리에는 직접 만든 윤곽에 붙인 꼬리의 자리만 적혀 있다.
    else if (bubble.tailXRatio !== undefined) patch.tailXRatio = mirroredTailRatio(bubble.tailXRatio);
    if (bubble.tailBend !== undefined) patch.tailBend = mirroredTailBend(bubble.tailBend);
  }
  if (bubble.extraTails) patch.extraTails = mirroredExtraTails(bubble.extraTails, "horizontal");
  if (bubble.tailAnchorPoint) patch.tailAnchorPoint = across(bubble.tailAnchorPoint);
  if (bubble.extraTailAnchorPoints) patch.extraTailAnchorPoints = bubble.extraTailAnchorPoints.map(across);
  return patch;
}
