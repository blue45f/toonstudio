import {
  CREATOR_MARKETPLACE_REVIEW_ATTACHMENT_INPUT_TYPES,
  CREATOR_MARKETPLACE_REVIEW_ATTACHMENT_MAX_COUNT,
  CREATOR_MARKETPLACE_REVIEW_ATTACHMENT_MAX_UPLOAD_BYTES,
  CreatorMarketplaceReviewAttachmentContentUrlSchema,
  type CreatorMarketplaceReviewAttachment,
} from "@/shared/lib/creator-marketplace-review-photo-contract";

export type MarketReviewPhotoIssue = "too-many" | "unsupported" | "empty" | "too-large" | "unavailable" | "cleanup-failed";

export function reviewPhotoSelectionIssue(files: readonly File[], currentCount: number): MarketReviewPhotoIssue | null {
  if (currentCount + files.length > CREATOR_MARKETPLACE_REVIEW_ATTACHMENT_MAX_COUNT) return "too-many";
  for (const file of files) {
    if (!CREATOR_MARKETPLACE_REVIEW_ATTACHMENT_INPUT_TYPES.some((type) => type === file.type)) return "unsupported";
    if (file.size === 0) return "empty";
    if (file.size > CREATOR_MARKETPLACE_REVIEW_ATTACHMENT_MAX_UPLOAD_BYTES) return "too-large";
  }
  return null;
}

/** 표시할 주소는 응답의 임의 URL을 따르지 않고 검증된 소재·첨부 식별자로 다시 만든다. */
export function marketReviewPhotoContentPath(
  resourceId: string,
  attachment: Pick<CreatorMarketplaceReviewAttachment, "id" | "contentUrl">,
): string | null {
  const expected = `/api/creator/marketplace/resources/${resourceId.toLowerCase()}/review-attachments/${attachment.id.toLowerCase()}/content`;
  if (!CreatorMarketplaceReviewAttachmentContentUrlSchema.safeParse(expected).success
    || attachment.contentUrl.toLowerCase() !== expected) return null;
  return expected;
}
