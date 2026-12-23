// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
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
  cleanup();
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
    // 조건 판은 닫힌 채 시작하고 필터 단추로 연다.
    expect(document.querySelector("details.search-facet-group")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /^search\.explorer\.filter\d*$/ }));
    const groups = document.querySelectorAll<HTMLDetailsElement>("details.search-facet-group");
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

  it("검색 전용 배치는 찾기 전에 장르 그림 네 칸만 보이고, 누르면 결과로 바뀐다", async () => {
    const { container } = render(<MemoryRouter initialEntries={["/search"]}><SearchExplorer fullWidthQuery /><LocationProbe /></MemoryRouter>);
    expect(container.querySelector("[data-search-results]")).toBeNull();
    const pictures = within(screen.getByRole("group", { name: "search.explorer.facet.genre" })).getAllByRole("button");
    expect(pictures).toHaveLength(4);
    for (const picture of pictures) expect(picture.querySelector("img")?.getAttribute("src")).toContain("/genres/");
    expect(container.querySelector<HTMLDetailsElement>("[data-search-start] details")?.open).toBe(false);
    fireEvent.click(pictures[0]);
    await waitFor(() => expect(screen.getByLabelText("location").textContent).toContain("genres="));
    expect(container.querySelector("[data-search-start]")).toBeNull();
    expect(container.querySelector("[data-search-results]")).not.toBeNull();
    // 켠 조건을 빼면 다시 첫 화면이다.
    fireEvent.click(screen.getByRole("button", { name: "search.explorer.token.remove" }));
    await waitFor(() => expect(container.querySelector("[data-search-start]")).not.toBeNull());
  });

  it("첫 화면의 접기에서 모든 작품 목록을 열고, 찜 조건은 필터 안에서 켠다", async () => {
    const { container } = render(<MemoryRouter initialEntries={["/search"]}><SearchExplorer fullWidthQuery /><LocationProbe /></MemoryRouter>);
    fireEvent.click(container.querySelector("[data-search-start] summary") as HTMLElement);
    fireEvent.click(screen.getByRole("button", { name: /모든 작품 보기|Browse all titles/ }));
    expect(container.querySelector("[data-search-results]")).not.toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "search.explorer.filter" }));
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "search.explorer.savedOnly", hidden: true }));
    await waitFor(() => expect(screen.getByLabelText("location").textContent).toContain("savedOnly=true"));
  });

  it("검색 전용 배치의 결과 위에는 정렬 이름표 하나만 두고 고른 정렬을 이름으로 보인다", async () => {
    const { container } = render(<MemoryRouter initialEntries={["/search?q=달&sort=rating"]}><SearchExplorer fullWidthQuery /><LocationProbe /></MemoryRouter>);
    const results = within(container.querySelector<HTMLElement>("[data-search-results]") as HTMLElement);
    const sort = results.getByRole("button", { name: "search.explorer.sort.label: search.explorer.sort.rating" });
    expect(sort.textContent).toBe("search.explorer.sort.rating");
    // 보기 전환·새로고침은 머리의 더보기로 옮겼다.
    expect(results.queryByRole("tab")).toBeNull();
    expect(screen.queryByRole("button", { name: "search.explorer.refresh" })).toBeNull();
    expect(screen.queryByRole("button", { name: "search.explorer.search.reload" })).toBeNull();
    fireEvent.keyDown(sort, { key: "Enter" });
    expect(screen.getAllByRole("menuitemcheckbox")).toHaveLength(8);
    fireEvent.click(screen.getByRole("menuitemcheckbox", { name: "search.explorer.sort.newest" }));
    await waitFor(() => expect(screen.getByLabelText("location").textContent).toContain("sort=newest"));
  });

  it("넓은 화면의 필터는 시트 대신 결과 옆에 열고 닫는 판이다", () => {
    vi.spyOn(window, "matchMedia").mockImplementation((query) => ({
      matches: query === "(min-width: 1100px)", media: query, onchange: null,
      addEventListener: vi.fn(), removeEventListener: vi.fn(), addListener: vi.fn(), removeListener: vi.fn(), dispatchEvent: () => false,
    }));
    render(<MemoryRouter initialEntries={["/search?q=달"]}><SearchExplorer fullWidthQuery /></MemoryRouter>);
    const trigger = screen.getByRole("button", { name: "search.explorer.filter" });
    expect(screen.queryByRole("complementary")).toBeNull();
    fireEvent.click(trigger);
    expect(screen.getByRole("complementary", { name: "search.explorer.filter" }).id).toBe(trigger.getAttribute("aria-controls"));
    expect(screen.queryByRole("dialog")).toBeNull();
    fireEvent.click(trigger);
    expect(screen.queryByRole("complementary")).toBeNull();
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
