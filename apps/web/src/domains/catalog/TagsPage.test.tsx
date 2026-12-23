// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter, useNavigate } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { TagsPage } from "./TagsPage";

const resource = vi.hoisted(() => ({ read: vi.fn(), reload: vi.fn() }));
vi.mock("@/platform/use-api-resource", () => ({ useApiResource: resource.read }));

const tags = Array.from({ length: 130 }, (_, index) => ({
  tag: `태그${String(index).padStart(3, "0")}`,
  count: 1_000 - index,
}));

beforeEach(() => {
  resource.read.mockReset();
  resource.reload.mockReset();
  resource.read.mockReturnValue({
    data: { tags },
    loading: false,
    error: null,
    reload: resource.reload,
  });
});

afterEach(cleanup);

describe("tags page progressive directory", () => {
  it("renders a bounded initial set and expands on demand", () => {
    render(<MemoryRouter initialEntries={["/tags"]}><TagsPage /></MemoryRouter>);
    expect(screen.getByRole("navigation", { name: /작품 탐색/u })).toBeDefined();
    const tagList = screen.getByRole("list", { name: "태그 목록" });
    expect(within(tagList).getAllByRole("link")).toHaveLength(10);
    expect(screen.getByRole("status").textContent).toContain("130개 태그 중 10개 표시");
    const bars = [...tagList.querySelectorAll<HTMLElement>("[data-tag-bar]")].map((bar) => bar.style.width);
    expect(bars).toHaveLength(10);
    expect(bars[0]).toBe("100%");
    expect(bars[9]).toBe("99.1%");
    fireEvent.click(screen.getByRole("button", { name: "더 보기" }));
    // 나머지는 막대 없이 작은 칩으로 이어진다.
    expect(tagList.querySelectorAll("[data-tag-bar]")).toHaveLength(10);
    expect(within(tagList).getAllByRole("link")).toHaveLength(58);
    expect(screen.getByRole("status").textContent).toContain("130개 태그 중 58개 표시");
  });

  it("restores search and sort conditions from the URL", () => {
    render(<MemoryRouter initialEntries={["/tags?q=%ED%83%9C%EA%B7%B812&sort=name"]}><TagsPage /></MemoryRouter>);
    expect((screen.getByRole("searchbox") as HTMLInputElement).value).toBe("태그12");
    fireEvent.keyDown(screen.getByRole("button", { name: "태그 정렬·찾기: 이름순" }), { key: "Enter" });
    expect(screen.getByRole("menuitemcheckbox", { name: "이름순" }).getAttribute("aria-checked")).toBe("true");
    expect(screen.getByRole("menuitemcheckbox", { name: "인기순" }).getAttribute("aria-checked")).toBe("false");
    fireEvent.keyDown(document.activeElement ?? document.body, { key: "Escape" });
    expect(screen.getByRole("status").textContent).toContain("10개 태그 중 10개 표시");
    const tagList = screen.getByRole("list", { name: "태그 목록" });
    expect(within(tagList).getAllByRole("link")).toHaveLength(10);
  });

  it("친 글자는 바로 보이고 뒤로 가기 같은 바깥 주소 변경도 따라온다", () => {
    function Elsewhere() {
      const navigate = useNavigate();
      return <button type="button" onClick={() => navigate("/tags?q=태그005")}>바깥 주소</button>;
    }
    render(<MemoryRouter initialEntries={["/tags?q=태그12"]}><TagsPage /><Elsewhere /></MemoryRouter>);
    const input = screen.getByRole("searchbox") as HTMLInputElement;
    for (const value of ["태", "태그", "태그1", "태그129"]) fireEvent.change(input, { target: { value } });
    expect(input.value).toBe("태그129");
    fireEvent.click(screen.getByRole("button", { name: "바깥 주소" }));
    expect(input.value).toBe("태그005");
    expect(screen.getByRole("status").textContent).toContain("1개 태그 중 1개 표시");
  });

  it("찾는 칸은 이름표 안에서 열고, 닫으면 찾는 말도 함께 지운다", async () => {
    render(<MemoryRouter initialEntries={["/tags"]}><TagsPage /></MemoryRouter>);
    expect(screen.queryByRole("searchbox")).toBeNull();
    fireEvent.keyDown(screen.getByRole("button", { name: "태그 정렬·찾기: 인기순" }), { key: "Enter" });
    fireEvent.click(screen.getByRole("menuitem", { name: "태그 찾기" }));
    const input = await screen.findByRole("searchbox", { name: "태그 검색" });
    await waitFor(() => expect(document.activeElement).toBe(input));
    fireEvent.change(input, { target: { value: "태그129" } });
    expect(screen.getByRole("status").textContent).toContain("1개 태그 중 1개 표시");
    fireEvent.click(screen.getByRole("button", { name: "태그 찾기 닫기" }));
    expect(screen.queryByRole("searchbox")).toBeNull();
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "태그 정렬·찾기: 인기순" }));
    expect(screen.getByRole("status").textContent).toContain("130개 태그 중 10개 표시");
  });
});


it("태그 결과와 URL 필터는 본문에 두고 긴 탐색 안내를 명시 보조 영역에 둔다", () => {
  render(<MemoryRouter initialEntries={["/tags?q=%ED%83%9C%EA%B7%B812&sort=name"]}><TagsPage /></MemoryRouter>);
  const results = screen.getByRole("list", { name: "태그 목록" });
  const summary = screen.getByText("태그 탐색 안내", { selector: "summary strong" }).closest("summary");
  if (!summary) throw new Error("태그 탐색 안내 누락");
  expect(results.closest("details")).toBeNull();
  expect(results.compareDocumentPosition(summary) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  expect(summary.closest("details")?.open).toBe(false);
  fireEvent.click(summary);
  expect(summary.closest("details")?.open).toBe(true);
  expect((screen.getByRole("searchbox") as HTMLInputElement).value).toBe("태그12");
});
