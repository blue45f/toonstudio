// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import { EngineeringGlossaryPage } from "./EngineeringGlossaryPage";
import { ENGINEERING_GLOSSARY } from "./engineering-glossary-content";
import { buildEngineeringGlossaryCsv, escapeEngineeringGlossaryCsvCell } from "./engineering-glossary-csv";

vi.mock("@/shared/seo/use-document-title", () => ({ useDocumentTitle: vi.fn() }));

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("EngineeringGlossaryPage URL Sync & CSV", () => {
  it("UTF-8 BOM과 수식 인젝션 방어를 포함해 기술 용어집 CSV를 생성한다", () => {
    expect(escapeEngineeringGlossaryCsvCell("=IMPORTXML()")).toBe("'=IMPORTXML()");
    const csv = buildEngineeringGlossaryCsv(ENGINEERING_GLOSSARY.slice(0, 3), "ko");
    expect(csv.startsWith("\uFEFF")).toBe(true);
    expect(csv).toContain("식별자,분야,용어,한줄정의,쉬운비유,툰스튜디오적용,연결챕터");
  });

  it("URL 쿼리(?q=&area=)로 초기 필터를 복원하고 용어집 CSV 내려받기를 지원한다", () => {
    const createObjectURL = vi.fn(() => "blob:glossary-csv");
    const revokeObjectURL = vi.fn();
    Object.defineProperty(URL, "createObjectURL", { configurable: true, value: createObjectURL });
    Object.defineProperty(URL, "revokeObjectURL", { configurable: true, value: revokeObjectURL });
    const clickSpy = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => undefined);

    render(
      <MemoryRouter initialEntries={["/about/technology/glossary?q=WASM&area=web"]}>
        <EngineeringGlossaryPage />
      </MemoryRouter>,
    );

    const searchbox = screen.getByRole("searchbox") as HTMLInputElement;
    expect(searchbox.value).toBe("WASM");

    const exportBtn = screen.getByTestId("glossary-export-csv");
    expect(exportBtn.className).toContain("min-h-11");
    fireEvent.click(exportBtn);
    expect(createObjectURL).toHaveBeenCalledTimes(1);
    expect(clickSpy).toHaveBeenCalledTimes(1);
  });
});
