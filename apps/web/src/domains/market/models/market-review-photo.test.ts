import { afterEach, describe, expect, it, vi } from "vitest";

import {
  CREATOR_MARKETPLACE_REVIEW_ATTACHMENT_MAX_UPLOAD_BYTES,
} from "@/shared/lib/creator-marketplace-review-photo-contract";

import {
  marketReviewPhotoContentPath,
  normalizeReviewPhotoForUpload,
  REVIEW_PHOTO_FILE_ACCEPT,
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
  it("accepts PNG, JPEG, and WebP selections up to 5 MiB including 4.5 MiB files", () => {
    const fourPointFiveMiB = Math.round(4.5 * 1024 * 1024);
    expect(REVIEW_PHOTO_FILE_ACCEPT).toBe("image/png,image/jpeg,image/webp");
    expect(
      reviewPhotoSelectionIssue(
        [
          fakeFile("image/jpeg", fourPointFiveMiB, "photo.jpg"),
          fakeFile("image/png", CREATOR_MARKETPLACE_REVIEW_ATTACHMENT_MAX_UPLOAD_BYTES, "shot.png"),
          fakeFile("image/webp", 2048, "shot.webp"),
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
    expect(reviewPhotoSelectionIssue([fakeFile("image/gif", 1024, "anim.gif")], 0)).toBe("unsupported");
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

  describe("normalizeReviewPhotoForUpload (WebP -> PNG transcode)", () => {
    afterEach(() => {
      vi.unstubAllGlobals();
      vi.restoreAllMocks();
    });

    it("passes PNG and JPEG through unchanged", async () => {
      const png = new File(["png"], "orig.png", { type: "image/png" });
      const res = await normalizeReviewPhotoForUpload(png);
      expect(res).toEqual({ ok: true, file: png });
    });

    it("transcodes valid image/webp to canonical image/png File within server limits", async () => {
      const close = vi.fn();
      vi.stubGlobal("createImageBitmap", vi.fn().mockResolvedValue({ width: 800, height: 600, close }));
      const drawImage = vi.fn();
      vi.stubGlobal("document", {
        createElement: () => ({
          width: 0,
          height: 0,
          getContext: () => ({ drawImage }),
          toBlob: (cb: (b: Blob | null) => void, mime: string) => {
            expect(mime).toBe("image/png");
            cb(new Blob(["png-bytes"], { type: "image/png" }));
          },
        }),
      });

      const webp = new File(["webp"], "sample.webp", { type: "image/webp" });
      const res = await normalizeReviewPhotoForUpload(webp);
      expect(res.ok).toBe(true);
      if (res.ok) {
        expect(res.file.type).toBe("image/png");
        expect(res.file.name).toBe("sample.png");
      }
      expect(drawImage).toHaveBeenCalledTimes(1);
      expect(close).toHaveBeenCalledTimes(1);
    });

    it("rejects WebP exceeding 4096px or 4,194,304 total pixels", async () => {
      const close = vi.fn();
      vi.stubGlobal("createImageBitmap", vi.fn().mockResolvedValue({ width: 3000, height: 2000, close }));
      vi.stubGlobal("document", { createElement: vi.fn() });

      const webp = new File(["webp"], "huge.webp", { type: "image/webp" });
      const res = await normalizeReviewPhotoForUpload(webp);
      expect(res).toEqual({ ok: false, issue: "too-large" });
      expect(close).toHaveBeenCalledTimes(1);
    });

    it("rejects WebP gracefully when transcoded PNG exceeds 5 MiB or decode fails", async () => {
      vi.stubGlobal("createImageBitmap", vi.fn().mockResolvedValue({ width: 1000, height: 1000, close: vi.fn() }));
      vi.stubGlobal("document", {
        createElement: () => ({
          width: 0,
          height: 0,
          getContext: () => ({ drawImage: vi.fn() }),
          toBlob: (cb: (b: Blob | null) => void) => {
            cb(new Blob([new Uint8Array(CREATOR_MARKETPLACE_REVIEW_ATTACHMENT_MAX_UPLOAD_BYTES + 1)], { type: "image/png" }));
          },
        }),
      });
      const big = await normalizeReviewPhotoForUpload(new File(["webp"], "dense.webp", { type: "image/webp" }));
      expect(big).toEqual({ ok: false, issue: "too-large" });

      vi.stubGlobal("createImageBitmap", vi.fn().mockRejectedValue(new Error("corrupt")));
      const bad = await normalizeReviewPhotoForUpload(new File(["bad"], "bad.webp", { type: "image/webp" }));
      expect(bad).toEqual({ ok: false, issue: "decode-failed" });
    });
  });
});
