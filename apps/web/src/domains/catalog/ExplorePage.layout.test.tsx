// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import type { ComponentProps, PropsWithChildren } from "react";
import { Link as RouterLink, MemoryRouter, useLocation, useNavigate } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Title } from "@/shared/lib/types";
import { genreArt } from "@/shared/lib/genre-art";
import type { TitleFilterState } from "@/shared/lib/title-filters";
import type { SortKey } from "@/shared/lib/search";
import { GENRES } from "@/shared/lib/taxonomy";
import { ExplorePage } from "./ExplorePage";
import { openPageExtras } from "@/shared/components/scene/page-extras.test-support";

const boundary = vi.hoisted(() => ({
  data: null as unknown,
  loading: false,
  error: null as string | null,
  reload: vi.fn(),
  urls: vi.fn(),
  saved: new Set<string>(),
}));
vi.mock("@/platform/use-api-resource", () => ({
  useApiResource: (url: string) => {
    boundary.urls(url);
    return { data: boundary.data, loading: boundary.loading, error: boundary.error, reload: boundary.reload };
  },
}));
vi.mock("@/shared/lib/store", () => ({ useSavedTitleIds: () => boundary.saved }));

vi.mock("@/shared/fx", () => ({ useFx: () => ({ sfx: vi.fn(), burstAt: vi.fn() }) }));
vi.mock("@/shared/components/page-entrance/PageEntrance", () => ({ PageEntrance: ({ children }: PropsWithChildren) => <div>{children}</div> }));
vi.mock("@/shared/components/section", () => ({ Container: ({ children, className }: PropsWithChildren<{ className?: string }>) => <div className={className}>{children}</div> }));
vi.mock("@/shared/components/site-contextual-subnav", () => ({ SiteContextualSubNav: () => <nav aria-label="문맥 안내" /> }));
vi.mock("@/shared/navigation/router-link", () => ({ default: ({ href, ...props }: Omit<ComponentProps<typeof RouterLink>, "to"> & { href: string }) => <RouterLink to={href} {...props} /> }));
vi.mock("@/shared/lib/i18n-bilingual-copy", () => ({
  useBilingual: () => (ko: string) => ko,
  useBilingualI18nRevision: () => undefined,
  getActiveI18nLocale: () => "ko",
  translateBilingualValueForActiveLocale: (_namespace: string, ko: unknown) => ko,
  formatI18nTemplate: (template: string, vars: Record<string, string | number>) => template.replace(/\{(\w+)\}/g, (_match, key: string) => String(vars[key] ?? "")),
}));
vi.mock("@/shared/components/ad-slot", () => ({ AdSlot: () => null }));
vi.mock("@/shared/components/count-up", () => ({ CountUp: ({ value }: { value: number }) => <span>{value}</span> }));
vi.mock("@/shared/components/site-experience/SiteArtSurfaceSpotlight", () => ({ SiteArtSurfaceSpotlight: ({ cardId }: { cardId: string }) => <div data-testid="existing-prism-art" data-card-id={cardId} /> }));
vi.mock("@/shared/components/title-card", () => ({ TitleCard: ({ title: item }: { title: Title }) => <article data-testid="title-card" data-title-id={item.id}>{item.title}</article> }));
vi.mock("@/shared/components/feedback/error-state", () => ({ ErrorState: ({ title: heading, message, onRetry }: { title: string; message: string; onRetry: () => void }) => <div role="alert"><p>{heading}</p><p>{message}</p><button type="button" onClick={onRetry}>다시 시도</button></div> }));
vi.mock("@/shared/components/title-filter-panel", () => ({
  TitleFilterPanel: ({ value, onChange, facets, platformOptions, savedCount }: {
    value: TitleFilterState; onChange: (next: TitleFilterState) => void;
    facets: string[]; platformOptions?: string[]; savedCount: number;
  }) => <div data-testid="filter-panel" data-facets={facets.join(",")} data-platforms={platformOptions?.join(",")} data-saved-count={savedCount}>
    <button type="button" onClick={() => onChange({ ...value, savedOnly: !value.savedOnly })}>찜만 전환</button>{facets.includes("type") && <button type="button" onClick={() => onChange({ ...value, types: ["webnovel"] })}>웹소설 전환</button>}{facets.includes("genre") && GENRES.map((genre) => <button type="button" key={genre} aria-pressed={value.genres.includes(genre)} onClick={() => onChange({ ...value, genres: value.genres.includes(genre) ? value.genres.filter((entry) => entry !== genre) : [...value.genres, genre] })}>{genre}</button>)}<output>{JSON.stringify(value)}</output>
  </div>,
}));
vi.mock("./ExploreReaDirectoryBar", () => ({
  ExploreReaDirectoryBar: ({ filters, sort, onApplyFilters, onChangeSort }: {
    filters: TitleFilterState; sort: SortKey; onApplyFilters: (next: TitleFilterState) => void; onChangeSort: (next: SortKey) => void;
  }) => <div data-testid="explore-rea-directory-bar" data-sort={sort}>
    <button type="button" onClick={() => onApplyFilters({ ...filters, status: ["completed"] })}>완결 조건</button>
    <button type="button" onClick={() => onChangeSort("newest")}>최근 조건</button>
  </div>,
}));

