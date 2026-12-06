// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import { LearningRecordsPage } from "./LearningRecordsPage";
import {
  buildLearningRecordsSummaryCsv,
  escapeLearningRecordsCsvCell,
  parseLearningRecordMetricParam,
} from "./learning-records-csv";

afterEach(() => {
  cleanup();
  window.localStorage.clear();
});

describe("LearningRecordsPage metric filter & summary CSV", () => {
  it("parses metric param and builds BOM-prefixed summary CSV without raw notes", () => {
    expect(parseLearningRecordMetricParam("completed")).toBe("completed");
    expect(parseLearningRecordMetricParam("notes")).toBe("notes");
    expect(parseLearningRecordMetricParam("invalid")).toBe("all");
    expect(escapeLearningRecordsCsvCell("-메모")).toBe("'-메모");

    const csv = buildLearningRecordsSummaryCsv({
      version: 1,
      lessons: {
        "=lesson-1": {
          completed: true,
          bookmarked: true,
          note: "비공개 실습 메모",
          updatedAt: "2026-12-01T00:00:00.000Z",
        },
      },
      updatedAt: "2026-12-01T00:00:00.000Z",
    });
    expect(csv.startsWith("\uFEFF")).toBe(true);
    expect(csv).toContain("'=lesson-1");
    expect(csv).toContain("있음(로컬전용)");
    expect(csv).not.toContain("비공개 실습 메모");
  });

  it("filters displayed metric via URL query and exports summary CSV", () => {
    const createObjectUrl = vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:records-csv");
    const anchorClick = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => undefined);

    render(
      <MemoryRouter initialEntries={["/learn/records?metric=bookmarks"]}>
        <LearningRecordsPage />
      </MemoryRouter>,
    );

    const bookmarksBtn = screen.getByRole("button", { name: "북마크" });
    expect(bookmarksBtn.getAttribute("aria-pressed")).toBe("true");

    const exportBtn = screen.getByRole("button", { name: "학습 진도 요약 CSV" });
    expect(exportBtn.className).toContain("min-h-11");
    fireEvent.click(exportBtn);
    expect(createObjectUrl).toHaveBeenCalledTimes(1);
    expect(anchorClick).toHaveBeenCalledTimes(1);

    createObjectUrl.mockRestore();
    anchorClick.mockRestore();
  });
});
