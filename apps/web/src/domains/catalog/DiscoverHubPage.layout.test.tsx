// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter, useLocation, useNavigate } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ReactNode } from "react";
import { DiscoverHubPage } from "./DiscoverHubPage";
import { useApp } from "@/shared/lib/store";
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
vi.mock("./DiscoverSpotlight", () => ({ DiscoverSpotlight: ({ loading }: { loading: boolean }) => <div data-testid="spotlight">{loading ? "대표작 로딩" : "실제 대표작"}</div> }));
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
  it("기억에 남은 컷 안내에서 내 이야기 질문으로 곧바로 이동한다", async () => {
    page();
    const guide = document.getElementById("discover-story-guide");
    const details = guide?.closest("details");
    expect(details?.open).toBe(false);
    const disclosure = details?.querySelector("summary");
    if (!disclosure) throw new Error("장면 안내가 없습니다.");
    expect(disclosure.textContent).toContain("어떤 컷에서 손이 멈췄나요?");
    fireEvent.click(disclosure);
    const start = await screen.findByRole("link", { name: "내 이야기 시작하기" });
    expect(start.getAttribute("href")).toBe("/create?intent=my-story");
    expect(guide?.contains(start)).toBe(true);
  });

  it.each([
    ["loading", null, true, null, "true"],
    ["error", null, false, "offline", "false"],
    ["empty", empty, false, null, "false"],
    ["success", { ...empty, spotlight: { id: "qa-lead" } }, false, null, "true"],
  ])("%s 상태의 대표작 칼럼과 읽기 순서를 보존한다", async (_label, data, loading, error, hasSpotlight) => {
    resource.read.mockReturnValue({ data, loading, error, reload: resource.reload });
    useApp.setState({ recentlyViewed: ["qa-recent"] });
    const { container } = page();
    const hero = container.querySelector(".discover-hub-hero");
    expect(hero?.getAttribute("data-has-spotlight")).toBe(hasSpotlight);
    const search = screen.getByRole("search");
    fireEvent.click(screen.getByText("더 많은 탐색 도구"));
    await act(() => vi.dynamicImportSettled());
    const summary = await screen.findByRole("group", { name: "공개 카탈로그 요약" });
    expect(search.compareDocumentPosition(summary) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(hero?.contains(search)).toBe(true);
    expect(hero?.contains(summary)).toBe(false);
    const spotlight = screen.queryByTestId("spotlight");
    if (hasSpotlight === "true") {
      expect(spotlight).toBeTruthy();
      if (spotlight) expect(spotlight.compareDocumentPosition(summary) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
      expect(spotlight?.parentElement?.className).toBe("discover-hub-spotlight");
    } else {
      expect(spotlight).toBeNull();
      expect(hero?.querySelector(".discover-hub-spotlight")).toBeNull();
    }
    expect(container.querySelector(".discover-hub-intro > header")).toBeTruthy();
    // 첫 모듈 로드에는 Suspense가 있으므로 fixture가 준비된 뒤 실제 DOM 순서를 확인한다.
    const recent = await screen.findByTestId("recent-history");
    expect(hero?.contains(recent)).toBe(true);
    if (spotlight) expect(spotlight.compareDocumentPosition(recent) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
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
    fireEvent.click(screen.getByText("더 많은 탐색 도구"));
    expect(retry.compareDocumentPosition(await screen.findByRole("tablist")) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    fireEvent.click(retry);
    expect(resource.reload).toHaveBeenCalledTimes(1);
    expect(screen.queryByTestId("spotlight")).toBeNull();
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
    expect(screen.getByTestId("spotlight")).toBeTruthy();
    resource.read.mockReturnValue({ data: empty, loading: false, error: null, reload: resource.reload });
    view.rerender(<MemoryRouter><DiscoverHubPage /></MemoryRouter>);
    expect(screen.queryByTestId("spotlight")).toBeNull();
    fireEvent.click(screen.getByText("더 많은 탐색 도구"));
    expect(await screen.findByText("60,229")).toBeTruthy();
    expect(screen.getByRole("link", { name: "데이터 출처" }).getAttribute("href")).toBe("/about/data");
    expect(screen.getByRole("group", { name: "공개 카탈로그 요약" }).textContent).toContain("2026");
  });
  it("보조 도구를 열었다 닫아도 모든 목적지와 빠른 조건을 보존한다", async () => {
    const { container } = page();
    const bottomTools = screen.getByTestId("discover-bottom-tools");
    expect(bottomTools.querySelectorAll("details")).toHaveLength(2);
    expect(bottomTools.querySelectorAll("details details")).toHaveLength(0);
    const tools = screen.getByText("더 많은 탐색 도구").closest("details");
    expect(tools?.open).toBe(false);
    expect(screen.queryByTestId("guide-art")).toBeNull();
    fireEvent.click(screen.getByText("더 많은 탐색 도구"));
    expect((await screen.findByTestId("guide-art")).closest("details")?.open).toBe(true);
    fireEvent.click(screen.getByText("더 많은 탐색 도구"));
    for (const route of ["/search", "/explore", "/recommend", "/ranking", "/calendar", "/random", "/compare", "/library", "/cuts", "/character-chat", "/community", "/research", "/create", "/explore?status=ongoing&sort=popular", "/explore?status=completed&sort=popular", "/explore?minRating=4.5&sort=rating"]) {
      expect(Array.from(container.querySelectorAll("a")).some((a) => a.getAttribute("href") === route)).toBe(true);
    }
    expect(screen.getByRole("link", { name: "장르·조건" }).closest("details")).toBeNull();
    expect(screen.getByTestId("guide-art").closest("details")).toBe(tools);
    expect(screen.getByTestId("guide-art").closest("details")?.open).toBe(false);
    const banner = screen.getByTestId("vibrant-page-banner-discover");
    expect(banner.getAttribute("data-vibrant-density")).toBe("compact");
    expect(banner.getAttribute("data-vibrant-cta-variant")).toBe("outline");
    expect(banner.querySelector("a.vp-cta-secondary")).toBeTruthy();
    expect(banner.querySelector("a.vp-cta-primary")).toBeNull();
    expect(banner.getAttribute("aria-label")).toBeTruthy();
    expect(banner.querySelector("h1")).toBeNull();
  });
  it("장르 바로가기는 OKLCH 스펙트럼 안료 칩 한 줄로 두고 보조 도구를 열거나 닫아도 전체 장르로 갈 수 있다", () => {
    page();
    const disclosure = screen.getByText("더 많은 탐색 도구").closest("details");
    if (!disclosure) throw new Error("탐색 도구 접기가 없습니다.");
    const genres = screen.getByRole("navigation", { name: "장르로 바로 찾기" });
    expect(disclosure.open).toBe(false);
    expect(genres.closest("details")).toBeNull();
    expect(genres.closest(".discover-hub-header")).not.toBeNull();
    expect(genres.querySelector("ul")?.className).toBe("discover-hub-quick-genres");
    const genreItems = genres.querySelectorAll(".discover-hub-quick-genre");
    expect(genreItems).toHaveLength(7);
    for (const item of genreItems) {
      const link = item.querySelector("a");
      expect(link?.className).toContain("atelier-kinetic-pill");
      expect(link?.style.getPropertyValue("--spectrum-domain-pigment")).toMatch(/oklch\(/u);
    }
    const allGenres = within(genres).getByRole("link", { name: "전체 장르" });
    expect(allGenres.getAttribute("href")).toBe("/explore");
    expect(allGenres.closest("li")?.classList.contains("discover-hub-quick-genre")).toBe(false);
    for (const open of [true, false]) {
      fireEvent.click(screen.getByText("더 많은 탐색 도구"));
      expect(disclosure.open).toBe(open);
      expect(screen.getByRole("navigation", { name: "장르로 바로 찾기" })).toBe(genres);
      expect(genres.contains(allGenres)).toBe(true);
    }
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "달" } });
    const clear = screen.getByRole("button", { name: "검색어 지우기" });
    expect(clear.className).toContain("size-12");
    fireEvent.click(clear);
    expect((screen.getByRole("searchbox") as HTMLInputElement).value).toBe("");
  });
  it("도구를 처음 연 뒤 연재 방식의 키보드와 원본 목적지를 유지한다", async () => {
    page();
    expect(screen.queryByTestId("discover-30s-guide")).toBeNull();
    fireEvent.click(screen.getByText("더 많은 탐색 도구"));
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
    fireEvent.click(screen.getByText("더 많은 탐색 도구"));
    fireEvent.click(screen.getByText("더 많은 탐색 도구"));
    expect(screen.getAllByRole("tab").at(-1)).toBe(tabs.at(-1));
    expect(tabs.at(-1)?.getAttribute("aria-selected")).toBe("true");
  });
  it("검색·조건은 바로 보이고 보조 정보를 펼쳐도 입력과 초점을 빼앗지 않는다", async () => {
    page();
    expect(screen.queryByTestId("discover-facet-tab-strip")).toBeNull();
    expect(document.querySelector('a[href="/create"]')).toBeNull();
    const field = screen.getByRole("searchbox") as HTMLInputElement;
    expect(field.closest("details")).toBeNull();
    expect(screen.getByRole("link", { name: "장르·조건" }).closest("details")).toBeNull();
    fireEvent.change(field, { target: { value: "작성 중인 검색어" } });
    for (const label of ["제목이 기억나지 않나요?", "더 많은 탐색 도구"]) {
      const summary = screen.getByText(label).closest("summary");
      const details = summary?.closest("details");
      expect(details?.open).toBe(false);
      expect(summary).not.toBeNull();
      if (!summary || !details) throw new Error("보조 정보 접기가 없습니다.");
      summary.focus();
      fireEvent.click(summary);
      expect(details.open).toBe(true);
      if (label === "더 많은 탐색 도구") {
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
    const disclosure = screen.getByText("제목이 기억나지 않나요?").closest("details");
    expect(disclosure).toBeTruthy();
    if (disclosure) { disclosure.open = true; fireEvent(disclosure, new Event("toggle")); }
    await waitFor(() => expect(resource.memory).toHaveBeenCalled());
  });
  it("검색과 실제 작품을 먼저 두고 중복 없는 한 줄에서 다섯 목적지로 이동한다", () => {
    const { container } = page();
    const nav = screen.getByRole("navigation", { name: "작품 탐색 목적" });
    expect(within(nav).getAllByRole("link").map((a) => [a.textContent, a.getAttribute("href")])).toEqual([
      ["발견 홈", "/discover"], ["장르·조건", "/explore"], ["인기", "/ranking"], ["요일별", "/calendar"], ["검색", "/search"],
    ]);
    expect(screen.getAllByRole("navigation", { name: "작품 탐색 목적" })).toHaveLength(1);
    expect(within(nav).getByRole("link", { name: "발견 홈" }).getAttribute("aria-current")).toBe("page");
    expect(within(screen.getByTestId("discover-top-create-bridge")).getByRole("link", { name: "이 분위기로 3컷 시작" }).getAttribute("href")).toBe("/create?intent=my-story");
    expect(container.querySelectorAll(".discover-hub-hero .discover-hub-quick-genres")).toHaveLength(1);
    expect(container.querySelector("details .discover-hub-quick-genres")).toBeNull();
    expect(screen.getByText("더 많은 탐색 도구").closest("details")?.open).toBe(false);
    expect(container.querySelector(".discover-hub-genres")).toBeNull();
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
    fireEvent.click(screen.getByText("더 많은 탐색 도구"));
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
