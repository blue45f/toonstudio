// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { StudioMobileBrushTuning } from "./StudioMobileBrushTuning";

import { useI18n } from "@/shared/lib/i18n";

const base = { drawMode: "pen", color: "#123456", strokeWidth: 20, brushOpacity: 0.5, viewScale: 0.5, opacityAvailable: true, onStrokeWidth: vi.fn(), onOpacity: vi.fn() } as const;
const strokePath = () => document.querySelector('[data-studio-stroke-preview="paint"] path');
const ghost = () => document.querySelector<HTMLElement>("[data-studio-brush-size-ghost]");

beforeEach(() => useI18n.getState().setLang("ko"));
afterEach(() => { cleanup(); vi.clearAllMocks(); useI18n.getState().setLang("ko"); });

function PenTuning() {
  const [opacity, setOpacity] = useState(1);
  return (
    <StudioMobileBrushTuning {...base} brushOpacity={opacity} onOpacity={(next) => {
      base.onOpacity(next);
      setOpacity(next);
    }} />
  );
}

describe("폰 펜 창의 획 미리보기와 굵기", () => {
  it("설명 문장 대신 지금 색·굵기·불투명도로 그은 획을 보이고 값이 바뀌면 바로 따라간다", () => {
    const view = render(<StudioMobileBrushTuning {...base} />);
    expect(view.container.textContent).not.toMatch(/또렷|비쳐요/u);
    expect(strokePath()?.getAttribute("stroke")).toBe("#123456");
    expect(strokePath()?.getAttribute("stroke-width")).toBe("10");
    expect(strokePath()?.getAttribute("stroke-opacity")).toBe("0.5");
    view.rerender(<StudioMobileBrushTuning {...base} strokeWidth={40} brushOpacity={1} />);
    expect(strokePath()?.getAttribute("stroke-width")).toBe("20");
    expect(strokePath()?.getAttribute("stroke-opacity")).toBe("1");
  });

  it("도형은 선택한 모양을 따로 보여주고 펜 획은 숨긴다", () => {
    render(<StudioMobileBrushTuning {...base} drawMode="shape" />);
    expect(strokePath()).toBeNull();
    expect(screen.getAllByRole("slider")).toHaveLength(2);
  });

  it("굵기를 끄는 동안만 배율을 곱한 실제 크기의 동그라미를 비춘다", () => {
    render(<StudioMobileBrushTuning {...base} />);
    const slider = screen.getByRole("slider", { name: "브러시 굵기 슬라이더" });
    expect(ghost()).toBeNull();
    fireEvent.pointerDown(slider);
    expect(ghost()?.querySelector("span")?.style.width).toBe("10px");
    fireEvent.change(slider, { target: { value: "60" } });
    expect(base.onStrokeWidth).toHaveBeenCalledExactlyOnceWith(60);
    fireEvent.pointerUp(slider);
    expect(ghost()).toBeNull();
    fireEvent.pointerDown(slider);
    fireEvent.pointerCancel(slider);
    expect(ghost()).toBeNull();
  });

  it("지우개는 지운 자국을, 픽셀 펜은 실제 굵기와 격자에 맞는 조절 범위를 보여 준다", () => {
    const view = render(<StudioMobileBrushTuning {...base} drawMode="eraser" />);
    expect(screen.getByRole("img", { name: "지운 자국 · 20px · 50%" })).toBeTruthy();
    view.rerender(<StudioMobileBrushTuning {...base} drawMode="pixel" />);
    const width = screen.getByRole<HTMLInputElement>("slider", { name: "픽셀 펜 굵기 슬라이더" });
    const number = screen.getByRole<HTMLInputElement>("spinbutton", { name: "픽셀 펜 굵기 숫자" });
    expect([width.value, width.min, width.max, width.step]).toEqual(["20", "1", "64", "1"]);
    expect([number.value, number.min, number.max]).toEqual(["20", "1", "64"]);
    expect(screen.getByRole("img", { name: "획 미리보기 · 20px · 50%" })).toBeTruthy();
    expect(strokePath()?.getAttribute("stroke-width")).toBe(String(base.strokeWidth * base.viewScale));
    fireEvent.change(width, { target: { value: "64" } });
    expect(base.onStrokeWidth).toHaveBeenCalledExactlyOnceWith(64);
    expect(screen.getByRole("slider", { name: "브러시 불투명도 슬라이더" })).toBeTruthy();
  });

  it("100%를 지우고 2, 20을 차례로 적어도 첫 자리를 5로 고치지 않고 Enter에서 한 번만 적용한다", () => {
    render(<PenTuning />);
    const number = screen.getByRole<HTMLInputElement>("spinbutton", { name: "브러시 불투명도 숫자" });
    const slider = screen.getByRole<HTMLInputElement>("slider", { name: "브러시 불투명도 슬라이더" });
    number.focus();
    for (const value of ["", "2", "20"]) {
      fireEvent.change(number, { target: { value } });
      expect(number.value).toBe(value);
      expect(slider.value).toBe(value === "20" ? "20" : "100");
      expect(base.onOpacity).not.toHaveBeenCalled();
    }
    expect(number.getAttribute("aria-valuetext")).toBe("20%");
    expect(slider.getAttribute("aria-valuetext")).toBe("20%");
    expect(strokePath()?.getAttribute("stroke-opacity")).toBe("1");
    fireEvent.keyDown(number, { key: "Enter" });
    expect(document.activeElement).not.toBe(number);
    expect(base.onOpacity).toHaveBeenCalledExactlyOnceWith(0.2);
    expect(strokePath()?.getAttribute("stroke-opacity")).toBe("0.2");
    fireEvent.change(slider, { target: { value: "21" } });
    expect(number.value).toBe("21");
    expect(base.onOpacity).toHaveBeenLastCalledWith(0.21);
  });

  it("지우개 굵기와 강도는 서로 다른 단위로 입력하고 눈금에 초점을 옮기면 확정한다", () => {
    const view = render(<StudioMobileBrushTuning {...base} drawMode="eraser" />);
    const size = screen.getByRole<HTMLInputElement>("spinbutton", { name: "지우개 굵기 숫자" });
    const strength = screen.getByRole<HTMLInputElement>("spinbutton", { name: "지우기 강도 숫자" });
    expect(size.getAttribute("aria-valuetext")).toBe("20px");
    expect(strength.getAttribute("aria-valuetext")).toBe("50%");
    size.focus();
    fireEvent.change(size, { target: { value: "" } });
    fireEvent.change(size, { target: { value: "1" } });
    expect(base.onStrokeWidth).not.toHaveBeenCalled();
    const slider = screen.getByRole("slider", { name: "지우개 굵기 슬라이더" });
    fireEvent.pointerDown(slider);
    expect(base.onStrokeWidth).toHaveBeenCalledExactlyOnceWith(1);
    fireEvent.pointerUp(slider);
    fireEvent.change(strength, { target: { value: "1" } });
    expect(strength.value).toBe("1");
    fireEvent.change(strength, { target: { value: "10" } });
    fireEvent.blur(strength);
    expect(base.onOpacity).toHaveBeenCalledExactlyOnceWith(0.1);
    view.rerender(<StudioMobileBrushTuning {...base} drawMode="eraser" opacityAvailable={false} />);
    expect(screen.queryByRole("spinbutton", { name: "지우기 강도 숫자" })).toBeNull();
    expect(screen.queryByRole("slider", { name: "지우기 강도 슬라이더" })).toBeNull();
  });

  it("영문 입력칸과 슬라이더도 도구를 구별하며 전환 전의 미확정 값은 넘기지 않는다", () => {
    useI18n.getState().setLang("en");
    const view = render(<StudioMobileBrushTuning {...base} />);
    const size = screen.getByRole<HTMLInputElement>("spinbutton", { name: "Brush size number" });
    expect(size.inputMode).toBe("numeric");
    expect(size.getAttribute("enterkeyhint")).toBe("done");
    expect(size.className).toContain("min-h-11");
    fireEvent.change(size, { target: { value: "6" } });
    expect(screen.getByRole<HTMLInputElement>("slider", { name: "Brush size slider" }).value).toBe("6");
    view.rerender(<StudioMobileBrushTuning {...base} drawMode="eraser" />);
    expect(screen.getByRole<HTMLInputElement>("spinbutton", { name: "Eraser size number" }).value).toBe("20");
    expect(screen.getByRole<HTMLInputElement>("slider", { name: "Eraser strength slider" }).value).toBe("50");
    expect(base.onStrokeWidth).not.toHaveBeenCalled();
  });
});
