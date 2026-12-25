import { describe, expect, it } from "vitest";

import {
  CREATOR_MARKETPLACE_REVIEW_ATTACHMENT_MAX_INPUT_DIMENSION,
  CREATOR_MARKETPLACE_REVIEW_ATTACHMENT_MAX_INPUT_PIXELS,
  CREATOR_MARKETPLACE_REVIEW_ATTACHMENT_MAX_UPLOAD_BYTES,
  CreatorMarketplaceReviewAttachmentSchema,
} from "./creator-marketplace-review-attachment-contract";

const RESOURCE_ID = "123e4567-e89b-42d3-a456-426614174001";
const ATTACHMENT_ID = "123e4567-e89b-42d3-a456-426614174021";

function attachment(overrides: Record<string, unknown> = {}) {
  return {
    id: ATTACHMENT_ID,
    contentUrl: `/api/creator/marketplace/resources/${RESOURCE_ID}/review-attachments/${ATTACHMENT_ID}/content`,
    contentType: "image/png",
    width: 640,
    height: 480,
    byteLength: 120_000,
    ...overrides,
  };
}

describe("CreatorMarketplaceReviewAttachmentSchema", () => {
  it("accepts sanitized JPEG attachments", () => {
    const parsed = CreatorMarketplaceReviewAttachmentSchema.parse(
      attachment({
        contentType: "image/jpeg",
        width: 1200,
        height: 900,
        byteLength: 850_000,
      }),
    );
    expect(parsed.contentType).toBe("image/jpeg");
  });

  it("accepts 1920x1080 PNG attachments and up to 4096px edges", () => {
    const fullHd = CreatorMarketplaceReviewAttachmentSchema.parse(
      attachment({
        contentType: "image/png",
        width: 1920,
        height: 1080,
        byteLength: 1_500_000,
      }),
    );
    expect(fullHd.width).toBe(1920);
    expect(fullHd.height).toBe(1080);

    const maxEdge = CreatorMarketplaceReviewAttachmentSchema.parse(
      attachment({
        width: CREATOR_MARKETPLACE_REVIEW_ATTACHMENT_MAX_INPUT_DIMENSION,
        height: 1024,
      }),
    );
    expect(maxEdge.width).toBe(4096);
  });

  it("accepts 4.5 MiB attachments up to the 5 MiB limit", () => {
    const fourPointFiveMiB = Math.round(4.5 * 1024 * 1024);
    const parsed = CreatorMarketplaceReviewAttachmentSchema.parse(
      attachment({
        contentType: "image/jpeg",
        width: 1920,
        height: 1080,
        byteLength: fourPointFiveMiB,
      }),
    );
    expect(parsed.byteLength).toBe(fourPointFiveMiB);

    const exactFiveMiB = CreatorMarketplaceReviewAttachmentSchema.parse(
      attachment({
        byteLength: CREATOR_MARKETPLACE_REVIEW_ATTACHMENT_MAX_UPLOAD_BYTES,
      }),
    );
    expect(exactFiveMiB.byteLength).toBe(5 * 1024 * 1024);
  });

  it("rejects unsupported MIME types, dimensions over 4096, and byteLength over 5 MiB", () => {
    expect(
      CreatorMarketplaceReviewAttachmentSchema.safeParse(
        attachment({ contentType: "image/webp" }),
      ).success,
    ).toBe(false);
    expect(
      CreatorMarketplaceReviewAttachmentSchema.safeParse(
        attachment({ contentType: "image/svg+xml" }),
      ).success,
    ).toBe(false);
    expect(
      CreatorMarketplaceReviewAttachmentSchema.safeParse(
        attachment({ width: 4097 }),
      ).success,
    ).toBe(false);
    expect(
      CreatorMarketplaceReviewAttachmentSchema.safeParse(
        attachment({ height: 4097 }),
      ).success,
    ).toBe(false);
    expect(
      CreatorMarketplaceReviewAttachmentSchema.safeParse(
        attachment({ byteLength: 5 * 1024 * 1024 + 1 }),
      ).success,
    ).toBe(false);
  });

  it("enforces the 4,194,304 total pixel cap (accepts 4096x1024, rejects 4096x4096)", () => {
    const exactCap = CreatorMarketplaceReviewAttachmentSchema.parse(
      attachment({ width: 4096, height: 1024 }),
    );
    expect(exactCap.width * exactCap.height).toBe(
      CREATOR_MARKETPLACE_REVIEW_ATTACHMENT_MAX_INPUT_PIXELS,
    );

    const overCapSquare = CreatorMarketplaceReviewAttachmentSchema.safeParse(
      attachment({ width: 4096, height: 4096 }),
    );
    expect(overCapSquare.success).toBe(false);
    if (!overCapSquare.success) {
      expect(overCapSquare.error.issues[0]?.message).toBe(
        "리뷰 사진 총 픽셀 수가 제한(4,194,304px)을 넘어요.",
      );
    }

    const slightlyOverCap = CreatorMarketplaceReviewAttachmentSchema.safeParse(
      attachment({ width: 4096, height: 1025 }),
    );
    expect(slightlyOverCap.success).toBe(false);
  });
});
