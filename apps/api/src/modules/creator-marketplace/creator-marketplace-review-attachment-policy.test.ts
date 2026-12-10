import { randomUUID } from "node:crypto";

import { ConflictException, NotFoundException } from "@nestjs/common";
import { describe, expect, it } from "vitest";

import {
  CreatorMarketplaceReviewAttachmentContentUrlSchema,
  CreatorMarketplaceReviewAttachmentIdsSchema,
  CreatorMarketplaceReviewAttachmentSchema,
} from "@toonstudio/contracts/creator-marketplace-review-attachment-contract";
import { UpsertCreatorMarketplaceSocialReviewSchema } from "@toonstudio/contracts/creator-marketplace-social-contract";
import type { MarketplaceReviewAttachmentRow } from "../../platform/database/creator-marketplace-review-attachment.schema";

import {
  assertTemporaryReviewAttachment, publicReviewAttachment, requireAttachableReviewAttachment,
  requireOwnedReviewAttachment, REVIEW_ATTACHMENT_RETIRE_GRACE_MS, reviewAttachmentRetirementAt,
} from "./creator-marketplace-review-attachment-policy";

const id = randomUUID();
const resourceId = randomUUID();
const reviewId = randomUUID();
const now = new Date("2026-12-10T00:00:00.000Z");
const scope = { titleId: "toonspectrum:market-package:" + "a".repeat(64), resourceId };
const digest = "b".repeat(64);
function row(patch: Partial<MarketplaceReviewAttachmentRow> = {}): MarketplaceReviewAttachmentRow {
  return {
    id, ownerId: "reviewer", operationId: randomUUID(), titleId: scope.titleId, resourceId,
    reviewId: null, reviewKey: null, position: 0, state: "ready",
    providerId: "cloudflare-r2", bucket: "test-private", objectPath: `market-review-images/${id}/${digest}.png`,
    digest, contentType: "image/png", byteLength: 50, width: 2, height: 3,
    leaseToken: null, leaseExpiresAt: null, expiresAt: new Date(now.getTime() + 100_000),
    cleanupAt: new Date(now.getTime() + 100_000), createdAt: now, updatedAt: now, deletedAt: null,
    ...patch,
  };
}

describe("marketplace review attachment authority and contracts", () => {
  it("기존 클라이언트의 undefined와 명시적 전체 제거 []를 보존한다", () => {
    const input = { rating: 5, title: "후기", content: "사용 경험" };
    expect(UpsertCreatorMarketplaceSocialReviewSchema.parse(input).attachmentIds).toBeUndefined();
    expect(UpsertCreatorMarketplaceSocialReviewSchema.parse({ ...input, attachmentIds: [] }).attachmentIds).toEqual([]);
  });

  it("다섯 장 한도와 중복 금지, 표시 metadata의 자기 신고 금지를 강제한다", () => {
    expect(CreatorMarketplaceReviewAttachmentIdsSchema.safeParse([id, id]).success).toBe(false);
    expect(CreatorMarketplaceReviewAttachmentIdsSchema.safeParse(Array.from({ length: 6 }, () => randomUUID())).success).toBe(false);
    expect(UpsertCreatorMarketplaceSocialReviewSchema.safeParse({
      rating: 5, title: "후기", content: "사용 경험", attachments: [{ id }],
    }).success).toBe(false);
  });

  it("다른 계정·다른 상품의 예약과 존재하지 않는 ID를 같은 not-found 경계로 감춘다", () => {
    for (const value of [undefined, row({ ownerId: "another-user" }), row({ titleId: "another-package" })]) {
      expect(() => requireOwnedReviewAttachment(value, scope, "reviewer")).toThrow(NotFoundException);
    }
  });

  it("ready와 살아 있는 본인 임시 사진만 결합하며 만료된 기존 결합 사진은 유지할 수 있다", () => {
    expect(requireAttachableReviewAttachment(row(), scope, "reviewer", reviewId, now).id).toBe(id);
    expect(requireAttachableReviewAttachment(row({
      reviewId, reviewKey: reviewId, expiresAt: new Date(0),
    }), scope, "reviewer", reviewId, now).id).toBe(id);
    for (const value of [
      row({ state: "uploading" }), row({ state: "deleting" }), row({ state: "deleted" }),
      row({ expiresAt: now }), row({ reviewId: randomUUID(), reviewKey: randomUUID() }),
      row({ reviewKey: "retired-review" }),
    ]) {
      expect(() => requireAttachableReviewAttachment(value, scope, "reviewer", reviewId, now)).toThrow();
    }
  });

  it("저장 후 늦은 draft cleanup은 bound 사진을 지우지 못한다", () => {
    expect(() => assertTemporaryReviewAttachment(row({ reviewId, reviewKey: reviewId }))).toThrow(ConflictException);
    expect(() => assertTemporaryReviewAttachment(row())).not.toThrow();
  });

  it("진행 중 업로드의 lease와 유예 뒤로 물리 삭제를 늦춘다", () => {
    const leaseExpiresAt = new Date(now.getTime() + 30_000);
    expect(reviewAttachmentRetirementAt(row({ leaseExpiresAt }), now).getTime())
      .toBe(leaseExpiresAt.getTime() + REVIEW_ATTACHMENT_RETIRE_GRACE_MS);
    expect(reviewAttachmentRetirementAt(row({ leaseExpiresAt: new Date(0) }), now).getTime())
      .toBe(now.getTime() + REVIEW_ATTACHMENT_RETIRE_GRACE_MS);
  });

  it("응답은 서버 이미지 경로와 표시 크기만 내보내고 locator·주체·원본 이름을 노출하지 않는다", () => {
    const dto = publicReviewAttachment(row(), resourceId);
    expect(CreatorMarketplaceReviewAttachmentSchema.parse(dto)).toEqual(dto);
    expect(Object.keys(dto).sort()).toEqual(["byteLength", "contentType", "contentUrl", "height", "id", "width"]);
    expect(dto.contentUrl).toBe(`/api/creator/marketplace/resources/${resourceId}/review-attachments/${id}/content`);
    expect(JSON.stringify(dto)).not.toContain("test-private");
    expect(JSON.stringify(dto)).not.toContain(digest);
  });

  it("임의 외부 URL·data URL·다른 API 경로는 공개 contentUrl이 될 수 없다", () => {
    for (const value of ["https://example.test/photo.png", "data:image/png;base64,AA==",
      "/api/creator/work/private", `/api/creator/marketplace/resources/${resourceId}/review-attachments/${id}/content?download=1`]) {
      expect(CreatorMarketplaceReviewAttachmentContentUrlSchema.safeParse(value).success).toBe(false);
    }
  });
});
