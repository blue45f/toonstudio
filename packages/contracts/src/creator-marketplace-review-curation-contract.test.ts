import { describe, expect, it } from "vitest";

import {
  CREATOR_MARKETPLACE_REVIEW_CURATION_DEFAULT,
  CREATOR_MARKETPLACE_REVIEW_CURATION_MAX_REVISION,
  CreatorMarketplaceReviewCurationPublicSchema,
  CreatorMarketplaceReviewCurationStateSchema,
  SetCreatorMarketplaceReviewCurationSchema,
  creatorMarketplaceReviewPlacementPriority,
} from "./creator-marketplace-review-curation-contract";

describe("마켓 후기 큐레이션 계약", () => {
  const command = { placement: "featured", expectedRevision: 0, reason: "사진과 설명이 도움이 됩니다." };

  it("사유를 정규화하고 서버만 바꿀 수 있는 필드를 받지 않는다", () => {
    expect(SetCreatorMarketplaceReviewCurationSchema.parse({ ...command, reason: "  구체적인 사용 경험  " }).reason).toBe("구체적인 사용 경험");
    for (const extra of [{ hidden: true }, { rating: 10 }, { updatedBy: "admin" }, { revision: 1 }]) {
      expect(SetCreatorMarketplaceReviewCurationSchema.safeParse({ ...command, ...extra }).success).toBe(false);
    }
  });

  it.each([
    { placement: "best" }, { expectedRevision: -1 }, { expectedRevision: 0.1 },
    { expectedRevision: CREATOR_MARKETPLACE_REVIEW_CURATION_MAX_REVISION + 1 },
    { reason: "" }, { reason: " \n\t" }, { reason: "가".repeat(1001) },
  ])("잘못된 변경 명령을 거부한다: %j", (change) => {
    expect(SetCreatorMarketplaceReviewCurationSchema.safeParse({ ...command, ...change }).success).toBe(false);
  });

  it("미지정 기본 상태는 처리 이력이 없어야 한다", () => {
    const state = { reviewId: "legacy-review", ...CREATOR_MARKETPLACE_REVIEW_CURATION_DEFAULT,
      reason: null, updatedBy: null, updatedAt: null };
    expect(CreatorMarketplaceReviewCurationStateSchema.parse(state)).toEqual(state);
    expect(CreatorMarketplaceReviewCurationStateSchema.safeParse({ ...state, reason: "아직 처리하지 않음" }).success).toBe(false);
    expect(CreatorMarketplaceReviewCurationPublicSchema.safeParse({ placement: "featured", revision: 0 }).success).toBe(false);
  });

  it("저장된 상태는 삭제되어도 보존되는 처리자와 사유를 필요로 한다", () => {
    const state = { reviewId: "legacy-review", placement: "normal", revision: 2,
      reason: "기본 위치 복원", updatedBy: "deleted-operator-id", updatedAt: "2026-12-09T00:00:00.000Z" };
    expect(CreatorMarketplaceReviewCurationStateSchema.parse(state)).toEqual(state);
    for (const field of ["reason", "updatedBy", "updatedAt"]) {
      expect(CreatorMarketplaceReviewCurationStateSchema.safeParse({ ...state, [field]: null }).success).toBe(false);
    }
  });

  it("공개 표현은 사유·처리자·이력을 받지 않는다", () => {
    expect(CreatorMarketplaceReviewCurationPublicSchema.parse({ placement: "featured", revision: 1 }))
      .toEqual({ placement: "featured", revision: 1 });
    expect(CreatorMarketplaceReviewCurationPublicSchema.safeParse({
      placement: "featured", revision: 1, reason: "비공개 판단",
    }).success).toBe(false);
  });

  it("모든 정렬과 UI에서 추천·기본·하단의 동일 순서를 사용한다", () => {
    expect(["featured", "normal", "deprioritized"].map((placement) =>
      creatorMarketplaceReviewPlacementPriority(CreatorMarketplaceReviewCurationPublicSchema.parse({ placement, revision: 1 }).placement),
    )).toEqual([0, 1, 2]);
  });
});
