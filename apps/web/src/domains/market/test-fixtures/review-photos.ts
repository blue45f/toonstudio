import type { CreatorMarketplaceSocialReview } from "@/shared/lib/creator-marketplace-social-contract";
import type { CreatorMarketplacePhotoReviewPage, CreatorMarketplaceReviewAttachment } from "@/shared/lib/creator-marketplace-review-photo-contract";

export function reviewPhotoTestId(value: number): string {
  return ["123e4567", "e89b", "42d3", "a456", value.toString(16).padStart(12, "0")].join("-");
}

export const photoResourceId = reviewPhotoTestId(1);
export const photoAttachmentId = reviewPhotoTestId(21);

export function reviewPhotoFixture(id = photoAttachmentId, resourceId = photoResourceId): CreatorMarketplaceReviewAttachment {
  return { id, contentUrl: `/api/creator/marketplace/resources/${resourceId}/review-attachments/${id}/content`, contentType: "image/png", width: 16, height: 12, byteLength: 100 };
}

export function photoReviewFixture(patch: Partial<CreatorMarketplaceSocialReview> = {}): CreatorMarketplaceSocialReview {
  return {
    id: reviewPhotoTestId(31), resourceId: photoResourceId,
    author: { id: "review-author", name: "사진을 남긴 작가", avatar: null, badge: "library-member" },
    rating: 5, title: "배경에 적용한 사진 후기", content: "작업에서 확인한 내용을 사진으로 남겨요.", roleTag: null,
    tags: [], qualification: "library", sourceResourceVersion: "1.0.0", installedResourceVersion: null,
    verifiedPurchase: true, helpfulCount: 2, helpfulByViewer: false, isMine: false, canDelete: false,
    createdAt: "2026-12-10T00:00:00.000Z", ...patch,
  };
}

export function photoReviewPageFixture(patch: Partial<CreatorMarketplacePhotoReviewPage> = {}): CreatorMarketplacePhotoReviewPage {
  return {
    resourceId: photoResourceId,
    items: [{ review: photoReviewFixture(), attachments: [reviewPhotoFixture()] }],
    nextCursor: null, totalCount: 1, generatedAt: "2026-12-10T00:00:00.000Z", ...patch,
  };
}

export function deferredReviewPhoto<T>() {
  let complete: (value: T) => void = () => { throw new Error("promise 준비 전 완료"); };
  let fail: (error: unknown) => void = () => { throw new Error("promise 준비 전 거절"); };
  const promise = new Promise<T>((resolve, reject) => { complete = resolve; fail = reject; });
  return { promise, resolve: (value: T) => complete(value), reject: (error: unknown) => fail(error) };
}
