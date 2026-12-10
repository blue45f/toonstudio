// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { createStudioBg3dSectionKeyboard } from "./studio-bg3d-section-keyboard";

const cleanup: (() => void)[] = [];
afterEach(() => { cleanup.splice(0).reverse().forEach(stop => stop()); document.body.replaceChildren(); });
function fixture() {
  const scope = document.createElement("div"), target = document.createElement("button"), input = document.createElement("input"); scope.append(target, input); document.body.append(scope);
  let active = false, dragging = false;
  const toggle = vi.fn(() => { active = !active; return true; }), exit = vi.fn(() => { active = false; dragging = false; }), mode = vi.fn(), remove = vi.fn();
  const listener = createStudioBg3dSectionKeyboard({ readScope: () => scope, isOpen: () => true, isActive: () => active, isDragging: () => dragging, toggle, exit, setMode: mode, remove });
  window.addEventListener("keydown", listener, true); cleanup.push(() => window.removeEventListener("keydown", listener, true));
  const key = (key: string, init: KeyboardEventInit = {}, node: HTMLElement = target) => { const event = new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true, ...init }); node.dispatchEvent(event); return event; };
  return { scope, target, input, key, toggle, exit, mode, remove, drag: () => { dragging = true; } };
}
describe("단면 모드의 키보드 소유권", () => {
  it("X 물리 키로 진입·종료하고 T/R/Delete를 일반 모델 대신 처리한다", () => {
    const f = fixture(); expect(f.key("ㅌ", { code: "KeyX" }).defaultPrevented).toBe(true);
    f.key("t"); f.key("r"); f.key("Delete"); expect(f.mode.mock.calls).toEqual([["translate"], ["rotate"]]); expect(f.remove).toHaveBeenCalledOnce();
    expect(f.key("s").defaultPrevented).toBe(true); f.key("x"); expect(f.key("Delete").defaultPrevented).toBe(false); expect(f.toggle).toHaveBeenCalledTimes(2);
  });
  it("입력 필드·다른 영역·예약 경계·조합/수정 키를 가로채지 않는다", () => {
    const f = fixture(), outside = document.createElement("button"); document.body.append(outside);
    for (const init of [{ altKey: true }, { ctrlKey: true }, { metaKey: true }, { shiftKey: true }, { isComposing: true }, { repeat: true }]) expect(f.key("x", init).defaultPrevented).toBe(false);
    expect(f.key("x", {}, f.input).defaultPrevented).toBe(false); expect(f.key("x", {}, outside).defaultPrevented).toBe(false);
    f.scope.dataset.studioShortcutBoundary = "true"; expect(f.key("x").defaultPrevented).toBe(false); expect(f.toggle).not.toHaveBeenCalled();
  });
  it("드래그 Esc는 실제 컨트롤 watcher에 남기고 undo는 취소 후 기존 이력으로 전달한다", () => {
    const f = fixture(); f.key("x"); f.drag(); expect(f.key("Escape").defaultPrevented).toBe(false); expect(f.exit).not.toHaveBeenCalled();
    f.key("Delete"); f.key("r"); expect(f.remove).not.toHaveBeenCalled(); expect(f.mode).not.toHaveBeenCalled();
    expect(f.key("z", { ctrlKey: true }).defaultPrevented).toBe(false); expect(f.exit).toHaveBeenCalledOnce();
    f.key("x"); expect(f.key("Escape").defaultPrevented).toBe(true); expect(f.exit).toHaveBeenCalledTimes(2);
  });
});
