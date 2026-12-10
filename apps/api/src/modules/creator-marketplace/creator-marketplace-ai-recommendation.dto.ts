import { createZodDto } from "nestjs-zod";
import { CreatorMarketplaceAiRecommendationRequestSchema } from "@toonstudio/contracts/creator-marketplace-ai-recommendation";

export class CreatorMarketplaceAiRecommendationDto extends createZodDto(
  CreatorMarketplaceAiRecommendationRequestSchema,
) {}
