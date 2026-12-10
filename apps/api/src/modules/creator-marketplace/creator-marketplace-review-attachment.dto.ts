import { createZodDto } from "nestjs-zod";
import { z } from "zod";

import { CreateCreatorMarketplaceReviewAttachmentIntentSchema } from "@toonstudio/contracts/creator-marketplace-review-attachment-contract";
import { CreatorMarketplacePhotoReviewListQuerySchema } from "@toonstudio/contracts/creator-marketplace-review-photo-page";

export const MarketplaceReviewAttachmentParamsSchema = z.object({
  id: z.string().uuid(),
  attachmentId: z.string().uuid(),
}).strict();

export class MarketplaceReviewAttachmentParamsDto extends createZodDto(MarketplaceReviewAttachmentParamsSchema) {}
export class MarketplaceReviewAttachmentIntentDto extends createZodDto(CreateCreatorMarketplaceReviewAttachmentIntentSchema) {}
export class MarketplacePhotoReviewQueryDto extends createZodDto(CreatorMarketplacePhotoReviewListQuerySchema) {}
