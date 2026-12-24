import { describe, expect, it, vi } from "vitest";

import { createStudioKonvaPixels } from "../__fixtures__/studio-konva-pixels.test-support";
import { withScaledBubbleOutline } from "../lettering/studio-bubble-outline-scale";
import { StudioKonvaBubbleNode } from "./StudioKonvaBubbleNode";

import type { BubbleEl, El } from "../studio-element-model";
import type Konva from "konva";

/** 손으로 작게 그린 하트를 바꾼 말풍선. 대사 상자가 60×50보다 작다. */
const SMALL: BubbleEl = {
  id: "heart", type: "bubble", variant: "speech", text: "", x: 100, y: 80, width: 79.45, height: 40.35, fill: "#ffffff", textFill: "#111111", rotation: 0, tail: "none",
  customShapePoints: [0, -10, 40, 4, 79, -10, 78, 20, 40, 61, 2, 20],
};

/** 변형 손잡이를 놓았을 때 편집기가 저장하는 말풍선. */
function release(bubble: BubbleEl, turn: (node: Konva.Node) => void): BubbleEl {
  let group: Konva.Node | null = null;
  const onChange = vi.fn<(patch: Partial<El>) => void>();
  createStudioKonvaPixels(320, 240).render(
    <StudioKonvaBubbleNode el={bubble} theme="classic" selected={false} exporting={false} effectiveScale={1} draggable innerRef={(node) => { group = node ?? group; }}
      dragBoundFunc={(position) => position} onSelect={vi.fn()} onEdit={vi.fn()} onChange={onChange} onInteractionBegin={() => true} onInteractionEnd={vi.fn()} />,
  );
  turn(group!);
  group!.fire("transformend", { target: group });
  expect(onChange).toHaveBeenCalledTimes(1);
  return { ...bubble, ...withScaledBubbleOutline(bubble, onChange.mock.calls[0]![0]) } as BubbleEl;
}

describe("작은 말풍선의 변형 손잡이", () => {
  it("돌리기만 하면 크기와 테두리가 그대로다", () => {
    const turned = release(SMALL, (node) => node.rotation(30));
    expect(turned).toEqual({ ...SMALL, rotation: 30 });
  });

  // 대사 상자는 그림보다 훨씬 납작하다. 상자의 한 변만 한도에 걸리면 놓는 순간 그림이 한쪽으로 늘어난다.
  it.each([2, 0.75, 0.5, 0.3])("직접 그린 말풍선은 손잡이를 놓아도 끌던 비율 그대로다: %s배", (scale) => {
    for (const bubble of [SMALL, { ...SMALL, width: 169.11, height: 66.28, customShapePoints: [-15, -40, 85, -16, 184, -40, 180, 30, 85, 118, -11, 30] }]) {
      const released = release(bubble, (node) => node.scale({ x: scale, y: scale }));
      expect([released.width, released.height]).toEqual([bubble.width * scale, bubble.height * scale]);
      released.customShapePoints!.forEach((value, index) => expect(value).toBeCloseTo(bubble.customShapePoints![index]! * scale, 1));
    }
  });

  it("보통 말풍선은 지금처럼 60×50까지만 줄어든다", () => {
    const shrunk = release({ ...SMALL, width: 180, height: 120, customShapePoints: undefined }, (node) => node.scale({ x: 0.1, y: 0.1 }));
    expect([shrunk.width, shrunk.height]).toEqual([60, 50]);
  });
});
