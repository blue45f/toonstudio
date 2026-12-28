// @vitest-environment jsdom

import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter, useLocation, useNavigate } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useMarketResources } from "../hooks/use-market-resources";

import { MarketBrowsePage } from "./MarketBrowsePage";

import type { MarketResourcesPage } from "../hooks/use-market-resources";

import { useMediaQuery } from "@/shared/hooks/use-media-query";

import { CREATOR_MARKETPLACE_RESOURCE_QUERY_SEARCH_MAX_CHARACTERS } from "@/shared/lib/creator-marketplace-resource-contract";

vi.mock("../hooks/use-market-resources", () => ({
  useMarketResources: vi.fn(),
}));

vi.mock("../components/MarketResourceCard", () => ({
  MarketResourceCard: ({ record }: { record: { id: string } }) => (
    <div data-testid={`resource-${record.id}`} />
  ),
}));

vi.mock("@/shared/seo/use-document-title", () => ({
  useDocumentTitle: vi.fn(),
  useJsonLd: vi.fn(),
  useMetaDescription: vi.fn(),
  usePageSocialMeta: vi.fn(),
}));

vi.mock("@/shared/hooks/use-media-query", () => ({ useMediaQuery: vi.fn(() => false) }));
const useMobileQuery = vi.mocked(useMediaQuery);

const useResources = vi.mocked(useMarketResources);

function marketPage(overrides: Partial<MarketResourcesPage> = {}): MarketResourcesPage {
  return {
    items: [],
    loading: false,
    loadingMore: false,
    error: null,
    loadMoreError: null,
    hasMore: false,
    stale: false,
    staleSavedAt: null,
    loadMore: vi.fn(),
    reload: vi.fn(),
    ...overrides,
  };
}

function LocationProbe() {
  const location = useLocation();
  return <output aria-label="현재 검색 쿼리">{location.search}</output>;
}

function BackButton() {
  const navigate = useNavigate();
  return <button type="button" onClick={() => navigate(-1)}>뒤로</button>;
}

/** 종류 이름표를 열어 하나를 고른다. 폰(시트)과 넓은 화면(목록) 모두에서 쓴다. */
function pickFamily(name: string) {
  const strip = screen.getByTestId("market-work-family-strip");
  const trigger = within(strip).getByRole("button", { name: /^소재 종류: /u });
  if (vi.mocked(useMediaQuery)("")) {
    fireEvent.click(trigger);
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name }));
    return;
  }
  fireEvent.keyDown(trigger, { key: "Enter" });
  fireEvent.click(screen.getByRole("menuitemcheckbox", { name }));
}

function currentFamily() {
  return within(screen.getByTestId("market-work-family-strip"))
    .getByRole("button", { name: /^소재 종류: /u }).getAttribute("aria-label");
}

function openFilters() {
  const trigger = screen.getByRole("button", { name: /^필터(?:\s*\d+)?$/u });
  if (trigger.getAttribute("aria-expanded") !== "true") fireEvent.click(trigger);
  return trigger;
}

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.clearAllMocks();
});

beforeEach(() => {
  useMobileQuery.mockReturnValue(false);
  useResources.mockReturnValue(marketPage());
});

