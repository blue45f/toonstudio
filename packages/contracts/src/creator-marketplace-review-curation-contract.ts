import { z } from "zod";

export const CREATOR_MARKETPLACE_REVIEW_CURATION_MEDIA_TYPE =
  "application/vnd.toonstudio.marketplace-review-curation.v1+json";

export const CREATOR_MARKETPLACE_REVIEW_PLACEMENTS = [
  "featured", "normal", "deprioritized",
] as const;
export const CREATOR_MARKETPLACE_REVIEW_CURATION_REASON_MAX_LENGTH = 1000;
export const CREATOR_MARKETPLACE_REVIEW_CURATION_MAX_REVISION = 2_147_483_647;
export const CREATOR_MARKETPLACE_REVIEW_CURATION_MAX_BATCH_IDS = 500;

export const CreatorMarketplaceReviewPlacementSchema = z.enum(
  CREATOR_MARKETPLACE_REVIEW_PLACEMENTS,
);
export type CreatorMarketplaceReviewPlacement = z.infer<
  typeof CreatorMarketplaceReviewPlacementSchema
>;

const reviewId = z.string().trim().min(1).max(200);
const revision = z.number().int().min(0).max(
  CREATOR_MARKETPLACE_REVIEW_CURATION_MAX_REVISION,
);
const reason = z.string().trim().min(1).max(
  CREATOR_MARKETPLACE_REVIEW_CURATION_REASON_MAX_LENGTH,
);
const publicShape = {
  placement: CreatorMarketplaceReviewPlacementSchema,
  revision,
};

export const CreatorMarketplaceReviewCurationParamsSchema = z.object({
  reviewId,
}).strict();

export const CreatorMarketplaceReviewCurationPublicSchema = z.object(
  publicShape,
).strict().superRefine((value, context) => {
  if (value.revision === 0 && value.placement !== "normal") {
    context.addIssue({
      code: "custom", path: ["placement"],
      message: "아직 지정하지 않은 후기는 기본 위치여야 해요.",
    });
  }
});
export type CreatorMarketplaceReviewCurationPublic = z.infer<
  typeof CreatorMarketplaceReviewCurationPublicSchema
>;

export const SetCreatorMarketplaceReviewCurationSchema = z.object({
  placement: CreatorMarketplaceReviewPlacementSchema,
  expectedRevision: revision,
  reason,
}).strict();
export type SetCreatorMarketplaceReviewCuration = z.infer<
  typeof SetCreatorMarketplaceReviewCurationSchema
>;

/** 관리자 전용 응답이다. 사유와 처리자 정보는 공개 후기 표현에 합치지 않는다. */
export const CreatorMarketplaceReviewCurationStateSchema = z.object({
  reviewId,
  ...publicShape,
  reason: reason.nullable(),
  updatedBy: z.string().min(1).max(200).nullable(),
  updatedAt: z.iso.datetime().nullable(),
}).strict().superRefine((value, context) => {
  if (value.revision === 0) {
    if (value.placement !== "normal" || value.reason !== null
      || value.updatedBy !== null || value.updatedAt !== null) {
      context.addIssue({
        code: "custom", message: "미지정 후기에는 처리 기록을 표시할 수 없어요.",
      });
    }
  } else if (value.reason === null || value.updatedBy === null || value.updatedAt === null) {
    context.addIssue({
      code: "custom", message: "지정한 후기에는 사유와 처리 기록이 필요해요.",
    });
  }
});
export type CreatorMarketplaceReviewCurationState = z.infer<
  typeof CreatorMarketplaceReviewCurationStateSchema
>;

export const CREATOR_MARKETPLACE_REVIEW_CURATION_DEFAULT: Readonly<
  CreatorMarketplaceReviewCurationPublic
> = Object.freeze({ placement: "normal", revision: 0 });

export function creatorMarketplaceReviewPlacementPriority(
  placement: CreatorMarketplaceReviewPlacement,
): 0 | 1 | 2 {
  return placement === "featured" ? 0 : placement === "deprioritized" ? 2 : 1;
}
