// @vitest-environment jsdom
import { act, fireEvent, render, screen } from "@testing-library/react";
import { createRef } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { StudioCanvasFeedbackLayer } from "./StudioCanvasFeedbackLayer";
import { signalStudioZoomPreview } from "./studio-canvas-feedback-events";
import { signalStudioCanvasHistory } from "./studio-canvas-history-feedback";
import { startStudioScrollInertia } from "./studio-scroll-inertia";

function mount(zoom = 1, onFit = vi.fn()) {
  const viewportRef = createRef<HTMLDivElement>();
  const view = render(
    <div>
      <div ref={viewportRef} data-testid="viewport" />
      <StudioCanvasFeedbackLayer viewportRef={viewportRef} zoom={zoom} onFitCanvasToViewport={onFit} />
    </div>,
  );
  return { ...view, viewportRef, onFit };
}

describe("StudioCanvasFeedbackLayer", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("되돌리기·다시하기 순간 가운데 표시를 0.4초 띄우고 화면 읽기에는 한 번만 알린다", () => {
    const { viewportRef } = mount();
    act(() => signalStudioCanvasHistory(document.createElement("div"), "undo"));
    expect(document.querySelector("[data-studio-history-flash]")).toBeNull();
    act(() => signalStudioCanvasHistory(viewportRef.current, "undo"));
    expect(document.querySelector('[data-studio-history-flash="undo"]')).toBeTruthy();
    expect(screen.getByRole("status").textContent).toBe("되돌림");
    expect(document.querySelectorAll('[aria-live="polite"]')).toHaveLength(1);
    act(() => vi.advanceTimersByTime(400));
    expect(document.querySelector("[data-studio-history-flash]")).toBeNull();
    act(() => signalStudioCanvasHistory(viewportRef.current, "redo"));
    expect(document.querySelector('[data-studio-history-flash="redo"]')).toBeTruthy();
    expect(screen.getByRole("status").textContent).toBe("다시 함");
  });

  it("배율은 바꾸는 동안만 보이고 0.8초 뒤 사라지며, 누르면 화면 맞춤을 부른다", () => {
    const { viewportRef, onFit } = mount();
    const badge = document.querySelector<HTMLButtonElement>('[data-studio-zoom-badge="true"]')!;
    expect(badge.dataset.visible).toBeUndefined();
    act(() => signalStudioZoomPreview(viewportRef.current!, 1.5));
    expect(badge.dataset.visible).toBe("true");
    expect(badge.textContent).toBe("150%");
    expect(badge.getAttribute("aria-label")).toBe("150% · 화면 맞춤");
    fireEvent.click(badge);
    expect(onFit).toHaveBeenCalledOnce();
    act(() => signalStudioZoomPreview(viewportRef.current!, 2));
    act(() => vi.advanceTimersByTime(799));
    expect(badge.dataset.visible).toBe("true");
    act(() => vi.advanceTimersByTime(1));
    expect(badge.dataset.visible).toBeUndefined();
  });
});

describe("startStudioScrollInertia", () => {
  it("손을 뗀 속도로 이어 미끄러지다 0.5초 안에 멈추고, 멈춤 함수는 즉시 끊는다", () => {
    const frames: FrameRequestCallback[] = [];
    vi.spyOn(globalThis, "requestAnimationFrame").mockImplementation((cb) => { frames.push(cb); return frames.length; });
    vi.spyOn(globalThis, "cancelAnimationFrame").mockImplementation(() => {});
    const node = document.createElement("div");
    let left = 0;
    Object.defineProperty(node, "scrollLeft", { get: () => left, set: (value: number) => { left = value; } });
    Object.defineProperty(node, "scrollTop", { get: () => 0, set: () => {} });
    vi.spyOn(globalThis.performance, "now").mockReturnValue(0);
    startStudioScrollInertia(node, 1200, 0);
    let t = 0;
    while (frames.length && t < 2000) { t += 1000 / 60; frames.shift()!(t); }
    expect(left).toBeGreaterThan(40);
    expect(t).toBeLessThan(500);
    expect(node.dataset.studioHandPanInertia).toBeUndefined();

    const stop = startStudioScrollInertia(node, 1200, 0);
    expect(node.dataset.studioHandPanInertia).toBe("true");
    stop();
    expect(node.dataset.studioHandPanInertia).toBeUndefined();
    vi.restoreAllMocks();
  });
});