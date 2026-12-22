// @vitest-environment jsdom

import { act, cleanup, render } from "@testing-library/react";
import { Layer, Shape, Stage } from "react-konva/lib/ReactKonvaCore";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { drawStudioInk, installStudioInkCanvas } from "../__fixtures__/studio-ink-canvas.test-support";
import { toStudioBrushEraseStroke } from "../brush/studio-brush-erase-stroke";
import { StudioDraftPreviewStore } from "../workspace/draft-preview-store";
import { StudioBrushEraseLiveDraft } from "./StudioBrushEraseLiveDraft";

import type { DrawEl } from "../studio-element-model";

const drawn = vi.hoisted(() => ({ nodes: [] as Record<string, unknown>[] }));

/** 획 그리기 부품 대역. 점마다 굵기만 한 네모를 찍는다. */
vi.mock("../brush/StudioDrawNode", () => ({
  StudioDrawNode: (props: { readonly el: DrawEl }) => {
    drawn.nodes.push(props);
    const { points, strokeWidth: size } = props.el;
    return (
      <Shape
        listening={false}
        sceneFunc={(context) => {
          for (let i = 0; i < points.length; i += 2) context.fillRect(points[i]! - size / 2, points[i + 1]! - size / 2, size, size);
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
});

const PEN: DrawEl = {
  id: "stroke", type: "draw", kind: "freehand", mode: "pen", brush: "calligraphy",
  points: [10, 20, 30, 40], stroke: "#123456", strokeWidth: 12,
};
const ERASE = toStudioBrushEraseStroke(PEN);
const PAPER = { kind: "cold-press", seed: 41 } as const;

/** 잉크로 가득 찬 본문 위에 초안을 얹는다. */
function renderPage(store: StudioDraftPreviewStore) {
  return render(
    <Stage width={80} height={80}>
      <Layer>
        <Shape listening={false} sceneFunc={(context) => context.fillRect(0, 0, 80, 80)} />
        <StudioBrushEraseLiveDraft store={store} paperSurface={PAPER} />
      </Layer>
    </Stage>,
  );
}

describe("StudioBrushEraseLiveDraft", () => {
  it("긋는 동안 본문을 바로 지워 보여 주고, 떼면 초안을 치운다", () => {
    const store = new StudioDraftPreviewStore();
    renderPage(store);
    act(() => store.setActive(ERASE));
    expect(drawStudioInk()(10, 20)).toBe(0);
    expect(drawStudioInk()(50, 60)).toBe(1);
    // 확정된 획과 같은 브러시로 같은 종이에 그리되, 본문에 들어간 획으로는 세지 않는다.
    expect(drawn.nodes.at(-1)).toEqual({
      el: { ...PEN, eraseWithBrush: undefined, paintModel: undefined },
      activeDraft: true, exposeSceneIdentity: false, paperSurface: PAPER,
    });

    act(() => store.setActive({ ...ERASE, points: [...ERASE.points, 50, 60] }));
    expect(drawStudioInk()(50, 60)).toBe(0);

    act(() => store.setActive(null));
    expect(drawStudioInk()(10, 20)).toBe(1);
  });

  it("칠하는 획과 둥근 지우개에는 나서지 않는다", () => {
    const store = new StudioDraftPreviewStore();
    renderPage(store);
    for (const el of [PEN, { ...PEN, mode: "eraser" as const }]) {
      act(() => store.setActive(el));
      expect(drawStudioInk()(10, 20)).toBe(1);
    }
    expect(drawn.nodes).toEqual([]);
  });
});
