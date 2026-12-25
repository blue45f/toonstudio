import { z } from "zod";

export const CREATOR_MARKETPLACE_REVIEW_ATTACHMENT_MAX_COUNT = 5;
export const CREATOR_MARKETPLACE_REVIEW_ATTACHMENT_MAX_UPLOAD_BYTES = 5 * 1024 * 1024;
export const CREATOR_MARKETPLACE_REVIEW_ATTACHMENT_MAX_INPUT_DIMENSION = 4096;
export const CREATOR_MARKETPLACE_REVIEW_ATTACHMENT_MAX_INPUT_PIXELS = 4_194_304;
export const CREATOR_MARKETPLACE_REVIEW_ATTACHMENT_MAX_OUTPUT_DIMENSION = 1600;
export const CREATOR_MARKETPLACE_REVIEW_ATTACHMENT_MAX_OUTPUT_BYTES = 4 * 1024 * 1024;
export const CREATOR_MARKETPLACE_REVIEW_ATTACHMENT_INPUT_TYPES = ["image/png", "image/jpeg"] as const;
export const CREATOR_MARKETPLACE_REVIEW_PHOTO_MEDIA_TYPE =
  "application/vnd.toonstudio.market-social.review-photos+json";

const uuid = "[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}";
export const CreatorMarketplaceReviewAttachmentContentUrlSchema = z.string().regex(new RegExp(
  "^/api/creator/marketplace/resources/" + uuid + "/review-attachments/" + uuid + "/content$", "iu",
));

/** 공개 응답에는 서버 경로와 표시용 크기만 포함한다. 저장소 주소·원본 파일명·결제 정보는 제외한다. */
export const CreatorMarketplaceReviewAttachmentSchema = z.object({
  id: z.string().uuid(),
  contentUrl: CreatorMarketplaceReviewAttachmentContentUrlSchema,
  contentType: z.enum(CREATOR_MARKETPLACE_REVIEW_ATTACHMENT_INPUT_TYPES),
  width: z.number().int().min(1).max(CREATOR_MARKETPLACE_REVIEW_ATTACHMENT_MAX_INPUT_DIMENSION),
  height: z.number().int().min(1).max(CREATOR_MARKETPLACE_REVIEW_ATTACHMENT_MAX_INPUT_DIMENSION),
  byteLength: z.number().int().min(1).max(CREATOR_MARKETPLACE_REVIEW_ATTACHMENT_MAX_UPLOAD_BYTES),
}).strict().refine(
  ({ width, height }) => width * height <= CREATOR_MARKETPLACE_REVIEW_ATTACHMENT_MAX_INPUT_PIXELS,
  { message: "리뷰 사진 총 픽셀 수가 제한(4,194,304px)을 넘어요." },
);

export const CreatorMarketplaceReviewAttachmentIdsSchema = z.array(z.string().uuid())
  .max(CREATOR_MARKETPLACE_REVIEW_ATTACHMENT_MAX_COUNT)
  .refine((ids) => new Set(ids).size === ids.length, { message: "같은 사진은 한 번만 첨부할 수 있어요." });

export const CreateCreatorMarketplaceReviewAttachmentIntentSchema = z.object({
  operationId: z.string().uuid(),
}).strict();

export const CreatorMarketplaceReviewAttachmentIntentSchema = z.object({
  attachmentId: z.string().uuid(),
  expiresAt: z.string().datetime({ offset: true }),
}).strict();

export const CreatorMarketplaceReviewPhotoCapabilitySchema = z.object({
  enabled: z.boolean(),
}).strict();

export const CreatorMarketplaceReviewAttachmentDeletionSchema = z.object({
  deleted: z.literal(true),
}).strict();

export type CreatorMarketplaceReviewAttachment = z.infer<typeof CreatorMarketplaceReviewAttachmentSchema>;
export type CreatorMarketplaceReviewAttachmentIntent = z.infer<typeof CreatorMarketplaceReviewAttachmentIntentSchema>;
export type CreateCreatorMarketplaceReviewAttachmentIntent = z.infer<typeof CreateCreatorMarketplaceReviewAttachmentIntentSchema>;
