import { z } from "zod";

import { CreatorMarketplaceReviewAttachmentSchema, CREATOR_MARKETPLACE_REVIEW_ATTACHMENT_MAX_COUNT } from "./creator-marketplace-review-attachment-contract";
import { CreatorMarketplaceSocialReviewSchema } from "./creator-marketplace-social-contract";

export const CreatorMarketplacePhotoReviewListQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(20).default(12),
  cursor: z.string().trim().min(1).max(512).optional(),
}).strict();

/** 포토 필터는 공개 첨부가 있는 전체 후기에서 서버가 페이지를 선택한다. */
export const CreatorMarketplacePhotoReviewPageSchema = z.object({
  resourceId: z.string().uuid(),
  items: z.array(z.object({
    review: CreatorMarketplaceSocialReviewSchema,
    attachments: z.array(CreatorMarketplaceReviewAttachmentSchema).min(1)
      .max(CREATOR_MARKETPLACE_REVIEW_ATTACHMENT_MAX_COUNT),
  }).strict()).max(20),
  nextCursor: z.string().min(1).max(512).nullable(),
  totalCount: z.number().int().nonnegative(),
  generatedAt: z.string().datetime({ offset: true }),
}).strict();

export type CreatorMarketplacePhotoReviewListQuery = z.infer<typeof CreatorMarketplacePhotoReviewListQuerySchema>;
export type CreatorMarketplacePhotoReviewPage = z.infer<typeof CreatorMarketplacePhotoReviewPageSchema>;
