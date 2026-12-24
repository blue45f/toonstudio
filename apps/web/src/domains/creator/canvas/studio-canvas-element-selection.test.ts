import { describe, expect, it } from "vitest";

import { canSelectStudioCanvasElement, isStudioCanvasPickArmed, isStudioCanvasToolArmed } from "./studio-canvas-element-selection";

const tools = {
  advancedFillArmed: false, autoColorScribbleCanvasArmed: false, bubbleShapeArmed: false,
  canvasPickArmed: false, commentPinArmed: false, cropArmed: false, dodgeBurnArmed: false,
  eyedropperActive: false, filterMaskPaintArmed: false, healCloneArmed: false,
  historyBrushArmed: false, layerMaskPaintArmed: false, liquifyArmed: false, nodeEditArmed: false,
  panelSplitArmed: false, pixelToolArmed: false, puppetWarpArmed: false, quickMaskArmed: false,
  smudgeArmed: false, wetMixArmed: false,
};
const idle = {
  ...tools, tool: "select" as const, activeSurfaceReviewLocked: false, canvasInteractionBlocked: false,
};

describe("캔버스를 누르거나 끌어 쓰는 도구", () => {
  it("아무 도구도 들지 않으면 그림을 고를 수 있다", () => {
    expect(isStudioCanvasToolArmed(tools)).toBe(false);
    expect(canSelectStudioCanvasElement(idle)).toBe(true);
    expect(canSelectStudioCanvasElement({ ...idle, tool: "draw" })).toBe(false);
  });

  it.each(Object.keys(tools))("%s 동안 누름은 도구의 것이라 고른 그림이 바뀌지 않는다", (flag) => {
    expect(isStudioCanvasToolArmed({ ...tools, [flag]: true })).toBe(true);
    expect(canSelectStudioCanvasElement({ ...idle, [flag]: true })).toBe(false);
  });

  it("꼬리 자리와 뽑을 색은 그 대상이 골라져 있을 때만 캔버스 누름을 가져간다", () => {
    const color = { bubbleAnchor: false, colorRange: true };
    const tail = { bubbleAnchor: true, colorRange: false };
    expect(isStudioCanvasPickArmed(color, "image")).toBe(true);
    expect(isStudioCanvasPickArmed(tail, "bubble")).toBe(true);
    for (const other of ["text", undefined] as const) {
      expect(isStudioCanvasPickArmed(color, other)).toBe(false);
      expect(isStudioCanvasPickArmed(tail, other)).toBe(false);
    }
    expect(isStudioCanvasPickArmed(color, "bubble")).toBe(false);
    expect(isStudioCanvasPickArmed(tail, "image")).toBe(false);
  });
});
