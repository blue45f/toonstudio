import { CREATOR_MARKETPLACE_REVIEW_PHOTO_MEDIA_TYPE } from "@toonstudio/contracts/creator-marketplace-review-attachment-contract";
import { CREATOR_MARKETPLACE_REVIEW_CURATION_MEDIA_TYPE } from "@toonstudio/contracts/creator-marketplace-review-curation-contract";
import {
  CREATOR_MARKETPLACE_SOCIAL_PURCHASE_VERIFICATION_MEDIA_TYPE,
} from "@toonstudio/contracts/creator-marketplace-social-contract";

export interface MarketplaceSocialResponseHeaders {
  getHeader(name: string): string | number | readonly string[] | undefined;
  setHeader(name: string, value: string): unknown;
}

export interface MarketplaceSocialRepresentation {
  readonly includePurchaseVerification?: boolean;
  readonly includeReviewPhotos?: boolean;
  readonly includeReviewCuration?: boolean;
}

function acceptsRepresentation(accept: string | undefined, expectedMediaType: string): boolean {
  return (accept ?? "").split(",").some((entry) => {
    const [mediaType, ...parameters] = entry.trim().toLowerCase().split(";");
    if (mediaType?.trim() !== expectedMediaType) {
      return false;
    }
    const qualities = parameters.map((parameter) => parameter.trim())
      .filter((parameter) => /^q\s*=/u.test(parameter));
    if (qualities.length === 0) return true;
    if (qualities.length !== 1) return false;
    const match = /^q\s*=\s*(0(?:\.\d{0,3})?|1(?:\.0{0,3})?)$/u.exec(qualities[0] ?? "");
    return match !== null && Number(match[1]) > 0;
  });
}

/** 구형 strict 클라이언트는 그대로 두고 새 표현을 명시적으로 요청한 GET만 확장한다. */
export function marketplaceSocialRepresentation(
  accept: string | undefined,
  response: MarketplaceSocialResponseHeaders,
): MarketplaceSocialRepresentation {
  const previous = response.getHeader("Vary");
  const tokens = (Array.isArray(previous) ? previous.join(",") : String(previous ?? ""))
    .split(",").map((token) => token.trim()).filter(Boolean);
  if (!tokens.some((token) => token === "*" || token.toLowerCase() === "accept")) {
    response.setHeader("Vary", [...tokens, "Accept"].join(", "));
  }
  return {
    includePurchaseVerification: acceptsRepresentation(accept, CREATOR_MARKETPLACE_SOCIAL_PURCHASE_VERIFICATION_MEDIA_TYPE),
    ...(acceptsRepresentation(accept, CREATOR_MARKETPLACE_REVIEW_PHOTO_MEDIA_TYPE) ? { includeReviewPhotos: true } : {}),
    ...(acceptsRepresentation(accept, CREATOR_MARKETPLACE_REVIEW_CURATION_MEDIA_TYPE) ? { includeReviewCuration: true } : {}),
  };
}
