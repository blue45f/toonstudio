/** 뒤집은 말풍선의 꼬리와 윤곽. 말풍선 하나 뒤집기, 고른 것 뒤집기, 페이지 반전 복사가 함께 쓴다. */
import { normalizeCustomShapePoints } from "./studio-bubble-custom-shape";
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

/** 꼬리가 붙여 둔 대상을 따라가는지. 그 꼬리는 뒤집어도 대상을 다시 향한다. 직접 만든 윤곽의 꼬리는 따라가지 않는다. */
export const tailFollowsAnchor = (bubble: Pick<BubbleEl, "tailAnchorId" | "tailAnchorPoint" | "customShapePoints">): boolean =>
  Boolean(bubble.tailAnchorId || bubble.tailAnchorPoint) && !normalizeCustomShapePoints(bubble.customShapePoints);

/** 말풍선을 상자의 가운데에서 뒤집을 때 달라지는 꼬리와 윤곽. */
export function mirroredBalloonLooks(
  source: Pick<BubbleEl, "variant" | "width" | "height" | "tail" | "tailDirection" | "tailXRatio" | "tailHeight" | "tailBend" | "extraTails" | "customShapePoints">,
  axis: BubbleMirrorAxis,
): Pick<Partial<BubbleEl>, "tail" | "tailDirection" | "tailXRatio" | "tailBend" | "extraTails" | "customShapePoints"> {
  const patch: ReturnType<typeof mirroredBalloonLooks> = {};
  const direction = source.tailDirection ?? "bottom";
  const points = normalizeCustomShapePoints(source.customShapePoints);

  // 꼬리를 꺼 둔 말풍선도 직접 만든 윤곽에 붙인 꼬리의 자리를 적어 둔다.
  if (source.tail !== "none" || (points && source.tailXRatio !== undefined)) {
    patch.tailDirection = mirroredTailEdge(direction, axis);
    if (tailSlidesWhenMirrored(direction, axis)) {
      // 생각 말풍선의 방울은 `tail`을 보고 흐르는 쪽을 정한다. 위아래 변에서는 자리까지 `tail`이 정하므로 자리를 또 뒤집으면 제자리로 온다.
      const dots = source.variant === "thought" && source.tail !== "none";
      const placed = source.tailXRatio !== undefined || source.tailHeight !== undefined;
      if (dots) patch.tail = mirroredTailSide(source.tail);
      if (!dots || (axis === "vertical" && placed)) patch.tailXRatio = mirroredTailRatio(source.tailXRatio);
      if (source.tailBend !== undefined && Number.isFinite(source.tailBend)) patch.tailBend = mirroredTailBend(source.tailBend);
    }
  }
  const extraTails = mirroredExtraTails(source.extraTails, axis);
  if (extraTails.length) patch.extraTails = extraTails;
  if (points) {
    const [odd, size] = axis === "horizontal" ? [0, source.width] : [1, source.height];
    patch.customShapePoints = points.map((value, index) => (index % 2 === odd ? tidy(size - value) : value));
  }
  return patch;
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
