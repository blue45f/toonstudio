// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";

import { installGlobalTactilePointerOrigin } from "./global-tactile-pointer";

afterEach(() => {
  document.body.innerHTML = "";
  document.documentElement.removeAttribute("data-design-theme");
  vi.restoreAllMocks();
  vi.useRealTimers();
});

function pointerEvent(type: string, clientX: number, clientY: number): PointerEvent {
  const event = new Event(type, { bubbles: true, cancelable: true }) as PointerEvent;
  Object.defineProperty(event, "button", { value: 0 });
  Object.defineProperty(event, "clientX", { value: clientX });
  Object.defineProperty(event, "clientY", { value: clientY });
  return event;
}

describe("installGlobalTactilePointerOrigin", () => {
  it("records normalized --fx-origin-x/y on interactive buttons and triggers a 320ms release bloom", () => {
    vi.useFakeTimers();
    const cleanup = installGlobalTactilePointerOrigin();
    const button = document.createElement("button");
    button.className = "fx-press fx-ripple";
    vi.spyOn(button, "getBoundingClientRect").mockReturnValue({
      left: 100,
      top: 50,
      width: 200,
      height: 100,
      right: 300,
      bottom: 150,
      x: 100,
      y: 50,
      toJSON: () => ({}),
    });
    document.body.appendChild(button);

    button.dispatchEvent(pointerEvent("pointerdown", 150, 75));
    expect(button.style.getPropertyValue("--fx-origin-x")).toBe("25.0%");
    expect(button.style.getPropertyValue("--fx-origin-y")).toBe("25.0%");
    expect(button.style.getPropertyValue("--ripple-x")).toBe("25.0%");
    expect(button.style.getPropertyValue("--ripple-y")).toBe("25.0%");

    button.dispatchEvent(pointerEvent("pointerup", 150, 75));
    expect(button.dataset.tactileBloom).toBe("active");

    vi.advanceTimersByTime(325);
    expect(button.dataset.tactileBloom).toBeUndefined();
    cleanup();
  });

  it("skips <canvas> and [data-canvas-stage] strokes completely", () => {
    const cleanup = installGlobalTactilePointerOrigin();
    const stage = document.createElement("div");
    stage.setAttribute("data-canvas-stage", "true");
    const canvas = document.createElement("canvas");
    const nestedBtn = document.createElement("button");
    stage.appendChild(canvas);
    stage.appendChild(nestedBtn);
    document.body.appendChild(stage);

    vi.spyOn(nestedBtn, "getBoundingClientRect").mockReturnValue({
      left: 0,
      top: 0,
      width: 100,
      height: 44,
      right: 100,
      bottom: 44,
      x: 0,
      y: 0,
      toJSON: () => ({}),
    });

    canvas.dispatchEvent(pointerEvent("pointerdown", 20, 20));
    nestedBtn.dispatchEvent(pointerEvent("pointerdown", 20, 20));

    expect(canvas.style.getPropertyValue("--fx-origin-x")).toBe("");
    expect(nestedBtn.style.getPropertyValue("--fx-origin-x")).toBe("");
    cleanup();
  });
});
