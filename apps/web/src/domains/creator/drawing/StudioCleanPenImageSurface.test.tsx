// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { StudioCleanPenImageSurface } from "./StudioCleanPenImageSurface";
import type { StudioCleanPenImageStroke } from "./studio-clean-pen-image-strokes";
import { CLEAN_PEN_TEST_PNG } from "./studio-clean-pen-image-test-fixture";

afterEach(cleanup);
function pointer(element: Element, type: string, x: number, y: number, pointerId = 1) {
  const event = new MouseEvent(type, { bubbles: true, cancelable: true, clientX: x, clientY: y, button: 0 });
  Object.defineProperties(event, { pointerId: { value: pointerId }, isPrimary: { value: true }, pointerType: { value: "touch" } });
  fireEvent(element, event);
}
function harness() {
  const onStroke = vi.fn((_stroke: StudioCleanPenImageStroke) => {});
  const onLoaded = vi.fn((_src: string | null) => {});
  const view = render(<StudioCleanPenImageSurface src={CLEAN_PEN_TEST_PNG} width={800} height={200}
    label="Clean pen image preview" hintId="hint" disabled={false} penWidth={3} eraseWidth={14} color="#224466"
    onStroke={onStroke} onLoaded={onLoaded} />);
  const surface = screen.getByRole("application", { name: /^Clean pen image preview$/ });
  vi.spyOn(surface, "getBoundingClientRect").mockReturnValue(new DOMRect(50, 80, 400, 200));
  const capture = vi.fn(); const release = vi.fn();
  Object.defineProperties(surface, {
    setPointerCapture: { value: capture }, releasePointerCapture: { value: release }, hasPointerCapture: { value: () => true },
  });
  return { ...view, surface, onStroke, onLoaded, capture, release };
}

describe("선 정리 표면의 pointerup 처리", () => {
  it("실제 touch 좌표의 native 궤적을 손을 놓을 때 한 번만 전달한다", () => {
    const h = harness();
    expect(h.surface.getAttribute("aria-disabled")).toBe("false");
    expect(h.surface.getAttribute("aria-describedby")).toBe("hint");
    expect(h.surface.hasAttribute("tabindex")).toBe(false);
    pointer(h.surface, "pointerdown", 100, 155);
    pointer(h.surface, "pointermove", 150, 155);
    expect(h.onStroke).not.toHaveBeenCalled();
    pointer(h.surface, "pointerup", 200, 155);
    expect(h.onStroke).toHaveBeenCalledExactlyOnceWith({
      points: [100, 50, 200, 50, 300, 50], penWidth: 3, eraseWidth: 14, color: "#224466",
    });
    expect(h.capture).toHaveBeenCalledExactlyOnceWith(1); expect(h.release).toHaveBeenCalledExactlyOnceWith(1);
    expect(h.surface.getAttribute("style")).toContain("touch-action: none");
  });
  it("영역 밖 시작과 pointercancel을 문서 획으로 남기지 않는다", () => {
    const h = harness();
    pointer(h.surface, "pointerdown", 100, 100); pointer(h.surface, "pointerup", 100, 155);
    expect(h.onStroke).not.toHaveBeenCalled();
    pointer(h.surface, "pointerdown", 100, 155); pointer(h.surface, "pointermove", 150, 155);
    pointer(h.surface, "pointercancel", 150, 155); pointer(h.surface, "pointerup", 150, 155);
    expect(h.onStroke).not.toHaveBeenCalled();
  });
  it("captured pointer가 밖으로 나간 궤적을 테두리 좌표로 바꾸지 않는다", () => {
    const h = harness(); pointer(h.surface, "pointerdown", 100, 155); pointer(h.surface, "pointerup", 25, 155);
    expect(h.onStroke.mock.calls[0]?.[0].points).toEqual([100, 50, -50, 50]);
  });
});
