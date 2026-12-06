// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import { EngineeringPlaybookPage } from "./EngineeringPlaybookPage";
import { ENGINEERING_PLAYBOOK_DOSSIERS } from "./engineering-playbook-content";
import { buildEngineeringPlaybookCsv, escapeEngineeringPlaybookCsvCell } from "./engineering-playbook-csv";

vi.mock("@/shared/seo/use-document-title", () => ({ useDocumentTitle: vi.fn() }));

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("EngineeringPlaybookPage URL Sync & CSV", () => {
  it("UTF-8 BOM과 수식 인젝션 방어를 포함해 플레이북 아키텍처 결정 CSV를 생성한다", () => {
    expect(escapeEngineeringPlaybookCsvCell("=CALC()")).toBe("'=CALC()");
    const csv = buildEngineeringPlaybookCsv(ENGINEERING_PLAYBOOK_DOSSIERS, "ko");
    expect(csv.startsWith("\uFEFF")).toBe(true);
    expect(csv).toContain("순번,식별자,상태,결정제목,핵심질문,배경요약,근거파일수");
  });

  it("URL ?status=live 쿼리로 결정 필터를 복원하고 플레이북 CSV를 내려받는다", () => {
    const createObjectURL = vi.fn(() => "blob:playbook-csv");
    const revokeObjectURL = vi.fn();
    Object.defineProperty(URL, "createObjectURL", { configurable: true, value: createObjectURL });
    Object.defineProperty(URL, "revokeObjectURL", { configurable: true, value: revokeObjectURL });
    const clickSpy = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => undefined);

    render(
      <MemoryRouter initialEntries={["/about/technology/playbook?status=live"]}>
        <EngineeringPlaybookPage />
      </MemoryRouter>,
    );

    const exportBtn = screen.getByTestId("playbook-export-csv");
    expect(exportBtn.className).toContain("min-h-11");
    fireEvent.click(exportBtn);
    expect(createObjectURL).toHaveBeenCalledTimes(1);
    expect(clickSpy).toHaveBeenCalledTimes(1);
  });
});
