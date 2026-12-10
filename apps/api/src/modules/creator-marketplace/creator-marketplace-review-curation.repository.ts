import { ConflictException, ForbiddenException, NotFoundException } from "@nestjs/common";
import { and, eq } from "drizzle-orm";

import {
  CREATOR_MARKETPLACE_REVIEW_CURATION_MAX_REVISION,
  CreatorMarketplaceReviewCurationStateSchema,
  type CreatorMarketplaceReviewCurationState,
  type SetCreatorMarketplaceReviewCuration,
} from "@toonstudio/contracts/creator-marketplace-review-curation-contract";
import { isCreatorMarketplaceSocialThreadId } from "@toonstudio/contracts/creator-marketplace-social-namespace";

import { db, reviews, users } from "../../platform/database";
import {
  creatorMarketplaceReviewCurationAudits as audit,
  creatorMarketplaceReviewCurations as curations,
  type MarketplaceReviewCurationRow,
} from "../../platform/database/creator-marketplace-review-curation.schema";
import { isPersistedAdminRole } from "../auth/admin-roles";

type Transaction = Parameters<Parameters<typeof db.transaction>[0]>[0];

function state(reviewId: string, row: MarketplaceReviewCurationRow | undefined): CreatorMarketplaceReviewCurationState {
  return CreatorMarketplaceReviewCurationStateSchema.parse(row ? {
    ...row, updatedAt: row.updatedAt.toISOString(),
  } : {
    reviewId, placement: "normal", revision: 0, reason: null, updatedBy: null, updatedAt: null,
  });
}

function conflict(currentRevision: number): ConflictException {
  return new ConflictException({ code: "market_review_curation_conflict", currentRevision });
}

/** 사용자 역할을 잠근 뒤 후기 행을 잠근다. 최초 지정도 같은 후기 잠금으로 직렬화한다. */
export class CreatorMarketplaceReviewCurationRepository {
  constructor(
    private readonly database: typeof db = db,
    private readonly now: () => Date = () => new Date(),
  ) {}

  private async requireAdmin(transaction: Transaction, actorId: string): Promise<void> {
    const [actor] = await transaction.select({
      role: users.role, status: users.status, deletedAt: users.deletedAt,
    }).from(users).where(eq(users.id, actorId)).for("share");
    if (!actor || actor.status !== "active" || actor.deletedAt !== null || !isPersistedAdminRole(actor.role)) {
      throw new ForbiddenException({ code: "market_review_curation_forbidden" });
    }
  }

  private async requireReview(transaction: Transaction, reviewId: string, lock: "share" | "update") {
    const [review] = await transaction.select({
      id: reviews.id, titleId: reviews.titleId,
    }).from(reviews).where(eq(reviews.id, reviewId)).for(lock);
    if (!review || !isCreatorMarketplaceSocialThreadId(review.titleId)) {
      throw new NotFoundException({ code: "market_review_not_found" });
    }
    return review;
  }

  async get(reviewId: string, actorId: string): Promise<CreatorMarketplaceReviewCurationState> {
    return this.database.transaction(async (transaction) => {
      await this.requireAdmin(transaction, actorId);
      await this.requireReview(transaction, reviewId, "share");
      const [row] = await transaction.select().from(curations).where(eq(curations.reviewId, reviewId));
      return state(reviewId, row);
    });
  }

  async set(
    reviewId: string,
    actorId: string,
    input: SetCreatorMarketplaceReviewCuration,
  ): Promise<CreatorMarketplaceReviewCurationState> {
    return this.database.transaction(async (transaction) => {
      // 캐시된 관리자 판정 이후 권한이 철회되어도 쓰기가 성공하지 않도록 정본을 다시 확인한다.
      await this.requireAdmin(transaction, actorId);
      const review = await this.requireReview(transaction, reviewId, "update");
      const [current] = await transaction.select().from(curations).where(eq(curations.reviewId, reviewId));
      const previousRevision = current?.revision ?? 0;
      if (input.expectedRevision !== previousRevision || previousRevision >= CREATOR_MARKETPLACE_REVIEW_CURATION_MAX_REVISION) {
        throw conflict(previousRevision);
      }
      const next = {
        placement: input.placement, revision: previousRevision + 1,
        reason: input.reason, updatedBy: actorId, updatedAt: this.now(),
      };
      // 같은 위치를 명시적으로 다시 지정해도 새 사유와 revision을 남긴다.
      const [saved] = current
        ? await transaction.update(curations).set(next)
          .where(and(eq(curations.reviewId, reviewId), eq(curations.revision, previousRevision))).returning()
        : await transaction.insert(curations).values({ reviewId, ...next }).returning();
      if (!saved) throw conflict(previousRevision);
      // 감사 기록 실패를 삼키지 않는다. 이 INSERT 실패는 위 상태 변경도 롤백한다.
      await transaction.insert(audit).values({
        id: crypto.randomUUID(), reviewId, titleId: review.titleId,
        previousPlacement: current?.placement ?? "normal", placement: saved.placement,
        previousRevision, revision: saved.revision, actorId,
        reason: saved.reason, createdAt: saved.updatedAt,
      });
      return state(reviewId, saved);
    });
  }
}
