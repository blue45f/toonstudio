// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import { EngineeringInfrastructureBlueprintPage } from "./EngineeringInfrastructureBlueprintPage";
import { buildEngineeringInfraCatalogCsv, escapeEngineeringInfraCsvCell } from "./engineering-infra-blueprint-csv";

vi.mock("@/shared/seo/use-document-title", () => ({ useDocumentTitle: vi.fn() }));

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("EngineeringInfrastructureBlueprintPage CSV & Share", () => {
  it("UTF-8 BOM과 수식 인젝션 방어를 포함해 인프라 공급자 CSV를 생성한다", () => {
    expect(escapeEngineeringInfraCsvCell("@RISK")).toBe("'@RISK");
    const csv = buildEngineeringInfraCatalogCsv();
    expect(csv.startsWith("\uFEFF")).toBe(true);
    expect(csv).toContain("식별자,공급자,과금안전등급,가동상태,콜드스타트허용,역할,무료한도,차단가드");
  });

  it("44px 이상의 인프라 공급자 CSV 다운로드 버튼과 주소 복사 버튼을 렌더링한다", () => {
    const createObjectURL = vi.fn(() => "blob:infra-csv");
    const revokeObjectURL = vi.fn();
    Object.defineProperty(URL, "createObjectURL", { configurable: true, value: createObjectURL });
    Object.defineProperty(URL, "revokeObjectURL", { configurable: true, value: revokeObjectURL });
    const clickSpy = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => undefined);
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.assign(navigator, { clipboard: { writeText } });

    render(
      <MemoryRouter initialEntries={["/about/technology/infrastructure"]}>
        <EngineeringInfrastructureBlueprintPage />
      </MemoryRouter>,
    );

    const exportBtn = screen.getByTestId("infra-blueprint-export-csv");
    const copyBtn = screen.getByTestId("infra-blueprint-copy-link");
    expect(exportBtn.className).toContain("min-h-11");
    expect(copyBtn.className).toContain("min-h-11");

    fireEvent.click(exportBtn);
    expect(createObjectURL).toHaveBeenCalledTimes(1);
    expect(clickSpy).toHaveBeenCalledTimes(1);

    fireEvent.click(copyBtn);
    expect(writeText).toHaveBeenCalledTimes(1);
  });
});
