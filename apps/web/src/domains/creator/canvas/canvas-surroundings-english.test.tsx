// @vitest-environment jsdom

/** 캔버스 둘레(아래 상태 줄, 확대·회전 막대, 오른쪽 클릭 메뉴, 눈금자, 고른 요소의 이름표)에 영어 화면에서 한국어가 남지 않는지 지킨다. */

import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { hangulOnScreen, showStudioIn } from "../__fixtures__/studio-english-screen.test-support";
import { defaultStudioAppSettings } from "../studio-app-settings";
import { autoPageName, pageDisplayName } from "../studio-page-meta";
import { StudioViewToolsHud, type StudioViewToolsHudProps } from "../workspace/StudioViewToolsHud";

import { StudioCanvasContextMenu, type StudioCanvasContextMenuProps } from "./StudioCanvasContextMenu";
import { StudioCanvasControls } from "./StudioCanvasControls";
import { StudioCanvasRulerBars } from "./StudioCanvasRulerBars";
import { renderStudioCanvasSelectionDecorations, type StudioCanvasSelectionDecorationsContext } from "./StudioCanvasSelectionDecorations";
import { renderStudioCanvasStageHud, type StudioCanvasStageHudContext } from "./StudioCanvasStageHud";
import { renderStudioCanvasStickyBanners } from "./StudioCanvasStickyBanners";
import { StudioPanelResizeHandle } from "./StudioPanelResizeHandle";

import type { ReactNode } from "react";

// 도움말은 올려놓아야 보이므로, 그 글자도 함께 훑도록 제목으로 펼쳐 둔다.
vi.mock("../inspector/StudioToolHint", () => ({
  StudioToolHintTarget: ({ hint, unavailableReason, children }: { hint: { title: string; description?: string; tip?: string }; unavailableReason?: string; children: ReactNode }) =>
    <span title={[hint.title, hint.description, hint.tip, unavailableReason].filter(Boolean).join(" ")}>{children}</span>,
}));
vi.mock("react-konva/lib/ReactKonvaCore", () => ({ Group: ({ children }: { children?: ReactNode }) => <div>{children}</div>, Rect: () => null, Transformer: () => null, Text: ({ text }: { text: string }) => <span>{text}</span> }));
vi.mock("../studio-page-lazy-ui", () => ({ StudioDrawSelectionOverlay: () => null, StudioLivePressureHudPill: () => null, StudioLivePresenceDockConnected: () => null }));
vi.mock("../workspace/StudioGroupUniformResizeProxy", () => ({ StudioGroupUniformResizeProxy: () => null }));

