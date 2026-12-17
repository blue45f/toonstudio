// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useI18n } from "@/shared/lib/i18n";

import {
  buildCompetitorComparisonCsv,
  filterDecisionScenarios,
  parseCompetitorScenarioQueryParam,
} from "./competitor-comparison-csv";
import { COMPETITOR_PROFILES, DECISION_SCENARIOS } from "./competitor-comparison-data";
import { CompetitorComparisonPage } from "./CompetitorComparisonPage";

async function openMoreItem(name: string | RegExp) {
  const more = screen.getByRole("button", { name: "더보기" });
  fireEvent.pointerDown(more, { button: 0, ctrlKey: false, pointerType: "mouse" });
  fireEvent.click(more);
  return screen.findByRole("menuitem", { name });
}

describe("CompetitorComparisonPage ?scenario= deep-link filter & CSV export", () => {
  beforeEach(() => {
    act(() => {
      useI18n.getState().setLang("ko");
    });
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it("parses scenario query, filters scenarios, and escapes formula prefixes in CSV", () => {
    expect(parseCompetitorScenarioQueryParam("  iPad  ")).toBe("iPad");
    expect(filterDecisionScenarios(DECISION_SCENARIOS, "blender", "ko").length).toBeGreaterThan(0);

    const csv = buildCompetitorComparisonCsv(
      [{ ...COMPETITOR_PROFILES[0]!, name: "=ToonStudio" }],
      DECISION_SCENARIOS,
      "ko",
    );
    expect(csv.startsWith("\uFEFF")).toBe(true);
    expect(csv).toContain("'=ToonStudio");
  });

  it("restores ?scenario=blender from URL, copies link, and exports 44px CSV", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.assign(navigator, { clipboard: { writeText } });
    const createObjectURL = vi.fn(() => "blob:comp-compare");
    const revokeObjectURL = vi.fn();
    Object.assign(URL, { createObjectURL, revokeObjectURL });
    const clickSpy = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});

    render(
      <MemoryRouter initialEntries={["/about/compare?scenario=Blender"]}>
        <CompetitorComparisonPage />
      </MemoryRouter>,
    );

    const searchInput = screen.getByTestId("competitor-scenario-search") as HTMLInputElement;
    expect(searchInput.value).toBe("Blender");
    expect(searchInput.className).toContain("min-h-11");

    fireEvent.click(await openMoreItem("비교 주소 복사"));
    await waitFor(() => expect(writeText).toHaveBeenCalledTimes(1));
    expect(String(writeText.mock.calls[0]?.[0])).toContain("scenario=Blender");

    fireEvent.click(await openMoreItem("비교 프로필 CSV"));
    expect(createObjectURL).toHaveBeenCalledTimes(1);
    expect(clickSpy).toHaveBeenCalledTimes(1);
  });
});
