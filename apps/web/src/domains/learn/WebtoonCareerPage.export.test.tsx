// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import { useDocumentTitle } from "@/shared/seo/use-document-title";

import { WebtoonCareerPage } from "./WebtoonCareerPage";
import { WEBTOON_CAREER_ROLES } from "./learning-reference-data";
import {
  buildWebtoonCareerRolesCsv,
  escapeWebtoonCareerCsvCell,
  parseCareerGoalFilterParam,
} from "./webtoon-career-csv";

vi.mock("@/shared/seo/use-document-title", () => ({ useDocumentTitle: vi.fn() }));

afterEach(() => {
  cleanup();
  vi.mocked(useDocumentTitle).mockClear();
});

describe("WebtoonCareerPage goal/search deep-link & roles CSV", () => {
  it("parses goal query param and builds BOM-prefixed roles CSV", () => {
    expect(parseCareerGoalFilterParam("pd")).toBe("pd");
    expect(parseCareerGoalFilterParam("unknown")).toBe("all");
    expect(escapeWebtoonCareerCsvCell("@PD")).toBe("'@PD");

    const csv = buildWebtoonCareerRolesCsv(WEBTOON_CAREER_ROLES);
    expect(csv.startsWith("\uFEFF")).toBe(true);
    expect(csv).toContain("웹툰 PD·제작 프로듀서");
  });

  it("filters roles by goal query param and exports CSV", () => {
    const createObjectUrl = vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:career-csv");
    const anchorClick = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => undefined);

    render(
      <MemoryRouter initialEntries={["/learn/careers?goal=pd"]}>
        <WebtoonCareerPage />
      </MemoryRouter>,
    );

    expect(screen.getByRole("heading", { name: "웹툰 PD·제작 프로듀서" })).toBeTruthy();
    expect(screen.queryByRole("heading", { name: "배경 담당" })).toBeNull();

    const exportBtn = screen.getByRole("button", { name: "웹툰 직무·역량 CSV" });
    expect(exportBtn.className).toContain("min-h-11");
    fireEvent.click(exportBtn);
    expect(createObjectUrl).toHaveBeenCalledTimes(1);
    expect(anchorClick).toHaveBeenCalledTimes(1);

    createObjectUrl.mockRestore();
    anchorClick.mockRestore();
  });
});
