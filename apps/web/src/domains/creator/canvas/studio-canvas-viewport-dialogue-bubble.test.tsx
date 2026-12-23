// @vitest-environment jsdom
import { cleanup, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { StudioCrdtDocument } from "../live/studio-crdt-document";
import { publishStudioCrdtSceneGraphDiff } from "../live/studio-crdt-scene-publisher";

import { useStudioCanvasViewportInteraction } from "./studio-canvas-viewport-interaction";

import type { StudioCanvasViewportProps } from "./StudioCanvasViewportTypes";
import type { PageState } from "../project/page-state";
import type { El } from "../studio-element-model";

const line = (id: string, extra: Partial<El> = {}): El =>
  ({ id, type: "text", text: `${id} 대사`, x: 0, y: 0, width: 80, fontSize: 20, fill: "#111111", rotation: 0, ...extra }) as El;
const pages: PageState[] = [
  { id: "page-1", bg: "#ffffff", bgGrad: null, canvasH: 1080, elements: [line("first"), line("locked", { locked: true })] },
  { id: "page-2", bg: "#ffffff", bgGrad: null, canvasH: 1080, elements: [line("second")] },
];

/** 이야기 패널이 부르는 명령만 쓰므로, 캔버스의 나머지 상태는 비워 둔다. */
function openCanvas(studioCrdtDocument: StudioCrdtDocument | null, commitPages = vi.fn((_pages: PageState[]) => true)) {
  const setCurrentPageId = vi.fn(), setSelectedId = vi.fn();
  const props = {
    activePage: pages[0], pages, elements: pages[0]?.elements, elementById: new Map(), groups: [], marqueeIds: [], selected: null, selectedId: null, studioCrdtDocument, setSelectedId,
    appSettings: { general: { brushCursorStyle: "auto" } }, collaborationLockMessage: () => "", tool: "select", zoom: 1,
    mainLayerRef: { current: null }, trRef: { current: null }, nodeRefsRef: { current: {} }, stableHandlers: { commitPages, setCurrentPageId },
  } as unknown as StudioCanvasViewportProps;
  const { result } = renderHook(() => useStudioCanvasViewportInteraction(props));
  return { canvas: result.current, commitPages, setCurrentPageId, setSelectedId };
}

afterEach(cleanup);

describe("이야기 패널의 말풍선으로 바꾸기", () => {
  it("혼자 쓰는 원고는 ID를 유지해 댓글이 그대로 붙어 있다", () => {
    const { canvas, commitPages, setCurrentPageId, setSelectedId } = openCanvas(null);
    canvas.convertDialogueTextToBubble("page-2", "second");
    expect(commitPages.mock.calls[0]?.[0][1]?.elements[0]).toMatchObject({ id: "second", type: "bubble" });
    expect(setCurrentPageId).toHaveBeenCalledExactlyOnceWith("page-2");
    expect(setSelectedId).toHaveBeenCalledExactlyOnceWith("second");
  });

  it("함께 편집하는 원고는 새 ID로 바꾸고, 한 번에 바꾼 마지막 말풍선을 고른다", () => {
    const document = new StudioCrdtDocument();
    try {
      publishStudioCrdtSceneGraphDiff(document, [], pages);
      const { canvas, commitPages, setSelectedId } = openCanvas(document, vi.fn((next: PageState[]) => { publishStudioCrdtSceneGraphDiff(document, pages, next); return true; }));
      canvas.convertDialogueTextsToBubbles([{ pageId: "page-1", elementId: "first" }, { pageId: "page-2", elementId: "second" }]);
      expect(commitPages).toHaveBeenCalledOnce();
      const converted = document.getSceneElements().filter(({ payload }) => payload.type === "bubble").map(({ id, payload }) => [id, payload.props.text]);
      expect(converted.map(([, text]) => text)).toEqual(["first 대사", "second 대사"]);
      expect(converted.some(([id]) => id === "first" || id === "second")).toBe(false);
      expect(document.getSceneElement("first")).toBeNull();
      expect(setSelectedId).toHaveBeenCalledExactlyOnceWith(converted[1]?.[0]);
    } finally { document.destroy(); }
  });

  it("마지막 글자가 잠겨 있으면 바뀌지 않은 그 글자를 고르고, 모두 잠겨 있으면 아무것도 하지 않는다", () => {
    const document = new StudioCrdtDocument();
    try {
      const { canvas, commitPages, setSelectedId } = openCanvas(document);
      canvas.convertDialogueTextsToBubbles([{ pageId: "page-1", elementId: "locked" }]);
      canvas.convertDialogueTextsToBubbles([]);
      expect(commitPages).not.toHaveBeenCalled();
      canvas.convertDialogueTextsToBubbles([{ pageId: "page-1", elementId: "first" }, { pageId: "page-1", elementId: "locked" }]);
      expect(commitPages.mock.calls[0]?.[0][0]?.elements.map(({ type }) => type)).toEqual(["bubble", "text"]);
      expect(setSelectedId).toHaveBeenCalledExactlyOnceWith("locked");
    } finally { document.destroy(); }
  });

  it("원고가 받지 않은 변경은 고른 요소를 바꾸지 않는다", () => {
    const { canvas, setCurrentPageId, setSelectedId } = openCanvas(null, vi.fn(() => false));
    canvas.convertDialogueTextToBubble("page-2", "second");
    expect(setCurrentPageId).not.toHaveBeenCalled(); expect(setSelectedId).not.toHaveBeenCalled();
  });
});
