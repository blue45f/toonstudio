// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import { LearningClassesPage } from "./LearningClassesPage";
import { CLASS_PRODUCTS, emptyClassEnrollments } from "./learning-classes";
import {
  buildLearningClassesCsv,
  escapeLearningClassesCsvCell,
  parseClassLevelFilterParam,
} from "./learning-classes-csv";

afterEach(() => {
  cleanup();
  window.history.replaceState({}, "", "/");
  window.localStorage.clear();
});

describe("LearningClassesPage level filter & curriculum CSV", () => {
  it("parses level filter param and escapes formula prefixes with UTF-8 BOM", () => {
    expect(parseClassLevelFilterParam("starter")).toBe("starter");
    expect(parseClassLevelFilterParam("advanced")).toBe("advanced");
    expect(parseClassLevelFilterParam("unknown")).toBe("all");
    expect(escapeLearningClassesCsvCell("+커리큘럼")).toBe("'+커리큘럼");

    const csv = buildLearningClassesCsv(CLASS_PRODUCTS, emptyClassEnrollments(), {});
    expect(csv.startsWith("\uFEFF")).toBe(true);
    expect(csv).toContain("클래스명");
  });

  it("filters classes by level URL query and exports curriculum CSV", () => {
    window.history.replaceState({}, "", "/learn/classes?level=starter");
    const createObjectUrl = vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:classes-csv");
    const anchorClick = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => undefined);

    render(
      <MemoryRouter initialEntries={["/learn/classes?level=starter"]}>
        <LearningClassesPage />
      </MemoryRouter>,
    );

    const starterBtn = screen.getByRole("button", { name: "처음 시작" });
    expect(starterBtn.getAttribute("aria-pressed")).toBe("true");

    const exportBtn = screen.getByRole("button", { name: "커리큘럼·수강 현황 CSV" });
    expect(exportBtn.className).toContain("min-h-11");
    fireEvent.click(exportBtn);
    expect(createObjectUrl).toHaveBeenCalledTimes(1);
    expect(anchorClick).toHaveBeenCalledTimes(1);

    createObjectUrl.mockRestore();
    anchorClick.mockRestore();
  });
});
