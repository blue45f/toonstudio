import { api, apiPath, toApiError, WRITE_TIMEOUT_MS } from "@/platform/api";
import { CREATOR_MARKETPLACE_REVIEW_CURATION_MEDIA_TYPE } from "@/shared/lib/creator-marketplace-review-curation-contract";
import {
  CREATOR_MARKETPLACE_REVIEW_PHOTO_MEDIA_TYPE,
  CreateCreatorMarketplaceReviewAttachmentIntentSchema,
  CreatorMarketplaceReviewAttachmentDeletionSchema,
  CreatorMarketplaceReviewAttachmentIntentSchema,
  CreatorMarketplaceReviewAttachmentSchema,
  CreatorMarketplacePhotoReviewPageSchema,
  type CreatorMarketplaceReviewAttachment,
  type CreatorMarketplaceReviewAttachmentIntent,
  type CreatorMarketplacePhotoReviewPage,
} from "@/shared/lib/creator-marketplace-review-photo-contract";
import { CREATOR_MARKETPLACE_SOCIAL_PURCHASE_VERIFICATION_MEDIA_TYPE } from "@/shared/lib/creator-marketplace-social-contract";

function attachmentBase(resourceId: string): string {
  return `/creator/marketplace/resources/${encodeURIComponent(resourceId)}/review-attachments`;
}

export async function createMarketplaceReviewPhotoIntent(
  resourceId: string,
  operationId: string,
  signal?: AbortSignal,
): Promise<CreatorMarketplaceReviewAttachmentIntent> {
  try {
    return CreatorMarketplaceReviewAttachmentIntentSchema.parse(await api.post<unknown>(
      `${attachmentBase(resourceId)}/intents`,
      CreateCreatorMarketplaceReviewAttachmentIntentSchema.parse({ operationId }),
      { signal },
    ));
  } catch (error) {
    throw await toApiError(error, "리뷰 사진 업로드를 준비하지 못했어요.");
  }
}

export async function uploadMarketplaceReviewPhoto(
  resourceId: string,
  attachmentId: string,
  file: File,
  signal?: AbortSignal,
): Promise<CreatorMarketplaceReviewAttachment> {
  const body = new FormData();
  body.append("file", file);
  try {
    // 공유 클라이언트의 쿠키·CSRF·세션 처리를 유지하고 쓰기는 자동 재전송하지 않는다.
    const value = await api.raw.put(apiPath(`${attachmentBase(resourceId)}/${encodeURIComponent(attachmentId)}/content`), {
      body,
      signal,
      timeout: WRITE_TIMEOUT_MS,
      totalTimeout: 90_000,
      retry: 0,
    }).json<unknown>();
    const attachment = CreatorMarketplaceReviewAttachmentSchema.parse(value);
    const expected = `/api${attachmentBase(resourceId)}/${encodeURIComponent(attachmentId)}/content`;
    if (attachment.id.toLowerCase() !== attachmentId.toLowerCase()
      || attachment.contentUrl.toLowerCase() !== expected.toLowerCase()) {
      throw new Error("리뷰 사진 응답이 요청한 소재와 일치하지 않아요.");
    }
    return attachment;
  } catch (error) {
    throw await toApiError(error, "리뷰 사진을 업로드하지 못했어요.");
  }
}

export async function deleteMarketplaceReviewPhotoDraft(
  resourceId: string,
  attachmentId: string,
  signal?: AbortSignal,
): Promise<void> {
  try {
    CreatorMarketplaceReviewAttachmentDeletionSchema.parse(await api.delete<unknown>(
      `${attachmentBase(resourceId)}/${encodeURIComponent(attachmentId)}`,
      { signal },
    ));
  } catch (error) {
    throw await toApiError(error, "선택한 리뷰 사진을 정리하지 못했어요.");
  }
}

export async function getMarketplacePhotoReviewPage(
  resourceId: string,
  cursor?: string | null,
  signal?: AbortSignal,
): Promise<CreatorMarketplacePhotoReviewPage> {
  try {
    const page = CreatorMarketplacePhotoReviewPageSchema.parse(await api.get<unknown>(
      `/creator/marketplace/resources/${encodeURIComponent(resourceId)}/photo-reviews`,
      {
        signal,
        params: { cursor, limit: 12 },
        headers: {
          Accept: `${CREATOR_MARKETPLACE_REVIEW_CURATION_MEDIA_TYPE}, ${CREATOR_MARKETPLACE_REVIEW_PHOTO_MEDIA_TYPE}, ${CREATOR_MARKETPLACE_SOCIAL_PURCHASE_VERIFICATION_MEDIA_TYPE}, application/json`,
        },
      },
    ));
    if (page.resourceId.toLowerCase() !== resourceId.toLowerCase()) {
      throw new Error("다른 소재의 포토 후기 응답을 사용할 수 없어요.");
    }
    return page;
  } catch (error) {
    throw await toApiError(error, "포토 후기를 불러오지 못했어요.");
  }
}
