// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter, useLocation, useNavigate } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ReactNode } from "react";
import { DiscoverHubPage } from "./DiscoverHubPage";
import { genreArt } from "@/shared/lib/genre-art";
import { useApp } from "@/shared/lib/store";
import { GENRES } from "@/shared/lib/taxonomy";
import { DISCOVER_SERIALIZATION_TRACKS } from "@/shared/navigation/webtoon-platform-router-ux-model";

const resource = vi.hoisted(() => ({ read: vi.fn(), reload: vi.fn(), memory: vi.fn() }));
vi.mock("@/platform/use-api-resource", () => ({ useApiResource: resource.read }));
vi.mock("@/shared/seo/use-document-title", () => ({ useDocumentTitle: vi.fn() }));
vi.mock("@/shared/lib/i18n-bilingual-copy", () => ({ useBilingual: () => (ko: string) => ko }));
vi.mock("@/shared/components/page-entrance/PageEntrance", () => ({ PageEntrance: ({ children }: { children: ReactNode }) => <div>{children}</div> }));
vi.mock("@/shared/components/stagger-reveal", () => ({ StaggerReveal: ({ children }: { children: ReactNode }) => <div>{children}</div> }));
vi.mock("@/shared/components/site-contextual-subnav", () => ({ SiteContextualSubNav: () => <nav aria-label="보조 탐색" /> }));
vi.mock("@/shared/components/site-experience/SiteArtSurfaceSpotlight", () => ({ SiteArtSurfaceSpotlight: () => <div data-testid="guide-art" /> }));
vi.mock("@/shared/navigation/router-link", () => ({
  default: ({
    href,
    children,
    replace: _replace,
    prefetch: _prefetch,
    scroll: _scroll,
    viewTransition: _viewTransition,
    ...props
  }: {
    href: string;
    children: ReactNode;
    replace?: boolean;
    prefetch?: boolean;
    scroll?: boolean;
    viewTransition?: boolean;
  }) => <a href={href} {...props}>{children}</a>,
}));
vi.mock("@/shared/components/section", () => ({
  Container: ({ children }: { children: ReactNode }) => <main>{children}</main>,
  Section: ({ children, title }: { children: ReactNode; title: string }) => <section><h2>{title}</h2>{children}</section>,
}));
vi.mock("./DiscoverRecentShelf", () => ({ DiscoverRecentShelf: () => <section data-testid="recent-history" /> }));
vi.mock("./memory-finder/MemoryFinderSection", () => ({ MemoryFinderSection: () => { resource.memory(); return <p>기억 찾기 열림</p>; } }));
vi.mock("./DiscoverShelves", () => ({
  DiscoverShelves: ({ snapshot, loading, error, onRetry }: { snapshot: object | null; loading: boolean; error: string | null; onRetry: () => void }) =>
    snapshot ? <p>실제 작품 레일</p> : error ? <button onClick={onRetry}>추천 재시도</button> : loading ? <p>작품 로딩</p> : null,
}));

const empty = { topRated: [], waitFree: [], newest: [], todayDay: "fri", todayReleases: [], genres: [], stats: { titles: 60229, platforms: 20, genres: 18 }, generatedAt: "2026-09-30T16:49:46.858Z" };
function Probe() { const location = useLocation(); return <output data-testid="location">{location.pathname + location.search}</output>; }
function page() { return render(<MemoryRouter initialEntries={["/discover"]}><DiscoverHubPage /><Probe /></MemoryRouter>); }
beforeEach(() => { vi.clearAllMocks(); resource.read.mockReturnValue({ data: null, loading: false, error: "offline", reload: resource.reload }); });
afterEach(() => {
  cleanup();
  useApp.setState({ recentlyViewed: [] });
});

