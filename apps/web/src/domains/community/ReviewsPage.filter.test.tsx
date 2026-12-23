// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { ReviewFeedItem, ReviewsResponse, Title } from "@/shared/lib/types";

import { useToastStore } from "@/shared/lib/toast-store";
import { ReviewsPage } from "./ReviewsPage";

const mocks = vi.hoisted(() => ({
  useCommunityResource: vi.fn(),
  fetchApiResource: vi.fn(),
}));

vi.mock("./use-community-resource", () => mocks);
vi.mock("./components/review-card", () => ({
  ReviewCard: ({ review }: { readonly review: ReviewFeedItem }) => (
    <article data-testid="review-card">{review.text}</article>
  ),
}));
vi.mock("./reviews-components/review-controls", () => ({
  ReviewControls: () => <div data-testid="review-controls" />,
}));

function sampleTitle(id: string, title: string): Title {
  return {
    id,
    slug: id,
    type: "webtoon",
    title,
    author: "작가",
    genres: ["판타지"],
    tags: [],
    synopsis: "소개",
    cover: ["var(--color-panel)", "var(--color-canvas)"],
    status: "ongoing",
    ageRating: "12",
    releaseYear: 2026,
    availability: [{ platformId: "naver-webtoon", pricing: "free" }],
    stats: {
      views: 100,
      likes: 10,
      bookmarks: 5,
      ratingAvg: 4.6,
      ratingCount: 12,
      ratingDist: [0, 0, 0, 2, 10],
      rankDelta: 0,
      trendingScore: 60,
      completionRate: 70,
      bingeIndex: 65,
    },
  };
}

function sampleResponse(): ReviewsResponse {
  const feed: ReviewFeedItem[] = [
    {
      id: "rev-1",
      titleId: "t-1",
      author: "독자별",
      avatar: "var(--color-accent)",
      rating: 5,
      text: "연출과 복선 회수가 압도적인 명작",
      tags: ["명작"],
      spoiler: false,
      likes: 12,
      createdAt: "2026-10-01T00:00:00.000Z",
      title: sampleTitle("t-1", "은하 철도원"),
    },
    {
      id: "rev-2",
      titleId: "t-2",
      author: "독자달",
      avatar: "var(--color-cool)",
      rating: 4,
      text: "일상 개그 호흡이 편안해요",
      tags: ["힐링"],
      spoiler: false,
      likes: 5,
      createdAt: "2026-10-02T00:00:00.000Z",
      title: sampleTitle("t-2", "옥상 텃밭 일기"),
    },
  ];
  return {
    sort: "likes",
    feed,
    nextOffset: null,
    hasMore: false,
    topReviewed: [],
    stats: { total: 2, avg: 4.5, spoilerPct: 0, distinctTitles: 2 },
    generatedAt: "2026-10-03T00:00:00.000Z",
    source: "database",
  };
}

beforeEach(() => {
  mocks.useCommunityResource.mockReturnValue({
    data: sampleResponse(),
    loading: false,
    error: null,
    reload: vi.fn(),
  });
});

afterEach(cleanup);

describe("ReviewsPage 불러온 리뷰 즉시 검색 및 조건 링크 복사", () => {
  it("키워드 입력으로 리뷰 카드를 추리고 일치 항목이 없을 때 초기화로 복구하며 링크를 복사한다", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.assign(navigator, { clipboard: { writeText } });

    render(
      <MemoryRouter initialEntries={["/reviews?sort=likes&spoiler=hide"]}>
        <ReviewsPage />
      </MemoryRouter>,
    );

    expect(screen.getAllByTestId("review-card")).toHaveLength(2);

    const searchInput = screen.getByTestId("reviews-keyword-filter-input");
    expect(searchInput.className).toContain("min-h-11");
    fireEvent.change(searchInput, { target: { value: "복선 회수" } });
    expect(screen.getAllByTestId("review-card")).toHaveLength(1);

    fireEvent.change(searchInput, { target: { value: "존재하지않는단어" } });
    expect(screen.queryAllByTestId("review-card")).toHaveLength(0);
    fireEvent.click(screen.getByRole("button", { name: "검색어 지우기" }));
    expect(screen.getAllByTestId("review-card")).toHaveLength(2);

    fireEvent.keyDown(screen.getByRole("button", { name: "더보기" }), { key: "Enter" });
    fireEvent.click(screen.getByRole("menuitem", { name: "리뷰 링크 복사" }));
    await waitFor(() => {
      expect(writeText).toHaveBeenCalledTimes(1);
    });
    expect(String(writeText.mock.calls[0]?.[0])).toContain("/reviews?sort=likes&spoiler=hide");
    await waitFor(() => expect(useToastStore.getState().toasts.map((item) => item.message)).toContain("리뷰 링크 복사됨"));
  });
});
