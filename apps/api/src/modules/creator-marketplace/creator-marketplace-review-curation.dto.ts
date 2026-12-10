import { createZodDto } from "nestjs-zod";

import {
  CreatorMarketplaceReviewCurationParamsSchema,
  SetCreatorMarketplaceReviewCurationSchema,
} from "@toonstudio/contracts/creator-marketplace-review-curation-contract";

export class CreatorMarketplaceReviewCurationParamsDto extends createZodDto(CreatorMarketplaceReviewCurationParamsSchema) {}
export class SetCreatorMarketplaceReviewCurationDto extends createZodDto(SetCreatorMarketplaceReviewCurationSchema) {}
