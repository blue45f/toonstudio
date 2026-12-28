// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import type { ComponentProps, ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { LibraryView } from "@/shared/components/library-view";
import { useApp } from "@/shared/lib/store";
import type { ReadState, Title } from "@/shared/lib/types";

import { LibraryReadingMomentumBar } from "./discovery-ribbons/LibraryReadingMomentumBar";

const mocks = vi.hoisted(() => ({
  apiFetch: vi.fn(),
}));

vi.mock("@/platform/api", () => ({ apiFetch: mocks.apiFetch, publicCatalogFetch: mocks.apiFetch }));
vi.mock("@/shared/lib/i18n-bilingual-copy", () => ({
  useBilingual: () => (ko: string) => ko,
  useBilingualI18nRevision: () => undefined,
  getActiveI18nLocale: () => "ko",
  translateCurrentStaticSourceText: (_s: string, _l: string, src: string) => src,
}));
vi.mock("@/shared/rest-status-i18n", () => ({
  restStatusText: (_key: string, fallback: string) => fallback,
}));
vi.mock("@/shared/components/library-view-collections", () => ({
  CollectionsTab: () => null,
}));
vi.mock("@/shared/components/rank-row", () => ({
  MiniPoster: ({ title }: { title: { title: string } }) => <span>{title.title}</span>,
}));
vi.mock("@/shared/components/title-card", () => ({
  TitleCard: ({ title }: { title: { slug: string; title: string } }) => (
    <a data-library-title-card="true" href={`/title/${title.slug}`}>{title.title}</a>
  ),
}));
vi.mock("@/shared/navigation/router-link", () => ({
  default: ({ href, children, ...props }: ComponentProps<"a">) => <a href={href} {...props}>{children}</a>,
}));

function makeTitle(index: number): Title {
  return {
    id: `title-${index}`,
    slug: `story-${index}`,
    type: "webtoon",
    title: `서재 작품 ${index}`,
    author: "작가",
    genres: ["판타지"],
    tags: [],
    synopsis: "짧은 줄거리",
    cover: ["oklch(0.3 0.05 70)", "oklch(0.2 0.03 70)"],
    status: "ongoing",
    ageRating: "12",
    releaseYear: 2026,
    totalEpisodes: 12,
    updateDays: ["월"],
    availability: [],
    stats: {
      views: 100,
      likes: 10,
      bookmarks: 5,
      ratingAvg: 4.5,
      ratingCount: 10,
      ratingDist: [0, 0, 1, 2, 7],
      rankDelta: 0,
      trendingScore: 50,
      completionRate: 50,
      bingeIndex: 50,
    },
  };
}

function renderShelf(children: ReactNode) {
  return render(<MemoryRouter initialEntries={["/library?tab=shelf&libraryRead=reading"]}>{children}</MemoryRouter>);
}

beforeEach(() => {
  vi.clearAllMocks();
  const titles = [1, 2, 3, 4, 5].map(makeTitle);
  const reads: Record<string, ReadState> = {};
  for (const title of titles) reads[title.id] = "reading";
  useApp.setState({
    reads,
    ratings: {},
    subscriptions: {},
    collections: [],
    recentlyViewed: titles.map((t) => t.id),
  });
  mocks.apiFetch.mockImplementation(async (url: string) => {
    if (url.startsWith("/api/titles?")) {
      return new Response(JSON.stringify({ items: titles }), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    }
    return new Response(JSON.stringify({
      profile: { affinityType: "balanced", ratedCount: 0, avgRating: 0, topGenres: [], topTags: [] },
      tasteRecs: [],
    }), { status: 200, headers: { "content-type": "application/json" } });
  });
});

afterEach(() => {
  cleanup();
  useApp.setState({ reads: {}, ratings: {}, subscriptions: {}, collections: [], recentlyViewed: [] });
  vi.restoreAllMocks();
});

describe("내 서재(/library) 첫 화면 이어 보기 우선 계약", () => {
  it("읽던 작품이 있으면 이어 보기 큰 카드 1개 + 작품 찾기 보조 버튼과 최근·서재 목록 3개 이하만 먼저 보여 준다", async () => {
    const first = makeTitle(1);
    const { container } = renderShelf(
      <>
        <LibraryReadingMomentumBar
          titlesById={{
            [first.id]: {
              id: first.id,
              slug: first.slug,
              title: first.title,
              genres: first.genres,
              status: first.status,
            },
          }}
        />
        <LibraryView initialTab="shelf" />
      </>,
    );

    const continueCard = screen.getByTestId("library-momentum-continue-card");
    expect(continueCard.querySelectorAll('[data-library-primary-cta="true"]')).toHaveLength(1);
    expect(screen.getByTestId("library-continue-discover-secondary").getAttribute("href")).toBe("/discover");

    await screen.findByRole("link", { name: "서재 작품 1" });

    const recentList = container.querySelector('[data-library-recent-primary-list="true"]');
    expect(recentList?.querySelectorAll("a")).toHaveLength(3);
    const moreRecent = container.querySelector<HTMLDetailsElement>('[data-library-more-recent="true"]');
    expect(moreRecent?.open).toBe(false);

    const shelfGrid = container.querySelector('[data-library-shelf-primary-grid="true"]');
    expect(shelfGrid?.querySelectorAll('[data-library-title-card="true"]')).toHaveLength(3);
    const moreShelf = container.querySelector<HTMLDetailsElement>('[data-library-more-shelf="true"]');
    expect(moreShelf?.open).toBe(false);

    expect(container.querySelectorAll("details details")).toHaveLength(0);
  });
});
