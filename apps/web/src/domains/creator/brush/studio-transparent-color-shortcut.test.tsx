// @vitest-environment jsdom
import { cleanup, fireEvent, render } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { runStudioQuickAction } from "../shortcuts/studio-quick-action";
import { StudioRadialQuickDialTriggerAndHost } from "../shortcuts/StudioRadialQuickDialTriggerAndHost";
import { defaultStudioAppSettings, type StudioAppSettings } from "../studio-app-settings";
import { buildStudioShortcutHandler, type StudioShortcutHandlerContext } from "../studio-page-shortcut-dispatcher";
import { isStudioTransparentColorActive, setStudioTransparentColorActive } from "./studio-transparent-color-store";

import type { StudioDrawingErgonomicsSession } from "../studio-cuttoon-editor/StudioDrawingQuickErgonomicsBar";
import type { DrawMode } from "../workspace/editor-tool-model";

// 단축키와 원형 다이얼은 도구를 펜으로 바꾼 다음 투명색을 켠다. 도구를 바꾸는 순간 투명색이 꺼지므로,
// 바꾸기 전에 켤지 정하고 바꾼 다음에 켜야 눌러도 아무 일이 없는 단추가 되지 않는다.

vi.mock("../studio-cuttoon-editor/StudioDrawingClarityContext", () => ({ useStudioDrawingClarity: () => null }));
vi.mock("../studio-legacy-editor-runtime-helpers", () => ({
  createStudioPixelEditCanvas: vi.fn(), encodeStudioPixelEditResultPng: vi.fn(),
  loadStudioPixelEditImage: vi.fn(), yieldStudioPixelEditMainThread: vi.fn(),
}));

afterEach(() => {
  cleanup();
  setStudioTransparentColorActive(false);
});

/** 실제 편집기의 도구 바꾸기처럼 투명색을 끈다. */
const activate = () => vi.fn<StudioDrawingErgonomicsSession["activatePrimaryCanvasTool"]>((nextTool, nextDrawMode = "pen") => {
  setStudioTransparentColorActive(false);
  const next = nextTool === "draw" ? { tool: nextTool, drawMode: nextDrawMode } : { tool: nextTool };
  return { changed: true, cancelledActiveStroke: false, next };
});

function pressKey(
  current: { tool: string; drawMode: DrawMode },
  init: KeyboardEventInit,
  shortcuts: Partial<StudioAppSettings["shortcuts"]> = {},
) {
  const settings = defaultStudioAppSettings();
  const activatePrimaryCanvasTool = activate();
  const announceDrawingShortcut = vi.fn();
  const setStudioCommentPinsHidden = vi.fn();
  // 이 단축키가 쓰는 것만 채우고 실제 단축키 처리기를 그대로 돌린다.
  const context = Object.assign(Object.create(null) as StudioShortcutHandlerContext, {
    appSettingsRef: { current: { ...settings, shortcuts: { ...settings.shortcuts, ...shortcuts } } },
    drawingShortcutStateRef: { current },
    pixelSelectionHistoryRef: { current: null },
    pixelSelectionDocumentHistoryOwnsLatestEditRef: { current: false },
    activeSurfaceReviewLockedRef: { current: false },
    selectedId: null, marqueeIds: [],
    activatePrimaryCanvasTool, announceDrawingShortcut, setStudioCommentPinsHidden,
  });
  buildStudioShortcutHandler(context)(new KeyboardEvent("keydown", { cancelable: true, ...init }));
  return { activatePrimaryCanvasTool, announceDrawingShortcut, setStudioCommentPinsHidden };
}
const SHIFT_C = { key: "C", code: "KeyC", shiftKey: true };
const drawing = (drawMode: DrawMode) => ({ tool: "draw", drawMode });