describe("탐색 허브 작품 우선 배치", () => {
  it("장면 안내 대신 더보기에서 내 이야기 시작으로 곧바로 이동한다", () => {
    page();
    expect(document.getElementById("discover-story-guide")).toBeNull();
    fireEvent.keyDown(screen.getByRole("button", { name: "더보기" }), { key: "Enter" });
    expect(screen.getByRole("menuitem", { name: "3컷 시작" }).getAttribute("href")).toBe("/create?intent=my-story");
  });

  it.each([
    ["loading", null, true, null, "loading"],
    ["error", null, false, "offline", null],
    ["empty", empty, false, null, null],
    ["success", { ...empty, spotlight: { id: "qa-lead", slug: "qa-lead", title: "대표작", type: "webtoon", genres: [] } }, false, null, "reel"],
  ])("%s 상태의 표지 자리와 읽기 순서를 보존한다", async (_label, data, loading, error, reelState) => {
    resource.read.mockReturnValue({ data, loading, error, reload: resource.reload });
    useApp.setState({ recentlyViewed: ["qa-recent"] });
    const { container } = page();
    const hero = container.querySelector(".discover-hub-hero");
    const search = screen.getByRole("search");
    expect(container.querySelector(".discover-hub-hero > header")?.contains(search)).toBe(true);
    const reel = container.querySelector(".discover-reel");
    if (reelState === null) {
      // 작품이 없으면 가짜 표지도 빈 자리도 두지 않고, 쪽 머리의 그림이 대신한다.
      expect(reel).toBeNull();
      expect(screen.getByRole("heading", { level: 1 }).closest("header")?.querySelector("img, video")).not.toBeNull();
    } else {
      expect(reel?.getAttribute("data-state") ?? "reel").toBe(reelState);
      expect(hero?.contains(reel)).toBe(true);
      expect(search.compareDocumentPosition(reel as Node) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
      if (reelState === "reel") {
        expect(within(reel as HTMLElement).getByRole("link", { name: "대표작" }).getAttribute("href")).toBe("/title/qa-lead");
      } else {
        expect(within(reel as HTMLElement).queryByRole("link")).toBeNull();
      }
    }
    fireEvent.click(screen.getByText("탐색 도구"));
    await act(() => vi.dynamicImportSettled());
    const summary = await screen.findByRole("group", { name: "공개 카탈로그 요약" });
    expect(search.compareDocumentPosition(summary) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(hero?.contains(summary)).toBe(false);
    const recent = await screen.findByTestId("recent-history");
    expect(hero?.contains(recent)).toBe(true);
    expect((reel ?? search).compareDocumentPosition(recent) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    const shelves = container.querySelector(".discover-hub-shelves");
    expect(shelves).toBeTruthy();
    if (hero && shelves) expect(hero.compareDocumentPosition(shelves) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("기록이 있을 때만 최근 작품을 열고 비우면 같은 화면에서 거둔다", async () => {
    useApp.setState({ recentlyViewed: [] });
    page();
    await vi.dynamicImportSettled();
    expect(screen.queryByTestId("recent-history")).toBeNull();
    act(() => useApp.setState({ recentlyViewed: ["first"] }));
    expect(await screen.findByTestId("recent-history")).toBeTruthy();
    act(() => useApp.setState({ recentlyViewed: [] }));
    expect(screen.queryByTestId("recent-history")).toBeNull();
    expect(screen.getByRole("searchbox")).toBeTruthy();
  });

  it("검색과 API 실패가 연재 트랙보다 먼저 나오고 재시도를 보존한다", async () => {
    page();
    const retry = await screen.findByRole("button", { name: "추천 재시도" });
    const preview = screen.getByRole("group", { name: "예시 웹툰 미리보기" });
    expect(retry.compareDocumentPosition(preview) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(preview.querySelector("img")).toBeNull();
    expect(screen.queryByTestId("discover-taste-onboarding-prompt")).toBeNull();
    expect(screen.queryByRole("group", { name: "지금 기분 선택" })).toBeNull();
    expect(screen.getByRole("search").compareDocumentPosition(retry) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    fireEvent.click(screen.getByText("탐색 도구"));
    expect(retry.compareDocumentPosition(await screen.findByRole("tablist")) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    fireEvent.click(retry);
    expect(resource.reload).toHaveBeenCalledTimes(1);
    expect(screen.queryByTestId("discover-cover-reel")).toBeNull();
    expect(screen.getByText("카탈로그 요약을 지금은 확인할 수 없어요.")).toBeTruthy();
    expect(screen.queryByText("60,229")).toBeNull();
  });
  it.each([["  달 & 별  ", "/search?q=" + encodeURIComponent("달 & 별")], ["   ", "/search"]])("검색값 %s 의 경로를 보존한다", (query, target) => {
    page();
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: query } });
    fireEvent.submit(screen.getByRole("search"));
    expect(screen.getByTestId("location").textContent).toBe(target);
  });
  it("로딩과 빈 스냅샷을 구분하고 출처와 정확한 수치를 유지한다", async () => {
    resource.read.mockReturnValue({ data: null, loading: true, error: null, reload: resource.reload });
    const view = page();
    expect(await screen.findByText("작품 로딩")).toBeTruthy();
    expect(screen.getByRole("status", { name: "작품을 불러오는 중" }).getAttribute("aria-busy")).toBe("true");
    resource.read.mockReturnValue({ data: empty, loading: false, error: null, reload: resource.reload });
    view.rerender(<MemoryRouter><DiscoverHubPage /></MemoryRouter>);
    expect(screen.queryByRole("status", { name: "작품을 불러오는 중" })).toBeNull();
    expect(document.querySelector(".discover-reel")).toBeNull();
    fireEvent.click(screen.getByText("탐색 도구"));
    expect(await screen.findByText("60,229")).toBeTruthy();
    expect(screen.getByRole("link", { name: "데이터 출처" }).getAttribute("href")).toBe("/about/data");
    expect(screen.getByRole("group", { name: "공개 카탈로그 요약" }).textContent).toContain("2026");
  });
  it("보조 도구를 열었다 닫아도 모든 목적지와 빠른 조건을 보존한다", async () => {
    const { container } = page();
    const bottomTools = screen.getByTestId("discover-bottom-tools");
    expect(bottomTools.querySelectorAll("details")).toHaveLength(3);
    expect(bottomTools.querySelectorAll("details details")).toHaveLength(0);
    const tools = screen.getByText("탐색 도구").closest("details");
    expect(tools?.open).toBe(false);
    expect(screen.queryByTestId("guide-art")).toBeNull();
    fireEvent.click(screen.getByText("탐색 도구"));
    expect((await screen.findByTestId("guide-art")).closest("details")?.open).toBe(true);
    fireEvent.click(screen.getByText("탐색 도구"));
    for (const route of ["/search", "/explore", "/recommend", "/ranking", "/random", "/compare", "/library", "/cuts", "/character-chat", "/community", "/research", "/create", "/explore?status=ongoing&sort=popular", "/explore?status=completed&sort=popular", "/explore?minRating=4.5&sort=rating"]) {
      expect(Array.from(container.querySelectorAll("a")).some((a) => a.getAttribute("href") === route), route).toBe(true);
    }
    expect(screen.getByRole("button", { name: "더보기" }).closest("details")).toBeNull();
    expect(screen.getByTestId("guide-art").closest("details")).toBe(tools);
    // 요일별은 줄에서 빠져 더보기에서 닿는다.
    fireEvent.keyDown(screen.getByRole("button", { name: "더보기" }), { key: "Enter" });
    expect(screen.getByRole("menuitem", { name: "요일별" }).getAttribute("href")).toBe("/calendar");
    fireEvent.keyDown(document.activeElement ?? document.body, { key: "Escape" });
    expect(screen.getByTestId("guide-art").closest("details")?.open).toBe(false);
    // 머리말 위 작은 머리말·절차 상자 없이 제목 하나만 남는다.
    expect(screen.queryByTestId("vibrant-page-banner-discover")).toBeNull();
    const headings = screen.getAllByRole("heading", { level: 1 });
    expect(headings).toHaveLength(1);
    expect((headings[0].textContent ?? "").length).toBeLessThanOrEqual(10);
  });
  it("장르 바로가기는 접힘 영역 안에 그림 한 줄로 두고 보조 도구를 열거나 닫아도 전체 장르로 갈 수 있다", () => {
    page();
    const disclosure = screen.getByText("탐색 도구").closest("details");
    const genreDisclosure = screen.getByText("장르별로 찾기").closest("details");
    if (!disclosure || !genreDisclosure) throw new Error("탐색 도구 또는 장르 접기가 없습니다.");
    expect(disclosure.open).toBe(false);
    expect(genreDisclosure.open).toBe(false);
    expect(screen.queryByRole("navigation", { name: "장르로 바로 찾기" })).toBeNull();
    genreDisclosure.open = true;
    fireEvent(genreDisclosure, new Event("toggle"));
    const genres = screen.getByRole("navigation", { name: "장르로 바로 찾기" });
    expect(genres.closest("details")).toBe(genreDisclosure);
    expect(genres.closest(".discover-hub-hero")).toBeNull();
    const pictures = within(genres).getByRole("group", { name: "장르" });
    expect(within(pictures).getAllByRole("link")).toHaveLength(4);
    for (const link of within(pictures).getAllByRole("link")) {
      expect(link.getAttribute("href")).toBe(`/explore?genre=${encodeURIComponent(link.textContent ?? "")}`);
      expect(link.querySelector("img")?.getAttribute("src")).toBe(genreArt(link.textContent ?? ""));
    }
    // 나머지 장르는 더보기로 편다.
    const expandGenres = within(genres).getByRole("button", { name: "장르 더보기" });
    expect(expandGenres.classList.contains("min-w-11")).toBe(true);
    expect(expandGenres.classList.contains("min-h-11")).toBe(true);
    fireEvent.click(expandGenres);
    expect(within(pictures).getAllByRole("link").map((link) => link.textContent)).toEqual([...GENRES]);
    fireEvent.click(within(genres).getByRole("button", { name: "장르 접기" }));
    expect(within(pictures).getAllByRole("link")).toHaveLength(4);
    // 전체 장르로 가는 길은 머리의 더보기 하나다.
    expect(within(genres).queryByRole("link", { name: "전체" })).toBeNull();
    for (const open of [true, false]) {
      fireEvent.click(screen.getByText("탐색 도구"));
      expect(disclosure.open).toBe(open);
      expect(screen.getByRole("navigation", { name: "장르로 바로 찾기" })).toBe(genres);
      fireEvent.keyDown(screen.getByRole("button", { name: "더보기" }), { key: "Enter" });
      expect(screen.getByRole("menuitem", { name: "장르·조건" }).getAttribute("href")).toBe("/explore");
      fireEvent.keyDown(document.activeElement ?? document.body, { key: "Escape" });
    }
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "달" } });
    const clear = screen.getByRole("button", { name: "검색어 지우기" });
    expect(clear.className).toContain("discover-hub-search-clear");
    fireEvent.click(clear);
    expect((screen.getByRole("searchbox") as HTMLInputElement).value).toBe("");
  });
  it("도구를 처음 연 뒤 연재 방식의 키보드와 원본 목적지를 유지한다", async () => {
    page();
    expect(screen.queryByTestId("discover-30s-guide")).toBeNull();
    fireEvent.click(screen.getByText("탐색 도구"));
    const tabs = await screen.findAllByRole("tab");
    expect(tabs[0].tabIndex).toBe(0);
    expect(screen.getByRole("tablist").className).toBe("discover-hub-track-tabs");
    expect(tabs.map((tab) => tab.textContent)).toEqual(["전체", "정기 연재", "자유 연재", "기다리면 무료", "짧은 영상"]);
    expect(tabs.map((tab) => tab.getAttribute("aria-label"))).toEqual(DISCOVER_SERIALIZATION_TRACKS.map((track) => expect.stringContaining(track.label)));
    for (const tab of tabs) expect(tab.getAttribute("aria-label")).toContain(tab.textContent);
    fireEvent.keyDown(tabs[0], { key: "End" });
    expect(tabs[tabs.length - 1].getAttribute("aria-selected")).toBe("true");
    expect(document.activeElement).toBe(tabs[tabs.length - 1]);
    for (const [index, track] of DISCOVER_SERIALIZATION_TRACKS.entries()) {
      fireEvent.click(tabs[index]);
      const panel = screen.getByRole("tabpanel");
      expect(within(panel).getAllByRole("link").map((a) => a.getAttribute("href"))).toEqual([track.primaryRoute, track.secondaryRoute]);
      expect(panel.getAttribute("aria-labelledby")).toBe(tabs[index].id);
    }
    fireEvent.click(screen.getByText("탐색 도구"));
    fireEvent.click(screen.getByText("탐색 도구"));
    expect(screen.getAllByRole("tab").at(-1)).toBe(tabs.at(-1));
    expect(tabs.at(-1)?.getAttribute("aria-selected")).toBe("true");
  });
  it("검색·조건은 바로 보이고 보조 정보를 펼쳐도 입력과 초점을 빼앗지 않는다", async () => {
    page();
    expect(screen.queryByTestId("discover-facet-tab-strip")).toBeNull();
    expect(document.querySelector('a[href="/create"]')).toBeNull();
    const field = screen.getByRole("searchbox") as HTMLInputElement;
    expect(field.closest("details")).toBeNull();
    expect(screen.getByRole("button", { name: "더보기" }).closest("details")).toBeNull();
    fireEvent.change(field, { target: { value: "작성 중인 검색어" } });
    for (const label of ["기억으로 찾기", "탐색 도구"]) {
      const summary = screen.getByText(label).closest("summary");
      const details = summary?.closest("details");
      expect(details?.open).toBe(false);
      expect(summary).not.toBeNull();
      if (!summary || !details) throw new Error("보조 정보 접기가 없습니다.");
      summary.focus();
      fireEvent.click(summary);
      expect(details.open).toBe(true);
      if (label === "탐색 도구") {
        await screen.findByTestId("guide-art");
        expect(document.querySelector('a[href="/create"]')?.closest("details")).toBe(details);
      }
      fireEvent.click(summary);
      expect(details.open).toBe(false);
      expect(document.activeElement).toBe(summary);
      expect(screen.getByRole("searchbox")).toBe(field);
      expect(field.value).toBe("작성 중인 검색어");
    }
  });

  it("기억 찾기는 최초로 펼칠 때만 렌더한다", async () => {
    page();
    expect(resource.memory).not.toHaveBeenCalled();
    const disclosure = screen.getByText("기억으로 찾기").closest("details");
    expect(disclosure).toBeTruthy();
    if (disclosure) { disclosure.open = true; fireEvent(disclosure, new Event("toggle")); }
    await waitFor(() => expect(resource.memory).toHaveBeenCalled());
  });
  it("목적지 줄 없이 더보기 하나에서 네 목적지와 3컷 시작으로 이동한다", () => {
    const { container } = page();
    expect(screen.queryByRole("navigation", { name: "작품 탐색 목적" })).toBeNull();
    expect(screen.queryByTestId("discover-top-create-bridge")).toBeNull();
    fireEvent.keyDown(screen.getByRole("button", { name: "더보기" }), { key: "Enter" });
    expect(screen.getAllByRole("menuitem").map((a) => [a.textContent, a.getAttribute("href")])).toEqual([
      ["장르·조건", "/explore"], ["인기", "/ranking"], ["요일별", "/calendar"], ["검색", "/search"], ["3컷 시작", "/create?intent=my-story"],
      ["소개·소리·숫자", null],
    ]);
    fireEvent.keyDown(document.activeElement ?? document.body, { key: "Escape" });
    expect(container.querySelectorAll('.discover-hub-hero [data-slot="genre-pictures"]')).toHaveLength(0);
    expect(screen.getByText("장르별로 찾기").closest("details")?.open).toBe(false);
    expect(screen.getByText("탐색 도구").closest("details")?.open).toBe(false);
    expect(container.querySelector(".discover-hub-genres")).toBeNull();
    // 1차 검색 행동 단추는 첫 화면에 바로 보인다.
    expect(screen.getByRole("button", { name: "작품 검색" }).closest("details")).toBeNull();
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "달" } });
    expect(screen.getByRole("button", { name: "작품 검색" }).closest("details")).toBeNull();
  });

  it("한글 조합 중 제출하지 않고 조합을 마친 검색어만 검색 페이지로 보낸다", () => {
    page();
    const input = screen.getByRole("searchbox");
    fireEvent.compositionStart(input);
    fireEvent.change(input, { target: { value: "달과 별" } });
    fireEvent.submit(screen.getByRole("search"));
    expect(screen.getByTestId("location").textContent).toBe("/discover");
    expect((input as HTMLInputElement).value).toBe("달과 별");
    fireEvent.compositionEnd(input, { target: { value: "달과 별" } });
    expect(screen.getByTestId("location").textContent).toBe("/discover?" + new URLSearchParams({ q: "달과 별" }).toString());
    fireEvent.submit(screen.getByRole("search"));
    expect(screen.getByTestId("location").textContent).toBe(`/search?q=${encodeURIComponent("달과 별")}`);
  });

  it("보조 영역을 열어도 반복 쿼리와 뒤로 가기 검색어를 보존한다", () => {
    function History() {
      const navigate = useNavigate();
      return <><button type="button" onClick={() => { void navigate("/discover?q=둘째&keep=one&keep=two"); }}>다음 검색어</button><button type="button" onClick={() => { void navigate(-1); }}>이전 검색어</button></>;
    }
    render(<MemoryRouter initialEntries={["/discover?q=첫째&keep=one&keep=two"]}><DiscoverHubPage /><History /><Probe /></MemoryRouter>);
    const input = screen.getByRole("searchbox") as HTMLInputElement;
    fireEvent.click(screen.getByText("탐색 도구"));
    fireEvent.change(input, { target: { value: "수정한 검색어" } });
    const current = new URL(screen.getByTestId("location").textContent ?? "", "https://example.test");
    expect(current.searchParams.getAll("keep")).toEqual(["one", "two"]);
    fireEvent.click(screen.getByRole("button", { name: "다음 검색어" }));
    expect(input.value).toBe("둘째");
    fireEvent.click(screen.getByRole("button", { name: "이전 검색어" }));
    expect(input.value).toBe("수정한 검색어");
    expect(screen.getByRole("searchbox")).toBe(input);
  });

});
