// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { studioBrushDynamicsPresetSettings } from "./studio-brush-dynamics";
import { DEFAULT_STUDIO_BRUSH_UNIFIED_MEDIA_PHYSICS } from "./studio-brush-studio-constants";
import { StudioBrushLiveTestPad } from "./StudioBrushLiveTestPad";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

function stubCanvas2d() {
  const clearRect = vi.fn();
  const save = vi.fn();
  const restore = vi.fn();
  const translate = vi.fn();
  const rotate = vi.fn();
  const beginPath = vi.fn();
  const ellipse = vi.fn();
  const arc = vi.fn();
  const fill = vi.fn();
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation(
    (() =>
      ({
        clearRect,
        save,
        restore,
        translate,
        rotate,
        beginPath,
        ellipse,
        arc,
        fill,
        fillStyle: "#000",
        globalAlpha: 1,
      }) as unknown as CanvasRenderingContext2D) as unknown as typeof HTMLCanvasElement.prototype.getContext,
  );
  return { clearRect, ellipse, arc, fill };
}

describe("StudioBrushLiveTestPad", () => {
  it("포인터 스트로크 입력(필압·기울기·속도)에 실시간 반응하고 1클릭 지우기 및 예시 복원을 지원한다", () => {
    const ctx = stubCanvas2d();
    render(
      <StudioBrushLiveTestPad
        settings={studioBrushDynamicsPresetSettings("ink-particle")}
        strokeWidth={10}
        color="#2a1e18"
        mediaPhysics={{
          ...DEFAULT_STUDIO_BRUSH_UNIFIED_MEDIA_PHYSICS,
          impastoDepth: 0.6,
          wetMixStrength: 0.45,
          railroadEnabled: true,
        }}
      />,
    );

    const canvas = screen.getByTestId("studio-brush-live-test-canvas");
    expect(ctx.clearRect).toHaveBeenCalled();

    fireEvent.pointerDown(canvas, {
      button: 0,
      pointerId: 3,
      pointerType: "pen",
      pressure: 0.82,
      tiltX: 18,
      tiltY: 12,
      clientX: 30,
      clientY: 40,
      timeStamp: 100,
    });
    fireEvent.pointerMove(canvas, {
      button: 0,
      pointerId: 3,
      pointerType: "pen",
      pressure: 0.9,
      tiltX: 24,
      tiltY: 15,
      clientX: 120,
      clientY: 56,
      timeStamp: 124,
    });
    fireEvent.pointerUp(canvas, {
      button: 0,
      pointerId: 3,
      pointerType: "pen",
      pressure: 0.12,
      clientX: 120,
      clientY: 56,
      timeStamp: 140,
    });

    const status = screen.getByTestId("studio-brush-live-pad-status");
    expect(status.textContent).toContain("필압 90%");
    expect(status.textContent).toContain("기울기");
    expect(status.textContent).toContain("도장");

    fireEvent.click(screen.getByTestId("studio-brush-live-pad-clear"));
    expect(status.textContent).toContain("패드가 비었어요");

    fireEvent.click(screen.getByTestId("studio-brush-live-pad-sample"));
    expect(status.textContent).toContain("직접 그어 필압");
  });

  it("밝은 종이·어두운 종이 배경 전환과 44px 터치 타깃을 만족한다", () => {
    const { container } = render(
      <StudioBrushLiveTestPad
        settings={studioBrushDynamicsPresetSettings("dry-media")}
        strokeWidth={12}
        color="#1d3557"
      />,
    );

    const lightBtn = screen.getByTestId("studio-brush-live-pad-paper-light");
    const darkBtn = screen.getByTestId("studio-brush-live-pad-paper-dark");
    expect(darkBtn.getAttribute("aria-pressed")).toBe("true");
    expect(lightBtn.getAttribute("aria-pressed")).toBe("false");

    fireEvent.click(lightBtn);
    expect(lightBtn.getAttribute("aria-pressed")).toBe("true");
    expect(container.querySelector('[data-paper-tone="light"]')).not.toBeNull();

    for (const button of container.querySelectorAll<HTMLButtonElement>("button")) {
      expect(button.className).toContain("min-h-11");
    }
  });

  it("pointerdown에서 DOMRect를 캐시해 pointermove 중 재측정하지 않고 scroll·종료 시 무효화한다", () => {
    stubCanvas2d();
    render(
      <StudioBrushLiveTestPad
        settings={studioBrushDynamicsPresetSettings("ink-particle")}
        strokeWidth={10}
        color="#2a1e18"
      />,
    );
    const canvas = screen.getByTestId("studio-brush-live-test-canvas");
    let rectTop = 10;
    const rectSpy = vi.spyOn(canvas, "getBoundingClientRect").mockImplementation(() => ({
      x: 0, y: rectTop, left: 0, top: rectTop, right: 200, bottom: rectTop + 100, width: 200, height: 100, toJSON: () => ({}),
    }));

    fireEvent.pointerDown(canvas, { button: 0, pointerId: 1, pointerType: "pen", pressure: 0.7, clientX: 20, clientY: 30, timeStamp: 10 });
    expect(rectSpy).toHaveBeenCalledTimes(1);
    fireEvent.pointerMove(canvas, { button: 0, pointerId: 1, pointerType: "pen", pressure: 0.75, clientX: 60, clientY: 40, timeStamp: 20 });
    fireEvent.pointerMove(canvas, { button: 0, pointerId: 1, pointerType: "pen", pressure: 0.8, clientX: 110, clientY: 50, timeStamp: 30 });
    expect(rectSpy).toHaveBeenCalledTimes(1);

    rectTop = 80;
    window.dispatchEvent(new Event("scroll"));
    fireEvent.pointerMove(canvas, { button: 0, pointerId: 1, pointerType: "pen", pressure: 0.85, clientX: 140, clientY: 120, timeStamp: 40 });
    expect(rectSpy).toHaveBeenCalledTimes(2);

    fireEvent.pointerUp(canvas, { button: 0, pointerId: 1, pointerType: "pen", pressure: 0.1, clientX: 140, clientY: 120, timeStamp: 50 });
    fireEvent.pointerDown(canvas, { button: 0, pointerId: 2, pointerType: "pen", pressure: 0.6, clientX: 30, clientY: 100, timeStamp: 60 });
    expect(rectSpy).toHaveBeenCalledTimes(3);
    fireEvent.pointerCancel(canvas, { pointerId: 2 });
    fireEvent.pointerDown(canvas, { button: 0, pointerId: 3, pointerType: "pen", pressure: 0.6, clientX: 40, clientY: 100, timeStamp: 70 });
    expect(rectSpy).toHaveBeenCalledTimes(4);
  });
});
