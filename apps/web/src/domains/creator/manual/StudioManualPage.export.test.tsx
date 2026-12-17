// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { StudioManualPage } from "./StudioManualPage";
import { buildManualCatalogCsv, parseManualSearchParams } from "./manual-catalog-csv";
import { MANUAL_ARTICLES_IN_ORDER } from "./studio-manual-search";

import { copyText } from "@/shared/lib/copy-text";

vi.mock("@/shared/lib/copy-text", () => ({
  copyText: vi.fn(async () => true),
}));

function renderManualRoute(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="/studio/manual" element={<StudioManualPage />} />
        <Route path="/studio/manual/:articleId" element={<StudioManualPage />} />
      </Routes>
    </MemoryRouter>,
  );
}

describe("StudioManualPage deep-link search init and catalog CSV export", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it("validates manual query params and builds formula-safe UTF-8 BOM catalog CSV", () => {
    expect(parseManualSearchParams("?q=브러시&cat=drawing")).toEqual({
      query: "브러시",
      category: "drawing",
    });
    expect(parseManualSearchParams("?q=테스트&cat=invalid-cat")).toEqual({
      query: "테스트",
      category: "all",
    });

    const sample = {
      ...MANUAL_ARTICLES_IN_ORDER[0]!,
      title: "=수식주입 매뉴얼",
    };
    const csv = buildManualCatalogCsv([sample]);
    expect(csv.startsWith("\uFEFFid,category,title,workspace,sectionCount,readingMinutes,keywords\r\n")).toBe(true);
    expect(csv).toContain("'=수식주입 매뉴얼");
  });

  it("initializes search from ?q=&cat=, copies manual URL, and exports catalog CSV", async () => {
    renderManualRoute("/studio/manual?q=브러시&cat=drawing");

    expect(screen.getByRole("heading", { level: 1, name: "매뉴얼" })).toBeTruthy();
    const searchInput = screen.getByRole("searchbox", { name: "매뉴얼 검색어" }) as HTMLInputElement;
    expect(searchInput.value).toBe("브러시");
    expect((screen.getByLabelText("매뉴얼 분류") as HTMLSelectElement).value).toBe("drawing");

    // 주소 복사·CSV는 ⋯ 안으로 옮겨졌다.
    const openMore = () => fireEvent.keyDown(screen.getByRole("button", { name: "더보기" }), { key: "Enter" });
    openMore();
    fireEvent.click(screen.getByRole("menuitem", { name: "매뉴얼 주소 복사" }));
    await waitFor(() =>
      expect(copyText).toHaveBeenCalledWith(
        expect.stringContaining("/studio/manual?q=%EB%B8%8C%EB%9F%AC%EC%8B%9C&cat=drawing"),
      ),
    );

    const createObjectURL = vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:manual-csv");
    vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => undefined);
    openMore();
    fireEvent.click(screen.getByRole("menuitem", { name: "매뉴얼 목차 CSV" }));
    expect(createObjectURL).toHaveBeenCalledTimes(1);
  });
});
