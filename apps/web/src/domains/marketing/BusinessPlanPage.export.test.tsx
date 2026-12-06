// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  buildBusinessPlanTablesCsv,
  filterBusinessPlanSections,
  parseBusinessPlanSectionParam,
} from "./business-plan-csv";
import { BUSINESS_PLAN_SECTIONS } from "./business-plan-data";
import { BusinessPlanPage } from "./BusinessPlanPage";

vi.mock("@/shared/seo/use-document-title", () => ({
  useDocumentTitle: vi.fn(),
  useMetaDescription: vi.fn(),
}));

beforeEach(() => {
  window.history.replaceState(null, "", "/business-plan?section=q3");
});

afterEach(() => {
  cleanup();
  window.history.replaceState(null, "", "/business-plan");
  vi.restoreAllMocks();
});

describe("BusinessPlanPage ?section= deep-link filter & PSST CSV export", () => {
  it("parses section params and neutralizes spreadsheet formula prefixes in CSV", () => {
    expect(parseBusinessPlanSectionParam("q3")).toBe("q3");
    expect(parseBusinessPlanSectionParam("invalid")).toBe("all");
    expect(filterBusinessPlanSections(BUSINESS_PLAN_SECTIONS, "q3")).toHaveLength(1);

    const csv = buildBusinessPlanTablesCsv([
      {
        ...BUSINESS_PLAN_SECTIONS[0]!,
        tables: [
          {
            caption: "=위험표",
            headers: ["구분", "값"],
            rows: [["+항목", "@수치"]],
          },
        ],
      },
    ]);
    expect(csv.startsWith("\uFEFF")).toBe(true);
    expect(csv).toContain("'=위험표");
    expect(csv).toContain("'+항목");
    expect(csv).toContain("'@수치");
  });

  it("restores ?section=q3 without Router wrapper, copies URL, and downloads 44px CSV", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.assign(navigator, { clipboard: { writeText } });
    const createObjectURL = vi.fn(() => "blob:biz-plan");
    const revokeObjectURL = vi.fn();
    Object.assign(URL, { createObjectURL, revokeObjectURL });
    const clickSpy = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});

    render(<BusinessPlanPage />);

    const q3Chip = screen.getByTestId("business-plan-filter-q3");
    expect(q3Chip.getAttribute("aria-pressed")).toBe("true");
    expect(q3Chip.className).toContain("min-h-11");
    expect(document.getElementById("q3")).not.toBeNull();
    expect(document.getElementById("q1")).toBeNull();

    const copyBtn = screen.getByTestId("business-plan-copy-link");
    const exportBtn = screen.getByTestId("business-plan-export-csv");
    expect(copyBtn.className).toContain("min-h-11");
    expect(exportBtn.className).toContain("min-h-11");

    fireEvent.click(copyBtn);
    await waitFor(() => expect(writeText).toHaveBeenCalledTimes(1));
    expect(String(writeText.mock.calls[0]?.[0])).toContain("section=q3");

    fireEvent.click(exportBtn);
    expect(createObjectURL).toHaveBeenCalledTimes(1);
    expect(clickSpy).toHaveBeenCalledTimes(1);
  });
});
