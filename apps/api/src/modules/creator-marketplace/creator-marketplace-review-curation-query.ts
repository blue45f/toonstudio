import { BadRequestException } from "@nestjs/common";
import { and, eq, inArray, like, sql, type SQL, type SQLWrapper } from "drizzle-orm";

import {
  CREATOR_MARKETPLACE_REVIEW_CURATION_MAX_BATCH_IDS,
  CreatorMarketplaceReviewCurationParamsSchema,
  CreatorMarketplaceReviewCurationPublicSchema,
  type CreatorMarketplaceReviewCurationPublic,
} from "@toonstudio/contracts/creator-marketplace-review-curation-contract";
import { CREATOR_MARKETPLACE_SOCIAL_THREAD_PREFIX } from "@toonstudio/contracts/creator-marketplace-social-namespace";

import { db, reviews } from "../../platform/database";
import { creatorMarketplaceReviewCurations as curations } from "../../platform/database/creator-marketplace-review-curation.schema";

/** 선택 정렬의 앞에 ASC로 배치한다. 키셋 경계도 이 동일 식의 tier를 먼저 비교해야 한다. */
export function creatorMarketplaceReviewCurationPrioritySql(reviewId: SQLWrapper): SQL<number> {
  return sql<number>`coalesce((
    select case ${curations.placement}
      when 'featured' then 0 when 'deprioritized' then 2 else 1 end
    from ${curations}
    where ${curations.reviewId} = ${reviewId}
  ), 1)`;
}

/** 공개된 마켓 후기만 조회하며 사유와 처리자 컬럼은 SELECT하지 않는다. */
export async function loadCreatorMarketplaceReviewCurations(
  reviewIds: readonly string[],
  database: typeof db = db,
): Promise<ReadonlyMap<string, CreatorMarketplaceReviewCurationPublic>> {
  if (reviewIds.length > CREATOR_MARKETPLACE_REVIEW_CURATION_MAX_BATCH_IDS) {
    throw new BadRequestException({ code: "market_review_curation_batch_too_large" });
  }
  const ids = [...new Set(reviewIds.map((reviewId) => {
    const parsed = CreatorMarketplaceReviewCurationParamsSchema.safeParse({ reviewId });
    if (!parsed.success) throw new BadRequestException({ code: "market_review_curation_invalid_id" });
    return parsed.data.reviewId;
  }))];
  if (ids.length === 0) return new Map();
  const rows = await database.select({
    reviewId: reviews.id, placement: curations.placement, revision: curations.revision,
  }).from(reviews).leftJoin(curations, eq(curations.reviewId, reviews.id)).where(and(
    inArray(reviews.id, ids), eq(reviews.hidden, false),
    like(reviews.titleId, `${CREATOR_MARKETPLACE_SOCIAL_THREAD_PREFIX}%`),
  ));
  return new Map(rows.map((row) => [row.reviewId, CreatorMarketplaceReviewCurationPublicSchema.parse({
    placement: row.placement ?? "normal", revision: row.revision ?? 0,
  })]));
}
