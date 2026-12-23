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
  Transformer: ({ ref, keepRatio, visible, listening }: {
    ref: Ref<HTMLDivElement>; keepRatio: boolean; visible?: boolean; listening?: boolean;
  }) => (
    <div ref={ref} data-testid="transformer" data-keep-ratio={keepRatio} data-visible={visible} data-listening={listening} />
  ),
}));
vi.mock("../studio-page-lazy-ui", () => ({ StudioDrawSelectionOverlay: () => null }));

afterEach(cleanup);

it("그리기와 손 도구에서는 단일 객체 핸들을 떼고 선택으로 돌아오면 글자 핸들을 다시 붙인다", () => {
  const trRef = createRef<Konva.Transformer>();
  const selected = {
    id: "text", type: "text" as const, text: "대사",
    x: 12, y: 24, width: 80, fontSize: 20, fill: "#000", rotation: 0,
  };
  const context: StudioCanvasSelectionDecorationsContext = {
    activeGroupId: null,
    activeSurfaceReviewLocked: false,
    advancedFillArmed: false,
    beginCanvasSelectionResize: () => false,
    cancelCanvasSelectionResize: vi.fn(),
    canvasSelectionResizeCancelSignal: 0,
    canvasH: 400,
    canvasSelectionEls: [selected],
    commitCanvasSelectionResize: () => false,
    completeSelectionGroup: null,
    effScale: 1,
    elements: [selected],
    groupResizeEnabled: false,
    groups: [],
    hasCoarsePointer: false,
    isExporting: false,
    isMobile: false,
    marqueeIds: [],
    multiSelectionBounds: null,
    precisionBrushArmed: false,
    selected,
    selectionLockState: "unlocked",
    selectionRotatable: true,
    singleDrawFreeScale: false,
    singleObjectDragLayerRef: createRef<Konva.Layer>(),
    liveTransformDraftStore: createStudioLiveTransformDraftStore(),
    liveTransformDraftScope: "page",
    tool: "select",
    trRef,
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

  // 픽셀 붓을 든 동안에는 손잡이가 그림을 가리지도, 가장자리에 댄 펜을 가로채지도 않는다. 떼지 않고 숨기기만 해야
  // 붓을 놓았을 때 같은 그림에 그대로 돌아온다.
  const handles = () => ["data-visible", "data-listening"].map((name) => view.getByTestId("transformer").getAttribute(name));
  expect(handles()).toEqual(["true", "true"]);
  const attached = trRef.current;
  view.rerender(renderStudioCanvasSelectionDecorations({ ...context, precisionBrushArmed: true }));
  expect(handles()).toEqual(["false", "false"]);
  expect(trRef.current).toBe(attached);

  // 휴대폰에서는 핸들이 누르는 자리를 넓게 덮는다. 채우기를 켠 동안에도 붙은 대상은 두고 핸들만 치운다.
  view.rerender(renderStudioCanvasSelectionDecorations({ ...context, advancedFillArmed: true }));
  expect(handles()).toEqual(["false", "false"]);
  expect(trRef.current).toBe(attached);
});
