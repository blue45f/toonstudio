import { describe, expect, it } from "vitest";

import { computeStudioBubbleFitHeight } from "../cuttoon-edit/studio-host-element-layout-helpers";
import { bubbleBoxBeforeRatio, bubbleHeightAfterRatio } from "./studio-bubble-glyph-ratio";
import {
  bubbleHorizontalPadding, bubbleTextBoxHeight, bubbleTextBoxWidth, bubbleVerticalPaddingTotal,
} from "./studio-bubble-text-fit";

import type { BubbleEl } from "../studio-element-model";

const BUBBLE: BubbleEl = {
  id: "b", type: "bubble", variant: "speech", text: "가".repeat(60), x: 0, y: 0, width: 240, height: 60, rotation: 0,
  fill: "#ffffff", textFill: "#111111", fontSize: 24,
};
const fitHeight = (patch: Partial<BubbleEl>) =>
  computeStudioBubbleFitHeight({ selected: { ...BUBBLE, ...patch }, groups: [], webtoonTheme: "classic" })!.height;

describe("대사의 가로·세로 비율과 말풍선 크기", () => {
  it("비율이 없으면 말풍선 크기를 그대로 쓴다", () => {
    expect(bubbleBoxBeforeRatio(BUBBLE, 24)).toEqual({ boxWidth: 240, boxHeight: 60 });
    expect(bubbleHeightAfterRatio(BUBBLE, 24, 91.5)).toBe(91.5);
  });

  it("비율을 곱하면 실제 말풍선의 안쪽 여백에 꼭 맞는다", () => {
    const bubble = { ...BUBBLE, height: 200, textHorizontalRatio: 80, textVerticalRatio: 125 };
    const { boxWidth, boxHeight } = bubbleBoxBeforeRatio(bubble, 24);
    expect(bubbleTextBoxWidth(boxWidth, 24) * 0.8).toBeCloseTo(240 - bubbleHorizontalPadding(24) * 2);
    expect(bubbleTextBoxHeight(boxHeight, 24) * 1.25).toBeCloseTo(200 - bubbleVerticalPaddingTotal(24));
    expect(bubbleHeightAfterRatio(bubble, 24, boxHeight)).toBeCloseTo(200);
  });

  it("장평을 줄이면 줄이 줄어 «높이를 글에 맞춤»도 낮아지고, 세로로 늘이면 높아진다", () => {
    const plain = fitHeight({});
    expect(fitHeight({ textHorizontalRatio: 70 })).toBeLessThan(plain);
    expect(fitHeight({ textHorizontalRatio: 130 })).toBeGreaterThan(plain);
    const down = bubbleVerticalPaddingTotal(24);
    expect(fitHeight({ textVerticalRatio: 150 }) - down).toBeCloseTo((plain - down) * 1.5);
  });
});
