// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { defaultStudioAppSettings, defaultStudioShortcuts } from "../studio-app-settings";
import { buildStudioShortcutHandler, type StudioShortcutHandlerContext } from "../studio-page-shortcut-dispatcher";
import { createStudioWorkspaceDefaultState } from "../studio-workspaces";
import { StudioDrawingClarityProvider } from "./StudioDrawingClarity";
import { StudioDrawingClarityPaneHeading } from "./StudioDrawingClarityBar";
import { useStudioDrawingClarity } from "./StudioDrawingClarityContext";

function Pane() {
  const clarity = useStudioDrawingClarity()!;
  return <>
    <button type="button" onClick={event => clarity.open("layers", event.currentTarget)}>레이어 열기</button>
    <div id="studio-canvas-workspace" tabIndex={-1} aria-label="원고 캔버스" />
    {clarity.panel === "layers" && <section id="studio-drawing-clarity-panel-layers" className="studio-drawing-clarity-pane">
      <StudioDrawingClarityPaneHeading panel="layers" />
      <div id="studio-inspector" role="region">
        <button type="button" data-inspector-control-id="panel.chrome.options">작업 패널 설정</button>
      </div>
    </section>}
  </>;
}
const listeners: ((event: KeyboardEvent) => void)[] = [];
afterEach(() => {
  cleanup();
  for (const listener of listeners.splice(0)) window.removeEventListener("keydown", listener);
});

function setup(activeTool = false) {
  const state = createStudioWorkspaceDefaultState(null);
  const setSelectedId = vi.fn(), setMarqueeIds = vi.fn(), cancelCanvasSelectionResize = vi.fn();
  const undo = vi.fn(), redo = vi.fn();
  const ctx = new Proxy({
    selectedId: "layer-selected", selectedIdRef: { current: "layer-selected" },
    marqueeIdsRef: { current: ["layer-selected"] }, groupResizeRef: { current: activeTool ? {} : null },
    cancelStudioRasterPreparation: () => false, cancelCanvasGroupDrag: () => false,
    hasActiveDrawingPointerSession: () => false, cancelCanvasSelectionResize,
    setSelectedId, setMarqueeIds, undo, redo, announceDrawingShortcut: vi.fn(),
    appSettingsRef: { current: { shortcuts: defaultStudioShortcuts() } },
    drawingShortcutStateRef: { current: { tool: "draw" } },
    pixelSelectionHistoryRef: { current: { past: [], future: [] } },
    pixelSelectionDocumentHistoryOwnsLatestEditRef: { current: false },
  } as Record<string, unknown>, {
    get: (known, name) => known[name as string] ?? (String(name).endsWith("Ref") ? { current: null } : undefined),
  }) as unknown as StudioShortcutHandlerContext;
  // Register the same global listener before the pane opens, as the editor does.
  const handler = buildStudioShortcutHandler(ctx);
  window.addEventListener("keydown", handler);
  listeners.push(handler);
  render(<StudioDrawingClarityProvider session={{
    currentWorkspaceOwnerScope: "guest", isMobile: false, canvasOnlyMode: false, mobileImmersive: false,
    workspaceState: state, workMode: "all", uiDensityMode: "simple", appSettings: defaultStudioAppSettings(),
    location: { pathname: "/studio/canvas", search: "", hash: "", key: "entry", state: null },
    studioDrawingClarityBaseline: { ownerScope: "guest", source: "default", state },
    studioMenubarContentHandlers: { setStudioUiDensity: vi.fn() },
  }}><Pane /></StudioDrawingClarityProvider>);
  const opener = screen.getByRole("button", { name: "레이어 열기" });
  opener.focus(); fireEvent.click(opener);
  const heading = screen.getByRole("heading", { name: "레이어·속성" });
  expect(document.activeElement).toBe(heading);
  return { opener, heading, setSelectedId, setMarqueeIds, cancelCanvasSelectionResize, undo, redo };
}

describe("집중 패널 제목과 실제 원고 단축키의 Escape 소유권", () => {
  it("레이어 제목의 Escape는 선택을 지우지 않고 패널만 닫고 초점을 복원한다", () => {
    const f = setup();
    fireEvent.keyDown(f.heading, { key: "Escape", code: "Escape" });
    expect(screen.queryByRole("heading", { name: "레이어·속성" })).toBeNull();
    expect(document.activeElement).toBe(f.opener);
    expect(f.setSelectedId).not.toHaveBeenCalled();
    expect(f.setMarqueeIds).not.toHaveBeenCalled();
    // Outside the closed pane, the ordinary editor Escape still clears selection.
    const canvas = screen.getByLabelText("원고 캔버스");
    canvas.focus(); fireEvent.keyDown(canvas, { key: "Escape", code: "Escape" });
    expect(f.setSelectedId).toHaveBeenCalledWith(null);
    expect(f.setMarqueeIds).toHaveBeenCalledWith([]);
  });

  it("활성 도구를 취소하지 않고 레이어 제목에서 패널을 먼저 닫는다", () => {
    const f = setup(true);
    fireEvent.keyDown(f.heading, { key: "Escape", code: "Escape" });
    expect(screen.queryByRole("heading", { name: "레이어·속성" })).toBeNull();
    expect(document.activeElement).toBe(f.opener);
    expect(f.cancelCanvasSelectionResize).not.toHaveBeenCalled();
  });

  it("더보기 메뉴의 Escape는 상위 패널을 닫지 않고 다음 Escape만 패널을 닫는다", async () => {
    const f = setup();
    const more = await screen.findByRole("button", { name: "레이어·속성 더보기" });
    fireEvent.click(more);
    const menu = screen.getByRole("menu");
    fireEvent.keyDown(menu, { key: "Escape", code: "Escape" });
    expect(screen.queryByRole("menu")).toBeNull();
    expect(screen.getByRole("heading", { name: "레이어·속성" })).toBe(f.heading);
    expect(document.activeElement).toBe(more);
    fireEvent.keyDown(more, { key: "Escape", code: "Escape" });
    expect(screen.queryByRole("heading", { name: "레이어·속성" })).toBeNull();
    expect(document.activeElement).toBe(f.opener);
    expect(f.setSelectedId).not.toHaveBeenCalled();
  });

  it("패널 제목에서 원고 실행 취소와 다시 실행은 여전히 작동한다", () => {
    const f = setup();
    fireEvent.keyDown(f.heading, { key: "z", code: "KeyZ", metaKey: true });
    fireEvent.keyDown(f.heading, { key: "z", code: "KeyZ", metaKey: true, shiftKey: true });
    expect(f.undo).toHaveBeenCalledOnce();
    expect(f.redo).toHaveBeenCalledOnce();
    expect(screen.getByRole("heading", { name: "레이어·속성" })).toBe(f.heading);
    expect(f.setSelectedId).not.toHaveBeenCalled();
  });
});
