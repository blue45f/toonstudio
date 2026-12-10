import {
  BadGatewayException, BadRequestException, ConflictException, GatewayTimeoutException,
  HttpException, Inject, Injectable, ServiceUnavailableException, UnprocessableEntityException,
} from "@nestjs/common";
import { z } from "zod";

import {
  CreatorMarketplaceAiRecommendationResponseSchema,
  MARKET_AI_MAX_CANDIDATES,
  MARKET_AI_TIMEOUT_MS,
  type CreatorMarketplaceAiRecommendationRequest,
  type CreatorMarketplaceAiRecommendationResponse,
} from "@toonstudio/contracts/creator-marketplace-ai-recommendation";
import type { CreatorMarketplaceResourceListPage } from "@toonstudio/contracts/creator-marketplace-resource-contract";

import { StudioAiTextFacade, type StudioAiTextResult } from "../studio-ai/studio-ai-text.facade";
import { CreatorMarketplaceService } from "./creator-marketplace.service";
import type { CreatorMarketplaceResourceListQueryDto } from "./creator-marketplace.dto";
import {
  buildMarketplaceAiUserPrompt, MARKET_AI_RECOMMENDATION_SYSTEM, parseMarketplaceAiResult,
} from "./creator-marketplace-ai-recommendation-prompt";

@Injectable()
export class CreatorMarketplaceAiRecommendationService {
  constructor(
    @Inject(CreatorMarketplaceService) private readonly marketplace: Pick<CreatorMarketplaceService, "list">,
    @Inject(StudioAiTextFacade) private readonly ai: Pick<StudioAiTextFacade, "complete">,
  ) {}

  async recommend(
    userId: string,
    input: CreatorMarketplaceAiRecommendationRequest,
    operationId: string | undefined,
    clientSignal?: AbortSignal,
  ): Promise<CreatorMarketplaceAiRecommendationResponse> {
    const key = z.string().uuid().safeParse(operationId);
    if (!key.success) throw new BadRequestException({ code: "MARKET_AI_IDEMPOTENCY_REQUIRED" });
    if (clientSignal?.aborted) throw new BadRequestException({ code: "MARKET_AI_CANCELLED" });
    const controller = new AbortController();
    let timedOut = false;
    const abortClient = () => controller.abort();
    clientSignal?.addEventListener("abort", abortClient, { once: true });
    if (clientSignal?.aborted) controller.abort();
    const timer = setTimeout(() => { timedOut = true; controller.abort(); }, MARKET_AI_TIMEOUT_MS);
    let rejectAborted: (() => void) | undefined;
    const aborted = new Promise<never>((_resolve, reject) => {
      rejectAborted = () => reject(timedOut
        ? new GatewayTimeoutException({ code: "MARKET_AI_TIMEOUT" })
        : new BadRequestException({ code: "MARKET_AI_CANCELLED" }));
      controller.signal.addEventListener("abort", rejectAborted, { once: true });
      if (controller.signal.aborted) rejectAborted();
    });
    try {
      return await Promise.race([
        this.run(userId, input, `market-recommendation:${key.data}`, controller.signal), aborted,
      ]);
    } finally {
      clearTimeout(timer);
      clientSignal?.removeEventListener("abort", abortClient);
      if (rejectAborted) controller.signal.removeEventListener("abort", rejectAborted);
    }
  }

  private async publicCandidates(query: CreatorMarketplaceResourceListQueryDto): Promise<CreatorMarketplaceResourceListPage> {
    try {
      // viewerId·소유자 조회를 주입하지 않는 공개 current-head 경로만 사용한다.
      return await this.marketplace.list(query);
    } catch {
      throw new ServiceUnavailableException({ code: "MARKET_AI_CATALOG_UNAVAILABLE" });
    }
  }

  private async run(
    userId: string,
    input: CreatorMarketplaceAiRecommendationRequest,
    operationId: string,
    signal: AbortSignal,
  ): Promise<CreatorMarketplaceAiRecommendationResponse> {
    signal.throwIfAborted();
    const query: CreatorMarketplaceResourceListQueryDto = {
      ...input.filters,
      limit: MARKET_AI_MAX_CANDIDATES,
      sort: input.filters.search ? "relevance" : "newest",
    };
    const page = await this.publicCandidates(query);
    signal.throwIfAborted();
    const candidates = page.items.slice(0, MARKET_AI_MAX_CANDIDATES);
    if (candidates.length === 0) throw new UnprocessableEntityException({ code: "MARKET_AI_NO_CANDIDATES" });
    const user = buildMarketplaceAiUserPrompt(input.brief, candidates);
    // 기존 StudioAiChatDto의 입력 상한도 지킨다. 잘라낸 원고나 추가 전송은 만들지 않는다.
    if (user.length > 12_000) throw new BadRequestException({ code: "MARKET_AI_INPUT_TOO_LARGE" });
    let completion: StudioAiTextResult;
    try {
      completion = await this.ai.complete({
        userId, operationId, signal, dataClass: input.dataClass,
        system: MARKET_AI_RECOMMENDATION_SYSTEM, user,
      });
    } catch (error) {
      if (signal.aborted) throw error;
      const status = error instanceof HttpException && error.getStatus() === 429 ? 429 : 503;
      // 제공자 원문·입력·키를 클라이언트나 로그에 반사하지 않는다. 여기서 재호출하지 않는다.
      throw new HttpException({ code: status === 429 ? "MARKET_AI_LIMIT" : "MARKET_AI_UNAVAILABLE" }, status);
    }
    signal.throwIfAborted();
    let suggestions: ReturnType<typeof parseMarketplaceAiResult>;
    try {
      suggestions = parseMarketplaceAiResult(completion.content, new Set(candidates.map((item) => item.id)));
    } catch {
      throw new BadGatewayException({ code: "MARKET_AI_INVALID_RESPONSE" });
    }
    const currentPage = await this.publicCandidates(query);
    signal.throwIfAborted();
    const originals = new Map(candidates.map((item) => [item.id, item]));
    const current = new Map(currentPage.items.map((item) => [item.id, item]));
    const items = suggestions.map((suggestion) => {
      const original = originals.get(suggestion.id);
      const record = current.get(suggestion.id);
      if (!original || !record || original.manifestHash !== record.manifestHash) {
        throw new ConflictException({ code: "MARKET_AI_CATALOG_CHANGED" });
      }
      return { id: record.id, name: record.name, kind: record.kind, reason: suggestion.reason };
    });
    const result = CreatorMarketplaceAiRecommendationResponseSchema.safeParse({
      source: "ai", candidateCount: candidates.length,
      provider: completion.provider, model: completion.model, items,
    });
    if (!result.success) throw new BadGatewayException({ code: "MARKET_AI_INVALID_RESPONSE" });
    return result.data;
  }
}