// API 성공 상태를 위한 합성 테스트 fixture. 제품 seed나 시안 작품을 쓰지 않는다.
function title(id: string, pricing: "free" | "paid" = "free"): Title {
  return {
    id, slug: id, title: `테스트 ${id}`, author: "테스트", type: "webtoon",
    genres: ["판타지"], tags: ["태그0"], synopsis: "테스트 전용",
    cover: ["#000000", "#ffffff"], status: "ongoing", ageRating: "all", releaseYear: 2026,
    availability: [{ platformId: "naver-webtoon", pricing }],
    stats: { views: 0, likes: 0, bookmarks: 0, ratingAvg: 0, ratingCount: 0, ratingDist: [0, 0, 0, 0, 0], rankDelta: 0, trendingScore: 0, completionRate: 0, bingeIndex: 0 },
  };
}
function response(results = [title("one"), title("two")], showCount = 40) {
  return { results, shown: results, showCount, pageSize: 2, hasMore: results.length > showCount,
    tags: Array.from({ length: 14 }, (_, index) => ({ tag: `태그${index}`, count: index + 1 })),
    catalog: { platformCoverage: [{ id: "naver-webtoon", label: "네이버", color: "", count: 1, share: 1 }] },
  };
}
function Controls() {
  const location = useLocation();
  const navigate = useNavigate();
  return <>
    <output aria-label="현재 주소">{location.pathname}{location.search}</output>
    <button type="button" onClick={() => navigate("/explore?genres=액션&sort=newest")}>다른 탐색</button>
    <button type="button" onClick={() => navigate(-1)}>뒤로</button>
    <button type="button" onClick={() => navigate(1)}>앞으로</button>
  </>;
}
function tree(url: string) { return <MemoryRouter initialEntries={[url]}><ExplorePage /><Controls /></MemoryRouter>; }
function page(url = "/explore") { return render(tree(url)); }
function params() { return new URL(screen.getByLabelText("현재 주소").textContent ?? "", "https://example.test").searchParams; }
function detail(testId: string): HTMLDetailsElement {
  const element = screen.getByTestId(testId);
  if (!(element instanceof HTMLDetailsElement)) throw new Error("details required");
  return element;
}
function toggle(element: HTMLDetailsElement) {
  const summary = element.querySelector("summary");
  if (!summary) throw new Error("summary required");
  fireEvent.click(summary);
}
const initialShowModal = Object.getOwnPropertyDescriptor(HTMLDialogElement.prototype, "showModal");
const initialClose = Object.getOwnPropertyDescriptor(HTMLDialogElement.prototype, "close");
beforeEach(() => {
  Object.defineProperty(HTMLDialogElement.prototype, "showModal", { configurable: true, value(this: HTMLDialogElement) { this.setAttribute("open", ""); } });
  Object.defineProperty(HTMLDialogElement.prototype, "close", { configurable: true, value(this: HTMLDialogElement) { this.removeAttribute("open"); this.dispatchEvent(new Event("close")); } });
  vi.clearAllMocks();
  boundary.data = response(); boundary.loading = false; boundary.error = null; boundary.saved = new Set();
});
afterEach(() => {
  cleanup(); vi.unstubAllGlobals();
  if (initialShowModal) Object.defineProperty(HTMLDialogElement.prototype, "showModal", initialShowModal); else Reflect.deleteProperty(HTMLDialogElement.prototype, "showModal");
  if (initialClose) Object.defineProperty(HTMLDialogElement.prototype, "close", initialClose); else Reflect.deleteProperty(HTMLDialogElement.prototype, "close");
});

