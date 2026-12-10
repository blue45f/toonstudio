import {
  CreatorMarketplaceAiRecommendationRequestSchema,
  CreatorMarketplaceAiRecommendationResponseSchema,
  MARKET_AI_TIMEOUT_MS,
  type CreatorMarketplaceAiRecommendationRequest,
  type CreatorMarketplaceAiRecommendationResponse,
} from "@toonstudio/contracts/creator-marketplace-ai-recommendation";

import { api, toApiError } from "@/platform/api";

export async function requestMarketAiRecommendations(
  input: CreatorMarketplaceAiRecommendationRequest,
  operationId: string,
  signal: AbortSignal,
): Promise<CreatorMarketplaceAiRecommendationResponse> {
  try {
    const body = CreatorMarketplaceAiRecommendationRequestSchema.parse(input);
    const result = await api.post<unknown>("/creator/marketplace/resources/recommendations", body, {
      signal,
      headers: { "Idempotency-Key": operationId },
      timeout: MARKET_AI_TIMEOUT_MS + 5_000,
      totalTimeout: MARKET_AI_TIMEOUT_MS + 5_000,
      retry: 0,
    });
    return CreatorMarketplaceAiRecommendationResponseSchema.parse(result);
  } catch (error) {
    throw await toApiError(error, "AI 추천을 받지 못했어요. 일반 검색 결과를 계속 이용할 수 있어요.");
  }
}
