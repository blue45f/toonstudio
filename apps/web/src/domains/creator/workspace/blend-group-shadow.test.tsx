import { Rect } from "react-konva/lib/ReactKonvaCore";
import { describe, expect, it, vi } from "vitest";

import { createStudioKonvaPixels } from "../__fixtures__/studio-konva-pixels.test-support";
import { BlendIsolationGroup } from "./BlendIsolationGroup";
import { StudioKonvaBubbleNode } from "./StudioKonvaBubbleNode";

import type { ComponentProps, ReactNode } from "react";

const SIZE = 240;
type Bubble = ComponentProps<typeof StudioKonvaBubbleNode>["el"];

const balloon = (look: Partial<Bubble>): ReactNode => (
  <StudioKonvaBubbleNode
    el={{ id: "say", type: "bubble", variant: "speech", text: "", fill: "#90a0d0", textFill: "#111111", stroke: "#a04020", strokeWidth: 4, x: 120, y: 120, width: 70, height: 50, rotation: 0, ...look } as Bubble}
    theme="classic" selected={false} exporting effectiveScale={1} draggable={false} innerRef={vi.fn()}
    dragBoundFunc={(position) => position} onSelect={vi.fn()} onEdit={vi.fn()} onChange={vi.fn()}
  />
);
/** 그림과 글도 같은 방식으로 그림자를 지닌 도형 하나다. */
const picture = (rotation: number, scale: number): ReactNode => (
  <Rect x={120} y={120} width={60 / scale} height={40 / scale} scaleX={scale} scaleY={scale} rotation={rotation} fill="#4070a0"
    shadowColor="#000000" shadowOpacity={0.6} shadowBlur={4 / scale} shadowOffsetX={16 / scale} shadowOffsetY={10 / scale} />
);

/** 흰 종이에 그린 화면 전체. 흰색에 곱하면 색이 그대로라 보통으로 그린 것과 같아야 한다. */
function drawn(node: ReactNode): Uint8ClampedArray {
  const pixels = createStudioKonvaPixels(SIZE, SIZE);
  pixels.render([<Rect key="paper" width={SIZE} height={SIZE} fill="#ffffff" />, node]);
  pixels.layer.draw();
  const { data } = pixels.layer.getNativeCanvasElement().getContext("2d")!.getImageData(0, 0, SIZE, SIZE);
  pixels.render(null);
  return data;
}

describe("합성 모드를 건 요소의 그림자", () => {
  it.each([0, 45, 90, 180, 250])("%i도 돌려도 잘리지 않는다", (rotation) => {
    const looks = [{ shadowBlur: 0, shadowOffsetX: 14, shadowOffsetY: 9 }, { shadowBlur: 6, shadowOffsetX: 15, shadowOffsetY: 15 }, { shadowBlur: 10, shadowOffsetX: -12, shadowOffsetY: 4, opacity: 0.5 }, { shadowBlur: 24, shadowOffsetX: 2, shadowOffsetY: 3 }];
    const nodes = [...looks.map((look) => balloon({ rotation, shadowColor: "#000000", shadowOpacity: 0.7, ...look })), picture(rotation, 1), picture(rotation, 2)];
    for (const [index, node] of nodes.entries()) {
      const plain = drawn(node), blended = drawn(<BlendIsolationGroup key="blend" cacheKey="one" composite="multiply">{node}</BlendIsolationGroup>);
      let apart = 0, painted = 0;
      for (let at = 0; at < plain.length; at += 4) {
        if (plain[at]! < 250) painted += 1;
        if (Math.abs(plain[at]! - blended[at]!) > 1) apart += 1;
      }
      expect(painted, String(index)).toBeGreaterThan(1_000);
      expect(apart, String(index)).toBe(0);
    }
  });
});