describe("투명색 단축키", () => {
  it("펜에서 Shift+C를 누르면 켜고 다시 누르면 끈다. 댓글 핀은 건드리지 않는다", () => {
    const current = drawing("pen");
    const on = pressKey(current, SHIFT_C);
    expect(isStudioTransparentColorActive()).toBe(true);
    expect(on.activatePrimaryCanvasTool).toHaveBeenCalledExactlyOnceWith("draw", "pen");
    expect(on.announceDrawingShortcut).toHaveBeenCalledExactlyOnceWith({ code: "transparentColor" });
    expect(on.setStudioCommentPinsHidden).not.toHaveBeenCalled();

    const off = pressKey(current, SHIFT_C);
    expect(isStudioTransparentColorActive()).toBe(false);
    expect(off.announceDrawingShortcut).toHaveBeenCalledExactlyOnceWith({ code: "penColor" });
  });

  it("꾹 누르고 있어도 한 번만 바뀐다", () => {
    const current = drawing("pen");
    pressKey(current, SHIFT_C);
    pressKey(current, { ...SHIFT_C, repeat: true });
    expect(isStudioTransparentColorActive()).toBe(true);
  });

  it.each(["eraser", "shape", "pixel"] as const)("%s에서 누르면 펜으로 옮겨 켠다", (drawMode) => {
    const current = drawing(drawMode);
    pressKey(current, SHIFT_C);
    expect(current).toEqual(drawing("pen"));
    expect(isStudioTransparentColorActive()).toBe(true);
  });

  it("그리는 중이 아니면 Shift+C는 지금처럼 댓글 핀을 숨긴다", () => {
    const select = pressKey({ tool: "select", drawMode: "pen" }, SHIFT_C);
    expect(select.setStudioCommentPinsHidden).toHaveBeenCalledOnce();
    expect(select.activatePrimaryCanvasTool).not.toHaveBeenCalled();
    expect(isStudioTransparentColorActive()).toBe(false);
  });

  it("다른 키로 바꿔 두면 그 키로 켜고 Shift+C는 댓글 핀에 돌려준다", () => {
    const keys = { "toggle-transparent-color": "K" };
    const pins = pressKey(drawing("pen"), SHIFT_C, keys);
    expect(pins.setStudioCommentPinsHidden).toHaveBeenCalledOnce();
    expect(isStudioTransparentColorActive()).toBe(false);

    const current = { tool: "select", drawMode: "pen" as DrawMode };
    pressKey(current, { key: "k", code: "KeyK" }, keys);
    expect(current).toEqual(drawing("pen"));
    expect(isStudioTransparentColorActive()).toBe(true);
  });
});

describe("원형 다이얼의 투명색", () => {
  function choose(drawMode: DrawMode, blocked = false) {
    const activatePrimaryCanvasTool = activate();
    const session: StudioDrawingErgonomicsSession = {
      activeSurfaceReviewLocked: false, pageEditLocked: false, canvasInteractionBlocked: false,
      scopedCanvasDrawingAvailable: true, tool: "draw", drawMode, activatePrimaryCanvasTool,
      strokeWidth: 8, setStrokeWidth: vi.fn(), stabilizer: 3, setStabilizer: vi.fn(),
      showWebtoonGuides: false, setShowWebtoonGuides: vi.fn(), effScale: 1, setZoom: vi.fn(),
      zoomLocked: false, viewTransformSuppressed: false, bg3dOpen: false, exportMenuOpen: false,
      setExportMenuOpen: vi.fn(), studioLeftToolRailHandlers: { toggleBg3dEditor: vi.fn() },
      groups: [], masterEditMode: false,
    };
    const view = render(
      <StudioRadialQuickDialTriggerAndHost session={session} blocked={blocked} onPushCue={vi.fn()} onRunAction={(id, say) => {
        runStudioQuickAction(id, {
          session: () => session, blockedReason: blocked ? "편집 잠김" : undefined, bt: (ko) => ko, say,
          fitCanvas: vi.fn(), actualSize: vi.fn(),
        });
      }} />,
    );
    fireEvent.click(view.getByRole("button", { name: /8방향 다이얼/u }));
    fireEvent.click(view.getByRole("button", { name: "선화" }));
    fireEvent.click(view.getByRole("menuitem", { name: /투명색 그리기/u }));
    view.unmount();
    return activatePrimaryCanvasTool;
  }

  it("고르면 펜에 투명색을 켜고, 켜져 있을 때 고르면 끈다", () => {
    expect(choose("pen")).toHaveBeenCalledExactlyOnceWith("draw", "pen");
    expect(isStudioTransparentColorActive()).toBe(true);
    choose("pen");
    expect(isStudioTransparentColorActive()).toBe(false);
    choose("eraser");
    expect(isStudioTransparentColorActive()).toBe(true);
  });

  it("그릴 수 없을 때는 켜지 않는다", () => {
    expect(choose("pen", true)).not.toHaveBeenCalled();
    expect(isStudioTransparentColorActive()).toBe(false);
  });
});
