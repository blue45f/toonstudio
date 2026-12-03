// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { createRef } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { StudioEdgeQuickSlidersAndHoldEyedropper } from "./StudioEdgeQuickSlidersAndHoldEyedropper";

describe("StudioEdgeQuickSlidersAndHoldEyedropper (AC-002 T1 · T4 · T5 · T12)", () => {
  afterEach(() => {
    cleanup();
    vi.useRealTimers();
  });

  it("adjusts brush size and opacity via edge quick sliders (pointer drag + keyboard)", () => {
    const hostRef = createRef<HTMLDivElement>();
    const onStrokeWidthChange = vi.fn();
    const onOpacityChange = vi.fn();

    render(
      <div ref={hostRef}>
        <StudioEdgeQuickSlidersAndHoldEyedropper
          visible
          strokeWidth={20}
          brushOpacity={0.5}
          currentColor="#112233"
          canvasHostRef={hostRef}
          onStrokeWidthChange={onStrokeWidthChange}
          onOpacityChange={onOpacityChange}
          onPickColor={vi.fn()}
        />
      </div>,
    );

    const sizeSlider = screen.getByRole("slider", { name: "가장자리 브러시 굵기 슬라이더" });
    fireEvent.pointerDown(sizeSlider, { pointerId: 1, clientY: 200 });
    fireEvent.pointerMove(sizeSlider, { pointerId: 1, clientY: 130 }); // upward -> increase
    fireEvent.pointerUp(sizeSlider, { pointerId: 1, clientY: 130 });
    expect(onStrokeWidthChange).toHaveBeenCalled();
    expect(onStrokeWidthChange.mock.calls.at(-1)?.[0]).toBeGreaterThan(20);

    const opacitySlider = screen.getByRole("slider", { name: "가장자리 브러시 불투명도 슬라이더" });
    fireEvent.keyDown(opacitySlider, { key: "ArrowUp" });
    expect(onOpacityChange).toHaveBeenCalled();
    expect(onOpacityChange.mock.calls.at(-1)?.[0]).toBeGreaterThan(0.5);

    fireEvent.keyDown(sizeSlider, { key: "Home" });
    expect(onStrokeWidthChange).toHaveBeenLastCalledWith(1);
    fireEvent.keyDown(opacitySlider, { key: "End" });
    expect(onOpacityChange).toHaveBeenLastCalledWith(1);
  });

  it("activates 400ms touch-hold eyedropper loupe and commits sampled color on release (T12)", () => {
    vi.useFakeTimers();
    const hostRef = createRef<HTMLDivElement>();
    const onPickColor = vi.fn();

    render(
      <div ref={hostRef} data-testid="canvas-host">
        <StudioEdgeQuickSlidersAndHoldEyedropper
          visible
          strokeWidth={12}
          brushOpacity={1}
          currentColor="#111111"
          holdDelayMs={400}
          canvasHostRef={hostRef}
          onStrokeWidthChange={vi.fn()}
          onOpacityChange={vi.fn()}
          onPickColor={onPickColor}
          sampleColorAtClientPoint={() => "#d97736"}
        />
      </div>,
    );

    const host = screen.getByTestId("canvas-host");
    fireEvent.pointerDown(host, {
      pointerId: 10,
      pointerType: "touch",
      clientX: 160,
      clientY: 220,
      width: 12,
      height: 12,
    });

    act(() => {
      vi.advanceTimersByTime(420);
    });

    const loupe = document.querySelector('[data-studio-touch-hold-eyedropper="true"]');
    expect(loupe).not.toBeNull();
    expect(loupe?.textContent).toContain("#d97736");

    fireEvent.pointerUp(host, {
      pointerId: 10,
      pointerType: "touch",
      clientX: 160,
      clientY: 220,
    });
    expect(onPickColor).toHaveBeenCalledWith("#d97736");
  });

  it("handles 2-finger tap Undo, 3-finger tap Redo, hold scrub, palm rejection, and stylus hover (T1 · T4 · T5)", () => {
    vi.useFakeTimers();
    const hostRef = createRef<HTMLDivElement>();
    const onUndo = vi.fn();
    const onRedo = vi.fn();

    render(
      <div ref={hostRef} data-testid="canvas-host">
        <StudioEdgeQuickSlidersAndHoldEyedropper
          visible
          strokeWidth={14}
          brushOpacity={1}
          currentColor="#000000"
          palmRejectionEnabled
          canvasHostRef={hostRef}
          onStrokeWidthChange={vi.fn()}
          onOpacityChange={vi.fn()}
          onPickColor={vi.fn()}
          onUndo={onUndo}
          onRedo={onRedo}
        />
      </div>,
    );

    const host = screen.getByTestId("canvas-host");

    // T5: Palm rejection (contact width >= 28px)
    fireEvent.pointerDown(host, {
      pointerId: 99,
      pointerType: "touch",
      clientX: 100,
      clientY: 100,
      width: 34,
      height: 34,
    });
    expect(screen.getByText("손바닥 터치를 무시했어요")).toBeTruthy();

    // T1: 2-finger tap -> Undo (with realistic DOMHighResTimeStamp vs Unix Epoch Date.now() clock separation regression test!)
    vi.setSystemTime(1_760_000_000_000);
    const dispatchPointer = (type: string, init: Record<string, unknown>) => {
      const ev = new Event(type, { bubbles: true });
      for (const [k, v] of Object.entries(init)) {
        Object.defineProperty(ev, k, { value: v, configurable: true });
      }
      act(() => {
        host.dispatchEvent(ev);
      });
    };

    // Simulate real browser: event.timeStamp is small DOMHighResTimeStamp (420ms) while Date.now() is Unix Epoch (1.76e12).
    // Advancing 130ms triggers the 120ms hold-scrub interval — must NOT misfire hold-scrub on a 130ms 2-finger tap!
    dispatchPointer("pointerdown", { pointerId: 1, pointerType: "touch", clientX: 50, clientY: 50, width: 10, height: 10, timeStamp: 420 });
    dispatchPointer("pointerdown", { pointerId: 2, pointerType: "touch", clientX: 80, clientY: 50, width: 10, height: 10, timeStamp: 430 });
    act(() => {
      vi.advanceTimersByTime(130);
    });
    expect(onUndo).toHaveBeenCalledTimes(0);
    dispatchPointer("pointerup", { pointerId: 1, pointerType: "touch", clientX: 50, clientY: 50, timeStamp: 550 });
    dispatchPointer("pointerup", { pointerId: 2, pointerType: "touch", clientX: 80, clientY: 50, timeStamp: 560 });
    expect(onUndo).toHaveBeenCalledTimes(1);

    // T1: 2-finger hold (> 450ms) triggers continuous hold-scrub Undo cleanly on the unified monotonic clock
    dispatchPointer("pointerdown", { pointerId: 6, pointerType: "touch", clientX: 50, clientY: 50, width: 10, height: 10, timeStamp: 900 });
    dispatchPointer("pointerdown", { pointerId: 7, pointerType: "touch", clientX: 80, clientY: 50, width: 10, height: 10, timeStamp: 910 });
    act(() => {
      vi.advanceTimersByTime(620);
    });
    expect(onUndo.mock.calls.length).toBeGreaterThanOrEqual(2);
    dispatchPointer("pointerup", { pointerId: 6, pointerType: "touch", clientX: 50, clientY: 50, timeStamp: 1520 });
    dispatchPointer("pointerup", { pointerId: 7, pointerType: "touch", clientX: 80, clientY: 50, timeStamp: 1530 });

    // T1: 3-finger tap -> Redo
    dispatchPointer("pointerdown", { pointerId: 3, pointerType: "touch", clientX: 50, clientY: 50, width: 10, height: 10, timeStamp: 2000 });
    dispatchPointer("pointerdown", { pointerId: 4, pointerType: "touch", clientX: 80, clientY: 50, width: 10, height: 10, timeStamp: 2010 });
    dispatchPointer("pointerdown", { pointerId: 5, pointerType: "touch", clientX: 110, clientY: 50, width: 10, height: 10, timeStamp: 2020 });
    act(() => {
      vi.advanceTimersByTime(80);
    });
    dispatchPointer("pointerup", { pointerId: 3, pointerType: "touch", clientX: 50, clientY: 50, timeStamp: 2080 });
    dispatchPointer("pointerup", { pointerId: 4, pointerType: "touch", clientX: 80, clientY: 50, timeStamp: 2090 });
    dispatchPointer("pointerup", { pointerId: 5, pointerType: "touch", clientX: 110, clientY: 50, timeStamp: 2100 });
    expect(onRedo).toHaveBeenCalledTimes(1);

    // T4: Stylus hover projection
    dispatchPointer("pointermove", {
      pointerId: 20,
      pointerType: "pen",
      buttons: 0,
      clientX: 240,
      clientY: 180,
      tiltX: 30,
      tiltY: 15,
      twist: 45,
    });
    expect(document.querySelector('[data-studio-stylus-hover-cursor="true"]')).not.toBeNull();
  });

  it("showStylusHoverCursor=false일 때 Konva StudioBrushCursor와 겹치는 DOM 원형 호버 커서를 렌더하지 않는다", () => {
    const hostRef = createRef<HTMLDivElement>();
    render(
      <div ref={hostRef} data-testid="canvas-host-no-dup">
        <StudioEdgeQuickSlidersAndHoldEyedropper
          visible
          showStylusHoverCursor={false}
          strokeWidth={14}
          brushOpacity={1}
          currentColor="#000000"
          canvasHostRef={hostRef}
          onStrokeWidthChange={vi.fn()}
          onOpacityChange={vi.fn()}
          onPickColor={vi.fn()}
        />
      </div>,
    );

    const host = screen.getByTestId("canvas-host-no-dup");
    const ev = new Event("pointermove", { bubbles: true });
    Object.assign(ev, { pointerId: 21, pointerType: "pen", buttons: 0, clientX: 180, clientY: 150, tiltX: 15, tiltY: 10 });
    act(() => {
      host.dispatchEvent(ev);
    });
    expect(document.querySelector('[data-studio-stylus-hover-cursor="true"]')).toBeNull();
  });
});
