// @vitest-environment jsdom

import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  createMarketplaceReviewPhotoIntent, deleteMarketplaceReviewPhotoDraft,
  getMarketplacePhotoReviewPage, uploadMarketplaceReviewPhoto,
} from "./creator-marketplace-review-photo-client";
import { CREATOR_MARKETPLACE_REVIEW_CURATION_MEDIA_TYPE } from "@/shared/lib/creator-marketplace-review-curation-contract";
import { CREATOR_MARKETPLACE_REVIEW_PHOTO_MEDIA_TYPE, type CreatorMarketplacePhotoReviewPage } from "@/shared/lib/creator-marketplace-review-photo-contract";
import { CREATOR_MARKETPLACE_SOCIAL_PURCHASE_VERIFICATION_MEDIA_TYPE } from "@/shared/lib/creator-marketplace-social-contract";

function reviewPhotoTestId(value: number): string {
  return ["123e4567", "e89b", "42d3", "a456", value.toString(16).padStart(12, "0")].join("-");
}
const photoResourceId = reviewPhotoTestId(1);
const photoAttachmentId = reviewPhotoTestId(21);
function reviewPhotoFixture(id = photoAttachmentId, resourceId = photoResourceId) {
  return { id, contentUrl: `/api/creator/marketplace/resources/${resourceId}/review-attachments/${id}/content`, contentType: "image/png", width: 16, height: 12, byteLength: 100 };
}
function photoReviewPageFixture(patch: Partial<CreatorMarketplacePhotoReviewPage> = {}): CreatorMarketplacePhotoReviewPage {
  return { resourceId: photoResourceId, items: [], nextCursor: null, totalCount: 0, generatedAt: "2026-12-10T00:00:00.000Z", ...patch };
}

const mocks = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn(), put: vi.fn(), delete: vi.fn(), json: vi.fn() }));
vi.mock("@/platform/api", () => ({
  api: { get: mocks.get, post: mocks.post, delete: mocks.delete, raw: { put: mocks.put } },
  apiPath: (path: string) => `/api${path}`,
  WRITE_TIMEOUT_MS: 75_000,
  toApiError: async (error: unknown, fallback: string) => error instanceof Error ? error : new Error(fallback),
}));

beforeEach(() => {
  vi.clearAllMocks();
  mocks.put.mockReturnValue({ json: mocks.json });
  mocks.json.mockResolvedValue(reviewPhotoFixture());
  mocks.post.mockResolvedValue({ attachmentId: photoAttachmentId, expiresAt: "2026-12-10T01:00:00.000Z" });
  mocks.delete.mockResolvedValue({ deleted: true });
  mocks.get.mockResolvedValue(photoReviewPageFixture());
});

describe("리뷰 사진 HTTP 계약", () => {
  it("서버의 임시 첨부 ID를 받고 잘못된 operationId는 전송하지 않는다", async () => {
    await expect(createMarketplaceReviewPhotoIntent(photoResourceId, reviewPhotoTestId(91))).resolves.toHaveProperty("attachmentId", photoAttachmentId);
    expect(mocks.post).toHaveBeenCalledWith(`/creator/marketplace/resources/${photoResourceId}/review-attachments/intents`, { operationId: reviewPhotoTestId(91) }, { signal: undefined });
    await expect(createMarketplaceReviewPhotoIntent(photoResourceId, "not-an-id")).rejects.toThrow();
    expect(mocks.post).toHaveBeenCalledTimes(1);
  });

  it("실제 File을 multipart로 보내고 공유 API의 유한 timeout·재시도 금지를 유지한다", async () => {
    const file = new File(["png bytes"], "review.png", { type: "image/png" });
    const controller = new AbortController();
    await expect(uploadMarketplaceReviewPhoto(photoResourceId, photoAttachmentId, file, controller.signal)).resolves.toEqual(reviewPhotoFixture());
    const options = mocks.put.mock.calls.at(0)?.[1];
    expect(mocks.put).toHaveBeenCalledWith(`/api/creator/marketplace/resources/${photoResourceId}/review-attachments/${photoAttachmentId}/content`, expect.objectContaining({ signal: controller.signal, retry: 0, timeout: 75_000, totalTimeout: 90_000 }));
    expect(options?.body instanceof FormData && options.body.get("file")).toBe(file);
    expect(options).not.toHaveProperty("headers");
  });

  it.each(["external", "other-resource", "other-attachment"] as const)("%s 응답을 성공한 첨부로 반환하지 않는다", async (change) => {
    mocks.json.mockResolvedValue(change === "external" ? { ...reviewPhotoFixture(), contentUrl: "https://untrusted.invalid/photo.png" }
      : change === "other-resource" ? reviewPhotoFixture(photoAttachmentId, reviewPhotoTestId(2)) : reviewPhotoFixture(reviewPhotoTestId(22)));
    await expect(uploadMarketplaceReviewPhoto(photoResourceId, photoAttachmentId, new File(["bytes"], "a.png", { type: "image/png" }))).rejects.toThrow();
  });

  it("실패한 삭제를 완료로 처리하지 않는다", async () => {
    mocks.delete.mockResolvedValue({ deleted: false });
    await expect(deleteMarketplaceReviewPhotoDraft(photoResourceId, photoAttachmentId)).rejects.toThrow();
  });

  it("포토 페이지에서 후기 배치·사진·구매 인증을 요청하고 서버 커서와 취소 신호를 유지한다", async () => {
    const signal = new AbortController().signal;
    const page = await getMarketplacePhotoReviewPage(photoResourceId, "server-cursor", signal);
    expect(page.resourceId).toBe(photoResourceId);
    expect(mocks.get).toHaveBeenCalledExactlyOnceWith(`/creator/marketplace/resources/${photoResourceId}/photo-reviews`, {
      signal,
      params: { cursor: "server-cursor", limit: 12 },
      headers: { Accept: `${CREATOR_MARKETPLACE_REVIEW_CURATION_MEDIA_TYPE}, ${CREATOR_MARKETPLACE_REVIEW_PHOTO_MEDIA_TYPE}, ${CREATOR_MARKETPLACE_SOCIAL_PURCHASE_VERIFICATION_MEDIA_TYPE}, application/json` },
    });
    mocks.get.mockResolvedValue(photoReviewPageFixture({ resourceId: reviewPhotoTestId(2) }));
    await expect(getMarketplacePhotoReviewPage(photoResourceId)).rejects.toThrow();
  });
});
