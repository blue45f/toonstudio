// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import { AutomationToolsBenchmarkPage } from "./AutomationToolsBenchmarkPage";
import {
  buildAutomationToolsBenchmarkCsv,
  escapeAutomationBenchmarkCsvCell,
} from "./automation-tools-benchmark-csv";

vi.mock("@/shared/seo/use-document-title", () => ({
  useDocumentTitle: vi.fn(),
  useMetaDescription: vi.fn(),
}));

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("AutomationToolsBenchmarkPage CSV & Share", () => {
  it("UTF-8 BOM과 수식 인젝션 방어를 포함해 자동화 도구 벤치마크 CSV를 생성한다", () => {
    expect(escapeAutomationBenchmarkCsvCell("+AUTO")).toBe("'+AUTO");
    const csv = buildAutomationToolsBenchmarkCsv("ko");
    expect(csv.startsWith("\uFEFF")).toBe(true);
    expect(csv).toContain("서비스ID,서비스명,역할구분,평균지수,과금구조,실행환경,공식주소");
  });

  it("영어 모드 한글 누수 없이 44px CSV 내보내기 버튼을 렌더링한다", () => {
    const createObjectURL = vi.fn(() => "blob:auto-bm-csv");
    const revokeObjectURL = vi.fn();
    Object.defineProperty(URL, "createObjectURL", { configurable: true, value: createObjectURL });
    Object.defineProperty(URL, "revokeObjectURL", { configurable: true, value: revokeObjectURL });
    const clickSpy = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => undefined);

    const { container } = render(
      <MemoryRouter initialEntries={["/about/technology/automation-benchmarks"]}>
        <AutomationToolsBenchmarkPage localeOverride="en" />
      </MemoryRouter>,
    );

    expect(container.textContent).not.toMatch(/[\uAC00-\uD7A3]/u);
    const exportBtn = screen.getByTestId("automation-benchmark-export-csv");
    expect(exportBtn.className).toContain("min-h-11");
    fireEvent.click(exportBtn);
    expect(createObjectURL).toHaveBeenCalledTimes(1);
    expect(clickSpy).toHaveBeenCalledTimes(1);
  });
});
