// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { ReactNode } from "react";
import { MemoryRouter, useLocation } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { RankRow } from "@/shared/components/rank-row";
import { RankingBoard } from "@/shared/components/ranking-board";
import { TitleCard } from "@/shared/components/title-card";
import { Carousel } from "@/shared/components/ui/carousel";
import { useI18n } from "@/shared/lib/i18n-core";
import { buildThreeCutRemixBlueprint } from "@/shared/lib/title-to-three-cut-remix-bridge";
import type { RankedTitle } from "@/shared/lib/ranking";
import type { Title } from "@/shared/lib/types";

import { DiscoverShelves } from "./DiscoverShelves";
import { DiscoverSpotlight } from "./DiscoverSpotlight";
import { RankingPage } from "./RankingPage";
import { TitleDetailHero } from "./TitleDetailHero";
import { exploreHrefForMoodSelection } from "./discover-mood-curator";
import type { DiscoverHomeSnapshot } from "./discover-home";
import { TitleDetailQuickDecisionRibbon } from "./discovery-ribbons/TitleDetailQuickDecisionRibbon";

const apiBoundary = vi.hoisted(() => ({ fetch: vi.fn() }));
vi.mock("@/platform/api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/platform/api")>()),
  apiFetch: apiBoundary.fetch,
  publicCatalogFetch: apiBoundary.fetch,
}));
vi.mock("@/shared/seo/use-document-title", () => ({ useJsonLd: vi.fn() }));
vi.mock("@/shared/fx", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/shared/fx")>()),
  playSfx: vi.fn(),
  triggerParticleBurst: vi.fn(),
}));
vi.mock("@/shared/hooks/use-carousel", () => ({
  useCarousel: () => ({
    emblaRef: vi.fn(),
    selectedIndex: 0,
    snapCount: 2,
    canPrev: true,
    canNext: true,
    scrollPrev: vi.fn(),
    scrollNext: vi.fn(),
    scrollTo: vi.fn(),
    hasPagination: true,
    onKeyDown: vi.fn(),
  }),
}));
vi.mock("@/shared/components/cover-image", () => ({
  CoverImage: ({ src, alt }: { readonly src: string; readonly alt: string }) => (
    <img src={src} alt={alt} />
  ),
}));
vi.mock("@/shared/components/ui/card-3d", () => ({
  Card3D: ({ children, className }: { readonly children: ReactNode; readonly className?: string }) => (
    <div className={className}>{children}</div>
  ),
}));

function makeTitle(id: string, overrides: Partial<Title> = {}): Title {
  return {
    id,
    slug: `slug-${id}`,
    type: "webtoon",
    title: `작품 ${id}`,
    author: "김작가",
    genres: ["액션", "판타지"],
    tags: ["성장"],
    synopsis: "치밀한 전개와 생동감 있는 연출의 작품 줄거리.",
    cover: ["oklch(0.55 0.14 28)", "oklch(0.32 0.10 245)"],
    coverImage: "https://example.com/cover.webp",
    status: "ongoing",
    ageRating: "12",
    releaseYear: 2026,
    totalEpisodes: 36,
    availability: [
      {
        platformId: "naver-webtoon",
        pricing: "free",
        url: "https://comic.naver.com/webtoon/list?titleId=77",
      },
    ],
    stats: {
      views: 520000,
      likes: 18000,
      bookmarks: 9400,
      ratingAvg: 4.8,
      ratingCount: 310,
      ratingDist: [2, 3, 10, 45, 250],
      rankDelta: 3,
      trendingScore: 91,
      completionRate: 84,
      bingeIndex: 88,
    },
    ...overrides,
  };
}

function makeSnapshot(overrides: Partial<DiscoverHomeSnapshot> = {}): DiscoverHomeSnapshot {
  const tenTitles = Array.from({ length: 10 }, (_, idx) =>
    makeTitle(`shelf-${idx + 1}`, {
      genres: idx % 2 === 0 ? ["로맨스", "드라마"] : ["스릴러", "SF"],
    }),
  );
  return {
    spotlight: makeTitle("lead", { genres: ["로맨스", "드라마"] }),
    featured: [
      makeTitle("f1", { genres: ["스릴러", "SF"] }),
      makeTitle("f2", { genres: ["액션", "무협"] }),
    ],
    todayDay: "금",
    todayReleases: tenTitles,
    topRated: tenTitles.slice(0, 3),
    waitFree: tenTitles.slice(0, 2),
    newest: tenTitles.slice(0, 2),
    genres: ["로맨스", "액션", "스릴러"],
    stats: { titles: 10, platforms: 2, genres: 3 },
    generatedAt: "2026-12-05T00:00:00.000Z",
    ...overrides,
  };
}

