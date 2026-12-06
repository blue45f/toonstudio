// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import { EngineeringStoryPage } from "./EngineeringStoryPage";
import { buildEngineeringStoryCsv, escapeEngineeringStoryCsvCell } from "./engineering-story-csv";
import { PUBLISHED_ENGINEERING_CHAPTERS } from "./engineering-story-published-content";

vi.mock("@/shared/seo/use-document-title", () => ({ useDocumentTitle: vi.fn() }));

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("EngineeringStoryPage URL Sync & CSV", () => {
  it("UTF-8 BOM과 수식 인젝션 방어를 포함해 제작 스토리 CSV를 생성한다", () => {
    expect(escapeEngineeringStoryCsvCell("@CMD")).toBe("'@CMD");
    const csv = buildEngineeringStoryCsv(PUBLISHED_ENGINEERING_CHAPTERS.slice(0, 3), "ko");
    expect(csv.startsWith("\uFEFF")).toBe(true);
    expect(csv).toContain("순번,챕터ID,상태,제목,핵심판단,관련기술,근거수");
  });

  it("URL ?status=live 쿼리를 복원하고 제작 스토리 CSV를 내려받는다", () => {
    const createObjectURL = vi.fn(() => "blob:story-csv");
    const revokeObjectURL = vi.fn();
    Object.defineProperty(URL, "createObjectURL", { configurable: true, value: createObjectURL });
    Object.defineProperty(URL, "revokeObjectURL", { configurable: true, value: revokeObjectURL });
    const clickSpy = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => undefined);

    render(
      <MemoryRouter initialEntries={["/about/technology/story?status=live"]}>
        <EngineeringStoryPage />
      </MemoryRouter>,
    );

    const exportBtn = screen.getByTestId("story-export-csv");
    expect(exportBtn.className).toContain("min-h-11");
    fireEvent.click(exportBtn);
    expect(createObjectURL).toHaveBeenCalledTimes(1);
    expect(clickSpy).toHaveBeenCalledTimes(1);
  });
});
