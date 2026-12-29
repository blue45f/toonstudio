// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { DiscoverShelves } from "./DiscoverShelves";
import { ExplorePage } from "./ExplorePage";
import type { DiscoverHomeSnapshot } from "./discover-home";
import { TitlePoster } from "@/shared/components/title-poster";
import { buildSafeCoverBackground } from "@/shared/lib/cover-fallback-palette";
import { useI18n } from "@/shared/lib/i18n-core";
import type { Title } from "@/shared/lib/types";

const exploreMocks = vi.hoisted(() => ({
  calls: [] as string[],
}));

vi.mock("@/platform/environment/use-app-config", () => ({
  useAppConfig: () => ({ showCovers: true, showSynopsis: true }),
}));

vi.mock("@/platform/use-api-resource", () => ({
  useApiResource: (url: string | null) => {
    const query = url?.split("?")[1] ?? "";
    const sort = new URLSearchParams(query).get("sort") ?? "popular";
    if (url && !exploreMocks.calls.includes(sort)) {
      exploreMocks.calls.push(sort);
    }
    const sampleUrl =
      sort === "newest"
        ? "https://ccdn.lezhin.com/v2/comics/5111/images/tall.jpg"
        : `https://image-comic.pstatic.net/webtoon/100${sort.length}/thumbnail/thumb_${sort}.jpg`;
    const sampleTitle = buildTitleFixture(`sort-${sort}`, `${sort} 대표작`, sampleUrl, ["판타지", "액션"]);
    return {
      data: {
        filters: { sort },
        current: { genre: "", tag: "", type: "all", sort },
        results: [sampleTitle],
        shown: [sampleTitle],
        hasMore: false,
        showCount: 1,
        pageSize: 24,
        tags: [],
        genres: ["판타지", "로맨스"],
        catalog: { platformCoverage: [], filteredPlatformCoverage: [] },
        generatedAt: "2026-12-07T00:00:00Z",
        source: "test",
      },
      loading: false,
      error: null,
      reload: vi.fn(),
    };
  },
}));

function buildTitleFixture(
  slug: string,
  title: string,
  coverImage: string | undefined,
  genres: string[],
  cover: [string, string] = ["#000000", "#111111"],
): Title {
  return {
    id: `work-${slug}`,
    slug,
    title,
    type: "webtoon",
    author: "테스트 작가",
    artist: "테스트 작가",
    genres,
    tags: ["모험"],
    synopsis: "테스트 작품 시놉시스",
    cover,
    coverImage,
    status: "ongoing",
    ageRating: "all",
    releaseYear: 2026,
    availability: [{ platformId: "naver-webtoon", pricing: "free" }],
    stats: {
      views: 120_000,
      likes: 4_500,
      bookmarks: 1_200,
      ratingAvg: 4.8,
      ratingCount: 320,
      ratingDist: [0, 0, 10, 50, 260],
      rankDelta: 3,
      trendingScore: 95,
      completionRate: 88,
      bingeIndex: 76,
    },
  };
}

const initialLang = useI18n.getState().lang;

beforeEach(() => {
  exploreMocks.calls = [];
  // jsdom에는 창을 여닫는 메서드가 없다.
  Object.assign(HTMLDialogElement.prototype, {
    showModal(this: HTMLDialogElement) { this.setAttribute("open", ""); },
    close(this: HTMLDialogElement) { this.removeAttribute("open"); this.dispatchEvent(new Event("close")); },
  });
  useI18n.getState().setLang("ko");
  vi.stubGlobal("matchMedia", (query: string) => ({
    matches: false,
    media: query,
    onchange: null,
    addListener: vi.fn(),
    removeListener: vi.fn(),
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    dispatchEvent: vi.fn(() => false),
  }));
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  Reflect.deleteProperty(HTMLDialogElement.prototype, "showModal");
  Reflect.deleteProperty(HTMLDialogElement.prototype, "close");
  vi.unstubAllGlobals();
  useI18n.getState().setLang(initialLang);
});

function LocationDisplay() {
  const loc = useLocation();
  return <output data-testid="explore-location">{`${loc.pathname}${loc.search}`}</output>;
}

