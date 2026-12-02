// @vitest-environment jsdom
import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it } from "vitest";

import { AtelierBeforeAfterSplitCurtain } from "./AtelierBeforeAfterSplitCurtain";

describe("AtelierBeforeAfterSplitCurtain", () => {
  it("switches across split curtain, onion skin, auto QA pins, and 1-cut 6-station subway map", () => {
    render(
      <MemoryRouter>
        <AtelierBeforeAfterSplitCurtain locale="ko" />
      </MemoryRouter>,
    );

    expect(screen.getByTestId("atelier-visual-diff-inspector")).toBeTruthy();
    const splitSlider = screen.getByTestId("visual-diff-split-slider") as HTMLInputElement;
    fireEvent.change(splitSlider, { target: { value: "70" } });
    expect(splitSlider.value).toBe("70");

    fireEvent.click(screen.getByTestId("visual-diff-mode-onion"));
    const onionSlider = screen.getByTestId("visual-diff-onion-slider") as HTMLInputElement;
    fireEvent.change(onionSlider, { target: { value: "35" } });
    expect(onionSlider.value).toBe("35");

    fireEvent.click(screen.getByTestId("visual-diff-mode-pins"));
    fireEvent.click(screen.getByTestId("diff-pin-btn-4"));
    expect(screen.getByTestId("diff-pin-btn-4").getAttribute("aria-pressed")).toBe("true");

    fireEvent.click(screen.getByTestId("visual-diff-mode-subway"));
    expect(screen.getByTestId("visual-diff-subway-view")).toBeTruthy();
    fireEvent.click(screen.getByTestId("subway-station-delivery"));
    expect(screen.getByText(/연재 병목·납품 작업대 열기/u)).toBeTruthy();
  });
});
