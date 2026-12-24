// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { StudioPressureCalibrationPanel } from "../StudioPressureCalibrationPanel";

/** 걷어낸 ColorDrop 조절기가 쓰던 자리. 이미 저장한 기기가 있어 값은 남아 있을 수 있다. */
const key = "toonstudio:colordrop-settings:v1";
const props = { pressureCurve: 1, onPressureCurveChange: vi.fn(), pressureMinSize: 0.1, density: "compact" as const };
beforeEach(() => localStorage.clear());
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

describe("필압 점검 패널", () => {
  it("채우기에 아무 영향이 없던 ColorDrop 조절기를 보이지 않는다", () => {
    const { container } = render(<StudioPressureCalibrationPanel {...props} />);
    expect(container.textContent).not.toContain("ColorDrop");
    expect(screen.queryAllByRole("slider")).toEqual([]);
    expect(screen.getByRole("group", { name: "필압 시험선 입력 영역" })).toBeTruthy();
  });

  it.each([
    ["제대로 저장한 값", JSON.stringify({ thresholdPercent: 70, holdDelayMs: 600 })],
    ["범위를 벗어난 값", JSON.stringify({ thresholdPercent: "invalid", holdDelayMs: 99999 })],
    ["깨진 값", "{thresholdPercent:"],
  ])("예전에 저장한 %s이 남아 있어도 열리고, 그 값과 원고를 건드리지 않는다", (_name, saved) => {
    localStorage.setItem(key, saved);
    localStorage.setItem("studio-project-original", "원고 원본");
    const write = vi.spyOn(Storage.prototype, "setItem");
    const view = render(<StudioPressureCalibrationPanel {...props} />);
    expect(screen.getByRole("group", { name: "필압 시험선 입력 영역" })).toBeTruthy();
    view.unmount();
    expect(write).not.toHaveBeenCalled();
    expect(localStorage.getItem(key)).toBe(saved);
    expect(localStorage.getItem("studio-project-original")).toBe("원고 원본");
  });
});
