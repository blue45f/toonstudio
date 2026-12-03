// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import {
  COMPETITOR_GAP_INTERNALIZATION_ITEMS,
  GLOBAL_COMPETITOR_LANDSCAPE,
} from "./global-competitor-landscape-data";
import { GlobalCompetitorLandscapeSection } from "./GlobalCompetitorLandscapeSection";

const HANGUL_RE = /[\uAC00-\uD7A3]/u;

afterEach(() => {
  cleanup();
});

describe("GlobalCompetitorLandscapeSection", () => {
  it("exposes 150+ domestic/global competitors & AI models, supports keyword search, and displays candid missing/inferior gaps", () => {
    expect(GLOBAL_COMPETITOR_LANDSCAPE.length).toBeGreaterThanOrEqual(150);
    expect(COMPETITOR_GAP_INTERNALIZATION_ITEMS.length).toBeGreaterThanOrEqual(16);

    render(<GlobalCompetitorLandscapeSection locale="ko" />);
    expect(screen.getByTestId("global-competitor-landscape-section")).toBeTruthy();

    const input = screen.getByTestId("landscape-search-input") as HTMLInputElement;
    fireEvent.change(input, { target: { value: "미리캔버스" } });
    expect(screen.getAllByText(/미리캔버스/u).length).toBeGreaterThanOrEqual(1);

    fireEvent.change(input, { target: { value: "원툰" } });
    expect(screen.getAllByText(/원툰/u).length).toBeGreaterThanOrEqual(1);

    fireEvent.click(screen.getByTestId("landscape-tab-gaps"));
    expect(screen.getByTestId("landscape-gaps-grid")).toBeTruthy();
  });

  it("renders English locale cleanly without leaking Hangul characters in directory or gaps tabs", () => {
    const { container } = render(<GlobalCompetitorLandscapeSection locale="en" />);
    fireEvent.click(screen.getByTestId("landscape-toggle-all-btn"));
    expect(HANGUL_RE.test(container.textContent ?? "")).toBe(false);

    fireEvent.click(screen.getByTestId("landscape-tab-gaps"));
    expect(HANGUL_RE.test(container.textContent ?? "")).toBe(false);
  });
});
