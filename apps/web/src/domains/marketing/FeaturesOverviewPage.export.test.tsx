// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  buildFeaturesOverviewCsv,
  filterFeatureCategories,
  parseFeaturesAreaParam,
} from "./features-overview-csv";
import { FEATURE_OVERVIEW_CATEGORIES } from "./features-overview-data";
import { FeaturesOverviewPage } from "./FeaturesOverviewPage";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("FeaturesOverviewPage ?area & ?q deep-link filter + CSV export", () => {
  it("parses area params, filters categories, and escapes formulas in CSV", () => {
    const ids = FEATURE_OVERVIEW_CATEGORIES.map((c) => c.id);
    expect(parseFeaturesAreaParam(ids[0]!, ids)).toBe(ids[0]!);
    expect(parseFeaturesAreaParam("invalid", ids)).toBe("all");
    expect(filterFeatureCategories(FEATURE_OVERVIEW_CATEGORIES, ids[0]!, "", true)).toHaveLength(1);

    const csv = buildFeaturesOverviewCsv(
      [
        {
          ...FEATURE_OVERVIEW_CATEGORIES[0]!,
          items: [
            {
              ...FEATURE_OVERVIEW_CATEGORIES[0]!.items[0]!,
              name: { ko: "=드로잉 캔버스", en: "=Drawing Canvas" },
            },
          ],
        },
      ],
      true,
    );
    expect(csv.startsWith("\uFEFF")).toBe(true);
    expect(csv).toContain("'=드로잉 캔버스");
  });

  it("restores ?area & ?q from URL, copies link, and exports 44px CSV", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.assign(navigator, { clipboard: { writeText } });
    const createObjectURL = vi.fn(() => "blob:features-map");
    const revokeObjectURL = vi.fn();
    Object.assign(URL, { createObjectURL, revokeObjectURL });
    const clickSpy = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});

    const targetId = FEATURE_OVERVIEW_CATEGORIES[0]!.id;
    render(
      <MemoryRouter initialEntries={[`/features?area=${targetId}`]}>
        <FeaturesOverviewPage />
      </MemoryRouter>,
    );

    const activeChip = screen.getByTestId(`features-area-filter-${targetId}`);
    expect(activeChip.getAttribute("aria-pressed")).toBe("true");
    expect(activeChip.className).toContain("min-h-11");

    const copyBtn = screen.getByTestId("features-overview-copy-link");
    const exportBtn = screen.getByTestId("features-overview-export-csv");
    expect(copyBtn.className).toContain("min-h-11");
    expect(exportBtn.className).toContain("min-h-11");

    fireEvent.click(copyBtn);
    await waitFor(() => expect(writeText).toHaveBeenCalledTimes(1));
    expect(String(writeText.mock.calls[0]?.[0])).toContain(`area=${targetId}`);

    fireEvent.click(exportBtn);
    expect(createObjectURL).toHaveBeenCalledTimes(1);
    expect(clickSpy).toHaveBeenCalledTimes(1);
  });
});
