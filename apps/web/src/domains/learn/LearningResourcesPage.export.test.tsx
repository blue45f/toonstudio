// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import { LearningResourcesPage } from "./LearningResourcesPage";
import { CURATED_LEARNING_RESOURCES } from "./learning-resources";
import {
  buildLearningResourcesCsv,
  escapeLearningResourcesCsvCell,
  parseResourceSkillTrackParam,
} from "./learning-resources-csv";

afterEach(() => {
  cleanup();
});

describe("LearningResourcesPage track deep-link & resources CSV", () => {
  it("parses track query param and escapes CSV formula prefixes", () => {
    expect(parseResourceSkillTrackParam("color-lighting")).toBe("color-lighting");
    expect(parseResourceSkillTrackParam("unknown")).toBe("storyboard-pacing");
    expect(escapeLearningResourcesCsvCell("@자료")).toBe("'@자료");

    const csv = buildLearningResourcesCsv(CURATED_LEARNING_RESOURCES.slice(0, 2));
    expect(csv.startsWith("\uFEFF")).toBe(true);
    expect(csv).toContain("자료ID");
  });

  it("hydrates skill track from URL and exports filtered resources CSV", () => {
    const createObjectUrl = vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:resources-csv");
    const anchorClick = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => undefined);

    render(
      <MemoryRouter initialEntries={["/learn/resources?track=color-lighting&role=color&step=coloring"]}>
        <LearningResourcesPage />
      </MemoryRouter>,
    );

    expect(screen.getByTestId("learn-resources-rea-track-color-lighting").getAttribute("aria-pressed")).toBe("true");

    const exportBtn = screen.getByRole("button", { name: "자료 목록 CSV" });
    expect(exportBtn.className).toContain("min-h-11");
    fireEvent.click(exportBtn);
    expect(createObjectUrl).toHaveBeenCalledTimes(1);
    expect(anchorClick).toHaveBeenCalledTimes(1);

    createObjectUrl.mockRestore();
    anchorClick.mockRestore();
  });
});
