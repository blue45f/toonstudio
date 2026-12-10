import { z } from "zod";

import { CREATOR_MARKETPLACE_REVIEW_ATTACHMENT_MAX_OUTPUT_BYTES } from "@toonstudio/contracts/creator-marketplace-review-attachment-contract";

export const MARKETPLACE_REVIEW_IMAGE_STORAGE = Symbol("MARKETPLACE_REVIEW_IMAGE_STORAGE");
export const MARKETPLACE_REVIEW_IMAGE_STORAGE_VERSION = "toonstudio.market-review-image.v1";
export const MARKETPLACE_REVIEW_IMAGE_OBJECT_PURPOSE = "market-review-image";
export const MARKETPLACE_REVIEW_IMAGE_REQUEST_TIMEOUT_MS = 30_000;

/** 작업 원본/파생/내보내기 정본과 섞이지 않는, 후기 전용 내부 저장소 주소다. 공개 DTO로 반환하지 않는다. */
export const MarketplaceReviewImageObjectSchema = z.object({
  id: z.string().uuid(),
  providerId: z.literal("cloudflare-r2"),
  purpose: z.literal(MARKETPLACE_REVIEW_IMAGE_OBJECT_PURPOSE),
  bucket: z.string().min(3).max(63).regex(/^[a-z0-9][a-z0-9.-]*[a-z0-9]$/u),
  objectPath: z.string().max(160),
  digest: z.string().regex(/^[a-f0-9]{64}$/u),
  byteLength: z.number().int().min(1).max(CREATOR_MARKETPLACE_REVIEW_ATTACHMENT_MAX_OUTPUT_BYTES),
  contentType: z.literal("image/png"),
}).strict().superRefine((value, context) => {
  if (value.objectPath !== `market-review-images/${value.id}/${value.digest}.png`) {
    context.addIssue({ code: "custom", path: ["objectPath"], message: "후기 전용 객체 경로가 필요해요." });
  }
});

export type MarketplaceReviewImageObject = z.infer<typeof MarketplaceReviewImageObjectSchema>;

export interface MarketplaceReviewImageStoragePort {
  reference(id: string, digest: string, byteLength: number): MarketplaceReviewImageObject;
  upload(object: MarketplaceReviewImageObject, bytes: Uint8Array, leaseExpiresAtEpochMs: number): Promise<void>;
  read(object: MarketplaceReviewImageObject): Promise<Buffer>;
  delete(object: MarketplaceReviewImageObject): Promise<void>;
}

export class MarketplaceReviewImageStorageError extends Error {
  constructor(readonly code: "invalid_object" | "unavailable" | "invalid_response" | "timeout") {
    super(`market_review_image_storage:${code}`);
    this.name = "MarketplaceReviewImageStorageError";
  }
}
