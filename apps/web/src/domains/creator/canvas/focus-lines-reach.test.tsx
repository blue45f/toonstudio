import { Group, Rect } from "react-konva/lib/ReactKonvaCore";
import { describe, expect, it, vi } from "vitest";

import { createStudioKonvaPixels } from "../__fixtures__/studio-konva-pixels.test-support";
import { StudioFocusLinesNode } from "../StudioKonvaPrimitiveNodes";
import { BlendIsolationGroup } from "../workspace/BlendIsolationGroup";
import { StudioCompositeFolderGroup } from "./StudioCompositeFolderGroup";

import type { ComponentProps, ReactNode } from "react";
import type Konva from "konva";

const SIZE = 200;
type Lines = ComponentProps<typeof StudioFocusLinesNode>["el"];
/** 새로 넣은 집중선처럼 선이 상자의 두 배까지 뻗는다. */
const burst: Lines = { id: "burst", type: "focusLines", x: 70, y: 60, width: 70, height: 70, lineCount: 24, innerRadius: 20, outerRadius: 80, noise: 4, stroke: "#203050", strokeWidth: 4, rotation: 25 } as Lines;
/** 비스듬한 굵은 선의 끝은 끝점보다 조금 더 나간다. */
const beams: Lines = { ...burst, id: "beams", lineCount: 3, noise: 0, strokeWidth: 16, rotation: 0 };
const lines = (el: Lines, innerRef: (node: Konva.Node | null) => void = vi.fn()) => <StudioFocusLinesNode key="lines" el={el} draggable={false} innerRef={innerRef} onSelect={vi.fn()} onChange={vi.fn()} />;

function drawn(node: ReactNode): Uint8ClampedArray {
  const pixels = createStudioKonvaPixels(SIZE, SIZE);
  pixels.render([<Rect key="paper" width={SIZE} height={SIZE} fill="#ffffff" />, node]);
  pixels.layer.draw();
  const { data } = pixels.layer.getNativeCanvasElement().getContext("2d")!.getImageData(0, 0, SIZE, SIZE);
  pixels.render(null);
  return data;
}

describe("상자보다 크게 뻗는 집중선", () => {
  it.each([
    ["합성 모드를 걸어도", (node: ReactNode) => <BlendIsolationGroup key="blend" cacheKey="one" composite="multiply">{node}</BlendIsolationGroup>],
    ["합성 폴더에 넣어도", (node: ReactNode) => <StudioCompositeFolderGroup key="folder" composite="source-over">{node}</StudioCompositeFolderGroup>],
    ["한 장으로 묶어도", (node: ReactNode) => <Group key="one" isolated>{node}</Group>],
  ])("%s 상자 밖의 선이 잘리지 않는다", (_name, wrap) => {
    for (const el of [burst, beams]) {
      const plain = drawn(lines(el)), wrapped = drawn(wrap(lines(el)));
      let painted = 0, lost = 0;
      for (let at = 0; at < plain.length; at += 4) {
        if (plain[at]! < 250) painted += 1;
        if (Math.abs(plain[at]! - wrapped[at]!) > 2) lost += 1;
      }
      expect(painted, el.id).toBeGreaterThan(2_000);
      expect(lost, el.id).toBe(0);
    }
  });

  it("고르고 크기를 바꾸는 칸은 요소의 상자 그대로다", () => {
    let node: Konva.Node | null = null;
    const pixels = createStudioKonvaPixels(SIZE, SIZE);
    pixels.render(lines(burst, (next) => { node ??= next; }));
    expect(node!.getClientRect({ skipTransform: true, skipStroke: true })).toEqual({ x: 0, y: 0, width: 70, height: 70 });
  });
});
