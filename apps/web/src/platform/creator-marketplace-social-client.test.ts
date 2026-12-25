import { beforeEach, describe, expect, it, vi } from "vitest";

import {
  createCreatorMarketplaceComment,
  deleteCreatorMarketplaceReview,
  getCreatorMarketplaceSocialPage,
  toggleCreatorMarketplaceReviewHelpful,
  upsertCreatorMarketplaceReview,
} from "./creator-marketplace-social-client";

import { CREATOR_MARKETPLACE_SOCIAL_PURCHASE_VERIFICATION_MEDIA_TYPE } from "@/shared/lib/creator-marketplace-social-contract";
import { CREATOR_MARKETPLACE_REVIEW_CURATION_MEDIA_TYPE } from "@/shared/lib/creator-marketplace-review-curation-contract";
import { CREATOR_MARKETPLACE_REVIEW_PHOTO_MEDIA_TYPE } from "@/shared/lib/creator-marketplace-review-photo-contract";

const mocks = vi.hoisted(() => ({
  get: vi.fn(),
  post: vi.fn(),
  put: vi.fn(),
  delete: vi.fn(),
  toApiError: vi.fn(async (error: unknown, fallback: string) => new Error(fallback, { cause: error })),
}));

vi.mock("@/platform/api", () => ({
  api: { get: mocks.get, post: mocks.post, put: mocks.put, delete: mocks.delete },
  toApiError: mocks.toApiError,
}));

const resourceId = "11111111-1111-4111-8111-111111111111";

function page(verifiedPurchase?: unknown, curation?: unknown) {
  return {
    resourceId, publisherId: "publisher-one", packageId: "official/3d-asset/room", resourceVersion: "2.0.0",
    comments: [],
    reviews: [{
      id: "review-one", resourceId,
      author: { id: "reviewer-one", name: "구매 작가", avatar: null, badge: "library-member" },
      rating: 5, title: "배경 컷에 활용했어요", content: "제작에 잘 작동합니다.", roleTag: null, tags: [],
      qualification: "library", sourceResourceVersion: "1.0.0", installedResourceVersion: null,
      helpfulCount: 0, helpfulByViewer: false, isMine: false, canDelete: false,
      createdAt: "2026-12-01T00:00:00.000Z",
      ...(verifiedPurchase === undefined ? {} : { verifiedPurchase }),
      ...(curation === undefined ? {} : { curation }),
    }],
    stats: { average: 5, totalCount: 1, recommendPercentage: 100, distribution: { "1": 0, "2": 0, "3": 0, "4": 0, "5": 1 } },
    viewer: {
      authenticated: false, libraryMembership: "none", studioVerificationSupported: true, studioInstallVerified: false,
      canComment: false, canReview: false, reviewQualification: "none", reviewRequirement: "login", myReviewId: null,
    },
    totalCommentCount: 0, generatedAt: "2026-12-01T01:00:00.000Z", truncated: { comments: false, reviews: false },
  };
}

describe("마켓 소셜 클라이언트의 구매 인증 호환", () => {
  beforeEach(() => vi.clearAllMocks());

  it("GET에서 후기 배치·사진·구매 인증을 요청하고 선택 필드가 없는 응답도 읽는다", async () => {
    mocks.get.mockResolvedValue(page());
    const signal = new AbortController().signal;
    const result = await getCreatorMarketplaceSocialPage(resourceId, signal);
    expect(mocks.get).toHaveBeenCalledExactlyOnceWith(`/creator/marketplace/resources/${resourceId}/social`, {
      signal,
      headers: { Accept: `${CREATOR_MARKETPLACE_REVIEW_CURATION_MEDIA_TYPE}, ${CREATOR_MARKETPLACE_REVIEW_PHOTO_MEDIA_TYPE}, ${CREATOR_MARKETPLACE_SOCIAL_PURCHASE_VERIFICATION_MEDIA_TYPE}, application/json` },
    });
    expect(result.reviews[0]).not.toHaveProperty("verifiedPurchase");
    expect(result.reviews[0]).not.toHaveProperty("curation");
  });

  it("공개 배치 정보와 구매 인증을 함께 읽고 운영자 전용 사유가 섞인 응답은 거절한다", async () => {
    const curation = { placement: "featured", revision: 2 };
    mocks.get.mockResolvedValueOnce(page(true, curation));
    const result = await getCreatorMarketplaceSocialPage(resourceId);
    expect(result.reviews[0]).toMatchObject({ verifiedPurchase: true, curation });
    mocks.get.mockResolvedValueOnce(page(true, { ...curation, reason: "운영자용" }));
    await expect(getCreatorMarketplaceSocialPage(resourceId)).rejects.toThrow("마켓 댓글과 리뷰를 불러오지 못했어요.");
  });

  it.each([true, false])("서버 인증 값 %s를 수정 없이 읽는다", async (verifiedPurchase) => {
    mocks.get.mockResolvedValue(page(verifiedPurchase));
    expect((await getCreatorMarketplaceSocialPage(resourceId)).reviews[0]?.verifiedPurchase).toBe(verifiedPurchase);
  });

  it("잘못된 인증 타입을 화면의 신뢰 배지로 바꾸지 않는다", async () => {
    mocks.get.mockResolvedValue(page("true"));
    await expect(getCreatorMarketplaceSocialPage(resourceId)).rejects.toThrow("마켓 댓글과 리뷰를 불러오지 못했어요.");
  });

  it("소셜 쓰기 요청도 협상 Accept 헤더를 전달하고 선택 필드가 없는 응답과 있는 응답을 모두 읽는다", async () => {
    const expectedAccept = `${CREATOR_MARKETPLACE_REVIEW_CURATION_MEDIA_TYPE}, ${CREATOR_MARKETPLACE_REVIEW_PHOTO_MEDIA_TYPE}, ${CREATOR_MARKETPLACE_SOCIAL_PURCHASE_VERIFICATION_MEDIA_TYPE}, application/json`;
    mocks.put.mockResolvedValue(page());
    mocks.delete.mockResolvedValue(page());
    mocks.post.mockResolvedValue(page(true));

    const input = { rating: 5, title: "리뷰", content: "내용", roleTag: "", tags: [] };
    const result = await upsertCreatorMarketplaceReview(resourceId, input);
    expect(mocks.put).toHaveBeenCalledWith(
      `/creator/marketplace/resources/${resourceId}/review`,
      input,
      { signal: undefined, headers: { Accept: expectedAccept } },
    );
    expect(result.reviews[0]).not.toHaveProperty("verifiedPurchase");

    await deleteCreatorMarketplaceReview(resourceId);
    expect(mocks.delete).toHaveBeenCalledWith(
      `/creator/marketplace/resources/${resourceId}/review`,
      { signal: undefined, headers: { Accept: expectedAccept } },
    );

    const commentPage = await createCreatorMarketplaceComment(resourceId, { content: "질문", parentId: null });
    expect(mocks.post).toHaveBeenCalledWith(
      `/creator/marketplace/resources/${resourceId}/comments`,
      { content: "질문", parentId: null },
      { signal: undefined, headers: { Accept: expectedAccept } },
    );
    expect(commentPage.reviews[0]?.verifiedPurchase).toBe(true);

    await toggleCreatorMarketplaceReviewHelpful(resourceId, "review-one");
    expect(mocks.post).toHaveBeenCalledWith(
      `/creator/marketplace/resources/${resourceId}/reviews/review-one/helpful`,
      undefined,
      { signal: undefined, headers: { Accept: expectedAccept } },
    );
  });
});
