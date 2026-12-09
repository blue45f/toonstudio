import { ConflictException, NotFoundException } from "@nestjs/common";

import { CreatorMarketplaceReviewAttachmentSchema, type CreatorMarketplaceReviewAttachment } from "@toonstudio/contracts/creator-marketplace-review-attachment-contract";

import {
  MARKETPLACE_REVIEW_IMAGE_OBJECT_PURPOSE,
  MarketplaceReviewImageObjectSchema,
  type MarketplaceReviewImageObject,
} from "../../platform/adapters/private-object-storage/marketplace-review-image-storage.port";
import type { MarketplaceReviewAttachmentRow } from "../../platform/database/creator-marketplace-review-attachment.schema";

export const REVIEW_ATTACHMENT_TTL_MS = 24 * 60 * 60 * 1000;
export const REVIEW_ATTACHMENT_LEASE_MS = 2 * 60 * 1000;
export const REVIEW_ATTACHMENT_RETIRE_GRACE_MS = 60 * 1000;
export const REVIEW_ATTACHMENT_PENDING_LIMIT = 10;
export const REVIEW_ATTACHMENT_DAILY_LIMIT = 50;

export interface MarketplaceReviewAttachmentScope {
  readonly titleId: string;
  readonly resourceId: string;
}

export function requireOwnedReviewAttachment(
  row: MarketplaceReviewAttachmentRow | undefined,
  scope: MarketplaceReviewAttachmentScope,
  userId: string,
): MarketplaceReviewAttachmentRow {
  if (!row || row.ownerId !== userId || row.titleId !== scope.titleId) {
    throw new NotFoundException({ code: "review_attachment_not_found" });
  }
  return row;
}

export function requireAttachableReviewAttachment(
  row: MarketplaceReviewAttachmentRow | undefined,
  scope: MarketplaceReviewAttachmentScope,
  userId: string,
  reviewId: string,
  now: Date,
): MarketplaceReviewAttachmentRow {
  const owned = requireOwnedReviewAttachment(row, scope, userId);
  if (owned.state !== "ready"
    || (owned.reviewId !== null && owned.reviewId !== reviewId)
    || (owned.reviewKey !== null && owned.reviewKey !== reviewId)
    || (owned.reviewId === null && owned.expiresAt.getTime() <= now.getTime())) {
    throw new ConflictException({ code: "review_attachment_not_attachable" });
  }
  reviewAttachmentObject(owned);
  return owned;
}

export function reviewAttachmentObject(row: MarketplaceReviewAttachmentRow): MarketplaceReviewImageObject {
  const parsed = MarketplaceReviewImageObjectSchema.safeParse({
    id: row.id,
    providerId: row.providerId,
    purpose: MARKETPLACE_REVIEW_IMAGE_OBJECT_PURPOSE,
    bucket: row.bucket,
    objectPath: row.objectPath,
    digest: row.digest,
    byteLength: row.byteLength,
    contentType: row.contentType,
  });
  if (!parsed.success) throw new ConflictException({ code: "review_attachment_not_ready" });
  return parsed.data;
}

export function publicReviewAttachment(
  row: MarketplaceReviewAttachmentRow,
  resourceId: string,
): CreatorMarketplaceReviewAttachment {
  return CreatorMarketplaceReviewAttachmentSchema.parse({
    id: row.id,
    contentUrl: `/api/creator/marketplace/resources/${resourceId}/review-attachments/${row.id}/content`,
    contentType: row.contentType,
    width: row.width,
    height: row.height,
    byteLength: row.byteLength,
  });
}

export function reviewAttachmentRetirementAt(row: MarketplaceReviewAttachmentRow, now: Date): Date {
  return new Date(Math.max(now.getTime(), row.leaseExpiresAt?.getTime() ?? 0)
    + REVIEW_ATTACHMENT_RETIRE_GRACE_MS);
}

/** 저장 이후 도착한 임시 정리는 성공한 후기 사진을 취소할 수 없다. */
export function assertTemporaryReviewAttachment(row: MarketplaceReviewAttachmentRow): void {
  if (row.reviewId !== null) {
    throw new ConflictException({ code: "attachment_already_attached" });
  }
}
