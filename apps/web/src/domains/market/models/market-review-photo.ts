import {
  CREATOR_MARKETPLACE_REVIEW_ATTACHMENT_INPUT_TYPES,
  CREATOR_MARKETPLACE_REVIEW_ATTACHMENT_MAX_COUNT,
  CREATOR_MARKETPLACE_REVIEW_ATTACHMENT_MAX_INPUT_DIMENSION,
  CREATOR_MARKETPLACE_REVIEW_ATTACHMENT_MAX_INPUT_PIXELS,
  CREATOR_MARKETPLACE_REVIEW_ATTACHMENT_MAX_UPLOAD_BYTES,
  CreatorMarketplaceReviewAttachmentContentUrlSchema,
  type CreatorMarketplaceReviewAttachment,
} from "@/shared/lib/creator-marketplace-review-photo-contract";

export const REVIEW_PHOTO_PICKER_INPUT_TYPES = [
  ...CREATOR_MARKETPLACE_REVIEW_ATTACHMENT_INPUT_TYPES,
  "image/webp",
] as const;

export const REVIEW_PHOTO_FILE_ACCEPT = REVIEW_PHOTO_PICKER_INPUT_TYPES.join(",");

export type MarketReviewPhotoIssue =
  | "too-many"
  | "unsupported"
  | "empty"
  | "too-large"
  | "decode-failed"
  | "unavailable"
  | "cleanup-failed";

export function reviewPhotoSelectionIssue(files: readonly File[], currentCount: number): MarketReviewPhotoIssue | null {
  if (currentCount + files.length > CREATOR_MARKETPLACE_REVIEW_ATTACHMENT_MAX_COUNT) return "too-many";
  for (const file of files) {
    if (!REVIEW_PHOTO_PICKER_INPUT_TYPES.some((type) => type === file.type)) return "unsupported";
    if (file.size === 0) return "empty";
    if (file.size > CREATOR_MARKETPLACE_REVIEW_ATTACHMENT_MAX_UPLOAD_BYTES) return "too-large";
  }
  return null;
}

export type ReviewPhotoUploadPreparation =
  | { readonly ok: true; readonly file: File }
  | { readonly ok: false; readonly issue: MarketReviewPhotoIssue };

interface DecodedRasterImage {
  readonly source: CanvasImageSource;
  readonly width: number;
  readonly height: number;
  readonly release: () => void;
}

async function decodeImageFile(file: File): Promise<DecodedRasterImage> {
  if (typeof createImageBitmap === "function") {
    const bitmap = await createImageBitmap(file);
    return {
      source: bitmap,
      width: bitmap.width,
      height: bitmap.height,
      release: () => { bitmap.close(); },
    };
  }
  if (typeof Image === "undefined" || typeof URL === "undefined") {
    throw new Error("Image decoding unavailable");
  }
  const objectUrl = URL.createObjectURL(file);
  try {
    const image = await new Promise<HTMLImageElement>((resolve, reject) => {
      const element = new Image();
      element.onload = () => resolve(element);
      element.onerror = () => reject(new Error("Image decode failed"));
      element.src = objectUrl;
    });
    return {
      source: image,
      width: image.naturalWidth || image.width,
      height: image.naturalHeight || image.height,
      release: () => { URL.revokeObjectURL(objectUrl); },
    };
  } catch (error) {
    URL.revokeObjectURL(objectUrl);
    throw error;
  }
}

function canvasToPngBlob(canvas: HTMLCanvasElement): Promise<Blob | null> {
  return new Promise((resolve) => {
    canvas.toBlob((blob) => resolve(blob), "image/png");
  });
}

/**
 * 서버 첨부 계약은 PNG·JPEG만 허용하므로, 사용자가 선택한 WebP 파일은
 * 브라우저에서 해상도·픽셀 한도를 검사한 뒤 표준 PNG File로 변환해 업로드한다.
 */
export async function normalizeReviewPhotoForUpload(file: File): Promise<ReviewPhotoUploadPreparation> {
  if (file.type !== "image/webp") {
    return { ok: true, file };
  }
  if (typeof document === "undefined") {
    return { ok: false, issue: "unavailable" };
  }
  let decoded: DecodedRasterImage | null = null;
  try {
    decoded = await decodeImageFile(file);
    const { width, height, source } = decoded;
    if (
      !Number.isFinite(width)
      || !Number.isFinite(height)
      || width < 1
      || height < 1
    ) {
      return { ok: false, issue: "decode-failed" };
    }
    if (
      width > CREATOR_MARKETPLACE_REVIEW_ATTACHMENT_MAX_INPUT_DIMENSION
      || height > CREATOR_MARKETPLACE_REVIEW_ATTACHMENT_MAX_INPUT_DIMENSION
      || width * height > CREATOR_MARKETPLACE_REVIEW_ATTACHMENT_MAX_INPUT_PIXELS
    ) {
      return { ok: false, issue: "too-large" };
    }
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext("2d");
    if (!context) {
      return { ok: false, issue: "unavailable" };
    }
    context.drawImage(source, 0, 0);
    const blob = await canvasToPngBlob(canvas);
    if (!blob || blob.size === 0) {
      return { ok: false, issue: "decode-failed" };
    }
    if (blob.size > CREATOR_MARKETPLACE_REVIEW_ATTACHMENT_MAX_UPLOAD_BYTES) {
      return { ok: false, issue: "too-large" };
    }
    const baseName = file.name.replace(/\.webp$/iu, "").trim() || "review-photo";
    return {
      ok: true,
      file: new File([blob], `${baseName}.png`, { type: "image/png" }),
    };
  } catch {
    return { ok: false, issue: "decode-failed" };
  } finally {
    decoded?.release();
  }
}

/** 표시할 주소는 응답의 임의 URL을 따르지 않고 검증된 소재·첨부 식별자로 다시 만든다. */
export function marketReviewPhotoContentPath(
  resourceId: string,
  attachment: Pick<CreatorMarketplaceReviewAttachment, "id" | "contentUrl">,
): string | null {
  const expected = `/api/creator/marketplace/resources/${resourceId.toLowerCase()}/review-attachments/${attachment.id.toLowerCase()}/content`;
  if (!CreatorMarketplaceReviewAttachmentContentUrlSchema.safeParse(expected).success
    || attachment.contentUrl.toLowerCase() !== expected) return null;
  return expected;
}
