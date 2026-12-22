// @vitest-environment jsdom

import { cleanup, render } from "@testing-library/react";
import { Group, Layer, Shape, Stage } from "react-konva/lib/ReactKonvaCore";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { drawStudioInk, installStudioInkCanvas, readStudioInk } from "../__fixtures__/studio-ink-canvas.test-support";
import { StudioPanelClipGroup } from "../canvas/StudioPanelClipGroup";
import { studioDrawGroupComposite, studioElementComposite } from "../live/live-adjustment";
import { studioKonvaRuntime } from "../render/studio-konva-runtime";
import { ClipMaskGroup } from "../workspace/ClipMaskGroup";
import { toStudioBrushEraseStroke } from "./studio-brush-erase-stroke";
import { StudioDrawElementNode } from "./StudioDrawElementNode";

import type { DrawEl } from "../studio-element-model";
import type { StudioPaperSurfaceSettings } from "./studio-paper-granulation-runtime";
import type Konva from "konva";
import type { ReactNode } from "react";

const drawn = vi.hoisted(() => ({ nodes: [] as Record<string, unknown>[], carve: 0 }));

/**
 * 획 그리기 부품 대역. 실제 부품처럼 직접 그리는 도형이라 스스로는 크기를 모른다. 점마다 굵기만 한 네모를 찍고,
 * `carve`가 있으면 종이 결처럼 네모 안쪽을 그만큼 파낸다.
 */
vi.mock("./StudioDrawNode", () => ({
  StudioDrawNode: (props: { readonly el: DrawEl }) => {
    drawn.nodes.push(props);
    const { points, strokeWidth, opacity } = props.el;
    const dabs = (context: Konva.Context, size: number) => {
      for (let i = 0; i < points.length; i += 2) {
        context.fillRect(points[i]! - size / 2, points[i + 1]! - size / 2, size, size);
      }
    };
    return (
      <Shape
        listening={false}
        opacity={opacity ?? 1}
        sceneFunc={(context) => {
          dabs(context, strokeWidth);
          if (!drawn.carve) return;
          context.setAttr("globalCompositeOperation", "destination-out");
          context.setAttr("globalAlpha", drawn.carve);
          dabs(context, strokeWidth / 2);
        }}
      />
    );
  },
}));

beforeEach(installStudioInkCanvas);

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  drawn.nodes.length = 0;
  drawn.carve = 0;
});

const SIZE = 60;
const PEN: DrawEl = {
  id: "stroke", type: "draw", kind: "freehand", mode: "pen", brush: "calligraphy",
  points: [10, 20, 30, 20], pressures: [0.3, 0.8], stroke: "#123456", strokeWidth: 8, opacity: 1,
};
const ERASE = toStudioBrushEraseStroke(PEN);
const PAPER: StudioPaperSurfaceSettings = { kind: "cold-press", seed: 41 };

/** 위쪽 40px에만 잉크를 채운 본문. 문서 레이어처럼 지우개 획은 지우는 합성을 건 그룹 안에서 그린다. */
function page(stroke: ReactNode) {
  return (
    <Stage width={SIZE} height={SIZE}>
      <Layer>
        <Shape listening={false} sceneFunc={(context) => context.fillRect(0, 0, SIZE, 40)} />
        <Group globalCompositeOperation={studioDrawGroupComposite(ERASE, undefined)}>{stroke}</Group>
      </Layer>
    </Stage>
  );
}

