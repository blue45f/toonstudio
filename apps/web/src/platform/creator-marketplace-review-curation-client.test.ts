import { beforeEach, describe, expect, it, vi } from "vitest";

import { getMarketplaceReviewCuration, setMarketplaceReviewCuration } from "./creator-marketplace-review-curation-client";
import { AppApiError } from "./api-error";

const mocks = vi.hoisted(() => ({ get: vi.fn(), patch: vi.fn() }));
vi.mock("@/platform/api", () => ({ api: mocks, toApiError: async (error: unknown) => error }));
const reviewId = "review:market/sample";
const value = { reviewId, placement: "normal", revision: 0, reason: null, updatedBy: null, updatedAt: null };
beforeEach(() => {
  vi.resetAllMocks(); mocks.get.mockResolvedValue(value);
  mocks.patch.mockResolvedValue({ ...value, placement: "featured", revision: 1, reason: "사용 예시 검토", updatedBy: "curator", updatedAt: "2026-12-10T00:00:00.000Z" });
});

describe("후기 배치 클라이언트 계약", () => {
  it("후기 ID를 하나의 경로 조각으로 인코딩하고 신호를 공유 API에 전달한다", async () => {
    const controller = new AbortController();
    expect(await getMarketplaceReviewCuration(reviewId, controller.signal)).toEqual(value);
    expect(mocks.get).toHaveBeenCalledWith("/creator/marketplace/reviews/review%3Amarket%2Fsample/curation", { signal: controller.signal });
  });

  it("다른 후기 응답과 잘못된 배치·revision을 받으면 사용하지 않는다", async () => {
    for (const patch of [{ reviewId: "other-review" }, { placement: "secret" }, { revision: -1 }, { unknown: true }]) {
      mocks.get.mockResolvedValueOnce({ ...value, ...patch });
      await expect(getMarketplaceReviewCuration(reviewId)).rejects.toThrow();
    }
  });

  it("변경 사유와 예상 revision을 검증하며 잘못된 쓰기를 전송하지 않는다", async () => {
    const controller = new AbortController();
    await setMarketplaceReviewCuration(reviewId, { placement: "featured", expectedRevision: 0, reason: "  사용 예시 검토  " }, controller.signal);
    expect(mocks.patch).toHaveBeenCalledWith(expect.any(String), { placement: "featured", expectedRevision: 0, reason: "사용 예시 검토" }, { signal: controller.signal });
    await expect(setMarketplaceReviewCuration(reviewId, { placement: "featured", expectedRevision: -1, reason: "" })).rejects.toThrow();
    expect(mocks.patch).toHaveBeenCalledTimes(1);
  });

  it("충돌 오류를 보존하고 쓰기를 자동 재전송하지 않는다", async () => {
    const error = new AppApiError("placement changed", { kind: "conflict", status: 409, code: "market_review_curation_conflict" });
    mocks.patch.mockRejectedValueOnce(error);
    await expect(setMarketplaceReviewCuration(reviewId, { placement: "featured", expectedRevision: 0, reason: "활용 예시" })).rejects.toBe(error);
    expect(mocks.patch).toHaveBeenCalledTimes(1);
  });
});
