import { ConflictException, NotFoundException } from "@nestjs/common";
import {
  CommunityAttachmentSchema, CommunityUploadedAttachmentSchema,
  type CreateCommunityAttachmentIntent,
} from "@toonstudio/contracts/community-attachments";

import {
  COMMUNITY_ATTACHMENT_OBJECT_PURPOSE, CommunityAttachmentObjectSchema,
} from "../../platform/adapters/private-object-storage/community-attachments/community-attachment-storage.port";
import type { CommunityAttachmentRow } from "../../platform/database/schema/community-attachments.schema";

export const COMMUNITY_ATTACHMENT_TTL_MS = 24 * 60 * 60 * 1000;
export const COMMUNITY_ATTACHMENT_LEASE_MS = 2 * 60 * 1000;
export const COMMUNITY_ATTACHMENT_PENDING_LIMIT = 6;
export const COMMUNITY_ATTACHMENT_DAILY_LIMIT = 20;
export interface CommunityAttachmentScope { readonly cafeId: string; readonly targetSlug: string }

export function requireOwnedCommunityAttachment(row: CommunityAttachmentRow | undefined,
  scope: CommunityAttachmentScope, userId: string): CommunityAttachmentRow {
  if (!row || row.ownerId !== userId || row.cafeKey !== scope.cafeId
    || row.targetSlug !== scope.targetSlug || row.cafeId !== scope.cafeId) {
    throw new NotFoundException({ code: "community_attachment_not_found" });
  }
  return row;
}

export function assertTemporaryCommunityAttachment(row: CommunityAttachmentRow): void {
  if (row.postId !== null || row.postKey !== null) throw new ConflictException({ code: "community_attachment_already_attached" });
}

export function assertCommunityAttachmentIntentMatches(row: CommunityAttachmentRow, input: CreateCommunityAttachmentIntent): void {
  if (row.fileName !== input.fileName || row.contentType !== input.contentType || row.byteLength !== input.byteLength) {
    throw new ConflictException({ code: "community_attachment_retry_mismatch" });
  }
}

export function communityAttachmentObject(row: CommunityAttachmentRow) {
  const parsed = CommunityAttachmentObjectSchema.safeParse({
    id: row.id, providerId: row.providerId, purpose: COMMUNITY_ATTACHMENT_OBJECT_PURPOSE,
    bucket: row.bucket, objectPath: row.objectPath, digest: row.digest,
    byteLength: row.byteLength, contentType: row.contentType,
  });
  if (!parsed.success) throw new ConflictException({ code: "community_attachment_not_ready" });
  return parsed.data;
}

export function requireAttachableCommunityAttachment(row: CommunityAttachmentRow | undefined,
  scope: CommunityAttachmentScope, userId: string, postId: string, now: Date): CommunityAttachmentRow {
  const owned = requireOwnedCommunityAttachment(row, scope, userId);
  if (owned.state !== "ready" || (owned.postId !== null && owned.postId !== postId)
    || (owned.postKey !== null && owned.postKey !== postId)
    || (owned.postId === null && owned.expiresAt <= now)) {
    throw new ConflictException({ code: "community_attachment_not_attachable" });
  }
  communityAttachmentObject(owned);
  return owned;
}

export function uploadedCommunityAttachment(row: CommunityAttachmentRow) {
  return CommunityUploadedAttachmentSchema.parse({
    id: row.id, fileName: row.fileName, contentType: row.contentType,
    byteLength: row.byteLength, expiresAt: row.expiresAt.toISOString(),
  });
}

export function publicCommunityAttachment(row: CommunityAttachmentRow) {
  if (!row.postId) throw new ConflictException({ code: "community_attachment_not_attached" });
  return CommunityAttachmentSchema.parse({
    id: row.id, fileName: row.fileName, contentType: row.contentType, byteLength: row.byteLength,
    contentUrl: `/api/community/posts/${row.postId}/attachments/${row.id}/content`,
  });
}

export function communityAttachmentRetirementAt(row: CommunityAttachmentRow, now: Date): Date {
  return new Date(Math.max(now.getTime(), row.leaseExpiresAt?.getTime() ?? 0) + 60_000);
}
