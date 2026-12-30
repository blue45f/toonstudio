// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";

import { defaultStudioShortcuts } from "../studio-app-settings";
import { buildStudioShortcutHandler, type StudioShortcutHandlerContext } from "../studio-page-shortcut-dispatcher";
import { selectAllPixels, type PolyLassoSession } from "../studio-selection-tools";
import { createPixelSelectionHistory } from "../workspace/pixel-selection-session-history";

const points = [{ x: 0.1, y: 0.2 }, { x: 0.6, y: 0.3 }, { x: 0.9, y: 0.8 }];

function setup(count: number, hasPixelSelection = false) {
  const initial: PolyLassoSession | null = count ? { mode: "subtract", points: points.slice(0, count) } : null;
  const polyLassoSessionRef = { current: initial };
  const setPolyLassoSession = vi.fn<StudioShortcutHandlerContext["setPolyLassoSession"]>();
  const setPolyLassoHover = vi.fn<StudioShortcutHandlerContext["setPolyLassoHover"]>();
  const clearPolyLassoDraft = vi.fn(() => { polyLassoSessionRef.current = null; });
  const finishPolyLassoSession = vi.fn();
  const enterCompleteSelectedGroup = vi.fn(() => true);
  const removeSelected = vi.fn();
  const applyPixelSelectionAdjust = vi.fn<StudioShortcutHandlerContext["applyPixelSelectionAdjust"]>();
  const commitPixelSelectionState = vi.fn(() => true);
  const pixelSel = hasPixelSelection ? selectAllPixels() : null;
  const context: Partial<StudioShortcutHandlerContext> = {
    appSettingsRef: { current: { shortcuts: defaultStudioShortcuts() } },
    selected: { type: "image", id: "art", src: "drawing.png", x: 0, y: 0, width: 80, height: 80, rotation: 0 },
    selectedId: "art", marqueeIds: [], pixelTool: "poly-lasso", pixelSel,
    pixelSelectionHistoryRef: { current: createPixelSelectionHistory("art", pixelSel) },
    pixelSelectionDocumentHistoryOwnsLatestEditRef: { current: false },
    polyLassoSessionRef, setPolyLassoSession, setPolyLassoHover, clearPolyLassoDraft,
    removeSelected, applyPixelSelectionAdjust, commitPixelSelectionState,
    finishPolyLassoSession, enterCompleteSelectedGroup,
    cancelStudioRasterPreparation: () => false, groupResizeRef: { current: null },
    cancelCanvasGroupDrag: () => false, hasActiveDrawingPointerSession: () => false,
  };
  // 단축키 처리기의 실제 분기를 거친다. 준비하지 않은 편집 명령이 호출되면 테스트가 실패한다.
  const dispatch = buildStudioShortcutHandler(context as StudioShortcutHandlerContext);
  function press(key: string, options: KeyboardEventInit = {}, target: HTMLElement = document.createElement("div")) {
    const event = new KeyboardEvent("keydown", { key, code: key, bubbles: true, cancelable: true, ...options });
    target.addEventListener("keydown", dispatch, { once: true });
    target.dispatchEvent(event);
    return event.defaultPrevented;
  }
  function expectArtworkUntouched() {
    expect(removeSelected).not.toHaveBeenCalled();
    expect(applyPixelSelectionAdjust).not.toHaveBeenCalled();
    expect(commitPixelSelectionState).not.toHaveBeenCalled();
  }
  return {
    initial, polyLassoSessionRef, setPolyLassoSession, setPolyLassoHover, clearPolyLassoDraft,
    finishPolyLassoSession, enterCompleteSelectedGroup, removeSelected, applyPixelSelectionAdjust,
    press, expectArtworkUntouched,
  };
}

describe.each(["Delete", "Backspace"])("다각형 올가미에서 %s", (key) => {
  it.each([false, true])("원고와 기존 픽셀 선택을 두고 마지막 점만 뺀다 (선택 있음 %s)", (selected) => {
    const editor = setup(3, selected);
    expect(editor.press(key)).toBe(true);
    expect(editor.polyLassoSessionRef.current).toEqual({ mode: "subtract", points: points.slice(0, 2) });
    expect(editor.setPolyLassoSession).toHaveBeenCalledWith(editor.polyLassoSessionRef.current);
    expect(editor.setPolyLassoHover).toHaveBeenCalledWith(null);
    expect(editor.initial?.points).toEqual(points);
    expect(editor.press(key, { repeat: true })).toBe(true);
    expect(editor.setPolyLassoSession).toHaveBeenCalledTimes(1);
    expect(editor.press(key)).toBe(true);
    expect(editor.polyLassoSessionRef.current?.points).toEqual(points.slice(0, 1));
    expect(editor.clearPolyLassoDraft).not.toHaveBeenCalled();
    editor.expectArtworkUntouched();
  });

  it.each([false, true])("마지막 점에서 계속 눌러도 원본 삭제로 넘어가지 않는다 (선택 있음 %s)", (selected) => {
    const editor = setup(1, selected);
    expect(editor.press(key)).toBe(true);
    expect(editor.polyLassoSessionRef.current).toBeNull();
    expect(editor.press(key, { repeat: true })).toBe(true);
    expect(editor.clearPolyLassoDraft).toHaveBeenCalledTimes(1);
    editor.expectArtworkUntouched();
  });

  it("글자 입력과 한글 조합 중에는 점을 그대로 둔다", () => {
    const editor = setup(2);
    expect(editor.press(key, {}, document.createElement("textarea"))).toBe(false);
    expect(editor.press(key, { isComposing: true })).toBe(false);
    expect(editor.press(key, { keyCode: 229 })).toBe(false);
    expect(editor.polyLassoSessionRef.current).toBe(editor.initial);
    expect(editor.setPolyLassoSession).not.toHaveBeenCalled();
    editor.expectArtworkUntouched();
  });

  it("초안이 없을 때는 기존 선택에 맞춰 이미지 또는 픽셀을 삭제한다", () => {
    const image = setup(0);
    expect(image.press(key)).toBe(true);
    expect(image.removeSelected).toHaveBeenCalledTimes(1);
    const pixels = setup(0, true);
    expect(pixels.press(key)).toBe(true);
    expect(pixels.applyPixelSelectionAdjust).toHaveBeenCalledWith({ kind: "delete", cssFilter: null });
    expect(pixels.removeSelected).not.toHaveBeenCalled();
  });
});

it("Enter는 그룹 진입보다 올가미 닫기를 우선한다", () => {
  const editor = setup(3);
  expect(editor.press("Enter")).toBe(true);
  expect(editor.finishPolyLassoSession).toHaveBeenCalledTimes(1);
  expect(editor.enterCompleteSelectedGroup).not.toHaveBeenCalled();
  editor.expectArtworkUntouched();
});

it("Esc로 초안을 취소한 뒤 Enter를 누르면 그룹에 진입한다", () => {
  const editor = setup(3);
  expect(editor.press("Escape")).toBe(true);
  expect(editor.clearPolyLassoDraft).toHaveBeenCalledTimes(1);
  expect(editor.press("Enter")).toBe(true);
  expect(editor.enterCompleteSelectedGroup).toHaveBeenCalledTimes(1);
  editor.expectArtworkUntouched();
});
