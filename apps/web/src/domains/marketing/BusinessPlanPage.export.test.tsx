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

    expect(screen.getByRole("button", { name: "Q3 · 성장전략, 문항" })).toBeTruthy();
    expect(document.getElementById("q3")).not.toBeNull();
    expect((document.getElementById("q3") as HTMLDetailsElement).open).toBe(true);
    expect(document.getElementById("q1")).toBeNull();

    const openMoreItem = (name: string) => {
      fireEvent.keyDown(screen.getByRole("button", { name: "더보기" }), { key: "Enter" });
      return screen.getByRole("menuitem", { name });
    };
    fireEvent.click(openMoreItem("문항 주소 복사"));
    await waitFor(() => expect(writeText).toHaveBeenCalledTimes(1));
    expect(String(writeText.mock.calls[0]?.[0])).toContain("section=q3");

    fireEvent.click(openMoreItem("PSST 표 CSV 저장"));
    expect(createObjectURL).toHaveBeenCalledTimes(1);
    expect(clickSpy).toHaveBeenCalledTimes(1);
  });

  it("접어 둔 문항은 인쇄할 때 모두 펼쳐지고 끝나면 다시 접힌다", () => {
    window.history.replaceState({}, "", "/business-plan");
    const { container } = render(<BusinessPlanPage />);
    const closed = () => container.querySelectorAll("details[data-site-disclosure]:not([open])").length;
    const before = closed();
    expect(before).toBeGreaterThan(0);
    fireEvent(window, new Event("beforeprint"));
    expect(closed()).toBe(0);
    fireEvent(window, new Event("afterprint"));
    expect(closed()).toBe(before);
  });
});