/** 영어 묶음이 붙은 번역기처럼 답한다. 열쇠가 그대로 오면 화면은 한국어 원문으로 돌아가기 때문이다. */
const english = (key: string) => `EN ${key}`;
const status = (over: Partial<StudioCanvasStageHudContext> = {}) => render(<>{renderStudioCanvasStageHud({
  activeCatalogBrushName: "Smooth pen", activePage: { id: "one", elements: [] }, activePageIndex: 0, appSettings: defaultStudioAppSettings(), brushOpacity: 1, canvasOnlyMode: false,
  drawMode: "pen", drawShape: "rect", enterCanvasOnlyMode: vi.fn(), eraserPresetActive: false, fitCanvasToWidth: vi.fn(), isMobile: false, liveDrawPressureStore: {}, mobileImmersive: false,
  pageSequenceOpen: false, pressureCurve: 1, quickShapeActive: true, scale: 1, selected: null, setCanvasOnlyMode: vi.fn(), setPageSequenceOpen: vi.fn(), setStudioUiDensity: vi.fn(), setZoom: vi.fn(),
  setZoomLocked: vi.fn(), shapeFill: true, stabilizer: 3.4, stabilizerMode: "standard", strokeWidth: 4, symmetryType: "none", t: english, toggleWheelCanvasMode: vi.fn(), tool: "draw", uiDensityMode: "full",
  viewBusyReason: undefined, viewTransformSuppressed: false, zoom: 1, zoomInAtLimit: false, zoomInUnavailableReason: undefined, zoomLocked: false, zoomOutAtLimit: false, zoomOutUnavailableReason: undefined, ...over,
} as unknown as StudioCanvasStageHudContext)}</>);
const viewTools = (over: Partial<StudioViewToolsHudProps> = {}) => render(<StudioViewToolsHud
  mode="zoom" magnification={0.4} minMagnification={0.1} maxMagnification={5} canZoomIn canZoomOut rotation={0} flipped={false} selectionCount={0} onZoomIn={vi.fn()} onZoomOut={vi.fn()} onSetMagnification={vi.fn()}
  onFit={vi.fn()} onFitViewport={vi.fn()} onFitSelection={vi.fn()} onActual={vi.fn()} onRotateLeft={vi.fn()} onRotateRight={vi.fn()} onToggleFlip={vi.fn()} onReset={vi.fn()} onClose={vi.fn()} {...over}
/>);
const menu = (over: Partial<StudioCanvasContextMenuProps> = {}) => render(<StudioCanvasContextMenu
  open x={10} y={10} hasElement locked={false} onPreloadBackground3d={vi.fn()} onSaveAsEmeres={vi.fn()} onDuplicate={vi.fn()} onReorder={vi.fn()} onToggleLock={vi.fn()} onDelete={vi.fn()} onSelectPen={vi.fn()}
  onAddSpeechBubble={vi.fn()} onAddText={vi.fn()} onAddPage={vi.fn()} onEnableQuickShape={vi.fn()} onClose={vi.fn()} onUndo={vi.fn()} onRedo={vi.fn()} onFlipHorizontal={vi.fn()} onZoomReset={vi.fn()} onOpenQuickAccess={vi.fn()} {...over}
/>);

beforeEach(() => {
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
  showStudioIn("en");
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  showStudioIn("ko");
});

