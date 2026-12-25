import { describe, expect, it } from "vitest";

import {
  CREATOR_MARKETPLACE_REVIEW_ATTACHMENT_MAX_UPLOAD_BYTES,
} from "@/shared/lib/creator-marketplace-review-photo-contract";

import {
  marketReviewPhotoContentPath,
  reviewPhotoSelectionIssue,
} from "./market-review-photo";

const RESOURCE_ID = "123e4567-e89b-42d3-a456-426614174001";
const ATTACHMENT_ID = "123e4567-e89b-42d3-a456-426614174021";

function fakeFile(type: string, size: number, name = "shot.jpg"): File {
  const file = new File(["x"], name, { type });
  Object.defineProperty(file, "size", { value: size });
  return file;
}

describe("market-review-photo", () => {
  it("accepts PNG and JPEG selections up to 5 MiB including 4.5 MiB files", () => {
    const fourPointFiveMiB = Math.round(4.5 * 1024 * 1024);
    expect(
      reviewPhotoSelectionIssue(
        [
          fakeFile("image/jpeg", fourPointFiveMiB, "photo.jpg"),
          fakeFile("image/png", CREATOR_MARKETPLACE_REVIEW_ATTACHMENT_MAX_UPLOAD_BYTES, "shot.png"),
        ],
        0,
      ),
    ).toBeNull();
  });

  it("rejects files over 5 MiB, empty files, unsupported types, and > 5 attachments", () => {
    expect(
      reviewPhotoSelectionIssue(
        [fakeFile("image/jpeg", CREATOR_MARKETPLACE_REVIEW_ATTACHMENT_MAX_UPLOAD_BYTES + 1)],
        0,
      ),
    ).toBe("too-large");
    expect(reviewPhotoSelectionIssue([fakeFile("image/png", 0)], 0)).toBe("empty");
    expect(reviewPhotoSelectionIssue([fakeFile("image/webp", 1024)], 0)).toBe("unsupported");
    expect(reviewPhotoSelectionIssue([fakeFile("image/png", 1024)], 5)).toBe("too-many");
  });

  it("validates and normalizes review attachment content URLs case-insensitively", () => {
    const expected = `/api/creator/marketplace/resources/${RESOURCE_ID}/review-attachments/${ATTACHMENT_ID}/content`;
    expect(
      marketReviewPhotoContentPath(RESOURCE_ID.toUpperCase(), {
        id: ATTACHMENT_ID.toUpperCase(),
        contentUrl: expected.toUpperCase(),
      }),
    ).toBe(expected);

    expect(
      marketReviewPhotoContentPath(RESOURCE_ID, {
        id: ATTACHMENT_ID,
        contentUrl: "https://evil.example/image.png",
      }),
    ).toBeNull();
  });
});
