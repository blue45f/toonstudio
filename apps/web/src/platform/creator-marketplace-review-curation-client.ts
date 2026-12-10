import { api, toApiError } from "@/platform/api";
import {
  CreatorMarketplaceReviewCurationStateSchema,
  SetCreatorMarketplaceReviewCurationSchema,
  type CreatorMarketplaceReviewCurationState,
  type SetCreatorMarketplaceReviewCuration,
} from "@/shared/lib/creator-marketplace-review-curation-contract";

function curationPath(reviewId: string): string {
  return `/creator/marketplace/reviews/${encodeURIComponent(reviewId)}/curation`;
}

function parseState(value: unknown, reviewId: string): CreatorMarketplaceReviewCurationState {
  const state = CreatorMarketplaceReviewCurationStateSchema.parse(value);
  if (state.reviewId !== reviewId) throw new Error("다른 후기의 배치 정보를 사용할 수 없어요.");
  return state;
}

export async function getMarketplaceReviewCuration(
  reviewId: string,
  signal?: AbortSignal,
): Promise<CreatorMarketplaceReviewCurationState> {
  try {
    return parseState(await api.get<unknown>(curationPath(reviewId), { signal }), reviewId);
  } catch (error) {
    throw await toApiError(error, "후기 배치 정보를 불러오지 못했어요.");
  }
}

export async function setMarketplaceReviewCuration(
  reviewId: string,
  input: SetCreatorMarketplaceReviewCuration,
  signal?: AbortSignal,
): Promise<CreatorMarketplaceReviewCurationState> {
  try {
    return parseState(await api.patch<unknown>(
      curationPath(reviewId), SetCreatorMarketplaceReviewCurationSchema.parse(input), { signal },
    ), reviewId);
  } catch (error) {
    throw await toApiError(error, "후기 배치를 저장하지 못했어요.");
  }
}
