import { describe, expect, it } from "vitest";

import { canSelectStudioCanvasElement, isStudioCanvasToolArmed } from "./studio-canvas-element-selection";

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
});
