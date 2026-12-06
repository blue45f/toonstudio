// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import { EngineeringLibrariesPage } from "./EngineeringLibrariesPage";
import { buildEngineeringLibrariesCsv, escapeEngineeringLibrariesCsvCell } from "./engineering-libraries-csv";
import { LIBRARY_GUIDE_AREAS } from "./engineering-library-guide-content";
import { LIBRARY_AREA_GROUPS } from "./engineering-library-guide-groups";

vi.mock("@/shared/seo/use-document-title", () => ({ useDocumentTitle: vi.fn() }));

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("EngineeringLibrariesPage URL Sync & CSV", () => {
  it("UTF-8 BOM과 수식 인젝션 방어를 포함해 주요 라이브러리 CSV를 생성한다", () => {
    expect(escapeEngineeringLibrariesCsvCell("=DDE()")).toBe("'=DDE()");
    const csv = buildEngineeringLibrariesCsv(LIBRARY_GUIDE_AREAS.slice(0, 2), "ko");
    expect(csv.startsWith("\uFEFF")).toBe(true);
    expect(csv).toContain("영역번호,영역명,영역상태,라이브러리명,구분,패키지,라이선스,한줄소개,적용역할");
  });

  it("URL ?group= 쿼리로 초기 영역 묶음을 선택하고 라이브러리 CSV를 내려받는다", () => {
    const createObjectURL = vi.fn(() => "blob:libs-csv");
    const revokeObjectURL = vi.fn();
    Object.defineProperty(URL, "createObjectURL", { configurable: true, value: createObjectURL });
    Object.defineProperty(URL, "revokeObjectURL", { configurable: true, value: revokeObjectURL });
    const clickSpy = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => undefined);

    const firstGroup = LIBRARY_AREA_GROUPS[0]!;
    render(
      <MemoryRouter initialEntries={[`/about/technology/libraries?group=${firstGroup.id}`]}>
        <EngineeringLibrariesPage />
      </MemoryRouter>,
    );

    const exportBtn = screen.getByTestId("libraries-export-csv");
    expect(exportBtn.className).toContain("min-h-11");
    fireEvent.click(exportBtn);
    expect(createObjectURL).toHaveBeenCalledTimes(1);
    expect(clickSpy).toHaveBeenCalledTimes(1);
  });
});
