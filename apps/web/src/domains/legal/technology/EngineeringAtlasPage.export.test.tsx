// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import { EngineeringAtlasPage } from "./EngineeringAtlasPage";
import { buildEngineeringAtlasCsv, escapeEngineeringAtlasCsvCell } from "./engineering-atlas-csv";
import { ENGINEERING_ATLAS_ENTRIES } from "./engineering-atlas-content";

vi.mock("@/shared/seo/use-document-title", () => ({ useDocumentTitle: vi.fn() }));

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("EngineeringAtlasPage CSV & Share", () => {
  it("UTF-8 BOM과 수식 인젝션 방어를 포함해 기술 도감 CSV를 생성한다", () => {
    expect(escapeEngineeringAtlasCsvCell("=CMD()")).toBe("'=CMD()");
    expect(escapeEngineeringAtlasCsvCell("+SUM(A1:A2)")).toBe("'+SUM(A1:A2)");

    const csv = buildEngineeringAtlasCsv(ENGINEERING_ATLAS_ENTRIES.slice(0, 3), "ko");
    expect(csv.startsWith("\uFEFF")).toBe(true);
    expect(csv).toContain("식별자,분야,기술명,제목,상태,한줄정의,관련기술,검토일");
  });

  it("44px 이상의 도감 CSV 다운로드 버튼과 검색 링크 복사 버튼을 제공한다", async () => {
    Object.defineProperty(HTMLElement.prototype, "scrollIntoView", { configurable: true, value: vi.fn() });
    const createObjectURL = vi.fn(() => "blob:atlas-csv");
    const revokeObjectURL = vi.fn();
    Object.defineProperty(URL, "createObjectURL", { configurable: true, value: createObjectURL });
    Object.defineProperty(URL, "revokeObjectURL", { configurable: true, value: revokeObjectURL });
    const clickSpy = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => undefined);
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.assign(navigator, { clipboard: { writeText } });

    render(
      <MemoryRouter initialEntries={["/about/technology/atlas?q=opfs"]}>
        <EngineeringAtlasPage />
      </MemoryRouter>,
    );

    const exportBtn = screen.getByTestId("atlas-export-csv");
    const copyBtn = screen.getByTestId("atlas-copy-link");
    expect(exportBtn.className).toContain("min-h-11");
    expect(copyBtn.className).toContain("min-h-11");

    fireEvent.click(exportBtn);
    expect(createObjectURL).toHaveBeenCalledTimes(1);
    expect(clickSpy).toHaveBeenCalledTimes(1);

    fireEvent.click(copyBtn);
    expect(writeText).toHaveBeenCalledTimes(1);
  });
});
