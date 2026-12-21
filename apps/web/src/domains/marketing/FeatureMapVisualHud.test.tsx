// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { FEATURE_OVERVIEW_CATEGORIES } from "./features-overview-data";
import { FeatureMapVisualHud } from "./FeatureMapVisualHud";

afterEach(() => {
  cleanup();
});

describe("FeatureMapVisualHud", () => {
  it("renders proportional category SVG bars and toggles audio brief in ko and en", () => {
    const total = FEATURE_OVERVIEW_CATEGORIES.reduce((s, c) => s + c.items.length, 0);
    const { rerender, container } = render(
      <FeatureMapVisualHud
        locale="ko"
        visibleCategories={FEATURE_OVERVIEW_CATEGORIES}
        totalCategoryCount={FEATURE_OVERVIEW_CATEGORIES.length}
        matchedFeatureCount={total}
        totalFeatureCount={total}
      />,
    );

    const hud = screen.getByTestId("feature-map-visual-hud");
    expect(hud.querySelectorAll("svg rect").length).toBeGreaterThanOrEqual(3);
    const btn = screen.getByTestId("feature-map-audio-btn");
    expect(btn.className).toContain("min-h-11");
    fireEvent.click(btn);
    expect(btn.getAttribute("aria-pressed")).toBe("true");

    rerender(
      <FeatureMapVisualHud
        locale="en"
        visibleCategories={FEATURE_OVERVIEW_CATEGORIES}
        totalCategoryCount={FEATURE_OVERVIEW_CATEGORIES.length}
        matchedFeatureCount={total}
        totalFeatureCount={total}
      />,
    );
    expect(container.textContent ?? "").not.toMatch(/[\uAC00-\uD7A3]/u);
  });
});
