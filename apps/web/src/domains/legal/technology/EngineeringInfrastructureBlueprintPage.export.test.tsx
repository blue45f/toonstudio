// @vitest-environment jsdom
import { cleanup, fireEvent, render } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import { EngineeringInfrastructureBlueprintPage } from "./EngineeringInfrastructureBlueprintPage";
import { buildEngineeringInfraCatalogCsv, escapeEngineeringInfraCsvCell } from "./engineering-infra-blueprint-csv";
import { openMoreItem } from "./engineering-page-test-helpers";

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

  it("더보기에서 인프라 공급자 CSV를 내려받고 주소를 복사한다", () => {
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

    const exportBtn = openMoreItem("CSV 받기");

    fireEvent.click(exportBtn);
    expect(createObjectURL).toHaveBeenCalledTimes(1);
    expect(clickSpy).toHaveBeenCalledTimes(1);

    fireEvent.click(openMoreItem("주소 복사"));
    expect(writeText).toHaveBeenCalledTimes(1);
  });
});
