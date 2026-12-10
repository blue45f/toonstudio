import {
  CREATOR_MARKETPLACE_SOCIAL_REVIEW_MAX_CHARACTERS,
  CREATOR_MARKETPLACE_SOCIAL_REVIEW_TITLE_MAX_CHARACTERS,
  CREATOR_MARKETPLACE_SOCIAL_ROLE_MAX_CHARACTERS,
} from "@toonstudio/contracts/creator-marketplace-social-contract";

import type { CreatorMarketplaceResourceRecord } from "@toonstudio/contracts/creator-marketplace-resource-contract";
import type {
  CreatorMarketplaceSocialReviewQualification,
  UpsertCreatorMarketplaceSocialReview,
} from "@toonstudio/contracts/creator-marketplace-social-contract";

const MARKET_REVIEW_STORAGE_SCHEMA = "toonstudio.market-review.v2";
const LEGACY_MARKET_REVIEW_STORAGE_SCHEMA = "toonstudio.market-review.v1";

interface StoredMarketReviewPayload {
  readonly schema: typeof MARKET_REVIEW_STORAGE_SCHEMA;
  readonly title: string;
  readonly content: string;
  readonly roleTag: string | null;
  readonly qualification: CreatorMarketplaceSocialReviewQualification;
  readonly sourceResourceVersion: string;
  readonly installedResourceVersion: string | null;
}

export interface ReviewEligibility {
  readonly qualification: CreatorMarketplaceSocialReviewQualification;
  readonly installedResourceVersion: string | null;
}

interface ReviewMembershipEvidence {
  readonly studioInstallVerified: boolean;
  readonly lastConfirmedResourceVersion: string | null;
}

export function boundedText(
  value: unknown,
  fallback: string,
  maximum: number,
): string {
  if (typeof value !== "string") return fallback;
  const normalized = value.trim();
  return normalized ? normalized.slice(0, maximum) : fallback;
}

export function nullableBoundedText(value: unknown, maximum: number): string | null {
  if (typeof value !== "string") return null;
  const normalized = value.trim();
  return normalized ? normalized.slice(0, maximum) : null;
}

function fallbackReviewQualification(
  evidence: ReviewMembershipEvidence | undefined,
): ReviewEligibility {
  if (
    evidence?.studioInstallVerified
    && evidence.lastConfirmedResourceVersion
  ) {
    return {
      qualification: "studio",
      installedResourceVersion: evidence.lastConfirmedResourceVersion,
    };
  }
  return {
    qualification: "library",
    installedResourceVersion: null,
  };
}

export function serializeReview(
  input: UpsertCreatorMarketplaceSocialReview,
  resource: Pick<CreatorMarketplaceResourceRecord, "resourceVersion">,
  eligibility: ReviewEligibility,
): string {
  const payload: StoredMarketReviewPayload = {
    schema: MARKET_REVIEW_STORAGE_SCHEMA,
    title: input.title,
    content: input.content,
    roleTag: input.roleTag || null,
    qualification: eligibility.qualification,
    sourceResourceVersion: resource.resourceVersion,
    installedResourceVersion: eligibility.installedResourceVersion,
  };
  return JSON.stringify(payload);
}

export function parseStoredReview(
  value: string,
  resource: Pick<CreatorMarketplaceResourceRecord, "resourceVersion">,
  evidence: ReviewMembershipEvidence | undefined,
): StoredMarketReviewPayload {
  const fallbackEligibility = fallbackReviewQualification(evidence);
  try {
    const parsed: unknown = JSON.parse(value);
    if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) {
      throw new Error("market_review_payload_not_object");
    }
    const payload: Record<string, unknown> = Object.fromEntries(Object.entries(parsed));
    const title = boundedText(
      payload.title,
      "Studio 활용 리뷰",
      CREATOR_MARKETPLACE_SOCIAL_REVIEW_TITLE_MAX_CHARACTERS,
    );
    const content = boundedText(
      payload.content,
      "작성된 리뷰 내용이 없어요.",
      CREATOR_MARKETPLACE_SOCIAL_REVIEW_MAX_CHARACTERS,
    );
    const roleTag = nullableBoundedText(
      payload.roleTag,
      CREATOR_MARKETPLACE_SOCIAL_ROLE_MAX_CHARACTERS,
    );

    if (payload.schema === MARKET_REVIEW_STORAGE_SCHEMA) {
      const qualification = payload.qualification === "studio"
        && typeof payload.installedResourceVersion === "string"
        && payload.installedResourceVersion.trim()
        ? "studio"
        : "library";
      return {
        schema: MARKET_REVIEW_STORAGE_SCHEMA,
        title,
        content,
        roleTag,
        qualification,
        sourceResourceVersion: boundedText(
          payload.sourceResourceVersion,
          resource.resourceVersion,
          40,
        ),
        installedResourceVersion: qualification === "studio"
          ? boundedText(
              payload.installedResourceVersion,
              resource.resourceVersion,
              40,
            )
          : null,
      };
    }

    if (payload.schema === LEGACY_MARKET_REVIEW_STORAGE_SCHEMA) {
      return {
        schema: MARKET_REVIEW_STORAGE_SCHEMA,
        title,
        content,
        roleTag,
        qualification: fallbackEligibility.qualification,
        sourceResourceVersion: resource.resourceVersion,
        installedResourceVersion: fallbackEligibility.installedResourceVersion,
      };
    }
  } catch {
    // 이전 형식이나 손상된 행도 기존 텍스트 리뷰로 읽을 수 있게 유지한다.
  }
  return {
    schema: MARKET_REVIEW_STORAGE_SCHEMA,
    title: "Studio 활용 리뷰",
    content: boundedText(
      value,
      "작성된 리뷰 내용이 없어요.",
      CREATOR_MARKETPLACE_SOCIAL_REVIEW_MAX_CHARACTERS,
    ),
    roleTag: null,
    qualification: fallbackEligibility.qualification,
    sourceResourceVersion: resource.resourceVersion,
    installedResourceVersion: fallbackEligibility.installedResourceVersion,
  };
}

