// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { StudioMobileBrushTuning } from "./StudioMobileBrushTuning";

const base = { drawMode: "pen", color: "#123456", strokeWidth: 20, brushOpacity: 0.5, viewScale: 0.5, opacityAvailable: true, onStrokeWidth: vi.fn(), onOpacity: vi.fn() } as const;
const strokePath = () => document.querySelector('[data-studio-stroke-preview="paint"] path');
const ghost = () => document.querySelector<HTMLElement>("[data-studio-brush-size-ghost]");

afterEach(() => { cleanup(); vi.clearAllMocks(); });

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

  it("지우개는 지운 자국으로 그리고, 픽셀 펜에는 굵기 눈금을 두지 않는다", () => {
    const view = render(<StudioMobileBrushTuning {...base} drawMode="eraser" />);
    expect(screen.getByRole("img", { name: "지운 자국 · 20px · 50%" })).toBeTruthy();
    view.rerender(<StudioMobileBrushTuning {...base} drawMode="pixel" />);
    expect(screen.queryByRole("slider", { name: "브러시 굵기 슬라이더" })).toBeNull();
    expect(screen.getByRole("slider", { name: "브러시 불투명도 슬라이더" })).toBeTruthy();
  });
});
