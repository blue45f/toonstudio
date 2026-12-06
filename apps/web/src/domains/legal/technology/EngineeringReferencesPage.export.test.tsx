// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import { EngineeringReferencesPage } from "./EngineeringReferencesPage";
import { buildEngineeringReferencesCsv, escapeEngineeringReferencesCsvCell } from "./engineering-references-csv";
import { ENGINEERING_REFERENCES } from "./engineering-story-deep-dive-content";

vi.mock("@/shared/seo/use-document-title", () => ({ useDocumentTitle: vi.fn() }));

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("EngineeringReferencesPage URL Sync & CSV", () => {
  it("UTF-8 BOM과 수식 인젝션 방어를 포함해 기술 참고자료 CSV를 생성한다", () => {
    expect(escapeEngineeringReferencesCsvCell("+RISK")).toBe("'+RISK");
    const csv = buildEngineeringReferencesCsv(ENGINEERING_REFERENCES.slice(0, 3), "ko");
    expect(csv.startsWith("\uFEFF")).toBe(true);
    expect(csv).toContain("식별자,참고관계,상태,분류,기술·자료명,요약,가져온원칙,과장방지경계");
  });

  it("URL ?q=&relation= 쿼리를 복원하고 참고자료 CSV를 내려받는다", () => {
    const createObjectURL = vi.fn(() => "blob:refs-csv");
    const revokeObjectURL = vi.fn();
    Object.defineProperty(URL, "createObjectURL", { configurable: true, value: createObjectURL });
    Object.defineProperty(URL, "revokeObjectURL", { configurable: true, value: revokeObjectURL });
    const clickSpy = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => undefined);

    render(
      <MemoryRouter initialEntries={["/about/technology/references?q=Blender&relation=used"]}>
        <EngineeringReferencesPage />
      </MemoryRouter>,
    );

    const searchbox = screen.getByRole("searchbox") as HTMLInputElement;
    expect(searchbox.value).toBe("Blender");

    const exportBtn = screen.getByTestId("references-export-csv");
    expect(exportBtn.className).toContain("min-h-11");
    fireEvent.click(exportBtn);
    expect(createObjectURL).toHaveBeenCalledTimes(1);
    expect(clickSpy).toHaveBeenCalledTimes(1);
  });
});