describe("카탈로그 썸네일 프록시·정렬·타이포 폴백 무결성", () => {
  it("어두운 검은색 cover 배열이나 CDN 404 실패 시에도 검은 빈 타일이 아닌 장르 색 기반 타이포 북커버를 그린다", () => {
    const bg = buildSafeCoverBackground({ cover: ["#000000", "#090909"], genres: ["로맨스"] });
    expect(bg).not.toContain("#000000");
    expect(bg).toContain("oklch(");

    const deletedTitle = buildTitleFixture(
      "deleted-lezhin",
      "사라진 연재작",
      "https://ccdn.lezhin.com/v2/comics/deleted/images/tall.jpg",
      ["판타지", "로맨스"],
      ["#000000", "#111111"],
    );

    const view = render(
      <MemoryRouter>
        <TitlePoster title={deletedTitle} hideOverlayText size="sm" rank={10} />
      </MemoryRouter>,
    );

    const realCover = () => Array.from(view.container.querySelectorAll("img")).find((image) => !image.closest('[data-cover-fallback="true"]'));
    const img = realCover();
    if (!img) throw new Error("실제 표지가 없습니다.");
    expect(img.getAttribute("src")).toContain("/api/cover?u=");

    fireEvent.error(img);
    fireEvent.error(realCover() ?? img);

    const fallback = view.container.querySelector('[data-cover-fallback="true"]');
    expect(fallback).not.toBeNull();
    expect(fallback?.textContent).toContain("사라진 연재작");
    expect(fallback?.textContent).toContain("판타지");
    expect(view.container.querySelector("[data-title-poster-rank]")?.textContent).toBe("10");
    const genre = fallback?.querySelector("[data-title-poster-genre]");
    expect(genre?.textContent).toBe("판타지");
    expect(genre?.classList.contains("text-on-scrim")).toBe(true);
  });

  it("DiscoverShelves의 인기·평점·기다무·최신 선반이 모두 네이버 CDN 포함 썸네일과 폴백을 함께 렌더링한다", () => {
    const snapshot: DiscoverHomeSnapshot = {
      featured: [
        buildTitleFixture("feat-1", "인기 화산", "https://image-comic.pstatic.net/webtoon/1/thumb.jpg", ["무협"]),
      ],
      topRated: [
        buildTitleFixture("top-1", "고평점 작품", "https://image-comic.pstatic.net/webtoon/2/thumb.jpg", ["로판"]),
      ],
      waitFree: [
        buildTitleFixture("wait-1", "기다무 작품", "https://dn-img-page.kakao.com/kakaopage/3/thumb.jpg", ["판타지"]),
      ],
      newest: [
        buildTitleFixture("new-1", "신작 레진", "https://ccdn.lezhin.com/v2/comics/4/images/tall.jpg", ["액션"]),
      ],
      todayDay: "mon",
      todayReleases: [],
      genres: ["무협", "로판", "판타지", "액션"],
      stats: { titles: 60234, platforms: 8, genres: 18 },
      generatedAt: "2026-12-07T00:00:00.000Z",
    };

    const view = render(
      <MemoryRouter>
        <DiscoverShelves snapshot={snapshot} loading={false} error={null} onRetry={() => undefined} />
      </MemoryRouter>,
    );

    const imgs = Array.from(view.container.querySelectorAll("img"));
    const upstreamHosts = imgs
      .map((img) => {
        const rawSrc = img.getAttribute("src") ?? "";
        if (!rawSrc) return null;
        try {
          const parsed = new URL(rawSrc, "https://www.toonstudio.cloud");
          if (parsed.pathname === "/api/cover") {
            const target = parsed.searchParams.get("u");
            return target ? new URL(target).hostname : null;
          }
          return parsed.hostname;
        } catch {
          return null;
        }
      })
      .filter((host): host is string => host !== null);
    expect(upstreamHosts).toContain("image-comic.pstatic.net");
    expect(upstreamHosts).toContain("ccdn.lezhin.com");
    expect(upstreamHosts).toContain("dn-img-page.kakao.com");
  });

  it("ExplorePage의 모든 정렬 탭(popular·rating·trending·newest)이 각 정렬별 표지와 안전한 폴백을 렌더링한다", async () => {
    render(
      <MemoryRouter initialEntries={["/explore"]}>
        <Routes>
          <Route
            path="/explore"
            element={
              <>
                <ExplorePage />
                <LocationDisplay />
              </>
            }
          />
        </Routes>
      </MemoryRouter>,
    );

    fireEvent.click(screen.getByRole("button", { name: "상세 필터·태그" }));
    const sortSelect = screen.getByRole("combobox", { name: "정렬" }) as HTMLSelectElement;

    for (const sortKey of ["popular", "rating", "trending", "newest"] as const) {
      fireEvent.change(sortSelect, { target: { value: sortKey } });
      await waitFor(() => {
        expect(screen.getAllByText(new RegExp(`${sortKey} 대표작`, "u")).length).toBeGreaterThan(0);
      });
      const card = screen.getAllByText(new RegExp(`${sortKey} 대표작`, "u"))[0]?.closest("article, a, li");
      const img = Array.from(card?.querySelectorAll("img") ?? []).find((image) => !image.closest('[data-cover-fallback="true"]')) ?? null;
      expect(img).not.toBeNull();
      expect(img?.getAttribute("src")).toContain("/api/cover?u=");
    }

    expect(exploreMocks.calls).toEqual(expect.arrayContaining(["popular", "rating", "trending", "newest"]));
  });
});
