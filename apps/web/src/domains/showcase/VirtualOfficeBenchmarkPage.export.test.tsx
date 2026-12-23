// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import { useI18n } from "@/shared/lib/i18n";

import { VirtualOfficeBenchmarkPage } from "./VirtualOfficeBenchmarkPage";
import {
  buildVirtualOfficeBenchmarkCsv,
  escapeVirtualOfficeBenchmarkCsvCell,
} from "./virtual-office-benchmark-csv";

vi.mock("@/shared/seo/use-document-title", () => ({
  useDocumentTitle: vi.fn(),
  useMetaDescription: vi.fn(),
}));

afterEach(() => {
  useI18n.setState({ lang: "ko" });
  cleanup();
  vi.restoreAllMocks();
});

describe("VirtualOfficeBenchmarkPage CSV & Share", () => {
  it("UTF-8 BOM과 수식 인젝션 방어를 포함해 가상 오피스 벤치마크 CSV를 생성한다", () => {
    expect(escapeVirtualOfficeBenchmarkCsvCell("=VOFFICE()")).toBe("'=VOFFICE()");
    const csv = buildVirtualOfficeBenchmarkCsv("ko");
    expect(csv.startsWith("\uFEFF")).toBe(true);
    expect(csv).toContain("서비스ID,서비스명,역할구분,평균지수,과금구조,실행환경,공식주소");
  });

  it("영어 모드 한글 누수 없이 더보기에서 CSV를 저장한다", () => {
    const createObjectURL = vi.fn(() => "blob:vo-bm-csv");
    const revokeObjectURL = vi.fn();
    Object.defineProperty(URL, "createObjectURL", { configurable: true, value: createObjectURL });
    Object.defineProperty(URL, "revokeObjectURL", { configurable: true, value: revokeObjectURL });
    const clickSpy = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => undefined);

    useI18n.setState({ lang: "en" });
    const { container } = render(
      <MemoryRouter initialEntries={["/about/technology/virtual-office-benchmarks"]}>
        <VirtualOfficeBenchmarkPage localeOverride="en" />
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
