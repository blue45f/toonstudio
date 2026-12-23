// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import { useI18n } from "@/shared/lib/i18n";

import { ThreeDToolsBenchmarkPage } from "./ThreeDToolsBenchmarkPage";
import { buildThreeDToolsBenchmarkCsv, escapeThreeDBenchmarkCsvCell } from "./three-d-tools-benchmark-csv";

vi.mock("@/shared/seo/use-document-title", () => ({
  useDocumentTitle: vi.fn(),
  useMetaDescription: vi.fn(),
}));

afterEach(() => {
  useI18n.setState({ lang: "ko" });
  cleanup();
  vi.restoreAllMocks();
});

describe("ThreeDToolsBenchmarkPage CSV & Share", () => {
  it("UTF-8 BOM과 수식 인젝션 방어를 포함해 3D 보조 19종 벤치마크 CSV를 생성한다", () => {
    expect(escapeThreeDBenchmarkCsvCell("=3D()")).toBe("'=3D()");
    const csv = buildThreeDToolsBenchmarkCsv("ko");
    expect(csv.startsWith("\uFEFF")).toBe(true);
    expect(csv).toContain("서비스ID,서비스명,분류,평균지수,역할,과금구조,지원환경,공식주소");
  });

  it("영어 모드 한글 누수 없이 더보기에서 CSV를 저장한다", () => {
    const createObjectURL = vi.fn(() => "blob:3d-bm-csv");
    const revokeObjectURL = vi.fn();
    Object.defineProperty(URL, "createObjectURL", { configurable: true, value: createObjectURL });
    Object.defineProperty(URL, "revokeObjectURL", { configurable: true, value: revokeObjectURL });
    const clickSpy = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => undefined);

    useI18n.setState({ lang: "en" });
    const { container } = render(
      <MemoryRouter initialEntries={["/about/technology/3d-benchmarks"]}>
        <ThreeDToolsBenchmarkPage localeOverride="en" />
      </MemoryRouter>,
    );

    expect(container.textContent).not.toMatch(/[\uAC00-\uD7A3]/u);
    fireEvent.keyDown(screen.getByRole("button", { name: "More" }), { key: "Enter" });
    const menu = screen.getByRole("menu");
    expect(menu.textContent).not.toMatch(/[\uAC00-\uD7A3]/u);
    fireEvent.click(screen.getByRole("menuitem", { name: "Save CSV" }));
    expect(createObjectURL).toHaveBeenCalledTimes(1);
    expect(clickSpy).toHaveBeenCalledTimes(1);
  });
});
