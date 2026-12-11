// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { createStudioBg3dSmartPlacementInput } from "./studio-bg3d-smart-placement-input";

afterEach(() => document.body.replaceChildren());
function fixture() {
  const viewport = document.createElement("div"), scope = document.createElement("div"), canvas = document.createElement("canvas");
  viewport.tabIndex = 0; viewport.append(canvas); scope.append(viewport); document.body.append(scope);
  const begin = vi.fn(() => true), handlers = createStudioBg3dSmartPlacementInput({ viewport, scope, begin, active: () => false });
  scope.addEventListener("keydown", handlers.keydown, true);
  return { viewport, canvas, scope, handlers, begin };
}
const tab = (options: KeyboardEventInit = {}) => new KeyboardEvent("keydown", { key: "Tab", bubbles: true, cancelable: true, ...options });

describe("선택 객체 스마트 배치의 키보드 소유권", () => {
  it("장면 포커스의 Tab만 배치를 시작하고 다른 도구·Shift Tab·텍스트 입력은 유지한다", () => {
    const f = fixture(); f.viewport.focus(); const event = tab(); f.viewport.dispatchEvent(event);
    expect(f.begin).toHaveBeenCalledOnce(); expect(event.defaultPrevented).toBe(true);
    for (const control of [document.createElement("input"), document.createElement("button"), document.createElement("div")]) {
      if (control.tagName === "DIV") control.setAttribute("contenteditable", "");
      f.viewport.append(control); const own = tab(); control.dispatchEvent(own); expect(own.defaultPrevented).toBe(false);
    }
    for (const options of [{ shiftKey: true }, { altKey: true }, { ctrlKey: true }, { isComposing: true }, { repeat: true }]) f.viewport.dispatchEvent(tab(options));
    expect(f.begin).toHaveBeenCalledOnce();
    const boundary = document.createElement("div"); boundary.dataset.studioShortcutBoundary = "true"; f.viewport.append(boundary); boundary.dispatchEvent(tab());
    expect(f.begin).toHaveBeenCalledOnce();
  });

  it("시작이 거부되면 기본 Tab 탐색을 막지 않는다", () => {
    const f = fixture(); f.viewport.focus(); f.begin.mockReturnValue(false); const event = tab(); f.viewport.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(false); expect(f.begin).toHaveBeenCalledOnce();
  });

  it("뷰포트 아래의 별도 키보드 조작과 초점이 없는 장면의 Tab은 가로채지 않는다", () => {
    const f = fixture(), slider = document.createElement("div");
    slider.setAttribute("role", "slider"); slider.tabIndex = 0; f.viewport.append(slider); slider.focus();
    const sliderTab = tab(), staleTab = tab();
    slider.dispatchEvent(sliderTab); f.viewport.dispatchEvent(staleTab);
    expect(sliderTab.defaultPrevented).toBe(false); expect(staleTab.defaultPrevented).toBe(false);
    expect(f.begin).not.toHaveBeenCalled();
    f.canvas.tabIndex = -1; f.canvas.focus();
    const canvasTab = tab(); f.canvas.dispatchEvent(canvasTab);
    expect(canvasTab.defaultPrevented).toBe(true); expect(f.begin).toHaveBeenCalledOnce();
  });
});
