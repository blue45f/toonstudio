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

  it("키우면 그 비율대로 커지고, 이미 작은 말풍선은 더 줄지 않는다", () => {
    const grown = release(SMALL, (node) => node.scale({ x: 2, y: 2 }));
    expect([grown.width, grown.height]).toEqual([158.9, 80.7]);
    expect(grown.customShapePoints).toEqual(SMALL.customShapePoints!.map((value) => value * 2));
    const shrunk = release(SMALL, (node) => node.scale({ x: 0.5, y: 0.5 }));
    expect([shrunk.width, shrunk.height]).toEqual([60, 40.35]);
  });

  it("보통 크기의 말풍선은 지금처럼 60×50까지만 줄어든다", () => {
    const shrunk = release({ ...SMALL, width: 180, height: 120, customShapePoints: undefined }, (node) => node.scale({ x: 0.1, y: 0.1 }));
    expect([shrunk.width, shrunk.height]).toEqual([60, 50]);
  });
});
