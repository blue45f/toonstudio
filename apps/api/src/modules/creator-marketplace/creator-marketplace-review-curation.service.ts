import {
  BadRequestException, ForbiddenException, HttpException, Inject, Injectable, ServiceUnavailableException,
} from "@nestjs/common";

import {
  CreatorMarketplaceReviewCurationParamsSchema,
  SetCreatorMarketplaceReviewCurationSchema,
} from "@toonstudio/contracts/creator-marketplace-review-curation-contract";

import { isAdminUser } from "../../server/app-config";

import { CreatorMarketplaceReviewCurationRepository } from "./creator-marketplace-review-curation.repository";

@Injectable()
export class CreatorMarketplaceReviewCurationService {
  constructor(
    @Inject(CreatorMarketplaceReviewCurationRepository)
    private readonly repository: CreatorMarketplaceReviewCurationRepository,
  ) {}

  private async requireAdmin(userId: string | null): Promise<string> {
    if (!userId || !(await isAdminUser(userId))) {
      throw new ForbiddenException({ code: "market_review_curation_forbidden" });
    }
    return userId;
  }

  private reviewId(value: unknown): string {
    const parsed = CreatorMarketplaceReviewCurationParamsSchema.safeParse({ reviewId: value });
    if (!parsed.success) throw new BadRequestException({ code: "market_review_curation_invalid_id" });
    return parsed.data.reviewId;
  }

  private async run<T>(operation: () => Promise<T>): Promise<T> {
    try {
      return await operation();
    } catch (error) {
      if (error instanceof HttpException) throw error;
      throw new ServiceUnavailableException({ code: "market_review_curation_unavailable" });
    }
  }

  async get(reviewId: unknown, userId: string | null) {
    const actorId = await this.requireAdmin(userId);
    const id = this.reviewId(reviewId);
    return this.run(() => this.repository.get(id, actorId));
  }

  async set(reviewId: unknown, userId: string | null, value: unknown) {
    const actorId = await this.requireAdmin(userId);
    const id = this.reviewId(reviewId);
    const parsed = SetCreatorMarketplaceReviewCurationSchema.safeParse(value);
    if (!parsed.success) throw new BadRequestException({ code: "market_review_curation_invalid_input" });
    return this.run(() => this.repository.set(id, actorId, parsed.data));
  }
}
