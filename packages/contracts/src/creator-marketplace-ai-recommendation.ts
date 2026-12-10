import { z } from "zod";

import {
  CreatorMarketplaceResourceEngineSchema,
  CreatorMarketplaceResourceKindSchema,
  CreatorMarketplaceResourceLicenseSchema,
  CreatorMarketplaceResourceProvenanceOriginSchema,
  CreatorMarketplaceResourcePublisherQuerySchema,
  CreatorMarketplaceResourceSearchQuerySchema,
  CreatorMarketplaceResourceTagQuerySchema,
} from "./creator-marketplace-resource-contract";

export const MARKET_AI_BRIEF_MAX_CHARACTERS = 500;
export const MARKET_AI_MAX_CANDIDATES = 20;
export const MARKET_AI_MAX_RECOMMENDATIONS = 5;
export const MARKET_AI_TIMEOUT_MS = 30_000;

export const CreatorMarketplaceAiFiltersSchema = z.object({
  search: CreatorMarketplaceResourceSearchQuerySchema.optional(),
  tag: CreatorMarketplaceResourceTagQuerySchema.optional(),
  kind: CreatorMarketplaceResourceKindSchema.optional(),
  license: CreatorMarketplaceResourceLicenseSchema.optional(),
  publisher: CreatorMarketplaceResourcePublisherQuerySchema.optional(),
  containsAi: z.boolean().optional(),
  engine: CreatorMarketplaceResourceEngineSchema.optional(),
  commercial: z.boolean().optional(),
  origin: CreatorMarketplaceResourceProvenanceOriginSchema.optional(),
}).strict();

export const CreatorMarketplaceAiRecommendationRequestSchema = z.object({
  brief: z.string().trim().min(1).max(MARKET_AI_BRIEF_MAX_CHARACTERS),
  filters: CreatorMarketplaceAiFiltersSchema,
  dataClass: z.enum(["public", "private"]),
  transmissionConfirmed: z.literal(true),
}).strict();

// 모델 설명은 텍스트로만 표시한다. 링크·마크업·제어 문자로 별도 행동을 유도하지 못한다.
export const CreatorMarketplaceAiReasonSchema = z.string().trim().min(1).max(240)
  .refine((value) => !/[<>[\]`]|(?:https?:|javascript:|data:|www\.)/iu.test(value)
    && [...value].every((character) => {
      const point = character.codePointAt(0) ?? 0;
      return point >= 32 && point !== 127;
    }), "추천 사유는 링크 없는 한 줄 텍스트여야 해요.");

const RecommendationItemSchema = z.object({
  id: z.string().uuid(),
  name: z.string().trim().min(1).max(80),
  kind: CreatorMarketplaceResourceKindSchema,
  reason: CreatorMarketplaceAiReasonSchema,
}).strict();

export const CreatorMarketplaceAiRecommendationResponseSchema = z.object({
  source: z.literal("ai"),
  candidateCount: z.number().int().min(1).max(MARKET_AI_MAX_CANDIDATES),
  provider: z.string().min(1).max(80).regex(/^[a-z][a-z0-9_-]*$/u),
  model: z.string().min(1).max(160),
  items: z.array(RecommendationItemSchema).max(MARKET_AI_MAX_RECOMMENDATIONS),
}).strict().superRefine((result, context) => {
  if (new Set(result.items.map((item) => item.id)).size !== result.items.length
    || result.items.length > result.candidateCount) {
    context.addIssue({ code: "custom", path: ["items"], message: "추천 후보가 중복되거나 범위를 벗어났어요." });
  }
});

export type CreatorMarketplaceAiFilters = z.infer<typeof CreatorMarketplaceAiFiltersSchema>;
export type CreatorMarketplaceAiRecommendationRequest = z.infer<typeof CreatorMarketplaceAiRecommendationRequestSchema>;
export type CreatorMarketplaceAiRecommendationResponse = z.infer<typeof CreatorMarketplaceAiRecommendationResponseSchema>;
