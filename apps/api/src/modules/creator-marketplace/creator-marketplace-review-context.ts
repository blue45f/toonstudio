import { ForbiddenException } from "@nestjs/common";
import { and, eq, inArray } from "drizzle-orm";

import { CREATOR_MARKETPLACE_STUDIO_CONFIRMABLE_KINDS } from "@toonstudio/contracts/creator-marketplace-cloud-library-contract";
import { CREATOR_MARKETPLACE_SOCIAL_MAX_TAGS, CREATOR_MARKETPLACE_SOCIAL_TAG_MAX_CHARACTERS } from "@toonstudio/contracts/creator-marketplace-social-contract";
import type { CreatorMarketplaceResourceRecord } from "@toonstudio/contracts/creator-marketplace-resource-contract";
import type { CreatorMarketplaceSocialAuthor, CreatorMarketplaceSocialAuthorBadge, CreatorMarketplaceSocialReview } from "@toonstudio/contracts/creator-marketplace-social-contract";
import { db } from "../../platform/database";
import { creatorMarketplaceLibraryItems } from "../../platform/database/creator-marketplace-library.schema";
import { creatorMarketplaceCatalogSocialKey } from "./creator-marketplace-catalog-metrics";
import type { MarketplaceSocialRepresentation } from "./creator-marketplace-social-representation";
import { boundedText, nullableBoundedText, parseStoredReview, type ReviewEligibility } from "./creator-marketplace-social-review-payload";

const STUDIO_CONFIRMABLE_KINDS = new Set<string>(
  CREATOR_MARKETPLACE_STUDIO_CONFIRMABLE_KINDS,
);

export interface SocialUserRow {
  readonly userId: string;
  readonly authorName: string | null;
  readonly avatarImage: string | null;
  readonly avatarColor: string | null;
}

export interface MembershipEvidence {
  readonly membership: "active" | "archived";
  readonly studioInstallVerified: boolean;
  readonly lastConfirmedResourceVersion: string | null;
}

export function studioVerificationSupported(
  resource: CreatorMarketplaceResourceRecord,
): boolean {
  return STUDIO_CONFIRMABLE_KINDS.has(resource.kind);
}

export function socialKey(resource: CreatorMarketplaceResourceRecord): string {
  return creatorMarketplaceCatalogSocialKey(resource.publisher.id, resource.packageId);
}

export function isoDate(value: Date | null | undefined): string {
  return (value ?? new Date()).toISOString();
}

export function normalizedTags(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  const unique = new Set<string>();
  for (const candidate of value) {
    if (typeof candidate !== "string") continue;
    const tag = candidate.trim().slice(
      0,
      CREATOR_MARKETPLACE_SOCIAL_TAG_MAX_CHARACTERS,
    );
    if (!tag) continue;
    unique.add(tag);
    if (unique.size >= CREATOR_MARKETPLACE_SOCIAL_MAX_TAGS) break;
  }
  return [...unique];
}

export function authorBadge(
  userId: string,
  resource: CreatorMarketplaceResourceRecord,
  evidence: ReadonlyMap<string, MembershipEvidence>,
): CreatorMarketplaceSocialAuthorBadge {
  if (userId === resource.publisher.id) return "publisher";
  const membership = evidence.get(userId);
  if (membership?.studioInstallVerified) return "studio-verified";
  if (membership) return "library-member";
  return "member";
}

export function authorFromRow(
  row: SocialUserRow,
  resource: CreatorMarketplaceResourceRecord,
  evidence: ReadonlyMap<string, MembershipEvidence>,
  deleted = false,
): CreatorMarketplaceSocialAuthor {
  if (deleted) {
    return {
      id: "deleted",
      name: "삭제됨",
      avatar: null,
      badge: "member",
    };
  }
  return {
    id: row.userId,
    name: boundedText(row.authorName, "창작자", 80),
    avatar: nullableBoundedText(
      row.avatarImage || row.avatarColor,
      2_048,
    ),
    badge: authorBadge(row.userId, resource, evidence),
  };
}

export function uniqueStrings(values: readonly string[]): string[] {
  return [...new Set(values.filter(Boolean))];
}

