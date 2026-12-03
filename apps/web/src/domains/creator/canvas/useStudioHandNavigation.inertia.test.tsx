// @vitest-environment jsdom

import { cleanup, render, screen } from "@testing-library/react";
import { useRef } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { useStudioHandNavigation } from "./useStudioHandNavigation";

function Viewport({ handToolActive }: { readonly handToolActive: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  useStudioHandNavigation({
    viewportRef: ref,
    handToolActive,
    temporaryHandActive: false,
    middleButtonAction: "pan",
    rightButtonAction: "context",
    touchOneFingerMode: "draw",
  });
  return <div ref={ref} role="group" aria-label="원고" />;
}

function pointer(type: string, init: { x: number; y: number; buttons: number; timeStamp: number }) {
  const event = new MouseEvent(type, {
    bubbles: true,
    cancelable: true,
    button: 0,
    buttons: init.buttons,
    clientX: init.x,
    clientY: init.y,
  });
  Object.defineProperties(event, {
    pointerId: { value: 1 },
    pointerType: { value: "mouse" },
    isPrimary: { value: true },
    timeStamp: { value: init.timeStamp },
  });
  return event;
}

let frames: FrameRequestCallback[] = [];

beforeEach(() => {
  frames = [];
  vi.stubGlobal("requestAnimationFrame", (callback: FrameRequestCallback) => {
    frames.push(callback);
    return frames.length;
  });
  vi.stubGlobal("cancelAnimationFrame", vi.fn());
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

/** jsdom has no layout, so the scroll offsets are plain writable numbers here. */
function scrollable(viewport: HTMLElement) {
  let top = 600;
  Object.defineProperty(viewport, "scrollTop", { get: () => top, set: (value: number) => { top = value; } });
  Object.defineProperty(viewport, "scrollLeft", { get: () => 0, set: () => undefined });
  Object.assign(viewport, { setPointerCapture: vi.fn(), releasePointerCapture: vi.fn(), hasPointerCapture: () => true });
  return () => top;
}

function flingWithHandTool(viewport: HTMLElement) {
  viewport.dispatchEvent(pointer("pointerdown", { x: 400, y: 600, buttons: 1, timeStamp: 1000 }));
  viewport.dispatchEvent(pointer("pointermove", { x: 400, y: 520, buttons: 1, timeStamp: 1008 }));
  viewport.dispatchEvent(pointer("pointermove", { x: 400, y: 420, buttons: 1, timeStamp: 1016 }));
  viewport.dispatchEvent(pointer("pointerup", { x: 400, y: 420, buttons: 0, timeStamp: 1020 }));
}

it("손 도구로 던진 관성은 다음 접촉이 팬 소스가 아니어도(펜 획) 즉시 멈춘다", () => {
  const view = render(<Viewport handToolActive />);
  const viewport = screen.getByRole("group");
  const scrollTop = scrollable(viewport);

  flingWithHandTool(viewport);
  expect(viewport.dataset.studioHandPanInertia).toBe("true");
  expect(frames.length).toBeGreaterThan(0);

  // 펜으로 돌아온 직후의 첫 획: 손 도구가 아니므로 팬 세션은 만들지 않는다.
  view.rerender(<Viewport handToolActive={false} />);
  const settledTop = scrollTop();
  viewport.dispatchEvent(pointer("pointerdown", { x: 300, y: 300, buttons: 1, timeStamp: 1030 }));

  expect(viewport.dataset.studioHandPanInertia).toBeUndefined();
  expect(globalThis.cancelAnimationFrame).toHaveBeenCalled();
  expect(viewport.dataset.studioHandPanArmed).toBeUndefined();
  // 이미 예약됐던 프레임이 늦게 와도 취소된 관성은 스크롤을 움직이지 않아야 한다 —
  // 실제 브라우저는 cancelAnimationFrame 으로 콜백을 버린다.
  expect(scrollTop()).toBe(settledTop);
});

it("다른 핸들러가 이미 처리한(defaultPrevented) 접촉도 관성을 멈춘다", () => {
  render(<Viewport handToolActive />);
  const viewport = screen.getByRole("group");
  scrollable(viewport);

  flingWithHandTool(viewport);
  expect(viewport.dataset.studioHandPanInertia).toBe("true");

  const consumed = pointer("pointerdown", { x: 300, y: 300, buttons: 1, timeStamp: 1030 });
  consumed.preventDefault();
  viewport.dispatchEvent(consumed);
  expect(viewport.dataset.studioHandPanInertia).toBeUndefined();
});
