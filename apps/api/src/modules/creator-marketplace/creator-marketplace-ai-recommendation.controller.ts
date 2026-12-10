import {
  Body, Controller, Header, Headers, HttpCode, Inject, Post, Req, Res, UnauthorizedException,
} from "@nestjs/common";
import type { Request, Response } from "express";

import { ZodValidationPipe } from "../../platform/http/zod-validation.pipe";
import { CreatorMarketplaceAiRecommendationDto } from "./creator-marketplace-ai-recommendation.dto";
import { CreatorMarketplaceAiRecommendationService } from "./creator-marketplace-ai-recommendation.service";

@Controller("/creator/marketplace/resources")
export class CreatorMarketplaceAiRecommendationController {
  constructor(
    @Inject(CreatorMarketplaceAiRecommendationService)
    private readonly recommendations: CreatorMarketplaceAiRecommendationService,
  ) {}

  @Post("/recommendations")
  @HttpCode(200)
  @Header("Cache-Control", "private, no-store, max-age=0")
  async recommend(
    @Body(new ZodValidationPipe(CreatorMarketplaceAiRecommendationDto)) input: CreatorMarketplaceAiRecommendationDto,
    @Headers("x-user-id") userId: string | undefined,
    @Headers("idempotency-key") operationId: string | undefined,
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ) {
    // x-user-id는 sessionAuth가 외부 값을 지우고 검증된 세션으로 다시 설정한다.
    if (!userId) throw new UnauthorizedException({ code: "MARKET_AI_LOGIN_REQUIRED" });
    const controller = new AbortController();
    const abort = () => controller.abort();
    const close = () => { if (!response.writableEnded) abort(); };
    request.once("aborted", abort);
    response.once("close", close);
    if (request.aborted) abort();
    try {
      return await this.recommendations.recommend(userId, input, operationId, controller.signal);
    } finally {
      request.removeListener("aborted", abort);
      response.removeListener("close", close);
    }
  }
}
