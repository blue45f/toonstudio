import { randomUUID } from "node:crypto";
import type { CommunityAttachmentRow } from "../../platform/database/schema/community-attachments.schema";

export const attachmentClock = new Date("2026-12-10T00:00:00.000Z");
export const attachmentScope = { cafeId: "8a5c237e-1e09-47d0-ae10-5c901c94968b", targetSlug: "학급-보드" };
export function communityAttachmentFixture(patch: Partial<CommunityAttachmentRow> = {}): CommunityAttachmentRow {
  const id = randomUUID();
  const digest = "b".repeat(64);
  return {
    id, ownerId: "file-owner", operationId: randomUUID(), cafeId: attachmentScope.cafeId,
    cafeKey: attachmentScope.cafeId, targetSlug: attachmentScope.targetSlug, postId: null, postKey: null,
    position: 0, state: "ready", fileName: "과제.md", contentType: "text/markdown", byteLength: 20,
    providerId: "cloudflare-r2", bucket: "test-community-export", objectPath: `community-attachments/${id}/${digest}`, digest,
    leaseToken: null, leaseExpiresAt: null, expiresAt: new Date(attachmentClock.getTime() + 60_000),
    cleanupAt: new Date(attachmentClock.getTime() + 60_000), createdAt: attachmentClock, updatedAt: attachmentClock, deletedAt: null,
    ...patch,
  };
}