function openFilters() {
  const button = screen.getByRole("button", { name: /상세 필터·태그/u });
  fireEvent.click(button);
  return button;
}
function moreGenres(region: HTMLElement) {
  fireEvent.click(within(region).getByRole("button", { name: "장르 더보기" }));
  return within(region);
}

describe("/explore 결과 우선 레이아웃", () => {
  it("제목과 장르·결과를 접힌 안내보다 앞에 두고 전역 직계 header 규칙을 피한다", () => {
    page();
    const heading = screen.getByRole("heading", { level: 1 });
    const filters = screen.getByRole("button", { name: "상세 필터·태그" });
    const results = screen.getByRole("region", { name: "탐색 결과" });
    const guide = detail("explore-page-guide");
    expect(heading.textContent).toBe("조건으로 작품 찾기");
    expect(heading.closest("header")?.querySelector("img, video")).not.toBeNull();
    expect(filters.closest("details")).toBeNull();
    expect(results.closest("details")).toBeNull();
    expect(filters.compareDocumentPosition(results) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    // 안내는 결과 사이에 끼지 않고 ⓘ 안에 접혀 있다.
    expect(guide.closest(".page-extras__panel")?.getAttribute("data-open")).toBe("false");
    expect(guide.open).toBe(false);
    expect(screen.getAllByTestId("title-card")).toHaveLength(2);
  });

  it("현재 목록 찾기와 필터 단추만 바로 보이고 장르·정렬·보기는 필터 창 한곳에서 고른다", () => {
    page();
    const input = screen.getByRole("searchbox", { name: "현재 목록에서 제목·작가·태그 찾기" });
    expect(input.closest("details")).toBeNull();
    expect(input.getAttribute("aria-describedby")).toBe("explore-local-query-help");
    expect(screen.getByText(/불러온 작품 목록만 좁혀요/u)).toBeTruthy();
    expect(screen.queryByRole("combobox")).toBeNull();
    expect(screen.queryByRole("region", { name: "장르 선택" })).toBeNull();
    const trigger = openFilters();
    expect(trigger.getAttribute("aria-haspopup")).toBe("dialog");
    const dialog = screen.getByRole("dialog");
    expect(dialog.contains(screen.getByRole("combobox", { name: "정렬" }))).toBe(true);
    expect(screen.getByRole("combobox", { name: "정렬" }).closest("details")).toBeNull();
    expect(dialog.contains(detail("explore-page-view"))).toBe(true);
    expect(detail("explore-page-view").open).toBe(false);
    expect(screen.queryByRole("menu")).toBeNull();
    // 그림 여섯 칸과 더보기 하나만 먼저 둔다.
    expect(within(screen.getByRole("region", { name: "장르 선택" })).getAllByRole("button")).toHaveLength(7);
  });

  it("검색 URL은 로컬 결과만 거르며 지워도 기존 조건을 보존한다", () => {
    page("/explore?q=one&genres=판타지&sort=rating&show=80&utm_source=reference");
    const input = screen.getByRole("searchbox", { name: "현재 목록에서 제목·작가·태그 찾기" });
    expect(input.closest("details")).toBeNull();
    expect(screen.getAllByTestId("title-card")).toHaveLength(1);
    const request = boundary.urls.mock.lastCall?.[0];
    expect(request).not.toContain("q=");
    fireEvent.change(input, { target: { value: "two" } });
    expect(params().get("q")).toBe("two");
    expect(screen.getAllByTestId("title-card")[0]?.textContent).toBe("테스트 two");
    expect(boundary.urls.mock.lastCall?.[0]).toBe(request);
    fireEvent.click(screen.getByRole("button", { name: "검색어 지우기" }));
    expect(params().has("q")).toBe(false);
    expect(params().get("genres")).toBe("판타지");
    expect(params().get("sort")).toBe("rating");
    expect(params().get("show")).toBe("80");
    expect(params().get("utm_source")).toBe("reference");
    expect(document.activeElement).toBe(input);
    expect(screen.getAllByTestId("title-card")).toHaveLength(2);
    openFilters();
    toggle(detail("explore-page-view"));
    fireEvent.click(screen.getByRole("button", { name: "조밀" }));
    expect(document.querySelector('[data-density="compact"]')).not.toBeNull();
    expect(params().get("density")).toBe("compact");
    expect(boundary.urls.mock.lastCall?.[0]).toBe(request);
    fireEvent.click(screen.getByRole("button", { name: "표준" }));
    expect(params().has("density")).toBe(false);
  });

  it("현재 목록의 키워드를 조합하는 동안 주소를 바꾸지 않고 전체 검색으로 공유 필터만 넘긴다", () => {
    page("/explore?genres=판타지&density=compact&show=80&utm_source=test");
    const field = screen.getByRole("searchbox");
    const request = boundary.urls.mock.lastCall?.[0];
    expect(request).not.toContain("density=");
    expect(document.querySelector('[data-density="compact"]')).not.toBeNull();
    fireEvent.compositionStart(field);
    fireEvent.change(field, { target: { value: "테스트" } });
    fireEvent.keyDown(field, { key: "Escape", isComposing: true });
    expect(params().has("q")).toBe(false);
    fireEvent.compositionEnd(field);
    expect(params().get("q")).toBe("테스트");
    const link = screen.getByRole("link", { name: "이 조건으로 전체 검색" });
    const url = new URL(link.getAttribute("href")!, "https://example.test");
    expect(url.pathname).toBe("/search");
    expect(Object.fromEntries(url.searchParams)).toEqual({ genres: "판타지", q: "테스트" });
    fireEvent.keyDown(field, { key: "Escape" });
    expect(params().has("q")).toBe(false);
    expect(boundary.urls.mock.lastCall?.[0]).toBe(request);
  });

  it("패널을 다시 열지 않고 조건을 지워도 보기·검색어·기피 소재는 보존한다", () => {
    page("/explore?q=one&sort=rating&genres=판타지&status=completed&tags=여름&pricing=free&excludeTriggers=tw-gore&density=compact&show=80&utm_source=test");
    const filters = within(screen.getByRole("group", { name: "적용 중인 조건" }));
    fireEvent.click(filters.getByRole("button", { name: "완결 해제" }));
    expect(params().has("status")).toBe(false);
    expect(params().has("show")).toBe(false);
    expect(document.activeElement).toBe(filters.getByRole("button", { name: "무료 해제" }));
    fireEvent.click(filters.getByRole("button", { name: "#여름 해제" }));
    expect(params().has("tags")).toBe(false);
    expect(params().get("pricing")).toBe("free");
    fireEvent.click(filters.getByRole("button", { name: "필터 전체 초기화" }));
    expect(Object.fromEntries(params())).toEqual({
      q: "one", sort: "rating", excludeTriggers: "tw-gore", density: "compact", utm_source: "test",
    });
    expect(screen.queryByRole("link", { name: "이 조건으로 전체 검색" })).toBeNull();
    fireEvent.click(filters.getByRole("button", { name: "고어·유혈 제외 해제" }));
    expect(params().has("excludeTriggers")).toBe(false);
    expect(document.activeElement).toBe(screen.getByRole("searchbox"));
    expect(screen.queryByRole("group", { name: "적용 중인 조건" })).toBeNull();
  });

  it("적용된 실제 결과 개수를 보고 패널을 닫으면 같은 버튼으로 돌아온다", () => {
    boundary.saved = new Set(["one"]);
    page();
    const trigger = screen.getByRole("button", { name: "상세 필터·태그" });
    fireEvent.click(trigger);
    const dialog = within(screen.getByRole("dialog"));
    fireEvent.click(dialog.getByRole("button", { name: "찜만 전환" }));
    fireEvent.click(dialog.getByRole("button", { name: "결과 1편 보기" }));
    expect(params().get("savedOnly")).toBe("true");
    expect(document.activeElement).toBe(trigger);
    expect(screen.getAllByTestId("title-card")).toHaveLength(1);
  });

  it("/explore?q=로판 진입 시 중복 검색·밀도 팝오버 없이 상단 단일 검색창과 보기 설정만 렌더링한다", () => {
    boundary.data = response([
      { ...title("one"), title: "황녀의 로판 정원", genres: ["로맨스판타지"], tags: ["로판"] },
      { ...title("two"), title: "무림 협객전", genres: ["액션"], tags: ["무협"] },
    ]);
    page("/explore?q=로판");

    expect(screen.getAllByRole("searchbox")).toHaveLength(1);
    expect(screen.queryByText("결과 내 검색·표시")).toBeNull();
    expect(screen.queryByTestId("explore-page-view")).toBeNull();
    openFilters();
    expect(screen.getAllByTestId("explore-page-view")).toHaveLength(1);
    expect(screen.getAllByTestId("title-card")).toHaveLength(1);
    expect(screen.getByTestId("title-card").textContent).toBe("황녀의 로판 정원");
  });

  it("모드 링크가 공유 URL 변환과 선택 상태를 유지한다", () => {
    page("/explore?genres=판타지&status=completed&pricing=free&sort=rating&savedOnly=true&view=list");
    fireEvent.keyDown(screen.getByRole("button", { name: "더보기" }), { key: "Enter" });
    const links = ["바로 찾기", "조건으로 둘러보기", "취향 추천"].map((name) => screen.getByRole("menuitem", { name }));
    expect(links[1]?.getAttribute("aria-current")).toBe("page");
    const urls = links.map((link) => new URL(link.getAttribute("href") ?? "", "https://example.test"));
    expect(urls.map((url) => url.pathname)).toEqual(["/search", "/explore", "/recommend"]);
    for (const url of urls) {
      expect(url.searchParams.get("genres")).toBe("판타지");
      expect(url.searchParams.get("pricing")).toBe("free");
      expect(url.searchParams.get("savedOnly")).toBe("true");
    }
    expect(urls[1]?.searchParams.has("view")).toBe(false);
    expect(urls[2]?.searchParams.has("sort")).toBe(false);
  });

  it("장르 선택은 기존 조건과 추적 인자를 보존하고 show만 초기화한다", () => {
    page("/explore?genres=판타지&pricing=free&sort=rating&show=80&utm_source=test");
    openFilters();
    const genres = screen.getByRole("region", { name: "장르 선택" });
    fireEvent.click(moreGenres(genres).getByRole("button", { name: "액션" }));
    expect(params().get("genres")).toBe("판타지,액션");
    expect(params().get("pricing")).toBe("free");
    expect(params().get("sort")).toBe("rating");
    expect(params().get("utm_source")).toBe("test");
    expect(params().has("show")).toBe(false);
    expect(boundary.urls).toHaveBeenLastCalledWith(`/api/explore?${params().toString()}`);
  });

  it("첫 줄 밖의 선택도 직접 보이고 모든 장르는 더보기로 펴서 고른다", () => {
    page("/explore?genres=무협");
    // 고른 장르는 창을 열지 않아도 드러난다.
    expect(screen.getByRole("button", { name: "무협 해제" })).toBeTruthy();
    openFilters();
    const genres = screen.getByRole("region", { name: "장르 선택" });
    expect(within(genres).getByRole("button", { name: "무협" }).getAttribute("aria-pressed")).toBe("true");
    expect(within(genres).queryByRole("button", { name: "일상" })).toBeNull();
    fireEvent.click(moreGenres(genres).getByRole("button", { name: "일상" }));
    expect(params().get("genres")).toBe("무협,일상");
    const fewer = within(genres).getByRole("button", { name: "장르 접기" });
    expect(fewer.getAttribute("aria-expanded")).toBe("true");
    fireEvent.click(fewer);
    expect(within(genres).getByRole("button", { name: "무협" }).getAttribute("aria-pressed")).toBe("true");
    expect(within(genres).getByRole("button", { name: "일상" }).getAttribute("aria-pressed")).toBe("true");
  });

  it("선택 태그는 접힌 요약에 표시하고 보이지 않는 선택 태그도 유지한다", () => {
    page("/explore?tags=외부태그");
    fireEvent.click(screen.getByRole("button", { name: /상세 필터·태그/u }));
    const tags = detail("explore-page-tags");
    expect(tags.open).toBe(false);
    expect(tags.querySelector("summary")?.textContent).toContain("1개 선택");
    toggle(tags);
    const active = within(tags).getByRole("button", { name: /외부태그/ });
    expect(active.getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(within(tags).getByRole("button", { name: /태그 더 보기/ }));
    expect(within(tags).getByRole("button", { name: /태그13/ })).toBeTruthy();
    fireEvent.click(within(tags).getByRole("button", { name: "주요 태그만 보기" }));
    fireEvent.click(within(tags).getByRole("button", { name: /외부태그/ }));
    expect(params().has("tags")).toBe(false);
  });

  it("유형과 정렬의 URL 갱신 차이를 유지한다", () => {
    page("/explore?show=80&genres=판타지");
    openFilters();
    fireEvent.change(screen.getByRole("combobox", { name: "정렬" }), { target: { value: "rating" } });
    expect(params().get("sort")).toBe("rating");
    expect(params().get("show")).toBe("80");
    // 정렬을 바꾸면 필터 단추에 고른 이름이 보인다.
    expect(screen.getByRole("button", { name: /상세 필터·태그/u }).textContent).toContain("평점");
    fireEvent.click(screen.getByRole("button", { name: "웹소설 전환" }));
    expect(params().get("types")).toBe("webnovel");
    expect(params().has("show")).toBe(false);
  });

  it("여러 유형이 선택된 공유 URL을 단일 선택으로 몰래 바꾸지 않는다", () => {
    page("/explore?types=webtoon,webnovel&sort=rating&utm_source=shared");
    const applied = within(screen.getByRole("group", { name: "적용 중인 조건" }));
    expect(applied.getByRole("button", { name: "웹툰 해제" })).toBeTruthy();
    expect(applied.getByRole("button", { name: "웹소설 해제" })).toBeTruthy();
    openFilters();
    fireEvent.change(screen.getByRole("combobox", { name: "정렬" }), { target: { value: "newest" } });
    expect(params().get("types")?.split(",").sort()).toEqual(["webnovel", "webtoon"]);
    expect(params().get("utm_source")).toBe("shared");
  });

  it("상세 패널은 기존 facet·플랫폼·찜 개수를 받으며 여닫아도 조건을 잃지 않는다", () => {
    boundary.saved = new Set(["one"]);
    page("/explore?genres=판타지");
    const button = screen.getByRole("button", { name: /상세 필터/ });
    expect(button.getAttribute("aria-controls")).toBe("explore-page-filter-panel");
    fireEvent.click(button);
    expect(document.body.style.overflow).toBe("hidden");
    const panel = screen.getByTestId("filter-panel");
    expect(panel.getAttribute("data-facets")).toBe("saved,type,status,platform,age,pricing,minRating,year,tag,adapted");
    expect(panel.getAttribute("data-platforms")).toBe("naver-webtoon");
    expect(panel.getAttribute("data-saved-count")).toBe("1");
    fireEvent.click(within(panel).getByRole("button", { name: "찜만 전환" }));
    expect(params().get("savedOnly")).toBe("true");
    expect(screen.getAllByTestId("title-card")).toHaveLength(1);
    fireEvent.click(screen.getByRole("button", { name: "필터 닫기" }));
    expect(document.body.style.overflow).not.toBe("hidden");
    expect(document.activeElement).toBe(button);
    fireEvent.click(button);
    expect(screen.getByTestId("filter-panel").textContent).toContain('"savedOnly":true');
  });

  it("찜·가격 클라이언트 필터는 실제 코어 함수를 계속 사용한다", () => {
    boundary.data = response([title("one"), title("two", "paid"), title("three")]);
    boundary.saved = new Set(["one", "two"]);
    page("/explore?savedOnly=true&pricing=free");
    const cards = screen.getAllByTestId("title-card");
    expect(cards.map((card) => card.getAttribute("data-title-id"))).toEqual(["one"]);
  });

  it("안내 반복 토글은 결과 DOM과 URL을 유지하며 기존 아트·내비·프리셋을 남긴다", () => {
    page("/explore?genres=판타지&sort=rating");
    const guide = detail("explore-page-guide");
    const first = screen.getAllByTestId("title-card")[0];
    const original = params().toString();
    for (let index = 0; index < 3; index += 1) { toggle(guide); expect(guide.open).toBe(true); toggle(guide); expect(guide.open).toBe(false); }
    expect(screen.getAllByTestId("title-card")[0]).toBe(first);
    expect(params().toString()).toBe(original);
    toggle(guide);
    expect(within(guide).getByTestId("existing-prism-art").getAttribute("data-card-id")).toBe("nb-explore-spectrum");
    expect(within(guide).queryByRole("navigation", { name: "작품 발견 방식" })).toBeNull();
    expect(within(guide).queryByRole("navigation", { name: "문맥 안내" })).toBeNull();
    expect(within(guide).getByTestId("explore-rea-directory-bar")).toBeTruthy();
    expect(guide.querySelector('a[href="/random?genre=%ED%8C%90%ED%83%80%EC%A7%80"]')).not.toBeNull();
  });

  it("로딩은 결과 그리드와 숫자를 정상 결과로 가장하지 않는다", () => {
    boundary.loading = true; boundary.data = null;
    page();
    expect(screen.getByRole("region", { name: "탐색 결과" }).getAttribute("aria-busy")).toBe("true");
    expect(screen.getByLabelText("작품을 불러오는 중").children).toHaveLength(10);
    expect(screen.getByRole("status", { name: "탐색 결과 상태" }).textContent).toBe("불러오는 중…");
    expect(screen.queryByTestId("title-card")).toBeNull();
  });

  it("오류·재시도를 보존하고 오류를 0편으로 표시하지 않는다", () => {
    boundary.error = "테스트 오류"; boundary.data = null;
    page();
    expect(screen.getByRole("alert").textContent).toContain("테스트 오류");
    expect(screen.getByRole("status", { name: "탐색 결과 상태" }).textContent).toBe("작품 수 확인 불가");
    fireEvent.click(within(screen.getByRole("alert")).getByRole("button"));
    expect(boundary.reload).toHaveBeenCalledTimes(1);
    expect(screen.queryByText("조건에 맞는 작품이 없어요.")).toBeNull();
  });

  it("정상 빈 결과는 VibrantVisualEmptyState와 조건 초기화 링크·탐색 엠블럼을 유지한다", () => {
    boundary.data = response([]);
    page("/explore?genres=판타지");
    const results = screen.getByRole("region", { name: "탐색 결과" });
    expect(within(results).getByText("조건에 맞는 작품이 없어요.")).toBeTruthy();
    const emptyState = within(results).getByTestId("explore-visual-empty-state");
    expect(emptyState.getAttribute("data-vibrant-empty")).toBe("true");
    expect(emptyState.querySelector(".vp-empty-step-hints")).toBeNull();
    const directReset = within(results).getAllByRole("link", { name: "필터 초기화" }).find((link) => !link.closest("details"));
    expect(directReset?.getAttribute("href")).toBe("/explore");
    expect(emptyState.querySelector("img")?.getAttribute("src")).toBe("/assets/studio/vibrant-sprites/emblem-discover.webp");
  });

  it("장르 그림과 ExploreSpectrumVisualStrip(컬러 바·디오라마·3컷 브리지 SVG)을 렌더링한다", async () => {
    page("/explore?genres=판타지");
    openFilters();
    const genres = screen.getByRole("region", { name: "장르 선택" });
    const fantasyBtn = within(genres).getByRole("button", { name: "판타지" });
    expect(fantasyBtn.getAttribute("aria-pressed")).toBe("true");
    expect(fantasyBtn.querySelector("img")?.getAttribute("src")).toBe(genreArt("판타지"));
    fireEvent.click(screen.getByRole("button", { name: "필터 닫기" }));
    await openPageExtras();

    const strip = screen.getByTestId("explore-spectrum-visual-strip");
    expect(strip.className).toContain("atelier-chromatic-card");
    expect(within(strip).getByTestId("explore-spectrum-gradient-bar").style.background).toContain("oklch(");
    const art = within(strip).getByTestId("explore-spectrum-art-card").querySelector('img[src="/assets/site-experience/site-art-v1/cards/nb-explore-spectrum-640.webp"]');
    expect(art?.getAttribute("width")).toBe("640");
    expect(art?.getAttribute("height")).toBe("360");
    expect(art?.className).toContain("object-cover");
    expect(within(strip).getByTestId("explore-three-cut-bridge-svg")).toBeTruthy();

    toggle(detail("explore-page-guide"));
    expect(screen.getByTestId("explore-guide-summary").querySelectorAll("span")).toHaveLength(3);
  });

  it("수동 더 보기는 기존 pageSize와 정렬을 보존한다", () => {
    boundary.data = response([title("one"), title("two"), title("three")], 1);
    page("/explore?genres=판타지&sort=rating");
    expect(screen.getAllByTestId("title-card")).toHaveLength(1);
    fireEvent.click(within(screen.getByRole("region", { name: "탐색 결과" })).getByRole("button", { name: /더 보기/ }));
    expect(params().get("show")).toBe("3");
    expect(params().get("sort")).toBe("rating");
  });

  it.each([
    ["로컬 대체 목록", "local-static-fallback", 2],
    ["한 묶음을 더 본 목록", "catalog", 4],
  ] as const)("%s에서는 하단 링크를 밀어내지 않고 버튼으로 다음 묶음을 보여 준다", (_, source, count) => {
    const observe = vi.fn();
    vi.stubGlobal("IntersectionObserver", class {
      observe = observe;
      disconnect = vi.fn();
    });
    const data = response(Array.from({ length: 7 }, (__, index) => title(String(index))), count);
    boundary.data = { ...data, catalog: { ...data.catalog, source } };
    page("/explore?genres=판타지&sort=rating");
    const results = screen.getByRole("region", { name: "탐색 결과" });
    // 쪽 머리 그림도 화면에 들어올 때를 지켜보므로 결과 목록 안의 감시만 센다.
    expect(observe.mock.calls.filter(([node]) => results.contains(node as Node))).toEqual([]);
    expect(screen.getAllByTestId("title-card")).toHaveLength(count);
    fireEvent.click(within(results).getByRole("button", { name: /더 보기/u }));
    expect(params().get("show")).toBe(String(count + data.pageSize));
    expect(params().get("sort")).toBe("rating");
    expect(params().get("genres")).toBe("판타지");
  });

  it("IntersectionObserver와 로딩 중 중복 호출 방지를 유지한다", () => {
    const observed: { callback?: IntersectionObserverCallback } = {};
    const disconnect = vi.fn();
    vi.stubGlobal("IntersectionObserver", class {
      constructor(callback: IntersectionObserverCallback) { observed.callback = callback; }
      observe = vi.fn(); disconnect = disconnect;
    });
    boundary.data = response([title("one"), title("two")], 1);
    const view = page();
    const trigger = () => {
      const callback = observed.callback;
      if (!callback) throw new Error("observer callback missing");
      callback([{ isIntersecting: true } as IntersectionObserverEntry], {} as IntersectionObserver);
    };
    act(trigger);
    expect(params().get("show")).toBe("3");
    boundary.loading = true;
    view.rerender(tree("/explore"));
    const previous = params().toString();
    act(trigger);
    expect(params().toString()).toBe(previous);
    view.unmount();
    expect(disconnect).toHaveBeenCalled();
  });

  it("외부 탐색 후 Back/Forward가 현재 조건·정렬을 복원한다", () => {
    page("/explore?genres=판타지&sort=rating");
    openFilters();
    fireEvent.click(screen.getByRole("button", { name: "다른 탐색" }));
    expect(params().get("genres")).toBe("액션");
    fireEvent.click(screen.getByRole("button", { name: "뒤로" }));
    expect(params().get("genres")).toBe("판타지");
    expect((screen.getByRole("combobox", { name: "정렬" }) as HTMLSelectElement).value).toBe("rating");
    fireEvent.click(screen.getByRole("button", { name: "앞으로" }));
    expect(params().get("sort")).toBe("newest");
  });

  it("48px 목표·16px 입력·focus·최소 폭·reduced motion 계약을 전용 CSS 안에 둔다", () => {
    const css = readFileSync(resolve(import.meta.dirname, "explore-page-layout.css"), "utf8");
    expect(css).toContain("min-height: 48px");
    expect(css).toContain("font-size: 16px");
    expect(css).toContain("#main-content .explore-page-layout :is(button, summary, select)");
    expect(css).toContain("min-block-size: 48px");
    expect(css).toContain("min-inline-size: 48px");
    expect(css).toContain("minmax(0, 1fr) auto");
    expect(css).toContain(":focus-visible");
    expect(css).toContain("prefers-reduced-motion: reduce");
    expect(css).toContain("var(--color-on-accent)");
    expect(css).not.toMatch(/#[0-9a-f]{3,8}\b/iu);
    expect(css).not.toContain(".container > header");
  });

  it("5대 작품 찾기 허브 전환 레일과 장르·검색어 문맥을 유지한 /create 창작 브리지를 제공한다", () => {
    boundary.data = response([title("one")]);
    page("/explore?genres=판타지&q=아카데미");
    const hubNav = screen.getByTestId("catalog-hub-nav");
    fireEvent.keyDown(within(hubNav).getByRole("button"), { key: "Enter" });
    expect(screen.getAllByRole("menuitem").map((item) => new URL(item.getAttribute("href") ?? "", "https://example.test").pathname))
      .toEqual(["/discover", "/explore", "/ranking", "/calendar", "/search"]);
    expect(screen.getByRole("menuitem", { name: "장르·조건" }).getAttribute("aria-current")).toBe("page");

    const createLink = screen.getByTestId("explore-create-bridge-link");
    expect(createLink.getAttribute("href")).toBe(
      `/create?genre=${encodeURIComponent("판타지")}&q=${encodeURIComponent("아카데미")}`,
    );
  });
});
