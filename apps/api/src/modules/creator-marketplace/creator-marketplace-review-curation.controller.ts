import { Body, Controller, Get, Header, Headers, Inject, Param, Patch } from "@nestjs/common";

import { ZodValidationPipe } from "../../platform/http/zod-validation.pipe";

import {
  CreatorMarketplaceReviewCurationParamsDto, SetCreatorMarketplaceReviewCurationDto,
} from "./creator-marketplace-review-curation.dto";
import { CreatorMarketplaceReviewCurationService } from "./creator-marketplace-review-curation.service";

@Controller("/creator/marketplace/reviews")
export class CreatorMarketplaceReviewCurationController {
  constructor(
    @Inject(CreatorMarketplaceReviewCurationService)
    private readonly service: CreatorMarketplaceReviewCurationService,
  ) {}

  @Get("/:reviewId/curation")
  @Header("Cache-Control", "private, no-store, max-age=0")
  get(
    @Param(new ZodValidationPipe(CreatorMarketplaceReviewCurationParamsDto)) params: CreatorMarketplaceReviewCurationParamsDto,
    @Headers("x-user-id") userId?: string,
  ) {
    return this.service.get(params.reviewId, userId ?? null);
  }

  @Patch("/:reviewId/curation")
  @Header("Cache-Control", "private, no-store, max-age=0")
  set(
    @Param(new ZodValidationPipe(CreatorMarketplaceReviewCurationParamsDto)) params: CreatorMarketplaceReviewCurationParamsDto,
    @Body(new ZodValidationPipe(SetCreatorMarketplaceReviewCurationDto)) body: SetCreatorMarketplaceReviewCurationDto,
    @Headers("x-user-id") userId?: string,
  ) {
    return this.service.set(params.reviewId, userId ?? null, body);
  }
}
