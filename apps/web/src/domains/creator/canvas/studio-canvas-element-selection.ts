import type { El } from "../studio-element-model";
import type { StudioCanvasViewportProps } from "./StudioCanvasViewportTypes";

/**
 * 캔버스를 누르거나 끌어 쓰는 도구. 이 가운데 하나라도 들고 있으면 누름은 도구의 것이다.
 * 새 도구는 여기에 더한다. 그림 고르기와 끌기, 크기 조절 손잡이가 함께 비켜 준다.
 */
const CANVAS_TOOL_FLAGS = [
  "advancedFillArmed",
  "autoColorScribbleCanvasArmed",
  "bubbleShapeArmed",
  "canvasPickArmed",
  "commentPinArmed",
  "cropArmed",
  "dodgeBurnArmed",
  "eyedropperActive",
  "filterMaskPaintArmed",
  "healCloneArmed",
  "historyBrushArmed",
  "layerMaskPaintArmed",
  "liquifyArmed",
  "nodeEditArmed",
  "panelSplitArmed",
  "pixelToolArmed",
  "puppetWarpArmed",
  "quickMaskArmed",
  "smudgeArmed",
  "wetMixArmed",
] as const satisfies readonly (keyof StudioCanvasViewportProps)[];

export type StudioCanvasToolState = Pick<
  StudioCanvasViewportProps,
  (typeof CANVAS_TOOL_FLAGS)[number]
>;

export type StudioCanvasElementSelectionState = StudioCanvasToolState & Pick<
  StudioCanvasViewportProps,
  "tool" | "activeSurfaceReviewLocked" | "canvasInteractionBlocked"
>;

/** 캔버스를 누르거나 끌어 쓰는 도구를 들었는지. */
export function isStudioCanvasToolArmed(state: StudioCanvasToolState): boolean {
  return CANVAS_TOOL_FLAGS.some((flag) => state[flag]);
}

/** 무장한 도구가 포인터를 소유하는 동안 렌더러와 관계없이 선택 대상을 유지한다. */
export function canSelectStudioCanvasElement(state: StudioCanvasElementSelectionState): boolean {
  return state.tool === "select"
    && !state.activeSurfaceReviewLocked
    && !state.canvasInteractionBlocked
    && !isStudioCanvasToolArmed(state);
}

/** 말풍선 꼬리 자리나 뽑을 색을 캔버스에서 누르게 하는 중인지. 대상이 골라져 있지 않으면 누름은 그림 고르기의 것이다. */
export function isStudioCanvasPickArmed(
  picks: { readonly bubbleAnchor: boolean; readonly colorRange: boolean },
  selectedType: El["type"] | undefined,
): boolean {
  return (picks.colorRange && selectedType === "image") || (picks.bubbleAnchor && selectedType === "bubble");
}