describe("영어 화면의 캔버스 둘레", () => {
  it.each<[string, Partial<StudioCanvasStageHudContext>, RegExp]>([
    ["펜", {}, /Page 1/u],
    ["지우개", { drawMode: "eraser", stabilizerMode: "weighted" }, /4px/u],
    ["도형과 대칭", { drawMode: "shape", drawShape: "star", symmetryType: "kaleidoscope" }, /Star.*Kaleidoscope/u],
    ["픽셀 펜", { drawMode: "pixel", pageSequenceOpen: true }, /1px/u],
    ["고른 그림", { tool: "select", selected: { id: "a", type: "image" } as unknown as StudioCanvasStageHudContext["selected"], zoomLocked: true }, /Select · Image/u],
  ])("아래 상태 줄은 %s에서도 영어다", (_name, over, words) => {
    const { container } = status(over);
    expect(container.innerHTML).toMatch(words);
    expect(hangulOnScreen(container)).toEqual([]);
  });

  it.each<[string, Partial<StudioViewToolsHudProps>, string]>([
    ["확대", {}, "Canvas zoom tools"],
    ["더 줄일 수 없을 때", { canZoomOut: false, canZoomIn: false, onSetMagnification: undefined }, "Canvas zoom tools"],
    ["회전", { mode: "rotate", rotation: 90, flipped: true }, "Canvas rotation tools"],
  ])("%s 막대의 이름과 도움말이 모두 영어다", (_name, over, name) => {
    const { container } = viewTools(over);
    expect(screen.getByRole("toolbar", { name })).toBeTruthy();
    expect(hangulOnScreen(container)).toEqual([]);
  });

  it("보기 단추의 값은 화면 언어와 상관없이 같다", () => {
    const values = () => [...document.querySelectorAll("[data-studio-view-action]")].map((button) => button.getAttribute("data-studio-view-action"));
    viewTools();
    const inEnglish = values();
    cleanup();
    showStudioIn("ko");
    viewTools();
    expect(values()).toEqual(inEnglish);
    expect(screen.getByRole("button", { name: "캔버스 축소" })).toBeTruthy();
  });

  it("오른쪽 클릭 메뉴는 고른 것이 있을 때와 빈 자리에서 모두 영어다", () => {
    menu({ onEditVrm: vi.fn(), onEditBackground3d: vi.fn() });
    expect(screen.getByRole("menuitem", { name: /^Duplicate/u })).toBeTruthy();
    expect(hangulOnScreen(document.body)).toEqual([]);
    cleanup();
    menu({ hasElement: false, locked: true });
    expect(screen.getByRole("menuitem", { name: "Add a page" })).toBeTruthy();
    expect(hangulOnScreen(document.body)).toEqual([]);
  });

  it("캔버스만 보기의 배율, 눈금자, 폭 조절, 댓글 자리 안내도 영어다", () => {
    const { container } = render(<>
      <StudioCanvasControls canvasOnlyMode wheelMode="zoom" zoomLocked={false} toggleWheelCanvasMode={vi.fn()} setZoomLocked={vi.fn()} viewTransformSuppressed={false} zoomOutAtLimit={false} setZoom={vi.fn()} setActualPixelView={vi.fn()} effScale={1} zoomInAtLimit={false} />
      <StudioCanvasRulerBars {...({ canvasW: 720, canvasH: 900, scale: 1, scrollX: 0, scrollY: 0, onAddGuide: vi.fn() } as unknown as Parameters<typeof StudioCanvasRulerBars>[0])} />
      <StudioPanelResizeHandle label="Pages" dragging={false} handleProps={{ "aria-valuenow": 240 } as Parameters<typeof StudioPanelResizeHandle>[0]["handleProps"]} />
      {renderStudioCanvasStickyBanners({ commentPinArmed: true, t: english, viewTool: null, pages: [], marqueeIds: [], groups: [], activePage: { id: "one", elements: [] } } as unknown as Parameters<typeof renderStudioCanvasStickyBanners>[0])}
    </>);
    expect(container.textContent).toContain("Click where you want to leave a comment.");
    expect(hangulOnScreen(container)).toEqual([]);
  });

  it("고른 묶음의 이름표는 작가가 붙인 이름만 그대로 둔다", () => {
    const badge = (over: Partial<StudioCanvasSelectionDecorationsContext>) => {
      cleanup();
      return render(<>{renderStudioCanvasSelectionDecorations({
        activeGroupId: null, activeSurfaceReviewLocked: false, canvasSelectionEls: [{ id: "a" }, { id: "b" }], completeSelectionGroup: null, effScale: 1, elements: [], groups: [], marqueeIds: ["a", "b"],
        multiSelectionBounds: { x: 0, y: 0, w: 10, h: 10 }, selected: null, selectionLockState: "mixed", singleDrawFreeScale: false, isExporting: false, tool: "select", canvasH: 100, trRef: { current: null }, singleObjectDragLayerRef: { current: null }, ...over,
      } as unknown as StudioCanvasSelectionDecorationsContext)}</>).container.textContent;
    };
    expect(badge({})).toBe("Multiple selection · 2 · Partly locked");
    expect(badge({ completeSelectionGroup: { id: "g", name: "민지" } as StudioCanvasSelectionDecorationsContext["completeSelectionGroup"], selectionLockState: "locked" })).toBe("민지 · 2 · Locked");
  });

  it("이름을 붙이지 않은 페이지는 화면 언어로 부른다", () => {
    expect([autoPageName(0), pageDisplayName({ name: "표지" }, 1), pageDisplayName({}, 2)]).toEqual(["Page 1", "표지", "Page 3"]);
    showStudioIn("ko");
    expect(pageDisplayName({}, 2)).toBe("3페이지");
  });
});