export async function loadMarketplaceReviewMembership(
  resource: CreatorMarketplaceResourceRecord,
  userIds: readonly string[],
): Promise<Map<string, MembershipEvidence>> {
  const uniqueUserIds = uniqueStrings(userIds);
  if (uniqueUserIds.length === 0) return new Map();

  const rows = await db
    .select({
      userId: creatorMarketplaceLibraryItems.userId,
      archivedAt: creatorMarketplaceLibraryItems.archivedAt,
      lastConfirmedAt: creatorMarketplaceLibraryItems.lastConfirmedAt,
      lastConfirmedResourceVersion:
        creatorMarketplaceLibraryItems.lastConfirmedResourceVersion,
    })
    .from(creatorMarketplaceLibraryItems)
    .where(and(
      inArray(creatorMarketplaceLibraryItems.userId, uniqueUserIds),
      eq(creatorMarketplaceLibraryItems.publisherId, resource.publisher.id),
      eq(creatorMarketplaceLibraryItems.packageId, resource.packageId),
    ));

  return new Map(rows.map((row) => [
    row.userId,
    {
      membership: row.archivedAt ? "archived" : "active",
      studioInstallVerified: Boolean(
        row.lastConfirmedAt && row.lastConfirmedResourceVersion,
      ),
      lastConfirmedResourceVersion: row.lastConfirmedResourceVersion,
    } satisfies MembershipEvidence,
  ]));
}

export async function assertMarketplaceReviewEligible(
  resource: CreatorMarketplaceResourceRecord,
  userId: string,
): Promise<ReviewEligibility> {
  if (resource.publisher.id === userId) {
    throw new ForbiddenException(
      "배급자는 자신의 리소스를 평가할 수 없어요.",
    );
  }
  const evidence = await loadMarketplaceReviewMembership(resource, [userId]);
  const membership = evidence.get(userId);
  if (!membership) {
    throw new ForbiddenException(
      "계정 라이브러리에 리소스를 추가한 뒤 평가할 수 있어요.",
    );
  }
  if (membership.studioInstallVerified) {
    return {
      qualification: "studio",
      installedResourceVersion: membership.lastConfirmedResourceVersion,
    };
  }
  if (studioVerificationSupported(resource)) {
    throw new ForbiddenException(
      "Studio에서 설치를 완료한 뒤 평가할 수 있어요.",
    );
  }
  return {
    qualification: "library",
    installedResourceVersion: null,
  };
}

export interface MarketplaceReviewUserRow extends SocialUserRow {
  readonly id: string;
  readonly rating: number;
  readonly text: string;
  readonly tags: unknown;
  readonly createdAt: Date | null;
}

export interface MarketplaceReviewProjection {
  readonly resourceId: string;
  readonly resource: CreatorMarketplaceResourceRecord;
  readonly evidence: ReadonlyMap<string, MembershipEvidence>;
  readonly viewerId: string | null;
  readonly representation: MarketplaceSocialRepresentation;
  readonly verifiedPurchasers: ReadonlySet<string>;
  readonly likeCounts: ReadonlyMap<string, number>;
  readonly viewerLikes: ReadonlySet<string>;
}

export function marketplaceReviewFromRow(row: MarketplaceReviewUserRow, context: MarketplaceReviewProjection): CreatorMarketplaceSocialReview {
  const { resourceId, resource, evidence, viewerId, representation, verifiedPurchasers, likeCounts, viewerLikes } = context;
  const payload = parseStoredReview(
    row.text,
    resource,
    evidence.get(row.userId),
  );
  return {
    id: row.id,
    resourceId,
    author: authorFromRow(row, resource, evidence),
    rating: Math.max(1, Math.min(5, Math.round(row.rating / 10))),
    title: payload.title,
    content: payload.content,
    roleTag: payload.roleTag,
    tags: normalizedTags(row.tags),
    qualification: payload.qualification,
    sourceResourceVersion: payload.sourceResourceVersion,
    installedResourceVersion: payload.installedResourceVersion,
    ...(representation.includePurchaseVerification
      ? { verifiedPurchase: verifiedPurchasers.has(row.userId) }
      : {}),
    helpfulCount: likeCounts.get(row.id) ?? 0,
    helpfulByViewer: viewerLikes.has(row.id),
    isMine: row.userId === viewerId,
    canDelete: Boolean(viewerId && viewerId === row.userId),
    createdAt: isoDate(row.createdAt),
  };
}
