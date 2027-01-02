// @vitest-environment jsdom
import { StrictMode, type ReactNode } from "react";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { Link, MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Title } from "@/shared/lib/types";

import { DiscoverHubPage } from "./DiscoverHubPage";
import { ExploreReaDirectoryBar } from "./ExploreReaDirectoryBar";
import { currentKstWeekDay, type DiscoverHomeSnapshot } from "./discover-home";
import { EMPTY_TITLE_FILTERS } from "@/shared/lib/title-filters";
import { sceneMedia } from "@/shared/components/scene/scene-media";

const resource = vi.hoisted(() => ({ read: vi.fn(), reload: vi.fn() }));
vi.mock("@/platform/use-api-resource", () => ({ useApiResource: resource.read }));
vi.mock("@/shared/seo/use-document-title", () => ({ useDocumentTitle: vi.fn() }));
vi.mock("@/shared/components/title-card", () => ({
  TitleCard: ({ title }: { title: Title }) => <a href={`/title/${title.slug}`}>{title.title}</a>,
}));
vi.mock("@/shared/components/section", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/shared/components/section")>()),
  Rail: ({ children, ariaLabel }: { children: ReactNode; ariaLabel?: string }) => (
    <div role="list" aria-label={ariaLabel}>{children}</div>
  ),
}));

function title(id: string): Title {
  return {
    id,
    slug: id,
    type: "webtoon",
    title: `작품-${id}`,
    author: "작가",
    genres: ["판타지"],
    tags: [],
    synopsis: "",
    cover: ["#000000", "#111111"],
    status: "ongoing",
    ageRating: "all",
    releaseYear: 2024,
    availability: [],
    stats: {
      views: 0,
      likes: 0,
      bookmarks: 0,
      ratingAvg: 4.5,
      ratingCount: 10,
      ratingDist: [0, 0, 0, 0, 10],
      rankDelta: 0,
      trendingScore: 0,
      completionRate: 0,
      bingeIndex: 0,
    },
  };
}

function snapshot(todayDay: string): DiscoverHomeSnapshot {
  return {
    topRated: [title("rated")],
    waitFree: [title("free")],
    newest: [title("new")],
    todayDay,
    todayReleases: [title("today")],
    genres: ["판타지"],
    stats: { titles: 60229, platforms: 20, genres: 18 },
    generatedAt: "2026-09-30T16:49:46.858Z",
  };
}

function mockResource(state: { data?: DiscoverHomeSnapshot | null; loading?: boolean; error?: string | null }) {
  resource.read.mockReturnValue({
    data: state.data ?? null,
    loading: state.loading ?? false,
    error: state.error ?? null,
    reload: resource.reload,
  });
}

function LocationProbe() {
  const location = useLocation();
  return <output data-testid="location">{`${location.pathname}${location.search}`}</output>;
}

function renderPage() {
  return render(
    <MemoryRouter initialEntries={["/discover"]}>
      <Routes>
        <Route path="/discover" element={<DiscoverHubPage />} />
        <Route path="*" element={<LocationProbe />} />
      </Routes>
    </MemoryRouter>,
  );
}

async function openDiscoveryTools() {
  const tools = screen.getByText("탐색 도구").closest("details");
  const summary = tools?.querySelector("summary");
  if (!tools || !summary) throw new Error("탐색 도구 접기가 없습니다.");
  expect(tools.open).toBe(false);
  fireEvent.click(summary);
  expect(tools.open).toBe(true);
  await act(() => vi.dynamicImportSettled());
  await within(tools).findByTestId("discover-serialization-track-switcher", {}, { timeout: 4000 });
  return tools;
}

beforeEach(() => {
  resource.read.mockReset();
  resource.reload.mockReset();
});
afterEach(() => {
  cleanup();
  document.getElementById("public-opening")?.remove();
  window.history.replaceState(null, "", "/");
  vi.unstubAllGlobals();
});

