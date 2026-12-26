// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { StudioCinematicCanvasWelcome } from "./StudioCinematicCanvasWelcome";

const css = readFileSync(resolve(process.cwd(), "apps/web/src/domains/creator/canvas/studio-canvas-start-dock.css"), "utf8");
const CANVAS_TOP = 88;
/** 그리기 화면은 협업 버튼 줄을 캔버스 위에서 3.75rem(60px) 내려 둔다. */
const CONTROLS_TOP = 60;
let controlsHeight = 0;
const observers = new Set<() => void>();

beforeEach(() => {
  window.localStorage.clear();
  controlsHeight = 0;
  vi.useFakeTimers({ toFake: ["requestAnimationFrame", "cancelAnimationFrame"] });
  vi.stubGlobal("ResizeObserver", class implements ResizeObserver {
    private readonly notify: () => void;
    constructor(callback: ResizeObserverCallback) { this.notify = () => callback([], this); }
    observe() { observers.add(this.notify); }
    unobserve() { observers.delete(this.notify); }
    disconnect() { observers.delete(this.notify); }
  });
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function rect(this: HTMLElement) {
    return this.dataset.testid === "controls-row"
      ? new DOMRect(866, CANVAS_TOP + CONTROLS_TOP, 541, controlsHeight)
      : new DOMRect(48, CANVAS_TOP, 1377, 1012);
  });
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  observers.clear();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  window.localStorage.clear();
});

function renderCanvas() {
  return render(
    <div>
      <div data-studio-floating-controls><div data-testid="controls-row" /></div>
      <StudioCinematicCanvasWelcome pageKey="placement" visible />
    </div>,
  );
}

function resizeControls(height: number) {
  controlsHeight = height;
  observers.forEach((notify) => notify());
}

function guideTop(presentation: "true" | "collapsed") {
  const guide = document.querySelector<HTMLElement>(`[data-studio-cinematic-canvas-welcome="${presentation}"]`);
  if (!guide) throw new Error(`시작 안내(${presentation})가 없습니다.`);
  // 모바일 배치(top: auto)를 이기는 인라인 top은 쓰지 않는다.
  expect(guide.style.top).toBe("");
  return guide.style.getPropertyValue("--studio-canvas-notice-top");
}

describe("시작 안내와 협업 버튼 줄의 자리", () => {
  it("참여자가 들어와 협업 버튼 줄이 생기거나 두 줄이 되면 안내가 그 아래로 내려간다", () => {
    renderCanvas();
    expect(guideTop("true")).toBe("68px");
    resizeControls(58);
    expect(guideTop("true")).toBe("68px");
    act(() => { vi.advanceTimersToNextFrame(); });
    expect(guideTop("true")).toBe("126px");
    resizeControls(108);
    act(() => { vi.advanceTimersToNextFrame(); });
    expect(guideTop("true")).toBe("176px");
  });

  it("접었다 다시 펼쳐도 같은 아래쪽을 따르고 화면을 떠나면 관찰을 멈춘다", () => {
    const { unmount } = renderCanvas();
    resizeControls(58);
    fireEvent.click(screen.getByRole("button", { name: "시작 안내 닫기" }));
    expect(guideTop("collapsed")).toBe("126px");
    fireEvent.click(screen.getByRole("button", { name: /시작 방법 보기/u }));
    expect(guideTop("true")).toBe("126px");
    expect(observers.size).toBe(1);
    unmount();
    expect(observers.size).toBe(0);
  });

  it("잰 위치를 데스크톱 배치와 최대 높이에 함께 쓰고 모바일은 아래쪽 배치를 유지한다", () => {
    const base = css.match(/^\.studio-canvas-start \{([^}]+)\}/mu)?.[1];
    expect(base).toContain("top: var(--studio-canvas-notice-top, 3.6rem);");
    expect(base).toContain("max-height: calc(100% - var(--studio-canvas-notice-top, 3.6rem) - 1rem - var(--studio-page-strip-offset, 0px));");
    const mobile = css.split("@media (max-width: 63.999rem) {")[1]?.match(/^\s*\.studio-canvas-start \{([^}]+)\}/mu)?.[1];
    expect(mobile).toContain("top: auto;");
  });
});
