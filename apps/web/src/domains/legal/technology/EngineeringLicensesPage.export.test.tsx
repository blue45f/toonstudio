// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import { EngineeringLicensesPage } from "./EngineeringLicensesPage";
import { ENGINEERING_LIBRARY_LICENSES } from "./engineering-license-inventory";
import { buildEngineeringLicensesCsv, escapeEngineeringLicensesCsvCell } from "./engineering-licenses-csv";

vi.mock("@/shared/seo/use-document-title", () => ({ useDocumentTitle: vi.fn() }));

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("EngineeringLicensesPage URL Sync & CSV", () => {
  it("UTF-8 BOM과 수식 인젝션 방어를 포함해 라이선스 현황 CSV를 생성한다", () => {
    expect(escapeEngineeringLicensesCsvCell("=EXEC()")).toBe("'=EXEC()");
    const csv = buildEngineeringLicensesCsv(ENGINEERING_LIBRARY_LICENSES.slice(0, 3), "ko");
    expect(csv.startsWith("\uFEFF")).toBe(true);
    expect(csv).toContain("패키지,버전,라이선스,적용영역,주의구분,역할,공식링크");
  });

  it("URL ?q=MIT 쿼리로 라이선스 종류 검색을 복원하고 CSV를 내려받는다", () => {
    const createObjectURL = vi.fn(() => "blob:licenses-csv");
    const revokeObjectURL = vi.fn();
    Object.defineProperty(URL, "createObjectURL", { configurable: true, value: createObjectURL });
    Object.defineProperty(URL, "revokeObjectURL", { configurable: true, value: revokeObjectURL });
    const clickSpy = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => undefined);

    render(
      <MemoryRouter initialEntries={["/about/technology/licenses?q=MIT"]}>
        <EngineeringLicensesPage />
      </MemoryRouter>,
    );

    const searchInput = screen.getByLabelText(/라이선스 이름 검색|Search by license name/u) as HTMLInputElement;
    expect(searchInput.value).toBe("MIT");

    const exportBtn = screen.getByTestId("licenses-export-csv");
    expect(exportBtn.className).toContain("min-h-11");
    fireEvent.click(exportBtn);
    expect(createObjectURL).toHaveBeenCalledTimes(1);
    expect(clickSpy).toHaveBeenCalledTimes(1);
  });
});
