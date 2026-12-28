// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { SeedReview, Title } from "@/shared/lib/types";

import { ReviewCard } from "./review-card";

const mocks = vi.hoisted(() => ({
  likedReviews: {} as Record<string, boolean>,
  toggleLikeReview: vi.fn(),
}));

vi.mock("@/shared/lib/store", () => ({
  useApp: (selector: (state: typeof mocks) => unknown) => selector(mocks),
  useHydrated: () => true,
}));
vi.mock("@/shared/lib/i18n", () => ({
  useT: () => (key: string) => key,
}));
vi.mock("./member-block-button", () => ({
  MemberBlockButton: () => null,
}));
vi.mock("./review-replies", () => ({
  ReviewReplies: () => <div data-testid="review-replies" />,
}));

const SAMPLE_TITLE: Title = {
  id: "title-1",
  slug: "starlight-log",
  type: "webtoon",
  title: "별빛 기록",
  author: "김작가",
  genres: ["판타지"],
  tags: [],
  synopsis: "별빛 아래 이야기",
  cover: ["#334455", "#556677"],
  status: "ongoing",
  ageRating: "12",
  releaseYear: 2026,
  availability: [{ platformId: "naver-webtoon", pricing: "free" }],
  stats: {
    views: 100,
    likes: 10,
    bookmarks: 5,
    ratingAvg: 4.8,
    ratingCount: 20,
    ratingDist: [0, 0, 0, 4, 16],
    rankDelta: 1,
    trendingScore: 80,
    completionRate: 70,
    bingeIndex: 65,
  },
};

const SAMPLE_REVIEW: SeedReview = {
  id: "review-1",
  titleId: "title-1",
  userId: "reader-1",
  author: "독자하나",
  avatar: "",
  rating: 4.5,
  text: "컷 전환 리듬이 깔끔해서 몰입이 잘 돼요.",
  tags: ["연출", "정주행"],
  spoiler: true,
  progress: "완독",
  likes: 42,
  createdAt: "2026-12-21T12:00:00.000Z",
};

beforeEach(() => {
  mocks.likedReviews = {};
  mocks.toggleLikeReview.mockReset();
});

afterEach(cleanup);

describe("ReviewCard 헤어라인·고정폭 수치·44px 타깃", () => {
  it("아바타와 작품 커버 썸네일에 라이트/다크 명시 헤어라인을 적용하고 수치·터치 타깃 계약을 지킨다", () => {
    const { container } = render(
      <MemoryRouter>
        <ReviewCard review={SAMPLE_REVIEW} title={SAMPLE_TITLE} showTitle />
      </MemoryRouter>,
    );

    const avatar = screen.getByTestId("review-card-avatar");
    expect(avatar.className).toContain("outline-1");
    expect(avatar.className).toContain("-outline-offset-1");
    expect(avatar.className).toContain("outline-black/10");
    expect(avatar.className).toContain("dark:outline-white/10");
    expect(avatar.className).toContain("[[data-theme=light]_&]:outline-black/10");
    expect(avatar.className).toContain("[[data-theme=dark]_&]:outline-white/10");
    expect(avatar.className).not.toContain("border-line");

    const coverThumb = screen.getByTestId("review-card-cover-thumb");
    expect(coverThumb.className).toContain("outline-1");
    expect(coverThumb.className).toContain("[[data-theme=light]_&]:outline-black/10");
    expect(coverThumb.className).toContain("[[data-theme=dark]_&]:outline-white/10");

    const titleLink = screen.getByRole("link", { name: SAMPLE_TITLE.title });
    expect(titleLink.className).toContain("min-h-11");
    expect(titleLink.className).toContain("[word-break:keep-all]");
    expect(titleLink.className).toContain("motion-reduce:transition-none");

    const time = container.querySelector("time");
    expect(time?.className).toContain("tabular-nums");

    const spoilerBtn = screen.getByRole("button", { name: "review.spoilerRevealLabel" });
    expect(spoilerBtn.className).toContain("min-h-11");
    expect(spoilerBtn.className).toContain("motion-reduce:transition-none");
    fireEvent.click(spoilerBtn);
    expect(screen.queryByRole("button", { name: "review.spoilerRevealLabel" })).toBeNull();

    const likeBtn = screen.getByRole("button", { name: "42" });
    expect(likeBtn.className).toContain("min-h-11");
    expect(likeBtn.className).toContain("tabular-nums");
    expect(likeBtn.className).toContain("motion-reduce:transition-none");
    expect(likeBtn.getAttribute("aria-pressed")).toBe("false");
    fireEvent.click(likeBtn);
    expect(mocks.toggleLikeReview).toHaveBeenCalledWith(SAMPLE_REVIEW.id);
  });
});
