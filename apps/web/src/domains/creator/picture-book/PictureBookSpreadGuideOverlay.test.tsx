// @vitest-environment jsdom

import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { findBookTrimPreset } from "../export/studio-book-layout-model";
import { PictureBookSpreadGuideOverlay } from "./PictureBookSpreadGuideOverlay";

afterEach(() => {
  cleanup();
});

describe("PictureBookSpreadGuideOverlay", () => {
  it("도련·재단선·중앙 접지선·±10mm 경고 밴드·좌우 안전 영역을 SVG로 렌더링한다", () => {
    const preset = findBookTrimPreset("square-210");
    if (!preset) throw new Error("square-210 preset missing");

    render(<PictureBookSpreadGuideOverlay spec={preset.spec} />);
    const svg = screen.getByTestId("picture-book-spread-guide-svg");
    expect(svg.getAttribute("viewBox")).toBe("0 0 426 216");
    expect(svg.getAttribute("role")).toBe("img");
    expect(svg.getAttribute("aria-label")).toContain("중앙 접지 경고 ±10mm");

    expect(svg.querySelector('[data-guide-role="bleed"]')).toBeTruthy();
    expect(svg.querySelector('[data-guide-role="trim"]')).toBeTruthy();
    expect(svg.querySelector('[data-guide-role="gutter-band"]')).toBeTruthy();
    expect(svg.querySelector('[data-guide-role="safe-left"]')).toBeTruthy();
    expect(svg.querySelector('[data-guide-role="safe-right"]')).toBeTruthy();
    const foldLine = svg.querySelector('[data-guide-role="center-fold"]');
    expect(foldLine?.getAttribute("x1")).toBe("213");
    expect(foldLine?.getAttribute("x2")).toBe("213");

    expect(screen.getByText("접지선 ±10mm")).toBeTruthy();
    expect(screen.getByText("안전 12mm")).toBeTruthy();
    expect(screen.getByText("도련 3mm")).toBeTruthy();

    // 보라/네온 계열 색상이 쓰이지 않았는지 확인한다.
    const markup = svg.outerHTML.toLowerCase();
    expect(markup).not.toMatch(/purple|violet|fuchsia|magenta|#7c3aed|#8b5cf6|#a855f7/u);
  });

  it("showLabels=false면 수치 텍스트를 숨기고 경고 폭 커스텀을 반영한다", () => {
    const preset = findBookTrimPreset("landscape-297x210");
    if (!preset) throw new Error("landscape-297x210 preset missing");

    render(<PictureBookSpreadGuideOverlay spec={preset.spec} warningHalfWidthMm={14} showLabels={false} />);
    const svg = screen.getByTestId("picture-book-spread-guide-svg");
    expect(svg.getAttribute("viewBox")).toBe("0 0 600 216");
    expect(svg.querySelector('[data-guide-role="gutter-band"]')?.getAttribute("width")).toBe("28");
    expect(screen.queryByText(/접지선/)).toBeNull();
  });
});
