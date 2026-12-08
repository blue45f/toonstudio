// @vitest-environment jsdom
import { render, screen, fireEvent, cleanup } from "@testing-library/react";
import { describe, expect, it, vi, afterEach } from "vitest";

import { StudioBg3dHalftoneScreentonePanel } from "./StudioBg3dHalftoneScreentonePanel";

describe("StudioBg3dHalftoneScreentonePanel", () => {
  afterEach(() => {
    cleanup();
  });

  it("renders screentone presets and allows preset selection", () => {
    const handleApply = vi.fn();
    render(<StudioBg3dHalftoneScreentonePanel onApplyScreentoneConfig={handleApply} />);

    expect(screen.getByText("3D 스크린톤 & 망점 셰이더")).toBeDefined();
    expect(screen.getByText("소년 만화 망점 (Shonen Manga Dot 60L)")).toBeDefined();

    const noirBtn = screen.getByText("다크 누아르 빗금 (Noir Crosshatch)");
    fireEvent.click(noirBtn);

    expect(handleApply).toHaveBeenCalledTimes(1);
    expect(handleApply.mock.calls[0][0].pattern).toBe("diagonal-crosshatch");
  });

  it("실시간 3층 셰이더 분해 SVG·각도 컴퍼스·프리셋 스와치가 토글과 프리셋에 동기화된다", () => {
    const { container } = render(<StudioBg3dHalftoneScreentonePanel />);
    const stackPreview = screen.getByTestId("bg3d-lt-three-layer-preview");
    const stackSvg = stackPreview.querySelector('svg[data-visual-glyph="lt-three-layer-stack"]');
    const compassSvg = stackPreview.querySelector('svg[data-visual-glyph="halftone-angle-compass"]');

    expect(stackSvg?.getAttribute("aria-hidden")).toBe("true");
    expect(compassSvg?.getAttribute("aria-hidden")).toBe("true");
    expect(compassSvg?.getAttribute("data-angle-deg")).toBe("45");
    expect(stackSvg?.getAttribute("data-extract-black-fill")).toBe("true");

    fireEvent.click(screen.getByTestId("bg3d-black-fill-toggle"));
    fireEvent.click(screen.getByTestId("bg3d-screentone-toggle"));
    expect(stackSvg?.getAttribute("data-extract-black-fill")).toBe("false");
    expect(stackSvg?.getAttribute("data-screentone")).toBe("false");

    const noirCard = screen.getByTestId("bg3d-screentone-preset-noir-crosshatch");
    expect(noirCard.querySelector("svg")?.getAttribute("aria-hidden")).toBe("true");
    fireEvent.click(noirCard);
    expect(container.querySelector('svg[data-visual-glyph="halftone-angle-compass"]')?.getAttribute("data-angle-deg")).toBe("30");
  });
});
