// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import { TechPresentationDeckPage } from "./TechPresentationDeckPage";
import {
  buildTechPresentationDeckCsv,
  escapeTechPresentationDeckCsvCell,
  parseInitialPptSlideIndex,
} from "./tech-presentation-deck-csv";
import { TECH_PRESENTATION_DECK_SLIDES } from "./tech-presentation-deck-data";

vi.mock("@/shared/seo/use-document-title", () => ({ useDocumentTitle: vi.fn() }));

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("TechPresentationDeckPage URL Sync & CSV", () => {
  it("UTF-8 BOM과 수식 인젝션 방어를 포함해 10슬라이드 PPT 덱 CSV를 생성한다", () => {
    expect(escapeTechPresentationDeckCsvCell("=SLIDE()")).toBe("'=SLIDE()");
    expect(parseInitialPptSlideIndex("5", 10)).toBe(4);
    expect(parseInitialPptSlideIndex("99", 10)).toBe(0);

    const csv = buildTechPresentationDeckCsv(TECH_PRESENTATION_DECK_SLIDES, "ko");
    expect(csv.startsWith("\uFEFF")).toBe(true);
    expect(csv).toContain("슬라이드번호,슬라이드ID,영역,제목,현재구현,향후목표,핵심지표,연결라우트");
  });

  it("URL ?slide=4 쿼리로 초기 슬라이드를 복원하고 덱 요약 CSV를 내려받는다", () => {
    const createObjectURL = vi.fn(() => "blob:ppt-csv");
    const revokeObjectURL = vi.fn();
    Object.defineProperty(URL, "createObjectURL", { configurable: true, value: createObjectURL });
    Object.defineProperty(URL, "revokeObjectURL", { configurable: true, value: revokeObjectURL });
    const clickSpy = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => undefined);

    render(
      <MemoryRouter initialEntries={["/about/technology/deck/ppt?slide=4"]}>
        <TechPresentationDeckPage />
      </MemoryRouter>,
    );

    expect(screen.getByTestId("tech-ppt-slide-counter").textContent).toBe("04 / 10");

    const exportBtn = screen.getByTestId("tech-ppt-export-csv");
    expect(exportBtn.className).toContain("min-h-11");
    fireEvent.click(exportBtn);
    expect(createObjectURL).toHaveBeenCalledTimes(1);
    expect(clickSpy).toHaveBeenCalledTimes(1);
  });
});
