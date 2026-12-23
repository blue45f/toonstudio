// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { StudioDrawingClarityRail } from "./StudioDrawingClarityBar";
import { DrawingClarityContext, type DrawingClarityState } from "./StudioDrawingClarityContext";

import type { StudioMenu } from "../workspace/editor-tool-model";
import type { StudioCuttoonEditorViewSession } from "./StudioCuttoonEditorViewSession";

const preload = vi.hoisted(() => ({ cut: vi.fn(), bubble: vi.fn(), asset: vi.fn() }));
vi.mock("../workspace/tool-belt-lazy-ui", () => ({
  preloadStudioAssetToolPopoverBody: preload.asset,
  preloadStudioBubbleToolPopoverBody: preload.bubble,
  preloadStudioCutToolPopoverBody: preload.cut,
}));
vi.mock("../runtime-loopback-extensions", () => new Promise(() => {}));
afterEach(() => { cleanup(); vi.clearAllMocks(); });

function rail(uiDensityMode: "simple" | "full", panel: DrawingClarityState["panel"] = null, menu: StudioMenu | null = null) {
  const clarity: DrawingClarityState = {
    active: true, available: true, panel, open: vi.fn(), reveal: vi.fn(), close: vi.fn(), chooseSimple: vi.fn(), showSavedLayout: vi.fn(),
  };
  const setMenu = vi.fn();
  const session = {
    isMobile: false, uiDensityMode, menu, setMenu, tool: "draw", drawMode: "pen", color: "#16100c", colorWheelOpen: false,
    activeSurfaceReviewLocked: false, pageEditLocked: false, canvasInteractionBlocked: false, scopedCanvasDrawingAvailable: false,
    activatePrimaryCanvasTool: vi.fn(), setColorWheelOpen: vi.fn(), menuEditUndoDisabled: true, menuEditRedoDisabled: true,
    studioMenubarContentHandlers: { undo: vi.fn(), redo: vi.fn() }, studioLeftToolRailHandlers: {}, studioMobileEditingDockHandlers: { openInspectorRoute: vi.fn() },
  } as unknown as StudioCuttoonEditorViewSession;
  render(<DrawingClarityContext.Provider value={clarity}><StudioDrawingClarityRail session={session} /></DrawingClarityContext.Provider>);
  return { clarity, setMenu };
}

describe("도구 줄의 «컷»은 컷을 넣고 나누는 창을 연다", () => {
  it("간단히: «컷·말풍선» 안의 «컷»이 페이지 목록이 아니라 컷 창을 연다", () => {
    const { clarity, setMenu } = rail("simple");
    fireEvent.click(screen.getByRole("button", { name: "컷·말풍선" }));
    fireEvent.click(screen.getByRole("button", { name: "컷" }));
    expect(setMenu).toHaveBeenCalledExactlyOnceWith("cut");
    expect(preload.cut).toHaveBeenCalled();
    expect(clarity.open).not.toHaveBeenCalled();
  });

  it("전체: «컷» 단추가 바로 컷 창을 연다", () => {
    const { clarity, setMenu } = rail("full");
    const cut = screen.getByRole("button", { name: "컷" });
    expect(cut.getAttribute("aria-haspopup")).toBe("dialog");
    fireEvent.click(cut);
    expect(setMenu).toHaveBeenCalledExactlyOnceWith("cut");
    expect(clarity.open).not.toHaveBeenCalled();
  });

  it("컷 창이 열려 있을 때만 켜진 것으로 보이고, 페이지 목록이 열렸다고 켜지지 않는다", () => {
    const expanded = () => screen.getByRole("button", { name: "컷" }).getAttribute("aria-expanded");
    rail("full", "pages");
    expect(expanded()).toBe("false");
    cleanup();
    rail("full", null, "cut");
    expect(expanded()).toBe("true");
    cleanup();
    rail("simple", "pages");
    expect(screen.getByRole("button", { name: "컷·말풍선" }).hasAttribute("data-active")).toBe(false);
    cleanup();
    rail("simple", null, "cut");
    expect(screen.getByRole("button", { name: "컷·말풍선" }).getAttribute("data-active")).toBe("true");
  });
});
