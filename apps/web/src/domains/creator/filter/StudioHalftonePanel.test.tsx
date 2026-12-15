// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { DEFAULT_HALFTONE, HALFTONE_PRESETS, type HalftonePattern } from "../studio-halftone";
import { StudioHalftonePanel } from "./StudioHalftonePanel";

describe("StudioHalftonePanel visual swatches and angle compass", () => {
  afterEach(() => {
    cleanup();
  });

  it("5종 망점 패턴 스와치와 망점 반전, 각도 컴퍼스 다이얼을 SVG로 렌더링하고 클릭 시 onPatch를 호출한다", () => {
    const onPatch = vi.fn();
    const onApplyPreset = vi.fn();
    const onReset = vi.fn();
    const { container } = render(
      <StudioHalftonePanel
        value={{ ...DEFAULT_HALFTONE, strength: 80, angle: 45, pattern: "circle", invert: false }}
        onPatch={onPatch}
        onApplyPreset={onApplyPreset}
        onReset={onReset}
      />,
    );

    const patterns: readonly HalftonePattern[] = ["circle", "line", "diamond", "cross", "star"];
    for (const pattern of patterns) {
      const btn = screen.getByTestId(`halftone-pattern-${pattern}`);
      expect(btn.getAttribute("aria-pressed")).toBe(pattern === "circle" ? "true" : "false");
      const svg = btn.querySelector(`svg[data-visual-glyph="halftone-pattern-${pattern}"]`);
      expect(svg?.getAttribute("aria-hidden")).toBe("true");
    }

    fireEvent.click(screen.getByTestId("halftone-pattern-star"));
    expect(onPatch).toHaveBeenCalledWith({ pattern: "star" });

    const invertBtn = screen.getByTestId("halftone-invert-toggle");
    expect(invertBtn.getAttribute("aria-pressed")).toBe("false");
    expect(invertBtn.querySelector('svg[data-visual-glyph="halftone-invert"]')?.getAttribute("aria-hidden")).toBe("true");
    fireEvent.click(invertBtn);
    expect(onPatch).toHaveBeenCalledWith({ invert: true });

    const compass = container.querySelector('svg[data-visual-glyph="halftone-angle-compass"]');
    expect(compass?.getAttribute("aria-hidden")).toBe("true");
    expect(compass?.getAttribute("data-angle-deg")).toBe("45");

    fireEvent.click(screen.getByTestId("halftone-angle-quick-75"));
    expect(onPatch).toHaveBeenCalledWith({ angle: 75 });
  });

  it("코믹 프리셋 버튼마다 실시간 시각 스와치를 제공하고 클릭 시 프리셋 값을 적용한다", () => {
    const onApplyPreset = vi.fn();
    render(
      <StudioHalftonePanel
        value={{ ...DEFAULT_HALFTONE, strength: 0 }}
        onPatch={vi.fn()}
        onApplyPreset={onApplyPreset}
        onReset={vi.fn()}
      />,
    );

    for (const preset of HALFTONE_PRESETS) {
      const btn = screen.getByTestId(`halftone-preset-${preset.id}`);
      expect(btn.querySelector("svg")?.getAttribute("aria-hidden")).toBe("true");
    }

    const firstPreset = HALFTONE_PRESETS[0]!;
    fireEvent.click(screen.getByTestId(`halftone-preset-${firstPreset.id}`));
    expect(onApplyPreset).toHaveBeenCalledWith(firstPreset.value);
  });
});
