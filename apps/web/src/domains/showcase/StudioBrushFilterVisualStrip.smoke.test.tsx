// @vitest-environment jsdom

import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { StudioBrushFilterVisualStrip } from "./StudioBrushFilterVisualStrip";

afterEach(() => {
  cleanup();
});

describe("Showcase StudioBrushFilterVisualStrip smoke coverage", () => {
  it("renders optical Kubelka-Munk / filter pipeline visual strip", () => {
    render(<StudioBrushFilterVisualStrip locale="ko" />);
    expect(screen.getByTestId("brush-filter-visual-strip").textContent).toContain("Kubelka-Munk");
  });
});
