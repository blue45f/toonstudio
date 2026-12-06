// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import { EngineeringGuidesPage } from "./EngineeringGuidesPage";
import { buildEngineeringGuidesCsv, escapeEngineeringGuidesCsvCell } from "./engineering-guides-csv";
import { PUBLISHED_ENGINEERING_GUIDES } from "./engineering-story-published-content";

vi.mock("@/shared/seo/use-document-title", () => ({ useDocumentTitle: vi.fn() }));

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("EngineeringGuidesPage URL Sync & CSV", () => {
  it("UTF-8 BOM과 수식 인젝션 방어를 포함해 기술 적용 가이드 CSV를 생성한다", () => {
    expect(escapeEngineeringGuidesCsvCell("-1+2")).toBe("'-1+2");
    const csv = buildEngineeringGuidesCsv(PUBLISHED_ENGINEERING_GUIDES, "ko");
    expect(csv.startsWith("\uFEFF")).toBe(true);
    expect(csv).toContain("식별자,상태,제목,요약,완성결과,구현단계수,완료체크수");
  });

  it("URL ?status=live 쿼리로 초기 필터를 복원하고 CSV 내보내기를 수행한다", () => {
    const createObjectURL = vi.fn(() => "blob:guides-csv");
    const revokeObjectURL = vi.fn();
    Object.defineProperty(URL, "createObjectURL", { configurable: true, value: createObjectURL });
    Object.defineProperty(URL, "revokeObjectURL", { configurable: true, value: revokeObjectURL });
    const clickSpy = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => undefined);

    render(
      <MemoryRouter initialEntries={["/about/technology/guides?status=live"]}>
        <EngineeringGuidesPage />
      </MemoryRouter>,
    );

    const liveBtn = screen.getByRole("button", { name: /^운영$|^Live$/u });
    expect(liveBtn.getAttribute("aria-pressed")).toBe("true");

    const exportBtn = screen.getByTestId("guides-export-csv");
    expect(exportBtn.className).toContain("min-h-11");
    fireEvent.click(exportBtn);
    expect(createObjectURL).toHaveBeenCalledTimes(1);
    expect(clickSpy).toHaveBeenCalledTimes(1);
  });
});
