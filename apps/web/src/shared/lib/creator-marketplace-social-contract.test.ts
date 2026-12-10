import { describe, expect, it } from "vitest";

import {
  CreateCreatorMarketplaceSocialCommentSchema,
  CreatorMarketplaceSocialPageSchema,
  CreatorMarketplaceSocialReviewSchema,
  CreatorMarketplaceSocialViewerSchema,
  UpsertCreatorMarketplaceSocialReviewSchema,
} from "./creator-marketplace-social-contract";

const RESOURCE_ID = "11111111-1111-4111-8111-111111111111";

function pageFixture() {
  return {
    resourceId: RESOURCE_ID,
    publisherId: "publisher-1",
    packageId: "brush.ink.production",
    resourceVersion: "2.1.0",
    comments: [],
    reviews: [],
    stats: {
      average: 0,
      totalCount: 0,
      recommendPercentage: 0,
      distribution: { "1": 0, "2": 0, "3": 0, "4": 0, "5": 0 },
    },
    viewer: {
      authenticated: false,
      libraryMembership: "none",
      studioVerificationSupported: true,
      studioInstallVerified: false,
      canComment: false,
      canReview: false,
      reviewQualification: "none",
      reviewRequirement: "login",
      myReviewId: null,
    },
    totalCommentCount: 0,
    generatedAt: "2026-09-04T00:00:00.000Z",
    truncated: { comments: false, reviews: false },
  };
}

describe("creator marketplace social contract", () => {
  const review = {
    id: "review-one", resourceId: RESOURCE_ID,
    author: { id: "reviewer-one", name: "작가", avatar: null, badge: "library-member" },
    rating: 5, title: "후기", content: "소재를 사용했어요.", roleTag: null, tags: [],
    qualification: "library", sourceResourceVersion: "2.1.0", installedResourceVersion: null,
    helpfulCount: 0, helpfulByViewer: false, isMine: false, canDelete: false,
    createdAt: "2026-12-01T00:00:00.000Z",
  };

  it("구형 후기와 opt-in 구매 인증 응답을 모두 허용한다", () => {
    expect(CreatorMarketplaceSocialReviewSchema.parse(review)).not.toHaveProperty("verifiedPurchase");
    for (const verifiedPurchase of [true, false]) {
      expect(CreatorMarketplaceSocialReviewSchema.parse({ ...review, verifiedPurchase }).verifiedPurchase)
        .toBe(verifiedPurchase);
    }
    expect(CreatorMarketplaceSocialReviewSchema.safeParse({ ...review, verifiedPurchase: "true" }).success)
      .toBe(false);
  });

  it("작성자가 구매 인증을 입력하거나 서버 내부 결제 증거를 보내는 것을 거부한다", () => {
    const input = { rating: 5, title: "후기", content: "소재를 사용했어요." };
    expect(UpsertCreatorMarketplaceSocialReviewSchema.safeParse({ ...input, verifiedPurchase: true }).success)
      .toBe(false);
    expect(CreatorMarketplaceSocialReviewSchema.safeParse({ ...review, sourceOrderId: "private-order" }).success)
      .toBe(false);
  });

  it("normalizes account-authored comment and review inputs", () => {
    expect(CreateCreatorMarketplaceSocialCommentSchema.parse({
      content: "  실제 Studio에서 잘 적용됐습니다.  ",
    })).toEqual({
      content: "실제 Studio에서 잘 적용됐습니다.",
    });

    expect(UpsertCreatorMarketplaceSocialReviewSchema.parse({
      rating: 5,
      title: "  마감에 도움이 됐어요  ",
      content: "  1200px 컷에서도 안정적이었습니다.  ",
      tags: ["선화 최적", "선화 최적"],
    })).toEqual({
      rating: 5,
      title: "마감에 도움이 됐어요",
      content: "1200px 컷에서도 안정적이었습니다.",
      roleTag: "",
      tags: ["선화 최적"],
    });
  });

  it("accepts an anonymous read projection without granting writes", () => {
    expect(CreatorMarketplaceSocialPageSchema.parse(pageFixture()).viewer)
      .toEqual(pageFixture().viewer);
  });

  it("pins Studio and library review qualifications to honest evidence", () => {
    expect(CreatorMarketplaceSocialViewerSchema.parse({
      authenticated: true,
      libraryMembership: "active",
      studioVerificationSupported: true,
      studioInstallVerified: true,
      canComment: true,
      canReview: true,
      reviewQualification: "studio",
      reviewRequirement: "none",
      myReviewId: null,
    }).reviewQualification).toBe("studio");

    expect(CreatorMarketplaceSocialViewerSchema.parse({
      authenticated: true,
      libraryMembership: "active",
      studioVerificationSupported: false,
      studioInstallVerified: false,
      canComment: true,
      canReview: true,
      reviewQualification: "library",
      reviewRequirement: "none",
      myReviewId: null,
    }).reviewQualification).toBe("library");

    expect(() => CreatorMarketplaceSocialViewerSchema.parse({
      authenticated: true,
      libraryMembership: "active",
      studioVerificationSupported: false,
      studioInstallVerified: false,
      canComment: true,
      canReview: true,
      reviewQualification: "studio",
      reviewRequirement: "none",
      myReviewId: null,
    })).toThrow();
  });

  it("rejects invalid ratings, unsupported reply depth, and dishonest review versions", () => {
    expect(() => UpsertCreatorMarketplaceSocialReviewSchema.parse({
      rating: 6,
      title: "과한 점수",
      content: "허용 범위를 벗어납니다.",
    })).toThrow();

    expect(() => CreatorMarketplaceSocialPageSchema.parse({
      ...pageFixture(),
      comments: [
        {
          id: "22222222-2222-4222-8222-222222222222",
          resourceId: RESOURCE_ID,
          parentId: "33333333-3333-4333-8333-333333333333",
          depth: 2,
          author: {
            id: "user-1",
            name: "작가",
            avatar: null,
            badge: "member",
          },
          content: "너무 깊은 답글",
          deleted: false,
          likeCount: 0,
          likedByViewer: false,
          canDelete: false,
          createdAt: "2026-09-04T00:00:00.000Z",
        },
      ],
    })).toThrow();

    expect(() => CreatorMarketplaceSocialPageSchema.parse({
      ...pageFixture(),
      reviews: [
        {
          id: "44444444-4444-4444-8444-444444444444",
          resourceId: RESOURCE_ID,
          author: {
            id: "user-2",
            name: "작가",
            avatar: null,
            badge: "library-member",
          },
          rating: 4,
          title: "보관함 리뷰",
          content: "아직 Studio 영수증이 없는 리소스입니다.",
          roleTag: null,
          tags: [],
          qualification: "library",
          sourceResourceVersion: "2.1.0",
          installedResourceVersion: "2.1.0",
          helpfulCount: 0,
          helpfulByViewer: false,
          isMine: false,
          canDelete: false,
          createdAt: "2026-09-04T00:00:00.000Z",
        },
      ],
    })).toThrow();
  });
});
