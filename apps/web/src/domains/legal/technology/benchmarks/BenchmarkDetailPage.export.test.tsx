// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import { BENCHMARK_3D_STUDIO_DATASET } from "./benchmark-3d-studio-data";
import { buildBenchmarkDetailCsv, escapeBenchmarkDetailCsvCell } from "./benchmark-detail-csv";
import { Benchmark3dStudioPage } from "./BenchmarkDetailPage";

vi.mock("@/shared/seo/use-document-title", () => ({
  useDocumentTitle: vi.fn(),
  useMetaDescription: vi.fn(),
}));

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("BenchmarkDetailPage URL Sync & CSV", () => {
  it("UTF-8 BOM과 수식 인젝션 방어를 포함해 세부 벤치마크 비교표 CSV를 생성한다", () => {
    expect(escapeBenchmarkDetailCsvCell("=SUM(A1)")).toBe("'=SUM(A1)");
    const csv = buildBenchmarkDetailCsv(
      BENCHMARK_3D_STUDIO_DATASET.rows.slice(0, 3),
      BENCHMARK_3D_STUDIO_DATASET.tools,
      "ko",
    );
    expect(csv.startsWith("\uFEFF")).toBe(true);
    expect(csv).toContain("항목ID,세부분류,비교항목,구현단계");
  });

  it("URL ?q=Shapr3D 쿼리로 필터를 복원하고 비교표 CSV를 내려받는다", () => {
    const createObjectURL = vi.fn(() => "blob:bm-detail-csv");
    const revokeObjectURL = vi.fn();
    Object.defineProperty(URL, "createObjectURL", { configurable: true, value: createObjectURL });
    Object.defineProperty(URL, "revokeObjectURL", { configurable: true, value: revokeObjectURL });
    const clickSpy = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => undefined);

    render(
      <MemoryRouter initialEntries={["/about/technology/benchmarks/3d-studio?q=Shapr3D"]}>
        <Benchmark3dStudioPage />
      </MemoryRouter>,
    );

    const searchbox = screen.getByRole("searchbox") as HTMLInputElement;
    expect(searchbox.value).toBe("Shapr3D");

    const exportBtn = screen.getByTestId("benchmark-detail-export-csv");
    expect(exportBtn.className).toContain("min-h-11");
    fireEvent.click(exportBtn);
    expect(createObjectURL).toHaveBeenCalledTimes(1);
    expect(clickSpy).toHaveBeenCalledTimes(1);
  });
});
