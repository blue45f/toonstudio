// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import { ALL_BENCHMARK_DATASETS } from "./benchmark-datasets";
import { buildBenchmarkHubSummaryCsv, escapeBenchmarkHubCsvCell } from "./benchmark-hub-csv";
import { BenchmarkHubPage } from "./BenchmarkHubPage";

vi.mock("@/shared/seo/use-document-title", () => ({
  useDocumentTitle: vi.fn(),
  useMetaDescription: vi.fn(),
}));

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("BenchmarkHubPage URL Sync & CSV", () => {
  it("UTF-8 BOM과 수식 인젝션 방어를 포함해 5대 벤치마크 요약 CSV를 생성한다", () => {
    expect(escapeBenchmarkHubCsvCell("=HUB()")).toBe("'=HUB()");
    const csv = buildBenchmarkHubSummaryCsv(ALL_BENCHMARK_DATASETS, "ko");
    expect(csv.startsWith("\uFEFF")).toBe(true);
    expect(csv).toContain("영역ID,라우트,제목,항목수,비교도구수,완전지원,부분지원");
  });

  it("URL ?role=pd-editor 쿼리로 직군 필터를 복원하고 요약 CSV를 내려받는다", () => {
    const createObjectURL = vi.fn(() => "blob:bm-hub-csv");
    const revokeObjectURL = vi.fn();
    Object.defineProperty(URL, "createObjectURL", { configurable: true, value: createObjectURL });
    Object.defineProperty(URL, "revokeObjectURL", { configurable: true, value: revokeObjectURL });
    const clickSpy = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => undefined);

    render(
      <MemoryRouter initialEntries={["/about/technology/benchmarks?role=pd-editor"]}>
        <BenchmarkHubPage />
      </MemoryRouter>,
    );

    fireEvent.keyDown(screen.getByRole("button", { name: /하는 일$/u }), { key: "Enter" });
    expect(screen.getAllByRole("menuitemcheckbox", { checked: true })).toHaveLength(1);
    expect(screen.getByRole("menuitemcheckbox", { checked: true }).textContent).toContain("PD");
    fireEvent.keyDown(screen.getByRole("menu"), { key: "Escape" });

    fireEvent.keyDown(screen.getByRole("button", { name: "더보기" }), { key: "Enter" });
    fireEvent.click(screen.getByRole("menuitem", { name: "CSV 저장" }));
    expect(createObjectURL).toHaveBeenCalledTimes(1);
    expect(clickSpy).toHaveBeenCalledTimes(1);
  });
});