describe("MarketBrowsePage", () => {
  it.each(["3d-asset", "3d-preset"] as const)("%s에서 실제 포즈·배경·템플릿 제작 도구로 연결한다", (kind) => {
    render(
      <MemoryRouter initialEntries={[`/market/browse?kind=${kind}`]}>
        <MarketBrowsePage />
      </MemoryRouter>,
    );
    const tools = screen.getByRole("navigation", { name: "3D 제작 도구" });
    expect(within(tools).getByRole("link", { name: /^포즈·캐릭터/u }).getAttribute("href"))
      .toBe("/studio/poser");
    expect(within(tools).getByRole("link", { name: /^공간·배경/u }).getAttribute("href"))
      .toBe("/studio/bg3d");
    expect(within(tools).getByRole("link", { name: /^장면 템플릿/u }).getAttribute("href"))
      .toBe("/studio/templates");
  });

  it("브러시 탐색에는 3D 제작 도구를 표시하지 않는다", () => {
    render(
      <MemoryRouter initialEntries={["/market/browse?kind=brush"]}>
        <MarketBrowsePage />
      </MemoryRouter>,
    );
    expect(screen.queryByRole("navigation", { name: "3D 제작 도구" })).toBeNull();
  });


  it("빠른 조건과 보조 정렬을 바꿔도 검색어와 목록 배치는 그대로 둔다", () => {
    render(<MemoryRouter initialEntries={["/market/browse?q=ink&kind=brush&layout=list&displaySort=nameAsc"]}>
      <MarketBrowsePage /><LocationProbe />
    </MemoryRouter>);
    // 빠른 조건은 거르개 판 안에 있다.
    openFilters();
    const group = screen.getByRole("group", { name: "이용 조건 빠른 선택" });
    const commercial = within(group).getByRole("button", { name: "상업 이용 가능만" });
    expect(commercial.className).toContain("min-h-11");
    expect(commercial.className).toContain("[word-break:keep-all]");
    expect(commercial.getAttribute("aria-pressed")).toBe("false");
    fireEvent.click(commercial);
    fireEvent.click(within(group).getByRole("button", { name: "AI 미포함 공개" }));
    expect(commercial.getAttribute("aria-pressed")).toBe("true");
    expect(useResources).toHaveBeenLastCalledWith(expect.objectContaining({ commercial: true, containsAi: false, search: "ink" }));
    fireEvent.click(within(group).getByRole("button", { name: "보조 정렬 해제" }));
    fireEvent.click(commercial);
    expect(commercial.getAttribute("aria-pressed")).toBe("false");
    const params = new URLSearchParams(screen.getByLabelText("현재 검색 쿼리").textContent ?? "");
    expect(Object.fromEntries(params)).toEqual({ q: "ink", kind: "brush", layout: "list", containsAi: "false" });
  });

  it.each(["nameAsc", "nameDesc", "priceAsc", "priceDesc", "reviewCount", "helpfulCount"] as const)("검색어 없이도 %s 정렬을 전체 목록 요청에 전달한다", (sort) => {
    render(
      <MemoryRouter initialEntries={[`/market/browse?kind=3d-asset&license=cc0-1.0&sort=${sort}`]}>
        <MarketBrowsePage />
      </MemoryRouter>,
    );
    openFilters();
    expect(screen.getByRole<HTMLSelectElement>("combobox", { name: "정렬 기준" }).value).toBe(sort);
    expect(useResources).toHaveBeenLastCalledWith(expect.objectContaining({
      kind: "3d-asset", license: "cc0-1.0", sort, search: undefined,
    }));
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it.each(["nameDesc", "priceAsc", "priceDesc", "reviewCount", "helpfulCount"] as const)("전체 %s 정렬 선택은 화면 정렬을 해제하고 뒤로 가기에서 URL 조건을 복원한다", (sort) => {
    render(
      <MemoryRouter initialEntries={[
        "/market/browse?kind=3d-preset&sort=nameAsc",
        "/market/browse?kind=3d-asset&license=cc0-1.0&sort=newest&displaySort=nameAsc",
      ]} initialIndex={1}>
        <MarketBrowsePage />
        <LocationProbe />
        <BackButton />
      </MemoryRouter>,
    );
    openFilters();
    fireEvent.change(screen.getByRole("combobox", { name: "정렬 기준" }), {
      target: { value: sort },
    });
    expect(Object.fromEntries(new URLSearchParams(
      screen.getByLabelText("현재 검색 쿼리").textContent ?? "",
    ))).toEqual({ kind: "3d-asset", license: "cc0-1.0", sort });
    expect(useResources).toHaveBeenLastCalledWith(expect.objectContaining({
      kind: "3d-asset", license: "cc0-1.0", sort,
    }));

    fireEvent.click(screen.getByRole("button", { name: "뒤로" }));
    expect(screen.getByRole<HTMLSelectElement>("combobox", { name: "정렬 기준" }).value).toBe("nameAsc");
    expect(useResources).toHaveBeenLastCalledWith(expect.objectContaining({
      kind: "3d-preset", sort: "nameAsc",
    }));
    expect(screen.getByLabelText("현재 검색 쿼리").textContent).toBe("?kind=3d-preset&sort=nameAsc");
  });

  it("검색어 지우기가 대기 중이어도 새로 선택한 이름 정렬을 유지한다", () => {
    vi.useFakeTimers();
    render(
      <MemoryRouter initialEntries={["/market/browse?q=seed&kind=3d-asset&sort=relevance"]}>
        <MarketBrowsePage />
        <LocationProbe />
      </MemoryRouter>,
    );
    fireEvent.change(screen.getByRole("searchbox", { name: "어떤 소재가 필요한가요?" }), {
      target: { value: "" },
    });
    openFilters();
    fireEvent.change(screen.getByRole("combobox", { name: "정렬 기준" }), {
      target: { value: "nameDesc" },
    });
    act(() => vi.advanceTimersByTime(350));
    expect(Object.fromEntries(new URLSearchParams(
      screen.getByLabelText("현재 검색 쿼리").textContent ?? "",
    ))).toEqual({ kind: "3d-asset", sort: "nameDesc" });
    expect(useResources).toHaveBeenLastCalledWith(expect.objectContaining({
      kind: "3d-asset", sort: "nameDesc", search: undefined,
    }));
  });

  it("clears relevance and pending input from the no-results reset action", () => {
    vi.useFakeTimers();
    render(
      <MemoryRouter initialEntries={["/market/browse?q=missing&sort=relevance&kind=brush"]}>
        <MarketBrowsePage />
        <LocationProbe />
      </MemoryRouter>
    );
    const search = screen.getByRole("searchbox", { name: "어떤 소재가 필요한가요?" }) as HTMLInputElement;
    fireEvent.change(search, { target: { value: "pending" } });
    fireEvent.click(screen.getByRole("button", { name: "검색어만 지우기" }));
    act(() => vi.advanceTimersByTime(350));
    expect(search.value).toBe("");
    expect(screen.getByLabelText("현재 검색 쿼리").textContent).toBe("?kind=brush");
    expect(screen.queryByRole("alert")).toBeNull();
    expect(useResources).toHaveBeenLastCalledWith(expect.objectContaining({
      kind: "brush", sort: "newest", search: undefined,
    }));
  });

  it("빈 결과에서 검색어를 바로 고쳐도 사용권과 소재 조건은 그대로 둔다", () => {
    render(
      <MemoryRouter initialEntries={["/market/browse?q=학교+배경&kind=brush&license=cc0-1.0"]}>
        <MarketBrowsePage />
        <LocationProbe />
      </MemoryRouter>
    );
    const empty = screen.getByRole("region", { name: "“학교 배경” 검색 결과가 없어요" });
    const search = screen.getByRole("searchbox", { name: "어떤 소재가 필요한가요?" });
    fireEvent.click(within(empty).getByRole("button", { name: "검색어 바꾸기" }));
    expect(document.activeElement).toBe(search);
    const url = () => Object.fromEntries(new URLSearchParams(screen.getByLabelText("현재 검색 쿼리").textContent ?? ""));
    expect(url()).toEqual({ q: "학교 배경", kind: "brush", license: "cc0-1.0" });
    fireEvent.click(within(empty).getByRole("button", { name: "검색어만 지우기" }));
    expect(url()).toEqual({ kind: "brush", license: "cc0-1.0" });
    expect(document.activeElement).toBe(search);
  });

  it("필터를 열고 초점을 옮기되 검색 조건을 자동으로 풀지 않는다", () => {
    render(
      <MemoryRouter initialEntries={["/market/browse?kind=brush&commercial=true"]}>
        <MarketBrowsePage />
        <LocationProbe />
      </MemoryRouter>
    );
    const empty = screen.getByRole("region", { name: "선택한 조건에 맞는 소재가 없어요" });
    fireEvent.click(within(empty).getByRole("button", { name: "조건 확인하기" }));
    const trigger = screen.getByRole("button", { name: /^필터(?:\s*\d+)?$/u });
    expect(document.activeElement).toBe(trigger);
    expect(trigger.getAttribute("aria-expanded")).toBe("true");
    expect(screen.getByLabelText("현재 검색 쿼리").textContent).toBe("?kind=brush&commercial=true");
    expect(within(empty).getByRole("link", { name: "기본 무료 소재 보기" }).getAttribute("href")).toBe("/studio/assets?view=essentials");
  });

  it("atomically clears the draft and URL without a pending debounce restoring filters", () => {
    vi.useFakeTimers();
    render(
      <MemoryRouter initialEntries={["/market/browse?q=seed&kind=brush"]}>
        <MarketBrowsePage />
        <LocationProbe />
      </MemoryRouter>
    );

    const search = screen.getByRole("searchbox", {
      name: "어떤 소재가 필요한가요?",
    }) as HTMLInputElement;
    fireEvent.change(search, { target: { value: "pending" } });
    fireEvent.click(screen.getByRole("button", { name: "조건 초기화" }));

    act(() => vi.advanceTimersByTime(350));
    expect(search.value).toBe("");
    expect(screen.getByLabelText("현재 검색 쿼리").textContent).toBe("");
  });

  it("syncs the draft from browser history and cancels the obsolete draft commit", () => {
    vi.useFakeTimers();
    render(
      <MemoryRouter
        initialEntries={["/market/browse?q=alpha", "/market/browse?q=alpha&kind=brush"]}
        initialIndex={1}
      >
        <MarketBrowsePage />
        <BackButton />
        <LocationProbe />
      </MemoryRouter>
    );

    const search = screen.getByRole("searchbox", {
      name: "어떤 소재가 필요한가요?",
    }) as HTMLInputElement;
    expect(search.value).toBe("alpha");
    fireEvent.change(search, { target: { value: "obsolete draft" } });
    fireEvent.click(screen.getByRole("button", { name: "뒤로" }));

    act(() => vi.advanceTimersByTime(350));
    expect(search.value).toBe("alpha");
    expect(screen.getByLabelText("현재 검색 쿼리").textContent).toBe("?q=alpha");
  });

  it("keeps baseline controls reachable and hides the native cancel button", () => {
    render(
      <MemoryRouter initialEntries={["/market/browse?q=ink&kind=brush&license=cc0-1.0"]}>
        <MarketBrowsePage />
        <LocationProbe />
      </MemoryRouter>
    );

    const search = screen.getByRole("searchbox", { name: "어떤 소재가 필요한가요?" });
    expect(search.getAttribute("maxlength")).toBe(String(
      CREATOR_MARKETPLACE_RESOURCE_QUERY_SEARCH_MAX_CHARACTERS
    ));
    expect(search.className).toContain("h-12");
    expect(search.className).toContain("[&::-webkit-search-cancel-button]:hidden");

    expect(screen.getByRole("button", { name: "검색어 지우기" }).className)
      .toContain("size-12");
    // 중복 <select aria-label="소재 종류 필터">를 제거하고 단일 MarketFamilyPicker로 통합한다.
    expect(screen.queryByRole("combobox", { name: "소재 종류 필터" })).toBeNull();
    const familyStrip = screen.getByTestId("market-work-family-strip");
    expect(familyStrip.closest("[data-market-filter-panel]")).toBeNull();
    expect(within(familyStrip).getAllByRole("button")).toHaveLength(1);
    expect(currentFamily()).toBe("소재 종류: 브러시");
    openFilters();
    expect(screen.queryByRole("button", { name: "브러시 필터 제거" })).toBeNull();
    expect(screen.getByRole("button", { name: "검색: “ink” 필터 제거" }).className)
      .toContain("min-h-12");
    expect(screen.getByRole("button", { name: "CC0 1.0 필터 제거" }).className)
      .toContain("min-h-12");
    expect(screen.getByRole("button", { name: "조건 초기화" }).className)
      .toContain("min-h-12");
    expect(screen.getByText(/현재/, { selector: "p[aria-live='polite']" }).textContent).toContain("현재 0개 표시");
    // 단일 작업군 선택기에서 다중 종류 작업군(3D)을 고르면 family=3d로 모든 하위 종류를 조회한다.
    pickFamily("3D");
    expect(Object.fromEntries(new URLSearchParams(screen.getByLabelText("현재 검색 쿼리").textContent ?? "")))
      .toEqual({ q: "ink", family: "3d", license: "cc0-1.0" });
    expect(useResources).toHaveBeenCalledWith(expect.objectContaining({ kind: "3d-asset", search: "ink", license: "cc0-1.0" }));
    expect(useResources).toHaveBeenCalledWith(expect.objectContaining({ kind: "3d-preset", search: "ink", license: "cc0-1.0" }));
    expect(currentFamily()).toBe("소재 종류: 3D");
    pickFamily("브러시");
    expect(Object.fromEntries(new URLSearchParams(screen.getByLabelText("현재 검색 쿼리").textContent ?? "")))
      .toEqual({ q: "ink", kind: "brush", license: "cc0-1.0" });
    expect(currentFamily()).toBe("소재 종류: 브러시");
  });

  it("merges an immediate submitted search and sort change without dropping the selected kind", () => {
    render(
      <MemoryRouter initialEntries={["/market/browse?kind=brush"]}>
        <MarketBrowsePage />
        <LocationProbe />
      </MemoryRouter>
    );

    const search = screen.getByRole("searchbox", {
      name: "어떤 소재가 필요한가요?",
    }) as HTMLInputElement;
    const form = search.closest("form");
    expect(form).not.toBeNull();

    openFilters();
    fireEvent.change(search, { target: { value: "잉크" } });
    act(() => {
      fireEvent.submit(form!);
      fireEvent.change(screen.getByRole("combobox", { name: "정렬 기준" }), {
        target: { value: "newest" },
      });
    });

    const params = new URLSearchParams(
      screen.getByLabelText("현재 검색 쿼리").textContent ?? "",
    );
    expect(Object.fromEntries(params)).toEqual({
      kind: "brush",
      q: "잉크",
      sort: "newest",
    });
    expect(useResources).toHaveBeenLastCalledWith(expect.objectContaining({
      kind: "brush",
      search: "잉크",
      sort: "newest",
    }));
  });

  it("uses relevance for search by default and keeps an explicit newest choice in the URL", () => {
    render(
      <MemoryRouter initialEntries={["/market/browse?q=ink"]}>
        <MarketBrowsePage />
        <LocationProbe />
      </MemoryRouter>
    );

    openFilters();
    const sort = screen.getByRole("combobox", { name: "정렬 기준" }) as HTMLSelectElement;
    expect(sort.value).toBe("relevance");
    expect(useResources).toHaveBeenLastCalledWith(
      expect.objectContaining({ search: "ink", sort: "relevance" })
    );

    fireEvent.change(sort, { target: { value: "newest" } });

    expect(screen.getByLabelText("현재 검색 쿼리").textContent).toContain("sort=newest");
    expect(useResources).toHaveBeenLastCalledWith(
      expect.objectContaining({ search: "ink", sort: "newest" })
    );
  });

  it("pauses a relevance URL without a search term until the invalid condition is removed", () => {
    render(
      <MemoryRouter initialEntries={["/market/browse?sort=relevance"]}>
        <MarketBrowsePage />
      </MemoryRouter>
    );

    expect(useResources).toHaveBeenLastCalledWith(null);
    expect(screen.getByRole("alert").textContent).toContain(
      "관련도순 정렬에는 올바른 검색어가 필요"
    );
  });

  it("uses a human-readable fallback instead of exposing a publisher UUID", () => {
    const publisherId = ["123e4567", "e89b", "42d3", "a456", "426614174210"].join("-");
    render(
      <MemoryRouter initialEntries={[`/market/browse?publisher=${publisherId}`]}>
        <MarketBrowsePage />
      </MemoryRouter>
    );

    const publisherFilter = screen.getByRole("button", {
      name: "배급자: 선택한 배급자 필터 제거",
    });
    expect(publisherFilter.textContent).toContain("선택한 배급자");
    expect(publisherFilter.textContent).not.toContain(publisherId);
  });

  it("pauses malformed publisher queries until the user removes them without auto-navigation", () => {
    render(
      <MemoryRouter initialEntries={["/market/browse?publisher=not-a-uuid"]}>
        <MarketBrowsePage />
        <LocationProbe />
      </MemoryRouter>
    );

    expect(useResources).toHaveBeenLastCalledWith(null);
    expect(screen.getByRole("alert").textContent).toContain("배급자 식별자 형식");
    expect(screen.getByLabelText("현재 검색 쿼리").textContent)
      .toBe("?publisher=not-a-uuid");
    expect(
      screen.queryByRole("button", { name: /배급자: .* 필터 제거/u })
    ).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "잘못된 조건 제거" }));
    expect(screen.getByLabelText("현재 검색 쿼리").textContent).toBe("");
    expect(useResources).toHaveBeenLastCalledWith(
      expect.objectContaining({ publisher: undefined })
    );
  });

  it("does not silently truncate an overlong URL search into different results", () => {
    const overlong = "q".repeat(
      CREATOR_MARKETPLACE_RESOURCE_QUERY_SEARCH_MAX_CHARACTERS + 1
    );
    render(
      <MemoryRouter initialEntries={[`/market/browse?q=${overlong}`]}>
        <MarketBrowsePage />
      </MemoryRouter>
    );

    const search = screen.getByRole("searchbox", {
      name: "어떤 소재가 필요한가요?",
    }) as HTMLInputElement;
    expect(search.value).toBe(overlong);
    expect(search.getAttribute("aria-invalid")).toBe("true");
    expect(useResources).toHaveBeenLastCalledWith(null);
    expect(screen.getByRole("alert").textContent).toContain("자동으로 자르지 않았어요");
  });

  it("announces browse skeleton loading while keeping placeholders decorative", () => {
    useResources.mockReturnValue(marketPage({ loading: true }));

    const { container } = render(
      <MemoryRouter initialEntries={["/market/browse"]}>
        <MarketBrowsePage />
      </MemoryRouter>
    );

    expect(screen.getByRole("status").textContent).toContain("탐색 결과를 불러오는 중");
    expect(container.querySelector("ul[aria-busy='true']")).toBeTruthy();
    expect(container.querySelectorAll("li[aria-hidden='true']")).toHaveLength(12);
  });

  it("renders a visible load-more failure and retries from the same action", () => {
    const loadMore = vi.fn();
    useResources.mockReturnValue(marketPage({
      hasMore: true,
      loadMoreError: "추가 리소스를 불러오지 못했어요.",
      loadMore,
    }));

    render(
      <MemoryRouter initialEntries={["/market/browse"]}>
        <MarketBrowsePage />
      </MemoryRouter>
    );

    expect(screen.getByRole("alert").textContent).toContain("추가 리소스를 불러오지 못했어요.");
    fireEvent.click(screen.getByRole("button", { name: "다시 시도" }));
    expect(loadMore).toHaveBeenCalledOnce();
  });

  it("auto-loads the next resource page when the infinite-scroll sentinel intersects and keeps the fallback button", () => {
    const callbacks: IntersectionObserverCallback[] = [];
    vi.stubGlobal(
      "IntersectionObserver",
      class {
        observe = vi.fn();
        disconnect = vi.fn();
        constructor(callback: IntersectionObserverCallback) {
          callbacks.push(callback);
        }
      },
    );
    const loadMore = vi.fn();
    useResources.mockReturnValue(marketPage({
      hasMore: true,
      loadMore,
    }));

    try {
      render(
        <MemoryRouter initialEntries={["/market/browse"]}>
          <MarketBrowsePage />
        </MemoryRouter>
      );

      expect(screen.getByRole("button", { name: "더 많은 리소스 불러오기" })).toBeTruthy();
      act(() => {
        callbacks.at(-1)?.([{ isIntersecting: true } as IntersectionObserverEntry], {} as IntersectionObserver);
      });
      expect(loadMore).toHaveBeenCalledTimes(1);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

describe("market discovery experience", () => {
  it("waits for Korean composition to finish before committing a search", () => {
    vi.useFakeTimers();
    render(<MemoryRouter initialEntries={["/market/browse?q=seed&kind=brush"]}><MarketBrowsePage /><LocationProbe /></MemoryRouter>);
    const input = screen.getByRole("searchbox", { name: "어떤 소재가 필요한가요?" });
    fireEvent.compositionStart(input);
    fireEvent.change(input, { target: { value: "잉" } });
    act(() => vi.advanceTimersByTime(400));
    expect(screen.getByLabelText("현재 검색 쿼리").textContent).toBe("?q=seed&kind=brush");
    fireEvent.compositionEnd(input, { target: { value: "잉크" } });
    act(() => vi.advanceTimersByTime(350));
    expect(useResources).toHaveBeenLastCalledWith(expect.objectContaining({ search: "잉크", kind: "brush" }));
  });

  it("preserves search and kind when changing URL-backed layouts", () => {
    render(<MemoryRouter initialEntries={["/market/browse?q=ink&kind=brush"]}><MarketBrowsePage /><LocationProbe /></MemoryRouter>);
    openFilters();
    fireEvent.click(screen.getByRole("button", { name: "목록 보기" }));
    const params = new URLSearchParams(screen.getByLabelText("현재 검색 쿼리").textContent ?? "");
    expect(Object.fromEntries(params)).toEqual({ q: "ink", kind: "brush", layout: "list" });
    expect(screen.getByRole("button", { name: "목록 보기" }).getAttribute("aria-pressed")).toBe("true");
    expect(useResources.mock.lastCall?.[0]).not.toHaveProperty("layout");
    fireEvent.click(screen.getByRole("button", { name: "카드 보기" }));
    expect(Object.fromEntries(new URLSearchParams(screen.getByLabelText("현재 검색 쿼리").textContent ?? "")))
      .toEqual({ q: "ink", kind: "brush", layout: "grid" });
  });

  it("removes the kind independently of search and license", () => {
    render(<MemoryRouter initialEntries={["/market/browse?q=ink&kind=brush&license=cc0-1.0"]}><MarketBrowsePage /><LocationProbe /></MemoryRouter>);
    fireEvent.click(screen.getByRole("button", { name: "종류: 브러시 필터 제거" }));
    const params = new URLSearchParams(screen.getByLabelText("현재 검색 쿼리").textContent ?? "");
    expect(Object.fromEntries(params)).toEqual({ q: "ink", license: "cc0-1.0" });
  });
});


it("빈 공개 마켓에서 가입 없는 기본 소재로 이동할 수 있다", () => {
  useResources.mockReturnValue(marketPage());
  render(<MemoryRouter><MarketBrowsePage /></MemoryRouter>);
  expect(screen.getByRole("link", { name: "기본 무료 소재 보기" }).getAttribute("href"))
    .toBe("/studio/assets?view=essentials");
});

it("마켓에 없는 무료 CC0 재료는 리서치 데스크의 3D 자료 검색으로 이어진다", () => {
  useResources.mockReturnValue(marketPage());
  render(<MemoryRouter><MarketBrowsePage /></MemoryRouter>);
  const more = screen.getByRole("button", { name: "더보기" });
  fireEvent.keyDown(more, { key: "Enter" });
  expect(screen.getByRole("menuitem", { name: "무료 CC0 재료 찾기" }).getAttribute("href")).toBe("/research/3d-assets");
  fireEvent.keyDown(screen.getByRole("menu"), { key: "Escape" });
  openFilters();
  expect(screen.getByLabelText("라이선스 필터")).toBeTruthy();
});

it("웹툰 제작 공정별 원클릭 프리셋 필터 바로 종류와 사용권 조건을 즉시 전환한다", () => {
  useResources.mockReturnValue(marketPage());
  render(
    <MemoryRouter initialEntries={["/market/browse"]}>
      <MarketBrowsePage />
      <LocationProbe />
    </MemoryRouter>,
  );

  openFilters();
  fireEvent.click(screen.getByText("자주 쓰는 조건으로 찾기"));
  const presetSection = screen.getByRole("region", { name: "웹툰 제작 공정별 원클릭 프리셋" });
  expect(presetSection).toBeTruthy();

  fireEvent.click(screen.getByRole("button", { name: "3D 배경·소품" }));
  expect(screen.getByLabelText("현재 검색 쿼리").textContent).toBe("?kind=3d-asset");

  fireEvent.click(screen.getByRole("button", { name: "3D 배경·연출 프리셋" }));
  expect(screen.getByLabelText("현재 검색 쿼리").textContent).toBe("?kind=3d-preset");

  fireEvent.click(screen.getByRole("button", { name: "무료/즉시 사용" }));
  expect(screen.getByLabelText("현재 검색 쿼리").textContent).toBe("?license=cc0-1.0");

  fireEvent.click(screen.getByRole("button", { name: "전체 공정" }));
  expect(screen.getByLabelText("현재 검색 쿼리").textContent).toBe("");
});

it("AI 미포함·상업 연재 허용·렌더러 서버 패싯과 필터 프리셋 저장을 URL 쿼리와 연동한다", () => {
  localStorage.clear();
  useResources.mockReturnValue(marketPage());
  render(
    <MemoryRouter initialEntries={["/market/browse"]}>
      <MarketBrowsePage />
      <LocationProbe />
    </MemoryRouter>,
  );

  openFilters();
  fireEvent.click(screen.getByText("상업 이용·호환 조건"));
  fireEvent.click(screen.getByRole("button", { name: "AI 미포함만" }));
  fireEvent.click(screen.getByRole("button", { name: "상업 연재 허용" }));
  fireEvent.click(screen.getByRole("button", { name: "Canvas 2D 호환" }));

  const params = new URLSearchParams(screen.getByLabelText("현재 검색 쿼리").textContent ?? "");
  expect(Object.fromEntries(params)).toEqual({
    containsAi: "false",
    commercial: "true",
    engine: "canvas2d",
  });
  expect(useResources).toHaveBeenLastCalledWith(
    expect.objectContaining({
      containsAi: false,
      commercial: true,
      engine: "canvas2d",
    }),
  );

  fireEvent.click(screen.getByRole("button", { name: "필터 프리셋 저장" }));
  fireEvent.click(screen.getByRole("button", { name: "조건 초기화" }));
  expect(screen.getByLabelText("현재 검색 쿼리").textContent).toBe("");

  fireEvent.click(screen.getByRole("button", { name: "No-AI · 상업허용 · 2D 캔버스" }));
  const restored = new URLSearchParams(screen.getByLabelText("현재 검색 쿼리").textContent ?? "");
  expect(Object.fromEntries(restored)).toEqual({
    containsAi: "false",
    commercial: "true",
    engine: "canvas2d",
  });
  localStorage.clear();
});




describe("소재 찾기의 기본·보조 작업 구분", () => {
  it("검색·종류·선택 조건을 먼저 보여주고 필터에서 이용 조건을 다시 찾을 수 있다", () => {
    const { container } = render(<MemoryRouter initialEntries={["/market/browse?q=ink&kind=brush&license=cc0-1.0"]}><MarketBrowsePage /></MemoryRouter>);
    const search = screen.getByRole("searchbox", { name: "어떤 소재가 필요한가요?" });
    expect(search.closest("details")).toBeNull();
    expect(screen.getByLabelText("어떤 소재가 필요한가요?")).toBe(search);
    expect(screen.queryByRole("combobox", { name: "소재 종류 필터" })).toBeNull();
    const familyStrip = screen.getByTestId("market-work-family-strip");
    expect(familyStrip.closest("details")).toBeNull();
    expect(currentFamily()).toBe("소재 종류: 브러시");
    expect(screen.queryByRole("combobox", { name: "라이선스 필터" })).toBeNull();
    const panel = container.querySelector<HTMLElement>("[data-market-filter-panel]");
    expect(panel?.hidden).toBe(true);
    expect(screen.getByLabelText("적용된 조건").closest("details")).toBeNull();
    const menus = container.querySelectorAll<HTMLDetailsElement>("[data-market-quick-filters], [data-market-advanced-filters], [data-market-subcategories]");
    expect(menus.length).toBeGreaterThanOrEqual(2);
    for (const menu of menus) expect(menu.open).toBe(false);
    // 정렬과 보기 전환은 필터 안에, 마켓의 다른 화면은 그림 위 이름표 하나에 있다.
    expect(screen.queryByRole("combobox", { name: "정렬 기준" })).toBeNull();
    const market = screen.getByRole("navigation", { name: "마켓" });
    expect(market.closest("header")).toBe(screen.getByRole("heading", { level: 1 }).closest("header"));
    expect(within(market).getAllByRole("button")).toHaveLength(1);
    const trigger = openFilters();
    const license = screen.getByRole<HTMLSelectElement>("combobox", { name: "라이선스 필터" });
    expect(license.value).toBe("cc0-1.0");
    expect(panel?.hidden).toBe(false);
    license.focus(); fireEvent.keyDown(license, { key: "Escape" });
    expect(panel?.hidden).toBe(true);
    expect(document.activeElement).toBe(trigger);
    expect(screen.getByLabelText("적용된 조건").closest("[data-market-filter-panel]")).toBeNull();
    expect(container.querySelector('[data-contextual-subnav="market-hub"]')).toBeNull();
    expect(screen.queryByRole("img", { name: /브랜드/u })).toBeNull();
  });

  it("마켓 메뉴의 원래 목적지를 찾을 수 있고 Escape 후 현재 입력과 초점을 보존한다", () => {
    const { container } = render(<MemoryRouter initialEntries={["/market/browse?q=ink&kind=brush"]}><MarketBrowsePage /><LocationProbe /></MemoryRouter>);
    expect(container.querySelector("[data-market-tools]")).toBeNull();
    const before = screen.getByLabelText("현재 검색 쿼리").textContent;
    const hrefs = new Set<string | null>();
    for (const name of ["찾아보기, 마켓", "더보기"]) {
      const trigger = screen.getByRole("button", { name });
      trigger.focus();
      fireEvent.keyDown(trigger, { key: "Enter" });
      const menu = screen.getByRole("menu", { name });
      for (const link of menu.querySelectorAll("a[href]")) hrefs.add(link.getAttribute("href"));
      fireEvent.keyDown(menu, { key: "Escape" });
      expect(screen.queryByRole("menu")).toBeNull();
    }
    for (const href of ["/market", "/market/browse", "/market/library", "/market/wishlist", "/market/seller", "/market/orders", "/studio/assets", "/studio/brushes", "/research", "/learn/paths/visual-finish", "/research/3d-assets"]) expect(hrefs.has(href), href).toBe(true);
    expect(screen.getByLabelText("현재 검색 쿼리").textContent).toBe(before);
    expect((screen.getByRole("searchbox", { name: "어떤 소재가 필요한가요?" }) as HTMLInputElement).value).toBe("ink");
  });

  it("고급 조건을 닫아도 선택한 상업 이용 조건과 제거 행동은 남는다", () => {
    const { container } = render(<MemoryRouter initialEntries={["/market/browse?commercial=true&kind=brush"]}><MarketBrowsePage /><LocationProbe /></MemoryRouter>);
    openFilters();
    const menu = container.querySelector<HTMLDetailsElement>("[data-market-advanced-filters]");
    const summary = menu?.querySelector("summary");
    if (!menu || !summary) throw new Error("상업 이용 조건이 필요합니다.");
    expect(menu.open).toBe(false);
    const applied = screen.getByLabelText("적용된 조건");
    expect(within(applied).getByRole("button", { name: /상업 연재 허용 필터 제거/u })).toBeTruthy();
    fireEvent.click(summary); fireEvent.click(summary);
    fireEvent.click(within(applied).getByRole("button", { name: /상업 연재 허용 필터 제거/u }));
    expect(new URLSearchParams(screen.getByLabelText("현재 검색 쿼리").textContent ?? "").get("commercial")).toBeNull();
    expect(menu.open).toBe(false);
  });
});


it("단일 작업군 선택기는 검색·사용권을 보존하고 다중 종류를 모두 조회한 뒤 전체 소재로 돌아갈 수 있다", () => {
  render(<MemoryRouter initialEntries={["/market/browse?q=ink&kind=brush&license=cc0-1.0"]}><MarketBrowsePage /><LocationProbe /></MemoryRouter>);
  pickFamily("3D");
  const selected = new URLSearchParams(screen.getByLabelText("현재 검색 쿼리").textContent ?? "");
  expect(selected.get("family")).toBe("3d"); expect(selected.get("kind")).toBeNull(); expect(selected.get("q")).toBe("ink"); expect(selected.get("license")).toBe("cc0-1.0");
  expect(useResources).toHaveBeenCalledWith(expect.objectContaining({ kind: "3d-asset" }));
  expect(useResources).toHaveBeenCalledWith(expect.objectContaining({ kind: "3d-preset" }));
  pickFamily("전체");
  const reset = new URLSearchParams(screen.getByLabelText("현재 검색 쿼리").textContent ?? "");
  expect(reset.get("family")).toBeNull(); expect(reset.get("kind")).toBeNull(); expect(reset.get("q")).toBe("ink"); expect(reset.get("license")).toBe("cc0-1.0");
});


describe("반응형 기본 보기와 명시적 선택", () => {
  it("모바일 기본 행 보기는 URL이나 서버 검색 계약을 새로 쓰지 않는다", () => {
    useMobileQuery.mockReturnValue(true);
    const { container } = render(<MemoryRouter initialEntries={["/market/browse?q=ink&license=cc0-1.0"]}><MarketBrowsePage /><LocationProbe /></MemoryRouter>);
    expect(container.querySelector(".market-browse-results--list")).toBeTruthy();
    openFilters();
    expect(screen.getByRole("button", { name: "목록 보기" }).getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByLabelText("현재 검색 쿼리").textContent).toBe("?q=ink&license=cc0-1.0");
    expect(useResources.mock.lastCall?.[0]).not.toHaveProperty("layout");
    expect(screen.getByRole("button", { name: "검색" }).getAttribute("type")).toBe("submit");
    // 찾기 단추는 글이 있을 때만 칸 안에 나온다.
    fireEvent.click(screen.getByRole("button", { name: "검색어 지우기" }));
    expect(screen.queryByRole("button", { name: "검색" })).toBeNull();
  });

  it.each([
    [true, "grid"], [false, "list"],
  ] as const)("기기 기본보다 명시 layout 선택을 우선한다 mobile=%s layout=%s", (mobile, layout) => {
    useMobileQuery.mockReturnValue(mobile);
    const { container } = render(<MemoryRouter initialEntries={[`/market/browse?q=ink&kind=brush&layout=${layout}`]}><MarketBrowsePage /><LocationProbe /></MemoryRouter>);
    expect(container.querySelector(`.market-browse-results--${layout}`)).toBeTruthy();
    openFilters();
    expect(screen.getByRole("button", { name: layout === "grid" ? "카드 보기" : "목록 보기" }).getAttribute("aria-pressed")).toBe("true");
    expect(new URLSearchParams(screen.getByLabelText("현재 검색 쿼리").textContent ?? "").get("layout")).toBe(layout);
  });

  it("모바일 보기 선택 후 검색 조건 변경과 Back에도 같은 명시 선택을 복원한다", () => {
    useMobileQuery.mockReturnValue(true);
    render(<MemoryRouter initialEntries={["/market/browse?q=old&layout=grid", "/market/browse?q=ink&kind=brush&layout=list"]}><MarketBrowsePage /><LocationProbe /><BackButton /></MemoryRouter>);
    pickFamily("3D");
    expect(new URLSearchParams(screen.getByLabelText("현재 검색 쿼리").textContent ?? "").get("layout")).toBe("list");
    fireEvent.click(screen.getByRole("button", { name: "뒤로" }));
    openFilters();
    expect(screen.getByRole("button", { name: "카드 보기" }).getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByLabelText("현재 검색 쿼리").textContent).toBe("?q=old&layout=grid");
  });

  it("1차 필터 줄에는 작업군 선택기와 필터 버튼만 두고 정렬·보기·세부 카테고리는 필터 안에 평탄하게 둔다", () => {
    const { container } = render(
      <MemoryRouter initialEntries={["/market/browse?kind=brush&license=cc0-1.0"]}>
        <MarketBrowsePage />
      </MemoryRouter>,
    );
    const primaryStrip = screen.getByTestId("market-primary-filter-strip");
    expect(within(primaryStrip).queryByRole("combobox", { name: "소재 종류 필터" })).toBeNull();
    expect(currentFamily()).toBe("소재 종류: 브러시");
    expect(within(primaryStrip).queryByRole("combobox")).toBeNull();
    const filterButton = within(primaryStrip).getByRole("button", { name: /^필터\s*2$/u });
    expect(filterButton.getAttribute("aria-expanded")).toBe("false");

    fireEvent.click(filterButton);
    const panel = container.querySelector<HTMLElement>("[data-market-filter-panel]");
    expect(panel?.hidden).toBe(false);
    expect(panel?.querySelector("[data-market-subcategories]")).toBeNull();
    expect(within(panel as HTMLElement).getByRole("heading", { name: /세부 카테고리/u })).toBeTruthy();
    expect(within(panel as HTMLElement).getByRole("combobox", { name: "정렬 기준" })).toBeTruthy();
    expect(within(panel as HTMLElement).getByRole("button", { name: "목록 보기" })).toBeTruthy();
    expect(panel?.querySelector("[data-market-tools]")).toBeNull();
  });

  it("다중 종류 family=3d 관련도순 정렬은 서버 순서를 유지하고, family 해제·표준 라이선스 통합·빈 결과 복구를 연동한다", () => {
    const assetPage = marketPage({
      items: [
        { id: "asset-rank-1", name: "1순위 3D 에셋", updatedAt: "2026-01-01T00:00:00Z", createdAt: "2026-01-01T00:00:00Z", tags: [], entries: [], publisher: { id: "p1", name: "작가", avatar: null } } as never,
        { id: "asset-rank-2", name: "2순위 3D 에셋", updatedAt: "2026-12-01T00:00:00Z", createdAt: "2026-12-01T00:00:00Z", tags: [], entries: [], publisher: { id: "p1", name: "작가", avatar: null } } as never,
      ],
    });
    const presetPage = marketPage({
      items: [
        { id: "preset-rank-1", name: "1순위 3D 프리셋", updatedAt: "2025-06-01T00:00:00Z", createdAt: "2025-06-01T00:00:00Z", tags: [], entries: [], publisher: { id: "p1", name: "작가", avatar: null } } as never,
      ],
    });
    const emptyPage = marketPage();
    useResources.mockImplementation((query) => {
      if (query?.kind === "3d-asset") return assetPage;
      if (query?.kind === "3d-preset") return presetPage;
      return emptyPage;
    });

    const { container } = render(
      <MemoryRouter initialEntries={["/market/browse?q=학교&family=3d&license=toonspectrum-standard"]}>
        <MarketBrowsePage />
        <LocationProbe />
      </MemoryRouter>,
    );

    const renderedIds = [...container.querySelectorAll("[data-testid^='resource-']")].map(
      (el) => el.getAttribute("data-testid"),
    );
    // Server relevance order preserved (older rank-1 items stay ahead of newer rank-2 item!).
    expect(renderedIds).toEqual([
      "resource-asset-rank-1",
      "resource-preset-rank-1",
      "resource-asset-rank-2",
    ]);

    openFilters();
    const licenseSelect = screen.getByRole<HTMLSelectElement>("combobox", { name: "라이선스 필터" });
    expect(licenseSelect.value).toBe("toonstudio-standard");
    expect(screen.getByText(/“3D” 분류\(3D 소재 · 3D 프리셋\)는 여러 종류를 함께 보여줘요/u)).toBeTruthy();

    // Empty result under family=3d offers 1-click relax-family recovery chip.
    cleanup();
    useResources.mockReturnValue(marketPage({ items: [] }));
    render(
      <MemoryRouter initialEntries={["/market/browse?family=3d"]}>
        <MarketBrowsePage />
        <LocationProbe />
      </MemoryRouter>,
    );
    fireEvent.click(screen.getByRole("button", { name: "3D 분류 제한 해제" }));
    expect(screen.getByLabelText("현재 검색 쿼리").textContent).toBe("");
  });
});
