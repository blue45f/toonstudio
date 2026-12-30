// @vitest-environment jsdom
import { cleanup, render } from "@testing-library/react";
import { createRef, type Ref } from "react";
import { afterEach, expect, it, vi } from "vitest";

import { createStudioLiveTransformDraftStore } from "../live/live-transform-draft-store";
import {
  renderStudioCanvasSelectionDecorations,
  type StudioCanvasSelectionDecorationsContext,
} from "./StudioCanvasSelectionDecorations";

import type Konva from "konva";

vi.mock("react-konva/lib/ReactKonvaCore", () => ({
  Group: () => null,
  Rect: () => null,
  Text: () => null,
  Transformer: ({ ref, keepRatio, visible, listening, anchorSize, rotateAnchorOffset }: {
    ref: Ref<HTMLDivElement>; keepRatio: boolean; visible?: boolean; listening?: boolean;
    anchorSize: number; rotateAnchorOffset: number;
  }) => (
    <div ref={ref} data-testid="transformer" data-keep-ratio={keepRatio} data-visible={visible} data-listening={listening}
      data-size={anchorSize} data-rotation-gap={rotateAnchorOffset} />
  ),
}));
vi.mock("../studio-page-lazy-ui", () => ({ StudioDrawSelectionOverlay: () => null }));
vi.mock("../workspace/StudioGroupUniformResizeProxy", () => ({
  StudioGroupUniformResizeProxy: ({ enabled, freeTransform }: { enabled: boolean; freeTransform?: boolean }) => (
    <div data-testid="group-handles" data-enabled={enabled} data-free={freeTransform} />
  ),
}));

afterEach(cleanup);

function baseContext(): StudioCanvasSelectionDecorationsContext {
  return {
    activeGroupId: null,
    activeSurfaceReviewLocked: false,
    beginCanvasSelectionResize: () => false,
    cancelCanvasSelectionResize: vi.fn(),
    canvasSelectionResizeCancelSignal: 0,
    canvasH: 400,
    canvasSelectionEls: [],
    commitCanvasSelectionResize: () => false,
    completeSelectionGroup: null,
    effScale: 1,
    elements: [],
    groupResizeEnabled: false,
    groups: [],
    hasCoarsePointer: false,
    isExporting: false,
    isMobile: false,
    marqueeIds: [],
    multiSelectionBounds: null,
    canvasToolArmed: false,
    selected: null,
    selectionLockState: "unlocked",
    selectionRotatable: true,
    singleDrawFreeScale: false,
    singleObjectDragLayerRef: createRef<Konva.Layer>(),
    liveTransformDraftStore: createStudioLiveTransformDraftStore(),
    liveTransformDraftScope: "page",
    tool: "select",
    trRef: createRef<Konva.Transformer>(),
  };
}

it("원고를 확대하거나 줄여도 손잡이 크기와 회전 여백은 입력 방식에 맞게 유지한다", () => {
  const selected = {
    id: "caption", type: "text" as const, text: "대사",
    x: 16, y: 8, width: 80, fontSize: 20, fill: "#000", rotation: 0,
  };
  const context = { ...baseContext(), selected, elements: [selected], canvasSelectionEls: [selected] };
  const view = render(renderStudioCanvasSelectionDecorations(context));
  for (const effScale of [0.33, 1, 2, 4]) {
    for (const [isMobile, hasCoarsePointer] of [[true, false], [false, true], [false, false]] as const) {
      view.rerender(renderStudioCanvasSelectionDecorations({ ...context, effScale, isMobile, hasCoarsePointer }));
      const handle = view.getByTestId("transformer");
      expect(handle.dataset.size).toBe(isMobile || hasCoarsePointer ? "14" : "13");
      expect(handle.dataset.rotationGap).toBe(isMobile || hasCoarsePointer ? "54" : "31");
    }
  }
});

it("그리기와 손 도구에서는 단일 객체 핸들을 떼고 선택으로 돌아오면 글자 핸들을 다시 붙인다", () => {
  const trRef = createRef<Konva.Transformer>();
  const selected = {
    id: "text", type: "text" as const, text: "대사",
    x: 12, y: 24, width: 80, fontSize: 20, fill: "#000", rotation: 0,
  };
  const context: StudioCanvasSelectionDecorationsContext = {
    ...baseContext(), canvasSelectionEls: [selected], elements: [selected], selected, trRef,
  };
  const view = render(renderStudioCanvasSelectionDecorations(context));
  expect(trRef.current).toBe(view.getByTestId("transformer"));
  for (const tool of ["draw", "hand"] as const) {
    view.rerender(renderStudioCanvasSelectionDecorations({ ...context, tool }));
    expect(view.queryByTestId("transformer")).toBeNull();
    expect(trRef.current).toBeNull();
  }
  view.rerender(renderStudioCanvasSelectionDecorations(context));
  expect(trRef.current).toBe(view.getByTestId("transformer"));
  expect(view.getByTestId("transformer").getAttribute("data-keep-ratio")).toBe("true");

  // 도구를 든 동안에는 손잡이가 그림을 가리지도, 누를 자리를 가로채지도 않는다. 떼지 않고 숨기기만 해야
  // 도구를 놓았을 때 같은 그림에 그대로 돌아온다.
  const handles = () => ["data-visible", "data-listening"].map((name) => view.getByTestId("transformer").getAttribute(name));
  expect(handles()).toEqual(["true", "true"]);
  const attached = trRef.current;
  view.rerender(renderStudioCanvasSelectionDecorations({ ...context, canvasToolArmed: true }));
  expect(handles()).toEqual(["false", "false"]);
  expect(trRef.current).toBe(attached);
});

it("도구를 든 동안에는 여러 그림이나 획 하나를 고른 손잡이도 함께 비켜 준다", async () => {
  const stroke = (id: string, x: number) => ({
    id, type: "draw" as const, kind: "freehand" as const, mode: "pen" as const, brush: "pen" as const,
    points: [x, 20, x + 40, 60], pressures: [0.5, 0.5], stroke: "#123456", strokeWidth: 4,
  });
  const elements = [stroke("a", 10), stroke("b", 90)];
  const context = {
    ...baseContext(), elements, selected: elements[0]!, marqueeIds: ["a", "b"],
    multiSelectionBounds: { x: 10, y: 20, w: 120, h: 40 }, groupResizeEnabled: true,
  };
  const view = render(renderStudioCanvasSelectionDecorations(context));
  Object.assign(context.trRef.current!, { getLayer: () => null });
  expect((await view.findByTestId("group-handles")).getAttribute("data-enabled")).toBe("true");
  view.rerender(renderStudioCanvasSelectionDecorations({ ...context, canvasToolArmed: true }));
  expect(view.getByTestId("group-handles").getAttribute("data-enabled")).toBe("false");

  const single = { ...context, marqueeIds: [], singleDrawFreeScale: true };
  view.rerender(renderStudioCanvasSelectionDecorations(single));
  expect(view.getByTestId("group-handles").getAttribute("data-free")).toBe("true");
  view.rerender(renderStudioCanvasSelectionDecorations({ ...single, canvasToolArmed: true }));
  expect(view.queryByTestId("group-handles")).toBeNull();
});