describe("DiscoverHubPage", () => {
  it("reads the public catalog snapshot and shows real story shelves with their full-view links", async () => {
    mockResource({ data: snapshot(currentKstWeekDay()) });
    renderPage();
    await act(() => vi.dynamicImportSettled());

    expect(resource.read).toHaveBeenCalledWith("/data/home.json", expect.any(String));
    expect(screen.getByRole("heading", { level: 1, name: "작품 찾기" })).toBeTruthy();
    expect(await screen.findByRole("heading", { name: "오늘 업데이트되는 웹툰" }, { timeout: 4000 })).toBeTruthy();
    expect(within(screen.getByRole("list", { name: "평점 높은 작품" })).getByRole("link", { name: "작품-rated" })).toBeTruthy();
    expect(screen.getByRole("link", { name: /무료 작품 더 보기/ }).getAttribute("href")).toBe("/search?pricing=free,wait-free&types=webtoon");
    await openDiscoveryTools();
    expect(screen.getByText("60,229")).toBeTruthy();
    expect(screen.getByText(/2026-10-01 기준 공개 카탈로그/)).toBeTruthy();
  });

  it("아래 추천 도구를 미리 불러오지 않고 기분·시간별 추천 접기를 열어도 검색창과 예시 웹툰을 보존한다", async () => {
    vi.stubGlobal("IntersectionObserver", class {
      observe = vi.fn();
      disconnect = vi.fn();
    });
    mockResource({ data: snapshot(currentKstWeekDay()) });
    renderPage();
    await screen.findByRole("heading", { name: "오늘 업데이트되는 웹툰" });
    const preview = screen.getByRole("group", { name: "예시 웹툰 미리보기" });
    const field = screen.getByRole("searchbox");
    expect(screen.queryByRole("group", { name: "지금 기분 선택" })).toBeNull();
    const moodDisclosure = screen.getByText("기분·시간별 추천").closest("details");
    if (!moodDisclosure) throw new Error("기분·시간별 추천 접기가 없습니다.");
    expect(moodDisclosure.open).toBe(false);
    moodDisclosure.open = true;
    fireEvent(moodDisclosure, new Event("toggle"));
    expect(await screen.findByRole("group", { name: "지금 기분 선택" }, { timeout: 4000 })).toBeTruthy();
    expect(screen.getByRole("searchbox")).toBe(field);
    expect(screen.getByRole("group", { name: "예시 웹툰 미리보기" })).toBe(preview);
    expect(preview.querySelector("img")).toBeNull();
  });

  it("오늘의 작품 대표 카드를 첫 화면에 최대 3장 두고 키보드로 넘길 수 있다", async () => {
    mockResource({ data: { ...snapshot(currentKstWeekDay()), spotlight: { ...title("lead"), title: "스포트라이트 작품" }, featured: [title("f1")] } });
    renderPage();

    const reel = screen.getByRole("region", { name: "오늘의 작품" });
    const slides = within(reel).getAllByRole("link");
    // 오늘의 작품이 맨 앞, 편집 추천과 오늘 연재까지 최대 3장만 첫 화면에 둔다. 같은 작품은 한 번만 나온다.
    expect(slides.map((link) => link.getAttribute("href"))).toEqual(["/title/lead", "/title/f1", "/title/today"]);
    expect(within(reel).getByRole("link", { name: /스포트라이트 작품/u })).toBe(slides[0]);
    // 표지를 누르면 상세의 표지로 이어지는 공유 요소 전환 표식을 남긴다.
    expect(slides[0].getAttribute("data-route-return-focus")).toBe("catalog-title:lead");
    const next = within(reel).getByRole("button", { name: "다음 작품" });
    expect(within(reel).getByRole("button", { name: "이전 작품" }).hasAttribute("disabled")).toBe(true);
    expect(next.hasAttribute("disabled")).toBe(false);
    // 키보드로도 넘긴다.
    const track = reel.querySelector("ol");
    if (!track) throw new Error("표지 줄이 없습니다.");
    const scrollTo = vi.fn();
    track.scrollTo = scrollTo;
    fireEvent.keyDown(slides[0], { key: "ArrowRight" });
    expect(document.activeElement).toBe(slides[1]);
    fireEvent.click(next);
    expect(scrollTo).toHaveBeenCalledTimes(2);
    // 표지는 머리 다음, 첫 선반보다 앞에 온다.
    const heading = screen.getByRole("heading", { level: 1 });
    const firstShelf = await screen.findByRole("heading", { name: "오늘 업데이트되는 웹툰" });
    expect(heading.compareDocumentPosition(reel) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(reel.compareDocumentPosition(firstShelf) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("작품이 없으면 가짜 표지 대신 장면 한 장을 두고, 불러오는 동안에는 자리 모양을 먼저 그린다", () => {
    mockResource({ loading: true });
    const view = renderPage();
    expect(screen.getByRole("status", { name: "작품을 불러오는 중" }).getAttribute("aria-busy")).toBe("true");
    mockResource({ data: { ...snapshot(currentKstWeekDay()), topRated: [], todayReleases: [] } });
    view.rerender(
      <MemoryRouter initialEntries={["/discover"]}>
        <Routes><Route path="/discover" element={<DiscoverHubPage />} /></Routes>
      </MemoryRouter>,
    );
    expect(screen.queryByRole("region", { name: "오늘의 작품" })).toBeNull();
    const scene = screen.getByRole("img", { name: sceneMedia("lantern").ko });
    expect(scene.querySelector("img")?.getAttribute("src")).toBe(sceneMedia("lantern").wide.src);
  });

  it("does not call a stale snapshot weekday 'today'", async () => {
    const today = currentKstWeekDay();
    const otherDay = today === "월" ? "화" : "월";
    mockResource({ data: snapshot(otherDay) });
    renderPage();

    expect(screen.queryByRole("heading", { name: "오늘 업데이트되는 웹툰" })).toBeNull();
    expect(await screen.findByRole("heading", { name: `${otherDay}요일 연재 인기작` })).toBeTruthy();
  });

  it("검색어 지우기 버튼이 생겨도 입력의 접근성 이름을 유지한다", () => {
    mockResource({ data: snapshot(currentKstWeekDay()) });
    renderPage();
    const field = screen.getByRole("searchbox", { name: "작품명·작가·태그 검색" });
    fireEvent.change(field, { target: { value: "화산귀환" } });
    expect(screen.getByRole("searchbox", { name: "작품명·작가·태그 검색" })).toBe(field);
    fireEvent.click(screen.getByRole("button", { name: "검색어 지우기" }));
    expect(screen.getByRole("searchbox", { name: "작품명·작가·태그 검색" })).toBe(field);
    expect(document.activeElement).toBe(field);
  });

  it("장르 바로가기를 접힘 영역으로 옮기고 검색 미리보기와 관련 장르·태그로 이어 준다", async () => {
    const lead = { ...title("lead"), tags: ["판타지", "판타지세계"] };
    mockResource({ data: { ...snapshot(currentKstWeekDay()), spotlight: lead } });
    renderPage();
    expect(screen.queryByRole("navigation", { name: "장르로 바로 찾기" })).toBeNull();
    const genreDisclosure = screen.getByText("장르별로 찾기").closest("details");
    if (!genreDisclosure) throw new Error("장르별로 찾기 접기가 없습니다.");
    expect(genreDisclosure.open).toBe(false);
    genreDisclosure.open = true;
    fireEvent(genreDisclosure, new Event("toggle"));
    const genres = screen.getByRole("navigation", { name: "장르로 바로 찾기" });
    expect(genres.closest("details")).toBe(genreDisclosure);
    expect(within(genres).getByRole("button", { name: "장르 더보기" }).getAttribute("aria-expanded")).toBe("false");
    // 글자 칩 대신 장르마다 다른 그림을 보여 준다.
    const pictures = Array.from(genres.querySelectorAll("img"), (image) => image.getAttribute("src"));
    expect(pictures).toHaveLength(4);
    expect(new Set(pictures).size).toBe(4);
    const input = screen.getByRole("searchbox");
    fireEvent.compositionStart(input);
    fireEvent.change(input, { target: { value: "판타지" } });
    fireEvent.keyDown(input, { key: "Escape", isComposing: true });
    expect(screen.getByTestId("discover-local-matches")).toBeTruthy();
    // 찾는 동안에는 표지 줄을 거두고 결과가 그 자리를 쓴다.
    expect(screen.queryByTestId("discover-cover-reel")).toBeNull();
    fireEvent.compositionEnd(input);
    const matches = within(screen.getByTestId("discover-local-matches"));
    expect(matches.getByRole("link", { name: "전체 검색 결과 보기" }).getAttribute("href"))
      .toBe(`/search?q=${encodeURIComponent("판타지")}`);
    expect((await matches.findByRole("link", { name: "작품-lead" })).getAttribute("href")).toBe("/title/lead");
    const related = within(matches.getByRole("navigation", { name: "관련 장르와 태그" }));
    expect(related.getAllByRole("link")).toHaveLength(2);
    expect(related.getByRole("link", { name: "장르 판타지" }).getAttribute("href"))
      .toBe(`/explore?genre=${encodeURIComponent("판타지")}`);
    expect(related.getByRole("link", { name: "#판타지세계" }).getAttribute("href"))
      .toBe(`/explore?tag=${encodeURIComponent("판타지세계")}`);
    fireEvent.keyDown(input, { key: "Escape" });
    expect(screen.queryByTestId("discover-local-matches")).toBeNull();
    expect(document.activeElement).toBe(input);
    expect(screen.getByTestId("discover-cover-reel")).toBeTruthy();
  });

  it("세 읽기 목적지가 검색 중에도 보이고 더보기는 검색어를 이어 간다", () => {
    mockResource({ data: snapshot(currentKstWeekDay()) });
    render(
      <MemoryRouter initialEntries={[`/discover?q=${encodeURIComponent("달")}`]}>
        <Routes><Route path="/discover" element={<DiscoverHubPage />} /></Routes>
      </MemoryRouter>,
    );
    const browse = screen.getByRole("navigation", { name: "작품 탐색 목적" });
    expect(within(browse).getAllByRole("link").map((item) => [item.textContent, item.getAttribute("href")])).toEqual([
      ["장르·조건", "/explore"], ["인기 순위", "/ranking"], ["연재 요일", "/calendar"],
    ]);
    fireEvent.keyDown(screen.getByRole("button", { name: "더보기" }), { key: "Enter" });
    const destinations = screen.getAllByRole("menuitem").map((item) => [item.textContent, item.getAttribute("href")]);
    expect(destinations).toEqual([
      ["검색", `/search?q=${encodeURIComponent("달")}`], ["3컷 시작", "/create?intent=my-story"],
    ]);
  });

  it("추천 목록에서 찾지 못해도 전체 검색으로 바로 이어진다", () => {
    mockResource({ data: snapshot(currentKstWeekDay()) });
    renderPage();
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: " ink & pen " } });
    const matches = within(screen.getByTestId("discover-local-matches"));
    expect(matches.getByRole("status").textContent).toContain("추천 목록에 일치하는 작품이 없어요");
    expect(matches.getByRole("link", { name: "전체 검색 결과 보기" }).getAttribute("href"))
      .toBe(`/search?q=${encodeURIComponent("ink & pen")}`);
  });

  it("keeps search usable while picks load and sends the query to the search page", async () => {
    mockResource({ loading: true });
    renderPage();

    expect((await screen.findAllByRole("status", { name: "추천 작품을 불러오는 중" })).length).toBeGreaterThan(0);
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "  나 혼자만 레벨업 " } });
    fireEvent.submit(screen.getByRole("search"));
    expect(screen.getByTestId("location").textContent).toBe(`/search?q=${encodeURIComponent("나 혼자만 레벨업")}`);
  });

  it("offers a retry when the snapshot fails and keeps the discovery tools reachable", async () => {
    mockResource({ error: "추천 작품을 불러오지 못했어요." });
    renderPage();

    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain("추천 작품을 불러오지 못했어요");
    fireEvent.click(within(alert).getByRole("button"));
    expect(resource.reload).toHaveBeenCalledTimes(1);
    const genreDisclosure = screen.getByText("장르별로 찾기").closest("details");
    if (!genreDisclosure) throw new Error("장르별로 찾기 접기가 없습니다.");
    genreDisclosure.open = true;
    fireEvent(genreDisclosure, new Event("toggle"));
    await openDiscoveryTools();
    expect(screen.getByRole("link", { name: /두 작품 비교/ }).getAttribute("href")).toBe("/compare");
    expect(screen.getByRole("link", { name: "로맨스" }).getAttribute("href")).toBe(`/explore?genre=${encodeURIComponent("로맨스")}`);
  });

  it("continues from discovery into the community and the research desk, and folds bottom tools into single-depth disclosures", async () => {
    mockResource({ data: snapshot(currentKstWeekDay()) });
    renderPage();

    // 하단 보조 접기는 장르·기분 추천·기억으로 찾기·탐색 도구 4개 모두 기본 닫힘·단일 깊이(<details details> 0건)다.
    const bottomTools = screen.getByTestId("discover-bottom-tools");
    const bottomDisclosures = bottomTools.querySelectorAll("details");
    expect(bottomDisclosures).toHaveLength(4);
    for (const disclosure of bottomDisclosures) expect(disclosure.open).toBe(false);
    expect(bottomTools.querySelectorAll("details details")).toHaveLength(0);

    const tools = await openDiscoveryTools();
    // 작품을 찾은 뒤의 다음 행동: 이야기 나누기(커뮤니티)와 내 장면의 참고자료(리서치 데스크).
    expect(screen.getByRole("link", { name: /작품 이야기 나누기/ }).getAttribute("href")).toBe("/community");
    // 중복 머리말 행동 대신 펼친 도구 타일 하나로 리서치 목적지를 유지한다.
    const researchLinks = screen.getAllByRole("link", { name: /참고자료 찾기/ });
    expect(researchLinks).toHaveLength(1);
    expect(researchLinks.every((link) => link.getAttribute("href") === "/research")).toBe(true);
    // 30초 안내 3단계는 통합 탐색 도구 접기 안에서 함께 열린다.
    const guide = within(tools).getByTestId("discover-30s-guide");
    const guideList = within(guide).getAllByRole("list")[0];
    expect(within(guideList).getAllByRole("listitem")).toHaveLength(3);
    // 상황별 빠른 탐색 프리셋 바에서 완결 정주행·숏폼 컷츠·AI 캐릭터 토크로 바로 진입한다.
    const presetNav = screen.getByRole("navigation", { name: "상황별 빠른 탐색" });
    expect(within(presetNav).getByRole("link", { name: "완결 정주행" }).getAttribute("href")).toBe(
      "/explore?status=completed&sort=popular",
    );
    expect(within(presetNav).getByRole("link", { name: "숏폼 컷츠" }).getAttribute("href")).toBe(
      "/cuts",
    );
  });
  it("보조 도구를 펼치면 모든 목적지와 빠른 조건에 접근할 수 있다", async () => {
    mockResource({ data: snapshot(currentKstWeekDay()) });
    renderPage();
    await openDiscoveryTools();
    const destinations = [
      ["정확히 검색", "/search"],
      ["맞춤 추천", "/recommend"], ["무작위 작품", "/random"],
      ["두 작품 비교", "/compare"], ["내 서재", "/library"],
      ["숏폼 컷츠", "/cuts"], ["캐릭터 토크", "/character-chat"],
      ["작품 이야기 나누기", "/community"], ["참고자료 찾기", "/research"],
    ];
    for (const [label, href] of destinations) {
      const links = screen.getAllByRole("link", { name: new RegExp(label) });
      expect(links.some((link) => link.getAttribute("href") === href)).toBe(true);
    }
    const presets = within(screen.getByRole("navigation", { name: "상황별 빠른 탐색" }));
    for (const [label, href] of [
      ["연재중 인기작", "/explore?status=ongoing&sort=popular"],
      ["완결 정주행", "/explore?status=completed&sort=popular"],
      ["평점 4.5+ 명작", "/explore?minRating=4.5&sort=rating"],
      ["숏폼 컷츠", "/cuts"], ["AI 캐릭터 토크", "/character-chat"],
    ]) {
      expect(presets.getByRole("link", { name: label }).getAttribute("href")).toBe(href);
    }
    expect(screen.getByRole("link", { name: "데이터 출처" }).getAttribute("href")).toBe("/about/data");
    // 장르·조건·인기·요일별은 메뉴를 열지 않고 한 번에 닿는다.
    const browse = within(screen.getByRole("navigation", { name: "작품 탐색 목적" }));
    for (const [label, href] of [["장르·조건", "/explore"], ["인기 순위", "/ranking"], ["연재 요일", "/calendar"]]) {
      expect(browse.getByRole("link", { name: label }).getAttribute("href")).toBe(href);
    }
  });

  it("folds the memory finder and only loads it once the reader opens it", async () => {
    mockResource({ data: snapshot(currentKstWeekDay()) });
    renderPage();

    const finder = screen.getByText("기억으로 찾기").closest("details") as HTMLDetailsElement;
    // 접혀 있는 동안에는 폼도, 그것을 담은 지연 청크도 없다(탐색 허브 첫 화면을 가볍게 둔다).
    expect(finder.open).toBe(false);
    expect(document.querySelector("[data-memory-finder]")).toBeNull();
    // 약속을 접은 줄에서도 읽을 수 있다: 확인된 것과 짐작한 것을 나눠 말한다.
    expect(within(finder).getByText(/확인된 것과 짐작한 것을 나눠서 말해요/)).toBeTruthy();

    finder.open = true;
    fireEvent(finder, new Event("toggle"));

    expect(await screen.findByRole("radio", { name: /전혀 기억나지 않아요/ }, { timeout: 4000 })).toBeTruthy();
    await waitFor(() => expect(document.querySelector("[data-memory-finder]")).not.toBeNull());
    expect(within(finder).getByRole("button", { name: /작품 찾기/ })).toBeTruthy();
  });

  it("renders the REA serialization track switcher and ExploreReaDirectoryBar filter callbacks", async () => {
    mockResource({ data: snapshot(currentKstWeekDay()) });
    renderPage();

    await openDiscoveryTools();
    const switcher = screen.getByTestId("discover-serialization-track-switcher");
    const canvasTab = within(switcher).getByRole("tab", {
      name: /오픈 연재 \(CANVAS · 베스트도전\)/u,
    });
    fireEvent.click(canvasTab);
    expect(canvasTab.getAttribute("aria-selected")).toBe("true");

    const onApplyFilters = vi.fn();
    const onChangeSort = vi.fn();
    render(
      <ExploreReaDirectoryBar
        filters={EMPTY_TITLE_FILTERS}
        sort="popular"
        onApplyFilters={onApplyFilters}
        onChangeSort={onChangeSort}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: /완결 작품/u }));
    expect(onApplyFilters).toHaveBeenCalledWith({
      ...EMPTY_TITLE_FILTERS,
      status: ["completed"],
    });
    expect(onChangeSort).toHaveBeenCalledWith("rating");
    // 길이나 원작을 거르지 않으므로 이름도 실제로 거는 상태와 정렬만 적는다.
    const quickSorts = within(screen.getByTestId("explore-quick-sort-bar"));
    expect(quickSorts.getAllByRole("button").map((button) => button.textContent)).toEqual([
      "연재 중 인기순", "연재 중 최신순", "연재 중 평점순", "완결 평점순",
    ]);
    fireEvent.click(quickSorts.getByRole("button", { name: "연재 중 최신순" }));
    expect(onApplyFilters).toHaveBeenLastCalledWith({
      ...EMPTY_TITLE_FILTERS,
      status: ["ongoing"],
    });
    expect(onChangeSort).toHaveBeenLastCalledWith("newest");
    const directoryBar = screen.getByTestId("explore-rea-directory-bar");
    expect(directoryBar.textContent).not.toMatch(/빌리빌리|콰이칸|메챠코믹|DIRECTORY/u);
    // 고른 표시만 바뀌고 읽는 화면에는 닿지 않던 «열람 화면 보기 설정»은 두지 않는다.
    expect(directoryBar.textContent).not.toMatch(/열람 화면|독자 반응 표시/u);
    expect(within(directoryBar).queryByRole("button", { name: /두 쪽 펼쳐보기|한 컷씩 넘기기/u, hidden: true })).toBeNull();
  });

  it("열람 기록이 없을 때 표지 줄이 인기작으로 시작하고 추천 선반은 점진적으로 펼친다", async () => {
    mockResource({ data: snapshot(currentKstWeekDay()) });
    renderPage();

    const reel = screen.getByTestId("discover-cover-reel");
    expect(within(reel).getByRole("link", { name: /작품-today/u }).getAttribute("href")).toBe("/title/today");
    expect(screen.queryByText("지금 바로 시작할 인기작")).toBeNull();

    const moreToggle = await screen.findByTestId("discover-shelves-more-toggle");
    expect(moreToggle.getAttribute("aria-expanded")).toBe("false");
    expect(screen.queryByRole("heading", { name: "최근 공개된 작품" })).toBeNull();
    fireEvent.click(moreToggle);
    expect(moreToggle.getAttribute("aria-expanded")).toBe("true");
    expect(screen.getByRole("heading", { name: "최근 공개된 작품" })).toBeTruthy();
  });

  it("StrictMode 이중 마운트에서도 public-opening에서 넘겨받은 검색어를 지우지 않고 이후 URL 변경은 반영한다", async () => {
    window.history.replaceState(null, "", "/discover");
    const opening = document.createElement("div");
    opening.id = "public-opening";
    opening.dataset.surface = "discover";
    const openingInput = document.createElement("input");
    openingInput.value = "lead";
    opening.append(openingInput);
    document.body.append(opening);

    mockResource({ data: { ...snapshot(currentKstWeekDay()), spotlight: { ...title("lead"), title: "작품-lead" } } });
    render(
      <StrictMode>
        <MemoryRouter initialEntries={["/discover"]}>
          <Routes>
            <Route path="/discover" element={<><DiscoverHubPage /><Link to="/discover?q=rated">다음 검색</Link></>} />
          </Routes>
        </MemoryRouter>
      </StrictMode>,
    );

    const searchbox = screen.getByRole("searchbox", { name: "작품명·작가·태그 검색" }) as HTMLInputElement;
    expect(searchbox.value).toBe("lead");
    expect(document.getElementById("public-opening")).toBeNull();
    expect(await within(screen.getByTestId("discover-local-matches")).findByRole("link", { name: "작품-lead" })).toBeTruthy();

    fireEvent.click(screen.getByRole("link", { name: "다음 검색" }));
    expect(searchbox.value).toBe("rated");
  });
});
