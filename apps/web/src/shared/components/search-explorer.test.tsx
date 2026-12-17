// @vitest-environment jsdom
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter, useLocation } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import { SearchExplorer } from "./search-explorer";

vi.mock("@/shared/lib/i18n", () => ({
  useT: () => (key: string) => key === "search.explorer.filterShow" ? "결과 보기" : key,
  // search-explorer가 side-effect로 평가하는 search-i18n.ts가 모듈 스코프에서 호출한다.
  registerI18nLocaleEntries: (_locale: string, _entries: Readonly<Record<string, string>>) => undefined,
  registerI18nEnglishSourceEntries: (_entries: Readonly<Record<string, string>>) => undefined,
}));

vi.mock("@/shared/lib/store", () => ({
  useApp: (selector: (state: Record<string, unknown>) => unknown) => selector({
    recentSearches: [],
    addRecentSearch: vi.fn(),
    removeRecentSearch: vi.fn(),
    clearRecentSearches: vi.fn(),
  }),
  useSavedTitleIds: () => new Set<string>(),
}));

vi.mock("@/platform/use-paginated-search", () => ({
  usePaginatedSearch: () => ({
    items: [],
    total: 0,
    data: { typeCount: { webtoon: 0, webnovel: 0 }, topTags: [], catalog: null },
    loading: false,
    loadingMore: false,
    failed: false,
    moreFailed: false,
    hasMore: false,
    loadMore: vi.fn(),
  }),
}));

function LocationProbe() {
  const location = useLocation();
  return <output aria-label="location">{location.pathname}{location.search}</output>;
}

afterEach(() => {
  document.body.style.overflow = "";
  vi.restoreAllMocks();
});

describe("SearchExplorer", () => {
  it("검색 전용 배치에서 입력을 필터 앞에 두고 접힌 조건 값을 보존한다", async () => {
    const { container, unmount } = render(<MemoryRouter initialEntries={["/search?platforms=naver-webtoon&q=판타지"]}><SearchExplorer fullWidthQuery /><LocationProbe /></MemoryRouter>);
    const section = container.querySelector("section");
    const field = container.querySelector("[data-search-query-field]");
    expect(section?.firstElementChild).toBe(field);
    expect(screen.getAllByRole("searchbox")).toHaveLength(1);
    const groups = container.querySelectorAll<HTMLDetailsElement>("details.search-facet-group");
    expect(groups).toHaveLength(9);
    expect([...groups].map((group) => group.open)).toEqual([true, true, false, false, false, false, false, false, false]);
    groups[5].open = true;
    fireEvent(groups[5], new Event("toggle"));
    groups[5].open = false;
    fireEvent(groups[5], new Event("toggle"));
    expect(screen.getByLabelText("location").textContent).toContain("platforms=naver-webtoon");
    expect((screen.getByRole("searchbox") as HTMLInputElement).value).toBe("판타지");
    unmount();
  });

  it("검색어 지우기 후 입력에 초점을 돌리고, 한글 조합 중 Escape는 검색어를 남긴다", () => {
    render(<MemoryRouter initialEntries={["/search?q=판타지"]}><SearchExplorer /></MemoryRouter>);
    const input = screen.getByRole("searchbox") as HTMLInputElement;
    fireEvent.keyDown(input, { key: "Escape", isComposing: true });
    expect(input.value).toBe("판타지");
    const field = input.closest<HTMLElement>("[data-search-query-field]");
    if (!field) throw new Error("검색 입력 영역이 없습니다.");
    fireEvent.click(within(field).getByRole("button", { name: "search.explorer.search.clear" }));
    expect(input.value).toBe("");
    expect(document.activeElement).toBe(input);
    fireEvent.change(input, { target: { value: "로맨스" } });
    fireEvent.keyDown(input, { key: "Escape" });
    expect(input.value).toBe("");
  });

  it("uses a focus-contained mobile filter sheet and writes filters to the URL", async () => {
    const { container, unmount } = render(
      <MemoryRouter initialEntries={["/search?genres=%ED%8C%90%ED%83%80%EC%A7%80"]}>
        <SearchExplorer />
        <LocationProbe />
      </MemoryRouter>,
    );

    const openFilters = screen.getByRole("button", {
      name: /^search\.explorer\.filter\d*$/,
    });
    openFilters.focus();
    fireEvent.click(openFilters);

    const dialog = screen.getByRole("dialog", {
      name: "search.explorer.filter",
    });
    expect(dialog).not.toBeNull();
    // SiteShell isolates route content below its fixed mobile navigation. The sheet
    // must escape that stacking context so its bottom action receives real touches.
    expect(container.contains(dialog)).toBe(false);
    expect(document.body.contains(dialog)).toBe(true);
    expect(document.body.style.overflow).toBe("hidden");

    fireEvent.click(within(dialog).getByRole("button", {
      name: "search.explorer.type.webtoon",
    }));
    await waitFor(() => {
      expect(screen.getByLabelText("location").textContent).toContain("types=webtoon");
      expect(screen.getByLabelText("location").textContent).toContain("genres=");
    });

    fireEvent.keyDown(window, { key: "Escape" });
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(document.body.style.overflow).toBe("");
    expect(document.activeElement).toBe(openFilters);

    fireEvent.click(openFilters);
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "결과 보기" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(document.activeElement).toBe(openFilters);

    fireEvent.click(openFilters);
    unmount();
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(document.body.style.overflow).toBe("");
  });
});
