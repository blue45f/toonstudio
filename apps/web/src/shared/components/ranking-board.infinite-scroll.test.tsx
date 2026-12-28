// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { PropsWithChildren } from "react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { RankedTitle } from "@/shared/lib/ranking";
import { useMediaQuery } from "@/shared/hooks/use-media-query";

import { RankingBoard } from "./ranking-board";

const boundary = vi.hoisted(() => ({ fetch: vi.fn() }));
vi.mock("@/platform/api", () => ({ apiFetch: boundary.fetch, publicCatalogFetch: boundary.fetch }));
vi.mock("@/shared/seo/use-document-title", () => ({ useJsonLd: vi.fn() }));
vi.mock("@/shared/lib/store", () => ({ useSavedTitleIds: () => new Set<string>() }));
vi.mock("@/shared/hooks/use-media-query", () => ({ useMediaQuery: vi.fn(() => false) }));
vi.mock("./ranking-board-signal", () => ({ SignalWorkbench: () => null }));
vi.mock("./stagger-reveal", () => ({
  StaggerReveal: ({ children }: PropsWithChildren) => <div data-testid="rank-list">{children}</div>,
}));
vi.mock("./rank-row", () => ({
  RankRow: ({ ranked }: { ranked: RankedTitle }) => (
    <article data-testid="rank-row">{ranked.rank} {ranked.title.title}</article>
  ),
  MiniPoster: () => null,
  RANK_ENTRY_STAGGER_CAP: 12,
  RANK_ENTRY_STAGGER_STEP_MS: 10,
}));
vi.mock("./title-card", () => ({ TitleCard: () => <article data-testid="poster-card" /> }));

const mockMediaQuery = vi.mocked(useMediaQuery);

function makeRanked(count: number): RankedTitle[] {
  return Array.from({ length: count }, (_, index) => ({
    rank: index + 1,
    score: 100 - index,
    delta: 0,
    title: {
      id: `work-${index + 1}`,
      slug: `work-${index + 1}`,
      title: `랭킹 작품 ${index + 1}`,
      author: "작가",
      type: "webtoon",
      genres: ["판타지"],
      tags: [],
      synopsis: "줄거리",
      cover: ["#111111", "#222222"],
      status: "ongoing",
      ageRating: "all",
      releaseYear: 2026,
      availability: [],
      stats: {
        views: 1000 - index,
        likes: 100,
        bookmarks: 50,
        ratingAvg: 4.5,
        ratingCount: 20,
        ratingDist: [0, 0, 0, 5, 15],
        rankDelta: 0,
        trendingScore: 50,
        completionRate: 80,
        bingeIndex: 70,
      },
    },
  }));
}

function mockRankingPayload(count: number) {
  return new Response(
    JSON.stringify({
      items: makeRanked(count),
      meta: {
        refreshSeconds: 300,
        availablePlatforms: ["naver-webtoon"],
        generatedAt: "2026-12-01T00:00:00Z",
        reliability: { confidence: 90, level: "high" },
      },
      insights: null,
    }),
    { status: 200 },
  );
}

beforeEach(() => {
  boundary.fetch.mockReset();
  mockMediaQuery.mockReturnValue(false);
  localStorage.clear();
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("RankingBoard 점진적 무한 스크롤", () => {
  it("데스크톱에서는 16행부터 렌더하고 센티넬 교차마다 +16행씩 이어 붙여 끝에서 안내를 표시한다", async () => {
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
    boundary.fetch.mockImplementation(async () => mockRankingPayload(30));

    render(
      <MemoryRouter>
        <RankingBoard />
      </MemoryRouter>,
    );

    expect(await screen.findAllByTestId("rank-row")).toHaveLength(16);
    expect(screen.getByRole("button", { name: /더 불러오기/ })).toBeTruthy();

    act(() => {
      callbacks.at(-1)?.([{ isIntersecting: true } as IntersectionObserverEntry], {} as IntersectionObserver);
    });

    expect(screen.getAllByTestId("rank-row")).toHaveLength(30);
    expect(screen.getByText("모든 항목을 확인했어요")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /더 불러오기/ })).toBeNull();
  });

  it("모바일에서는 12행부터 렌더하고 IO 미지원 환경에서도 '더 불러오기' 폴백 버튼으로 +12행씩 불러온다", async () => {
    mockMediaQuery.mockReturnValue(true);
    vi.stubGlobal("IntersectionObserver", undefined);
    boundary.fetch.mockImplementation(async () => mockRankingPayload(26));

    render(
      <MemoryRouter>
        <RankingBoard />
      </MemoryRouter>,
    );

    expect(await screen.findAllByTestId("rank-row")).toHaveLength(12);
    fireEvent.click(screen.getByRole("button", { name: /더 불러오기/ }));
    expect(screen.getAllByTestId("rank-row")).toHaveLength(24);
    fireEvent.click(screen.getByRole("button", { name: /더 불러오기/ }));
    expect(screen.getAllByTestId("rank-row")).toHaveLength(26);
    expect(screen.getByText("모든 항목을 확인했어요")).toBeTruthy();
  });
});
