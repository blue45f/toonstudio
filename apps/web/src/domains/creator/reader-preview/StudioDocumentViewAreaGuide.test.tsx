// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { StudioExpandedToolUiStage } from "../studio-cuttoon-editor/StudioExpandedToolUiStage";
import { StudioCanvasPreviewAndRhythmOverlay } from "../studio-cuttoon-editor/StudioCanvasPreviewAndRhythmOverlay";
import { StudioDrawingZoomMenu } from "../studio-cuttoon-editor/StudioDrawingOptionsRowControls";
import { StudioLiveCanvasBridgeContext } from "../studio-cuttoon-editor/studio-live-canvas-bridge-context";
import { readExpandedLiveWorkspace } from "../studio-cuttoon-editor/studio-expanded-tool-live-adapters";
import type { PageState } from "../project/page-state";
import { createStudioScrollViewportStore } from "../workspace/scroll-viewport-store";
import { StudioDocumentGuideContext, useStudioDocumentGuide, useStudioDocumentGuideControl } from "./StudioDocumentGuideContext";
import StudioDocumentViewAreaGuide from "./StudioDocumentViewAreaGuide";

afterEach(() => { cleanup(); vi.restoreAllMocks(); localStorage.clear(); });

it("휴대폰 미리보기와 배율 메뉴, 확장 도구가 모두 현재 원고의 가이드를 사용한다", () => {
  const select = vi.fn(), close = vi.fn(), zoom = vi.fn(), commitPages = vi.fn();
  const canvas = { projectId: "current-work", documentTitleKo: "여름", pages: [], currentPageId: "p1", commitPages };
  const renderEntry = (open: boolean, projectId: string | null) =>
    <StudioDocumentGuideContext.Provider value={{ projectId, select }}>
      <StudioLiveCanvasBridgeContext.Provider value={canvas}>
        <StudioCanvasPreviewAndRhythmOverlay open={open} onClose={close} session={null} />
        <StudioDrawingZoomMenu zoomPercent={100} disabled={false} onFit={zoom} onActualSize={zoom} onZoomIn={zoom} onZoomOut={zoom} />
        <StudioExpandedToolUiStage loaderId="webtoon-view-area-overlay" primaryExportName="StudioWebtoonViewAreaOverlay"
          loadedModule={{}} projectId="drawer-work" onBack={vi.fn()} onActivity={vi.fn()} onCloseDrawer={close} />
      </StudioLiveCanvasBridgeContext.Provider>
    </StudioDocumentGuideContext.Provider>;
  const view = render(renderEntry(true, null));
  const toggle = screen.getByRole("button", { name: /원고에 휴대폰 한 화면 표시|Show a phone frame/ });
  expect(toggle.getAttribute("aria-pressed")).toBe("false");
  fireEvent.click(toggle);
  expect(select).toHaveBeenCalledExactlyOnceWith("current-work");
  expect(close).toHaveBeenCalledOnce();
  view.rerender(renderEntry(false, canvas.projectId));
  const trigger = screen.getByRole("button", { name: /배율 메뉴|Zoom menu/ });
  fireEvent.click(trigger);
  const hide = screen.getByRole("button", { name: /^휴대폰 한 화면$|^Phone frame$/ });
  expect(hide.getAttribute("aria-pressed")).toBe("true");
  fireEvent.click(hide);
  expect(select).toHaveBeenLastCalledWith(null);
  expect(trigger.getAttribute("aria-expanded")).toBe("false");
  expect(document.activeElement).toBe(trigger);
  fireEvent.click(screen.getByRole("button", { name: /원고에서 휴대폰 한 화면 보기|Show one phone screen/ }));
  expect(select).toHaveBeenNthCalledWith(3, "current-work");
  expect(zoom).not.toHaveBeenCalled();
  expect(commitPages).not.toHaveBeenCalled();
});

