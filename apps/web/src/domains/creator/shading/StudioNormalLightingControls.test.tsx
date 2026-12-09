// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { afterEach, describe, expect, it } from "vitest";

import { StudioNormalLightingControls } from "./StudioNormalLightingControls";
import { DEFAULT_NORMAL_LIGHTING } from "./studio-normal-lighting";

function Controls() {
  const [settings, setSettings] = useState(DEFAULT_NORMAL_LIGHTING);
  return <><button type="button" onClick={() => setSettings(DEFAULT_NORMAL_LIGHTING)}>이전 광원으로</button><StudioNormalLightingControls settings={settings} onChange={setSettings} /></>;
}
function input(label: string): HTMLInputElement {
  const element = screen.getByLabelText(label);
  if (!(element instanceof HTMLInputElement)) throw new Error("expected input");
  return element;
}
afterEach(cleanup);

describe("후면광·림광 컨트롤", () => {
  it("음수 입력 중 빈 문자열을 유지하고 blur 또는 외부 복원 시 유효한 값으로 돌아간다", () => {
    render(<Controls />);
    const elevation = input("고도 (°)");
    fireEvent.change(elevation, { target: { value: "" } });
    expect(elevation.value).toBe("");
    fireEvent.blur(elevation); expect(elevation.value).toBe("45");
    fireEvent.change(elevation, { target: { value: "-35" } });
    expect(elevation.value).toBe("-35");
    fireEvent.change(elevation, { target: { value: "" } });
    fireEvent.click(screen.getByRole("button", { name: "이전 광원으로" }));
    expect(elevation.value).toBe("45");
  });
  it("두 효과는 처음 꺼져 있고 각각 켜기·세기·집중도를 바꿀 수 있다", () => {
    render(<Controls />);
    fireEvent.click(screen.getByText("후면광 · 림광"));
    const back = input("후면광 켜기"), rim = input("림광 켜기");
    expect(back.checked).toBe(false); expect(rim.checked).toBe(false);
    fireEvent.click(back);
    expect(back.checked).toBe(true);
    expect(input("후면광 세기").valueAsNumber).toBe(0.5);
    fireEvent.change(input("후면광 세기"), { target: { value: "1.25" } });
    expect(input("후면광 세기").valueAsNumber).toBe(1.25);
    fireEvent.click(rim);
    expect(input("림광 세기").valueAsNumber).toBe(0.5);
    fireEvent.change(input("림광 집중도"), { target: { value: "8" } });
    expect(input("림광 집중도").valueAsNumber).toBe(8);
    fireEvent.click(back); fireEvent.click(rim);
    expect(input("후면광 세기").valueAsNumber).toBe(0);
    expect(input("림광 세기").valueAsNumber).toBe(0);
    expect(input("림광 집중도").valueAsNumber).toBe(8);
  });
  it("방향광·점광원·스포트라이트를 그림 뒤쪽으로 옮길 수 있다", () => {
    render(<Controls />);
    const elevation = input("고도 (°)");
    expect(elevation.getAttribute("min")).toBe("-90");
    fireEvent.change(elevation, { target: { value: "-60" } });
    expect(elevation.valueAsNumber).toBe(-60);
    for (const kind of ["point", "spot"]) {
      fireEvent.change(screen.getByLabelText("광원 종류"), { target: { value: kind } });
      const height = input("앞뒤 거리 (%)");
      expect(height.getAttribute("min")).toBe("-200");
      fireEvent.change(height, { target: { value: "-75" } });
      expect(height.valueAsNumber).toBe(-75);
    }
  });
});