describe("StudioDrawElementNode", () => {
  it("칠하는 획과 둥근 지우개는 받은 그대로 넘긴다", () => {
    for (const el of [PEN, { ...PEN, mode: "eraser" as const }]) {
      drawn.nodes.length = 0;
      render(page(<StudioDrawElementNode el={el} activeDraft paperSurface={PAPER} />));
      expect(drawn.nodes.at(-1)).toEqual({ el, activeDraft: true, paperSurface: PAPER });
      expect(drawn.nodes.at(-1)?.el).toBe(el);
    }
  });

  it("브러시로 지우는 획은 같은 브러시의 펜 획으로 그린다", () => {
    render(page(<StudioDrawElementNode el={ERASE} paperSurface={PAPER} renderPurpose="drawing-draft" exposeSceneIdentity={false} />));
    const { el, ...rest } = drawn.nodes[0]!;
    expect(rest).toEqual({ paperSurface: PAPER, renderPurpose: "drawing-draft", exposeSceneIdentity: false });
    expect(el).toEqual({ ...PEN, eraseWithBrush: undefined, paintModel: undefined });
  });

  it("브러시가 칠했을 자리만 지우고, 빈 자리에 색을 칠하지 않는다", () => {
    render(page(<StudioDrawElementNode el={{ ...ERASE, points: [10, 20, 30, 50] }} />));
    const ink = drawStudioInk();
    expect(ink(10, 20)).toBe(0);
    expect(ink(13, 23)).toBe(0);
    expect(ink(20, 20)).toBe(1);
    // 아래쪽은 원래 비어 있다. 지우는 획이 칠하는 획처럼 그려지면 여기에 색이 남는다.
    expect(ink(30, 50)).toBe(0);
  });

  it("브러시 안쪽에 남은 결은 지우지 않고, 불투명도만큼만 지운다", () => {
    drawn.carve = 0.75;
    render(page(<StudioDrawElementNode el={{ ...ERASE, opacity: 0.8 }} />));
    const ink = drawStudioInk();
    expect(ink(7, 17)).toBe(0.2);
    // 결이 75% 파인 자리는 칠했을 때 25%의 80%만 남으므로, 지울 때도 그만큼만 지운다.
    expect(ink(10, 20)).toBe(0.8);
  });

  it("긋는 동안 점이 늘면 늘어난 만큼 이어서 지운다", () => {
    const view = render(page(<StudioDrawElementNode el={ERASE} />));
    expect(drawStudioInk()(50, 20)).toBe(1);
    view.rerender(page(<StudioDrawElementNode el={{ ...ERASE, points: [...ERASE.points, 50, 20] }} />));
    const ink = drawStudioInk();
    expect(ink(10, 20)).toBe(0);
    expect(ink(50, 20)).toBe(0);
  });

  it("더 촘촘한 캔버스로 내보내도 같은 자리를 지운다", () => {
    render(page(<StudioDrawElementNode el={ERASE} />));
    const { alpha, width } = readStudioInk(studioKonvaRuntime.stages.at(-1)!.toCanvas({ pixelRatio: 2 }));
    expect(width).toBe(SIZE * 2);
    expect(alpha[40 * width + 20]).toBe(0);
    expect(alpha[40 * width + 40]).toBe(1);
  });

  it("아래 그림에 가둔 지우기는 그 그림과 겹친 자리만 지운다", () => {
    // 문서 레이어와 같은 순서로 쌓는다: 자른 결과를 겹치는 그룹 > [기준 그림, 획을 한 장으로 모으는 그룹 > 획].
    render(
      <Stage width={SIZE} height={SIZE}>
        <Layer>
          <Shape listening={false} sceneFunc={(context) => context.fillRect(0, 0, SIZE, SIZE)} />
          <ClipMaskGroup cacheKey="clip" composite={studioElementComposite(ERASE) as "destination-out"}>
            <Shape width={20} height={SIZE} listening={false} sceneFunc={(context) => context.fillRect(0, 0, 20, SIZE)} />
            <StudioPanelClipGroup isolated composite="source-in" cacheKey="stroke" clip={null}>
              <Group globalCompositeOperation={studioDrawGroupComposite(ERASE, "source-in")}>
                <StudioDrawElementNode el={ERASE} />
              </Group>
            </StudioPanelClipGroup>
          </ClipMaskGroup>
        </Layer>
      </Stage>,
    );
    const ink = drawStudioInk();
    expect(ink(10, 20)).toBe(0);
    expect(ink(2, 2)).toBe(1);
    // 기준 그림 밖이라 지우지 않는다.
    expect(ink(30, 20)).toBe(1);
  });

  it("페이지 크기를 주면 페이지 밖까지 그림을 잡지 않으면서 같은 자리를 지운다", () => {
    render(page(<StudioDrawElementNode el={{ ...ERASE, strokeWidth: 8 }} pageWidth={SIZE} pageHeight={SIZE} />));
    const stage = studioKonvaRuntime.stages.at(-1)!;
    expect(stage.find("Rect").map((node) => node.getClientRect())).toEqual([{ x: 0, y: 0, width: SIZE, height: SIZE }]);
    expect(drawn.nodes.at(-1)).not.toHaveProperty("pageWidth");
    const ink = drawStudioInk();
    expect(ink(10, 20)).toBe(0);
    expect(ink(50, 20)).toBe(1);
  });
});