it("활성 원고가 없는 미리보기에는 누를 수 없는 진입점을 만들지 않는다", () => {
  render(<StudioCanvasPreviewAndRhythmOverlay open onClose={vi.fn()} session={null} />);
  expect(screen.queryByRole("button", { name: /원고에 휴대폰 한 화면 표시|Show a phone frame/ })).toBeNull();
});

it("확장 도구에서 현재 원고를 열고 스크롤·줌에 맞춰 가림막만 원고 위에 표시한다", () => {
  const host = document.createElement("div");
  const wrap = document.createElement("div");
  const art = document.createElement("canvas");
  host.append(art);
  wrap.append(host);
  document.body.append(wrap);
  let scale = 0.5;
  let offsetY = -120;
  vi.spyOn(host, "getBoundingClientRect").mockImplementation(() => new DOMRect(0, offsetY, 720 * scale, 4800 * scale));
  vi.spyOn(wrap, "getBoundingClientRect").mockImplementation(() => new DOMRect(0, 0, 600, 800));
  const store = createStudioScrollViewportStore();
  const activePage: PageState = { id: "page", bg: "", bgGrad: null, canvasH: 4800, elements: [
    { id: "long", type: "frame", x: 0, y: 600, width: 720, height: 2500 },
    { id: "hidden", type: "frame", x: 0, y: 0, width: 720, height: 3000 },
  ] };
  const viewport = { activePage, canvasH: activePage.canvasH, wrapRef: { current: wrap },
    scrollViewportStore: store, localHiddenElementIds: new Set(["hidden"]) };
  const onCloseDrawer = vi.fn();
  function Editor() {
    const guide = useStudioDocumentGuide();
    return <>
      <StudioExpandedToolUiStage loaderId="webtoon-view-area-overlay" primaryExportName="StudioWebtoonViewAreaOverlay"
        loadedModule={{}} projectId="phone-test" onBack={vi.fn()} onActivity={vi.fn()} onCloseDrawer={onCloseDrawer} />
      {guide?.projectId && <StudioDocumentViewAreaGuide projectId={guide.projectId} onClose={() => guide.select(null)}
        host={host} viewport={viewport} transform={{ scaleX: scale, scaleY: scale, rotation: 0, offsetX: 0, offsetY: 0 }} />}
    </>;
  }
  function Harness({ scope }: { scope: string }) {
    const control = useStudioDocumentGuideControl(scope);
    return <StudioDocumentGuideContext.Provider value={control}><Editor /></StudioDocumentGuideContext.Provider>;
  }
  const editor = (scope: string) => <Harness scope={scope} />;
  try {
    const view = render(editor("work-1"));
    const windowEl = () => host.querySelector("[data-view-area-window]");
    expect(windowEl()).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /원고에서 휴대폰 한 화면 보기|Show one phone screen/u }));
    expect(onCloseDrawer).toHaveBeenCalledOnce();
    expect(windowEl()?.getAttribute("data-window-top")).toBe("240");
    expect(windowEl()?.getAttribute("data-window-height")).toBe("1560");
    expect(host.querySelector('[data-oversized-panel-id="long"]')).not.toBeNull();
    expect(host.querySelector('[data-oversized-panel-id="hidden"]')).toBeNull();
    expect(host.querySelector('[role="toolbar"]')).toBeNull();
    expect(art.contains(windowEl())).toBe(false);

    offsetY = -300;
    act(() => store.publish({ ...store.getSnapshot(), top: 300 }));
    expect(windowEl()?.getAttribute("data-window-top")).toBe("600");
    scale = 1;
    view.rerender(editor("work-1"));
    expect(windowEl()?.getAttribute("data-window-top")).toBe("300");
    fireEvent.click(screen.getByRole("button", { name: "9:16" }));
    expect(windowEl()?.getAttribute("data-window-height")).toBe("1280");
    expect(readExpandedLiveWorkspace("phone-test").webtoonViewArea.aspectRatio).toBe("9:16");
    view.rerender(editor("work-2"));
    expect(windowEl()).toBeNull();
  } finally {
    wrap.remove();
  }
});
