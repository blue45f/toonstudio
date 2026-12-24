// @vitest-environment jsdom

/** 영어 화면의 필압 설정에 한국어가 남지 않는지 지킨다. */

import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { hangulOnScreen, showStudioIn } from "../__fixtures__/studio-english-screen.test-support";

import { StudioBrushInputControls } from "./StudioBrushInputControls";
import { resetStudioPenButtonPolicy } from "./studio-pen-button-policy-store";
import { resetStudioStylusPressureProfile } from "./studio-stylus-pressure-profile-store";
import { resetStudioStylusTiltMousePolicy } from "./studio-stylus-tilt-mouse-policy";

import type { ComponentProps } from "react";

const RECT = { bottom: 78, height: 78, left: 0, right: 320, top: 0, width: 320, x: 0, y: 0, toJSON: () => ({}) };

function show(props: Partial<ComponentProps<typeof StudioBrushInputControls>> = {}): HTMLElement {
  const { container } = render(
    <StudioBrushInputControls
      useVelocityPressure onUseVelocityPressureChange={vi.fn()} velocitySensitivity={0.5} onVelocitySensitivityChange={vi.fn()}
      pressureCurve={1} onPressureCurveChange={vi.fn()} pressureMinSize={0.25} onPressureMinSizeChange={vi.fn()} {...props}
    />,
  );
  for (const details of container.querySelectorAll("details")) details.open = true;
  return container;
}

/** 시험 칸에 약하게 시작해 강하게 끝나는 획을 긋는다. */
function stroke(container: HTMLElement, pad: string, pointerType: "pen" | "mouse" = "pen") {
  const target = container.querySelector(pad)!;
  target.getBoundingClientRect = () => RECT;
  const at = (index: number) => ({ button: 0, pointerId: 5, pointerType, pressure: 0.08 + index * 0.06, clientX: 10 + index * 8, clientY: 40 });
  fireEvent.pointerDown(target, at(0));
  for (let index = 1; index <= 14; index += 1) fireEvent.pointerMove(target, at(index));
  fireEvent.pointerUp(target, at(14));
}

const click = (name: string | RegExp) => fireEvent.click(screen.getByRole("button", { name }));

beforeEach(() => showStudioIn("en"));
afterEach(() => {
  vi.useRealTimers();
  cleanup();
  resetStudioPenButtonPolicy();
  resetStudioStylusPressureProfile();
  resetStudioStylusTiltMousePolicy();
  window.localStorage.clear();
  showStudioIn("ko");
});

describe("영어 화면의 필압 설정", () => {
  it.each(["compact", "touch"] as const)("%s 배치의 모든 칸에 한글이 남지 않는다", (density) => {
    const container = show({ density });
    expect(container.querySelectorAll("details").length).toBeGreaterThanOrEqual(3);
    expect(hangulOnScreen(container)).toEqual([]);
  });

  it("필압 곡선의 탭과 프리셋, 점을 바꾸는 동안 한글이 남지 않는다", () => {
    const container = show();
    for (const name of ["Size", "Opacity", "Flow", "Smudge", "All"]) {
      fireEvent.click(screen.getByRole("tab", { name }));
      expect(hangulOnScreen(container), name).toEqual([]);
    }
    for (const name of ["Sensitive", "Firm", "S curve", "Webtoon inking", "Soft ink", "Expressive brush", "Add point to the curve", "Corner at the selected point", "Delete selected point", "Reset this curve"]) {
      click(name);
      expect(hangulOnScreen(container), name).toEqual([]);
    }
  });

  it("시험선을 긋고 곡선을 맞추는 동안 한글이 남지 않는다", () => {
    const container = show();
    stroke(container, "[data-studio-pressure-test-pad]");
    expect(container.textContent).toMatch(/Samples: 15 · range 8%–92% · middle/u);
    expect(container.textContent).toMatch(/Fitted curve ready · ignores below/u);
    expect(hangulOnScreen(container)).toEqual([]);
    click("Fit curve to my stroke");
    expect(container.textContent).toMatch(/Fitted curve applied/u);
    expect(hangulOnScreen(container)).toEqual([]);
  });

  it("ColorDrop 시험 칸이 할 일을 영어로 알린다", () => {
    vi.useFakeTimers();
    const container = show();
    const pad = screen.getByRole("group", { name: "ColorDrop test bar" });
    expect(pad.textContent).toContain("Test: hold for 450 ms, then drag left or right");
    fireEvent.pointerDown(pad, { button: 0, pointerId: 9, clientX: 100, clientY: 20 });
    expect(pad.textContent).toContain("Hold for 450 ms, then drag left or right");
    act(() => { vi.advanceTimersByTime(460); });
    expect(pad.textContent).toContain("Drag left or right to change the tolerance");
    expect(hangulOnScreen(container)).toEqual([]);
  });

  it("펜 기울기와 마우스 설정을 바꾸고 시험하는 동안 한글이 남지 않는다", () => {
    const container = show();
    for (const name of ["Pencil shading", "Calligraphy", "Tapered ends", "Same width", "By speed"]) {
      click(name);
      expect(hangulOnScreen(container), name).toEqual([]);
    }
    stroke(container, "[data-studio-tilt-mouse-live-pad]", "mouse");
    expect(container.querySelector("[data-studio-tilt-mouse-readout]")?.textContent).toMatch(/^Mouse · pressure \d+% · tilt \d+° \(/u);
    stroke(container, "[data-studio-tilt-mouse-live-pad]");
    expect(container.querySelector("[data-studio-tilt-mouse-readout]")?.textContent).toMatch(/^Pen · pressure/u);
    expect(hangulOnScreen(container)).toEqual([]);
  });

  it("장치 필압과 펜 단추, 입력 점검에 한글이 남지 않는다", () => {
    const container = show();
    for (const name of ["Light touch", "Firm touch", "Inking"]) {
      click(name);
      expect(hangulOnScreen(container), name).toEqual([]);
    }
    fireEvent.click(screen.getByRole("switch", { name: "On" }));
    fireEvent.click(screen.getByRole("switch", { name: "Flip to erase" }));
    expect(container.textContent).toContain("Flip to erase: off");
    expect(hangulOnScreen(container)).toEqual([]);
    const pad = "[data-studio-stylus-pressure-test-pad]";
    const health = () => container.querySelector("[data-studio-stylus-input-health]")?.textContent;
    expect(health()).toMatch(/^Input checkWaiting/u);
    stroke(container, pad);
    expect(health()).toMatch(/^Input check(Excellent|Good)/u);
    expect(hangulOnScreen(container)).toEqual([]);
    const target = container.querySelector(pad)!;
    fireEvent.pointerDown(target, { button: 0, pointerId: 5, pointerType: "pen", pressure: 0.2, clientX: 10, clientY: 40 });
    fireEvent.pointerMove(target, { button: 0, pointerId: 5, pointerType: "pen", pressure: 0.4, clientX: 200, clientY: 40 });
    expect(health()).toMatch(/^Input checkCheck setup/u);
    expect(hangulOnScreen(container)).toEqual([]);
  });
});
