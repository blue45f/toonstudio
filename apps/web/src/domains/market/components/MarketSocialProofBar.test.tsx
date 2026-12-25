// @vitest-environment jsdom

import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { MarketSocialProofBar } from "./MarketSocialProofBar";

const mocks = vi.hoisted(() => ({
  useMarketSocial: vi.fn(),
}));

vi.mock("../hooks/use-market-social", () => ({
  useMarketSocial: mocks.useMarketSocial,
}));

vi.mock("@/domains/auth/public/session/auth-session-store", () => ({
  useSession: () => ({
    ready: true,
    status: "authenticated",
    data: {
      user: {
        id: "10000000-0000-4000-8000-000000000001",
        name: "작가",
        email: "artist@example.com",
        image: null,
        role: "user",
      },
      token: null,
    },
    update: vi.fn(),
  }),
}));

const RESOURCE_ID = "20000000-0000-4000-8000-000000000001";
const PUBLISHER_ID = ["30000000", "0000", "4000", "8000", "000000000001"].join("-");

describe("MarketSocialProofBar", () => {
  it("links aggregate ratings and comments to their detail sections", () => {
    mocks.useMarketSocial.mockReturnValue({
      status: "ready",
      data: {
        resourceId: RESOURCE_ID,
        publisherId: PUBLISHER_ID,
        packageId: "brush.ink.production",
        resourceVersion: "2.1.0",
        comments: [],
        reviews: [],
        stats: {
          average: 4.7,
          totalCount: 12,
          recommendPercentage: 92,
          distribution: { 1: 0, 2: 0, 3: 1, 4: 2, 5: 9 },
        },
        viewer: {
          authenticated: true,
          libraryMembership: "active",
          studioVerificationSupported: true,
          studioInstallVerified: true,
          canComment: true,
          canReview: true,
          reviewQualification: "studio",
          reviewRequirement: "none",
          myReviewId: null,
        },
        totalCommentCount: 7,
        generatedAt: "2026-09-04T00:00:00.000Z",
        truncated: { comments: false, reviews: false },
      },
      error: null,
      pendingAction: null,
      refresh: vi.fn(),
      createComment: vi.fn(),
      deleteComment: vi.fn(),
      toggleCommentLike: vi.fn(),
      saveReview: vi.fn(),
      deleteReview: vi.fn(),
      toggleReviewHelpful: vi.fn(),
      isPending: vi.fn(),
    });

    render(<MarketSocialProofBar resourceId={RESOURCE_ID} />);

    expect(screen.getByText("4.7")).toBeTruthy();
    expect(screen.getByText("92%")).toBeTruthy();
    expect(screen.getByText("7")).toBeTruthy();
    expect(screen.getByText("내 계정 Studio 사용 인증")).toBeTruthy();
    // WCAG 2.5.3: 실제 DOM textContent가 공백으로 구분되어 aria-label 앞부분과 일치해야 한다.
    const ratingLink = screen.getByRole("link", { name: "4.7 12개 · 평점 및 리뷰 보기" });
    expect(ratingLink.getAttribute("href")).toBe("#market-reviews-heading");
    expect(ratingLink.textContent?.trim()).toBe("4.7 12개");
    expect(ratingLink.getAttribute("aria-label")).toContain(ratingLink.textContent?.trim() ?? "");

    const recommendLink = screen.getByRole("link", { name: "92% 추천 · 리뷰 보기" });
    expect(recommendLink.getAttribute("href")).toBe("#market-reviews-heading");
    expect(recommendLink.textContent?.trim()).toBe("92% 추천");
    expect(recommendLink.getAttribute("aria-label")).toContain(recommendLink.textContent?.trim() ?? "");

    const commentsLink = screen.getByRole("link", { name: "7 질문·답글 보기" });
    expect(commentsLink.getAttribute("href")).toBe("#market-comments-heading");
    expect(commentsLink.textContent?.trim()).toBe("7 질문·답글");
    expect(commentsLink.getAttribute("aria-label")).toContain(commentsLink.textContent?.trim() ?? "");
  });

  it("includes visible text in aria-label when there are no reviews yet (WCAG 2.5.3)", () => {
    mocks.useMarketSocial.mockReturnValue({
      status: "ready",
      data: {
        resourceId: RESOURCE_ID,
        publisherId: PUBLISHER_ID,
        packageId: "brush.ink.production",
        resourceVersion: "2.1.0",
        comments: [],
        reviews: [],
        stats: {
          average: 0,
          totalCount: 0,
          recommendPercentage: 0,
          distribution: { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 },
        },
        viewer: {
          authenticated: false,
          libraryMembership: null,
          studioVerificationSupported: true,
          studioInstallVerified: false,
          canComment: false,
          canReview: false,
          reviewQualification: "none",
          reviewRequirement: "add-to-library",
          myReviewId: null,
        },
        totalCommentCount: 0,
        generatedAt: "2026-09-04T00:00:00.000Z",
        truncated: { comments: false, reviews: false },
      },
      error: null,
      pendingAction: null,
      refresh: vi.fn(),
      createComment: vi.fn(),
      deleteComment: vi.fn(),
      toggleCommentLike: vi.fn(),
      saveReview: vi.fn(),
      deleteReview: vi.fn(),
      toggleReviewHelpful: vi.fn(),
      isPending: vi.fn(),
    });

    render(<MarketSocialProofBar resourceId={RESOURCE_ID} />);

    const zeroRatingLink = screen.getByRole("link", { name: "평가 전 0개 · 리뷰 보기" });
    expect(zeroRatingLink.getAttribute("href")).toBe("#market-reviews-heading");
    expect(zeroRatingLink.textContent?.trim()).toBe("평가 전 0개");

    const zeroCommentsLink = screen.getByRole("link", { name: "0 질문·답글 보기" });
    expect(zeroCommentsLink.getAttribute("href")).toBe("#market-comments-heading");
    expect(zeroCommentsLink.textContent?.trim()).toBe("0 질문·답글");
  });
});
