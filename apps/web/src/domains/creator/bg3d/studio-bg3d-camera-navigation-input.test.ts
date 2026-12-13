// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { createStudioBg3dCameraNavigationInput } from "./studio-bg3d-camera-navigation-input";

afterEach(() => document.body.replaceChildren());
function fixture(frameLocked = () => false) {
  const scope = document.createElement("div"), viewport = document.createElement("div"), outside = document.createElement("button"); scope.append(viewport); document.body.append(scope, outside);
  const step = vi.fn(() => true); const handlers = createStudioBg3dCameraNavigationInput({ readScope: () => scope, readViewport: () => viewport, active: () => true, frameLocked, step });
  scope.addEventListener("keydown", handlers.keydown); viewport.addEventListener("mousedown", handlers.mousedown); viewport.addEventListener("mouseup", handlers.finishMouse); viewport.addEventListener("auxclick", handlers.finishMouse);
  return { scope, viewport, outside, step };
}
describe("카메라 이동 단축키와 마우스 옆 버튼", () => {
  it("고정 중에는 카메라 이력만 막고 클릭과 입력창은 그대로 두며 해제 즉시 다시 조작한다", () => {
    let locked = true;
    const f = fixture(() => locked);
    const key = () => new KeyboardEvent("keydown", { key: "x", altKey: true, bubbles: true, cancelable: true });
    const mouse = (button: number) => new MouseEvent("mousedown", { button, bubbles: true, cancelable: true });
    const input = document.createElement("input");
    f.scope.append(input);
    expect(f.viewport.dispatchEvent(key())).toBe(false);
    expect(f.viewport.dispatchEvent(mouse(3))).toBe(false);
    expect(f.viewport.dispatchEvent(mouse(0))).toBe(true);
    expect(input.dispatchEvent(key())).toBe(true);
    expect(f.step).not.toHaveBeenCalled();
    locked = false;
    f.viewport.dispatchEvent(key());
    expect(f.step).toHaveBeenCalledExactlyOnceWith(-1);
  });
  it("편집기 소유 Alt+X·Alt+Shift+X만 처리하며 입력·외부·이미 소비한 키를 유지한다", () => {
    const f = fixture();
    f.viewport.dispatchEvent(new KeyboardEvent("keydown", { key: "x", code: "KeyX", altKey: true, bubbles: true, cancelable: true }));
    f.viewport.dispatchEvent(new KeyboardEvent("keydown", { key: "X", code: "KeyX", altKey: true, shiftKey: true, bubbles: true, cancelable: true }));
    expect(f.step.mock.calls).toEqual([[-1], [1]]);
    const input = document.createElement("input"); f.scope.append(input);
    for (const element of [input, f.outside]) element.dispatchEvent(new KeyboardEvent("keydown", { key: "x", altKey: true, bubbles: true, cancelable: true }));
    const handled = new KeyboardEvent("keydown", { key: "x", altKey: true, bubbles: true, cancelable: true }); handled.preventDefault(); f.viewport.dispatchEvent(handled);
    f.viewport.dispatchEvent(new KeyboardEvent("keydown", { key: "x", ctrlKey: true, bubbles: true, cancelable: true }));
    expect(f.step).toHaveBeenCalledTimes(2);
  });
  it("버튼 3·4를 처리하고 왼쪽 선택·휠·외부 브라우저 입력을 소비하지 않는다", () => {
    const f = fixture();
    for (const button of [3, 4]) {
      const down = new MouseEvent("mousedown", { button, bubbles: true, cancelable: true }); f.viewport.dispatchEvent(down); expect(down.defaultPrevented).toBe(true);
      const finish = new MouseEvent("auxclick", { button, bubbles: true, cancelable: true }); f.viewport.dispatchEvent(finish); expect(finish.defaultPrevented).toBe(true);
    }
    const left = new MouseEvent("mousedown", { button: 0, bubbles: true, cancelable: true }), wheel = new WheelEvent("wheel", { deltaY: 100, ctrlKey: true, bubbles: true, cancelable: true });
    f.viewport.dispatchEvent(left); f.viewport.dispatchEvent(wheel); expect(left.defaultPrevented).toBe(false); expect(wheel.defaultPrevented).toBe(false);
    const external = new MouseEvent("mousedown", { button: 3, bubbles: true, cancelable: true }); f.outside.dispatchEvent(external); expect(external.defaultPrevented).toBe(false);
    expect(f.step.mock.calls).toEqual([[-1], [1]]);
  });
});