function LocationProbe() {
  const { pathname, search } = useLocation();
  return <output data-testid="vivid-location">{`${pathname}${search}`}</output>;
}

beforeEach(() => {
  useI18n.setState({ lang: "ko" });
  apiBoundary.fetch.mockReset();
  const sampleItems: RankedTitle[] = [
    { rank: 1, score: 94.2, delta: 2, title: makeTitle("r1") },
    { rank: 2, score: 88.5, delta: 0, title: makeTitle("r2") },
  ];
  apiBoundary.fetch.mockImplementation(async () =>
    new Response(
      JSON.stringify({
        items: sampleItems,
        meta: {
          refreshSeconds: 300,
          availablePlatforms: ["naver-webtoon"],
          generatedAt: "2026-12-05T00:00:00Z",
          reliability: { confidence: 90 },
        },
        insights: null,
      }),
      { status: 200 },
    ),
  );
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("탐색 · 작품 상세 · 통합 랭킹 비비드 & 초직관 UX 계약", () => {
  it("TitlePoster 순위 배지(좌상단)와 TitleCard 북마크(우상단)가 충돌 없이 분리되고 sm 카드는 아트-퍼스트로 압축된다", () => {
    const sample = makeTitle("corner");
    const { container } = render(
      <MemoryRouter>
        <TitleCard title={sample} rank={1} size="sm" />
      </MemoryRouter>,
    );

    const rankBadge = container.querySelector('[data-title-poster-rank="1"]');
    const bookmarkWrap = container.querySelector("[data-title-card-bookmark]");
    expect(rankBadge).not.toBeNull();
    expect(bookmarkWrap).not.toBeNull();
    expect(rankBadge?.className).toContain("left-2");
    expect(rankBadge?.className).toContain("top-2");
    expect(rankBadge?.className).not.toContain("right-2");
    expect(bookmarkWrap?.className).toContain("right-2");
    expect(bookmarkWrap?.className).toContain("top-2");

    // 좁은 레일(size="sm")은 줄거리를 숨기고 제목 + 대표 장르/평점 1줄만 유지한다.
    const article = container.querySelector('article[data-art-first="true"]');
    expect(article).not.toBeNull();
    expect(article?.textContent).toContain(sample.title);
    expect(article?.textContent).toContain("액션");
    expect(article?.textContent).not.toContain(sample.synopsis);
  });

  it("Carousel 뷰포트는 틸트 클리핑 방지 여백(py-2 -my-2)을 확보하고 DiscoverShelves는 노출 시 첫 8장을 렌더링한다", () => {
    const shelfObservers = new Map<Element, IntersectionObserverCallback>();
    vi.stubGlobal(
      "IntersectionObserver",
      class {
        constructor(private readonly callback: IntersectionObserverCallback) {}
        observe(node: Element) {
          const shelf = node.closest(".discover-shelf-section");
          if (shelf) shelfObservers.set(shelf, this.callback);
        }
        disconnect = vi.fn();
      },
    );

    const { container } = render(
      <MemoryRouter>
        <Carousel ariaLabel="테스트 레일">
          {[<div key="1">1</div>, <div key="2">2</div>]}
        </Carousel>
      </MemoryRouter>,
    );
    const viewport = container.querySelector<HTMLElement>("[data-carousel-viewport]");
    expect(viewport?.className).toContain("py-2");
    expect(viewport?.className).toContain("-my-2");
    expect(viewport?.getAttribute("data-can-prev")).toBe("true");
    expect(viewport?.getAttribute("data-can-next")).toBe("true");
    expect(viewport?.getAttribute("data-edge-fade")).toBe("both");
    expect(viewport?.style.maskImage).toMatch(/(?:0\.9|90%)\)/u);
    expect(viewport?.style.maskImage).not.toContain("transparent");
    const carouselSource = readFileSync(
      resolve(process.cwd(), "apps/web/src/shared/components/ui/carousel.tsx"),
      "utf8",
    );
    expect(carouselSource).toContain("maskImage");
    expect(carouselSource).toContain("WebkitMaskImage");
    expect(carouselSource).toContain("24px");

    cleanup();
    const shelvesView = render(
      <MemoryRouter>
        <DiscoverShelves
          snapshot={makeSnapshot()}
          loading={false}
          error={null}
          onRetry={vi.fn()}
        />
      </MemoryRouter>,
    );
    const firstShelfList = shelvesView.container.querySelector(".discover-shelf-section");
    if (!firstShelfList) throw new Error("첫 추천 선반이 없습니다.");
    expect(firstShelfList.querySelectorAll('article[data-art-first="true"]')).toHaveLength(0);
    const revealFirstShelf = shelfObservers.get(firstShelfList);
    if (!revealFirstShelf) throw new Error("첫 추천 선반의 노출 관찰자가 없습니다.");
    // 첫 선반만 화면에 들어오게 해 초기 8장 제한을 검증한다.
    act(() => {
      revealFirstShelf([{ isIntersecting: true } as IntersectionObserverEntry], {} as IntersectionObserver);
    });
    const cardsInFirstShelf = firstShelfList.querySelectorAll('article[data-art-first="true"]');
    expect(cardsInFirstShelf).toHaveLength(8);
  });

  it("DiscoverSpotlight는 작품 전환마다 장르 스펙트럼 변수를 갱신하고 스크림 폭을 축소한다", () => {
    const { container } = render(
      <MemoryRouter>
        <DiscoverSpotlight snapshot={makeSnapshot()} loading={false} />
      </MemoryRouter>,
    );

    const spotlight = container.querySelector<HTMLElement>("[data-discover-spotlight]");
    const initialSpectrum = spotlight?.style.getPropertyValue("--spotlight-spectrum") ?? "";
    expect(initialSpectrum).toContain("linear-gradient(");

    const switchButtons = within(
      screen.getByRole("group", { name: "대표 추천 전환" }),
    ).getAllByRole("button");
    fireEvent.click(switchButtons[1]!);

    const nextSpectrum = spotlight?.style.getPropertyValue("--spotlight-spectrum") ?? "";
    expect(nextSpectrum).toContain("linear-gradient(");
    expect(nextSpectrum).not.toBe(initialSpectrum);

    const hubCss = readFileSync(
      resolve(process.cwd(), "apps/web/src/domains/catalog/discover-hub-layout.css"),
      "utf8",
    );
    expect(hubCss).toContain("46%");
    expect(hubCss).toContain("62%");
  });

  it("exploreHrefForMoodSelection은 선택한 moodId의 장르·태그 쿼리를 실제 /explore URL에 반영한다", () => {
    const heartUrl = new URL(
      exploreHrefForMoodSelection({ moodId: "heart", tempoId: "focus-30m" }),
      "https://example.test",
    );
    expect(heartUrl.pathname).toBe("/explore");
    expect(heartUrl.searchParams.get("genres")).toContain("로맨스");
    expect(heartUrl.searchParams.get("status")).toBe("ongoing");

    const healingUrl = new URL(
      exploreHrefForMoodSelection({ moodId: "healing", tempoId: "quick-5m" }),
      "https://example.test",
    );
    expect(healingUrl.searchParams.get("genres")).toContain("일상");
    expect(healingUrl.searchParams.get("tags")).toBe("힐링");
    expect(healingUrl.searchParams.get("sort")).toBe("newest");

    const thrillUrl = new URL(
      exploreHrefForMoodSelection({ moodId: "thrill", tempoId: "binge-complete" }),
      "https://example.test",
    );
    expect(thrillUrl.searchParams.get("genres")).toContain("스릴러");
    expect(thrillUrl.searchParams.get("status")).toBe("completed");
  });

  it("TitleDetailHero와 QuickDecisionRibbon은 스펙트럼 3px 복구·단일 주 CTA를 충족한다", () => {
    const sample = makeTitle("detail");
    const remixBlueprint = buildThreeCutRemixBlueprint({ slug: sample.slug, genres: sample.genres });

    const { container } = render(
      <MemoryRouter initialEntries={["/title/slug-detail"]}>
        <TitleDetailHero
          title={sample}
          reviewAvg={4.8}
          reviewCount={310}
          estimated={false}
          firstEpisodeHref="/title/slug-detail/read/1"
        />
        <TitleDetailQuickDecisionRibbon
          title={sample}
          episodes={[{ number: 1, title: "1화", status: "published" }]}
          showAvailability
          firstEpisodeHref="/title/slug-detail/read/1"
          remixBlueprint={remixBlueprint}
        />
      </MemoryRouter>,
    );

    // 줄거리는 머리에서 되풀이하지 않고 아래 "작품 소개" 구간에만 있다.
    expect(screen.queryByText(sample.synopsis)).toBeNull();
    expect(container.querySelector(".title-detail-spectrum-edge")).not.toBeNull();
    expect(screen.getByTestId("title-detail-hero-genres").textContent).toContain("액션");

    const ribbonCta = screen.getByTestId("title-decision-read-first");
    expect(ribbonCta.className.split(/\s+/u)).not.toContain("bg-accent");
    expect(ribbonCta.className).toContain("border-accent/55");

    const w4Css = readFileSync(
      resolve(process.cwd(), "apps/web/src/domains/catalog/discovery-ribbons/catalog-discovery-ribbons.css"),
      "utf8",
    );
    expect(w4Css).toMatch(/\.catalog-w4-spectrum-strip\s*\{[^}]*height:\s*3px;[^}]*--w4-spectrum/u);
  });

  it("RankingPage와 RankingBoard가 단일 URL searchParams(axis/period/platform)를 동기화하고 RankRow는 54px 썸네일과 단일 토글을 유지한다", async () => {
    const { container } = render(
      <MemoryRouter initialEntries={["/ranking"]}>
        <RankingPage />
        <LocationProbe />
      </MemoryRouter>,
    );

    await waitFor(() => expect(apiBoundary.fetch).toHaveBeenCalled());
    fireEvent.keyDown(screen.getByRole("button", { name: /랭킹 기준/u }), { key: "Enter" });
    fireEvent.click(screen.getByRole("menuitemcheckbox", { name: "평점 명작" }));
    fireEvent.click(screen.getByRole("button", { name: "거르기" }));
    fireEvent.change(screen.getByRole("combobox", { name: "랭킹 기간" }), {
      target: { value: "monthly" },
    });

    await waitFor(() => {
      const current = screen.getByTestId("vivid-location").textContent ?? "";
      expect(current).toContain("axis=rating");
      expect(current).toContain("period=monthly");
    });

    // RankRow 단독 검증: 54px 썸네일 + 작품 링크 하나 + 포인터·초점이 올 때만 나오는 "왜?" 토글 하나
    cleanup();
    const rowView = render(
      <MemoryRouter>
        <RankRow
          ranked={{ rank: 1, score: 92.4, delta: 2, title: makeTitle("row-1") }}
          axis="popular"
          entryIndex={0}
        />
      </MemoryRouter>,
    );
    expect(rowView.container.querySelector('[data-rank-row-badge="1"]')?.tagName).toBe("DIV");
    expect(rowView.container.querySelectorAll('button[aria-expanded]')).toHaveLength(1);
    expect(rowView.getByTestId("rank-row-why-btn")).toBeTruthy();
    expect(rowView.container.querySelectorAll("a")).toHaveLength(1);
    expect(rowView.container.querySelector("a")?.getAttribute("href")).toBe("/title/slug-row-1");
    expect(rowView.container.querySelector(".w-\\[54px\\]")).toBeTruthy();
    // 손가락 화면에서는 숨기고(자세히 화면이 맡는다), 포인터 화면에서는 줄 위에서만 보인다.
    const why = rowView.getByTestId("rank-row-why-btn");
    expect(why.className).toContain("[@media(hover:none)]:hidden");
    expect(why.className).toContain("group-hover/row:opacity-100");

    // 단독 RankingBoard 호환성 유지
    expect(RankingBoard).toBeTypeOf("function");
    expect(container).toBeTruthy();
  });
});
