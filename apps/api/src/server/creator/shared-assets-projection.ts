import { and, eq, isNotNull, sql } from "drizzle-orm";

import {
  assertCreatorAssetPersistedIntegrity,
  inspectCreatorAssetPayload,
} from "../../modules/creator/creator-asset-image";
import {
  excludeTestUserId,
  QA_USER_ID_PREFIX,
} from "../../modules/creator/shared";
import { creatorAssets, db } from "../../platform/database";

import type { CreatorAuthor } from "../../modules/creator/works-contract";
import type {
  CreatorAssetCatalogSort,
  CreatorAssetLicenseId,
  CreatorAssetModerationStatus,
  CreatorAssetReportReason,
} from "@toonstudio/contracts/creator-asset-contract";

export const MAX_ASSET_NAME = 60;
export const MAX_ASSET_DESCRIPTION = 500;
export const MAX_ASSET_ATTRIBUTION = 160;
export const MAX_ASSET_REPORT_DETAILS = 500;
export const MAX_ASSET_MODERATION_NOTE = 500;
export const ASSET_KINDS = new Set(["image", "sticker", "vrm_pose"]);

export interface CreatorSharedAssetSummary {
  id: string;
  name: string;
  description: string;
  tags: string[];
  width: number;
  height: number;
  kind: string;
  license: CreatorAssetLicenseId;
  licenseLabel: string;
  licenseUrl: string | null;
  attributionRequired: boolean;
  commercialUse: boolean;
  attributionText: string;
  containsAi: boolean;
  moderationStatus: CreatorAssetModerationStatus;
  reportCount: number;
  downloads: number;
  author: CreatorAuthor;
  isOwner: boolean;
  createdAt: string;
}

/** Legacy/full-content projection kept for the VRM shared-pose library. */
export interface CreatorSharedAsset extends CreatorSharedAssetSummary {
  dataUrl: string;
}

/** Bounded catalog projection. The original data URL is deliberately absent. */
export interface CreatorSharedAssetCatalogItem extends CreatorSharedAssetSummary {
  previewDataUrl: string;
  previewWidth: number;
  previewHeight: number;
  previewAvailable: boolean;
}

export interface CreatorSharedAssetContent {
  id: string;
  dataUrl: string;
  width: number;
  height: number;
  kind: string;
  mimeType: string;
  byteSize: number;
  contentHash: string;
}

export interface CreatorAssetCatalogPage {
  items: CreatorSharedAssetCatalogItem[];
  limit: number;
  offset: number;
  hasMore: boolean;
  nextOffset: number | null;
}

export interface CreatorAssetModerationQueueItem {
  reportId: string;
  reason: CreatorAssetReportReason;
  details: string;
  reportStatus: "open" | "resolved" | "dismissed";
  reportedAt: string;
  reporter: CreatorAuthor;
  asset: CreatorSharedAssetCatalogItem;
}

export interface SharedAssetListOptions {
  limit?: number;
  offset?: number;
  mineUserId?: string;
  viewerId?: string;
  search?: string;
  tag?: string;
  license?: string;
  kind?: string;
  sort?: CreatorAssetCatalogSort;
}

export function creatorAssetModerationStatusOf(value: unknown): CreatorAssetModerationStatus {
  return value === "published" || value === "rejected" ? value : "under_review";
}

export function creatorAssetReportStatusOf(value: unknown): "open" | "resolved" | "dismissed" {
  return value === "resolved" || value === "dismissed" ? value : "open";
}

/**
 * Resolve one original only after applying the same public-catalog visibility rule, while still
 * allowing its owner and an authenticated moderator to inspect a non-public item. This read is
 * deliberately side-effect free: only a successful canvas insertion calls the authenticated
 * `/use` endpoint, so retries and moderation inspection cannot inflate popularity.
 */
export async function getSharedAssetContent(
  id: string,
  viewerId?: string,
  reviewerAccess = false
): Promise<CreatorSharedAssetContent> {
  const [asset] = await db
    .select({
      id: creatorAssets.id,
      ownerId: creatorAssets.userId,
      dataUrl: creatorAssets.dataUrl,
      width: creatorAssets.width,
      height: creatorAssets.height,
      kind: creatorAssets.kind,
      mimeType: creatorAssets.mimeType,
      byteSize: creatorAssets.byteSize,
      contentHash: creatorAssets.contentHash,
      hidden: creatorAssets.hidden,
      moderationStatus: creatorAssets.moderationStatus,
      rightsConfirmedAt: creatorAssets.rightsConfirmedAt,
    })
    .from(creatorAssets)
    .where(eq(creatorAssets.id, id))
    .limit(1);
  const ownerAccess = Boolean(viewerId && viewerId === asset?.ownerId);
  const publicAccess = Boolean(
    asset &&
    !asset.hidden &&
    asset.moderationStatus === "published" &&
    asset.rightsConfirmedAt &&
    !asset.ownerId.startsWith(QA_USER_ID_PREFIX)
  );
  if (!asset || (!ownerAccess && !reviewerAccess && !publicAccess)) {
    throw new Error("사용할 수 있는 공개 소재를 찾지 못했어요.");
  }
  // Re-inspect persisted bytes at the response boundary. A legacy row or direct DB mutation with
  // a disguised MIME, corrupt dimensions, or malformed VRM fragment therefore fails closed.
  const inspected = inspectCreatorAssetPayload(
    asset.dataUrl,
    asset.kind,
    asset.width,
    asset.height
  );
  assertCreatorAssetPersistedIntegrity(inspected, {
    mimeType: asset.mimeType,
    byteSize: asset.byteSize,
    contentHash: asset.contentHash,
  });
  return {
    id: asset.id,
    dataUrl: inspected.dataUrl,
    width: inspected.width,
    height: inspected.height,
    kind: asset.kind,
    mimeType: inspected.mimeType,
    byteSize: inspected.byteSize,
    contentHash: inspected.sha256,
  };
}

export async function bumpAssetDownloads(id: string): Promise<void> {
  await db
    .update(creatorAssets)
    .set({ downloads: sql`${creatorAssets.downloads} + 1` })
    .where(
      and(
        eq(creatorAssets.id, id),
        eq(creatorAssets.hidden, false),
        eq(creatorAssets.moderationStatus, "published"),
        isNotNull(creatorAssets.rightsConfirmedAt),
        excludeTestUserId(creatorAssets.userId)
      )
    );
}
