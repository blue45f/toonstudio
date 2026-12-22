// @vitest-environment jsdom

import { act, cleanup, render } from "@testing-library/react";
import { Layer, Shape, Stage } from "react-konva/lib/ReactKonvaCore";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { drawStudioInk, installStudioInkCanvas } from "../__fixtures__/studio-ink-canvas.test-support";
import { toStudioBrushEraseStroke } from "../brush/studio-brush-erase-stroke";
import { StudioDraftPreviewStore } from "../workspace/draft-preview-store";
import { StudioBrushEraseLiveDraft } from "./StudioBrushEraseLiveDraft";

import type { DrawEl } from "../studio-element-model";

const drawn = vi.hoisted(() => ({ nodes: [] as { readonly el: DrawEl }[], drawMs: 0, now: 0 }));

/** 획 그리기 부품 대역. 점마다 굵기만 한 네모를 찍고, 찍는 데 `drawMs`가 걸린다. */
vi.mock("../brush/StudioDrawNode", () => ({
  StudioDrawNode: (props: { readonly el: DrawEl }) => {
    drawn.nodes.push(props);
    const { points, strokeWidth: size } = props.el;
    return (
      <Shape
        listening={false}
        sceneFunc={(context) => {
          for (let i = 0; i < points.length; i += 2) context.fillRect(points[i]! - size / 2, points[i + 1]! - size / 2, size, size);
          drawn.now += drawn.drawMs;
        }}
      />
    );
  },
}));

beforeEach(installStudioInkCanvas);

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.useRealTimers();
  drawn.nodes.length = 0;
  drawn.drawMs = 0;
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

  describe("그리는 데 오래 걸리는 브러시", () => {
    const reaching = (x: number): DrawEl => ({ ...ERASE, points: [...ERASE.points, x, 60] });
    const drawnPoints = () => drawn.nodes.at(-1)?.el.points;
    /** 한 번 그리는 데 `drawMs`가 걸리는 브러시로 첫 점을 찍는다. */
    function startStroke(drawMs: number) {
      vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
      vi.spyOn(performance, "now").mockImplementation(() => drawn.now);
      drawn.drawMs = drawMs;
      const store = new StudioDraftPreviewStore();
      const page = renderPage(store);
      const show = (el: DrawEl | null) => act(() => store.setActive(el));
      const wait = (ms: number) => act(() => {
        drawn.now += ms;
        vi.advanceTimersByTime(ms);
      });
      show(ERASE);
      drawStudioInk();
      return { page, show, wait };
    }

    it("쉬는 동안 들어온 점을 모았다가 마지막 모양으로 한 번 그린다", () => {
      const { show, wait } = startStroke(100);
      show(reaching(40));
      show(reaching(50));
      wait(135);
      expect(drawnPoints()).toEqual(ERASE.points);
      wait(1);
      expect(drawnPoints()).toEqual(reaching(50).points);
      expect(drawn.nodes).toHaveLength(2);

      // 다 쉰 뒤에 들어온 점은 바로 그린다.
      drawStudioInk();
      wait(136);
      show(reaching(60));
      expect(drawnPoints()).toEqual(reaching(60).points);
    });

    it("화면 갱신을 밀리게 하지 않는 브러시는 쉬지 않는다", () => {
      const { show } = startStroke(32);
      show(reaching(40));
      expect(drawnPoints()).toEqual(reaching(40).points);
    });

    it("쉬는 중에 펜을 떼면 바로 치우고, 다음 획도 바로 시작한다", () => {
      const { show, wait } = startStroke(100);
      show(reaching(50));
      show(null);
      expect(drawStudioInk()(10, 20)).toBe(1);
      show({ ...ERASE, id: "next" });
      expect(drawn.nodes.at(-1)?.el.id).toBe("next");
      wait(500);
      expect(drawn.nodes).toHaveLength(2);
    });

    it("화면에서 내려가면 미뤄 둔 그리기를 버린다", () => {
      const { page, show } = startStroke(100);
      show(reaching(50));
      expect(vi.getTimerCount()).toBe(1);
      page.unmount();
      expect(vi.getTimerCount()).toBe(0);
    });
  });
});
