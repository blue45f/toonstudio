// 공유 에셋(회원이 사이트에 올려 모두가 재사용) — 목록/게시/신고/모더레이션/콘텐츠 제공.
import { and, desc, eq, ilike, isNotNull, or, sql } from "drizzle-orm";

import {
  assertCreatorAssetListResponseBudget,
  CREATOR_ASSET_CATALOG_MAX_PAGE_SIZE,
  CREATOR_ASSET_LEGACY_FULL_MAX_PAGE_SIZE,
  CREATOR_ASSET_MODERATION_MAX_PAGE_SIZE,
  CREATOR_ASSET_PREVIEW_MAX_DATA_URL_CHARACTERS,
  creatorAssetLicenseOf,
  isCreatorAssetLicenseId,
  isCreatorAssetReportReason,
  normalizeCreatorAssetTags,
} from "@toonstudio/contracts/creator-asset-contract";
import { escapeLikePattern } from "../../modules/community/sql-like";
import {
  inspectCreatorAssetPayload,
  inspectCreatorAssetPreviewDataUrl,
  resolveCreatorAssetPreviewForResponse,
} from "../../modules/creator/creator-asset-image";
import {
  authorOf,
  clampText,
  excludeTestUserId,
  normalizeMultiline,
  postgresErrorCode,
  safeDate,
} from "../../modules/creator/shared";
import { creatorAssetReports, creatorAssets, db, users } from "../../platform/database";

import {
  ASSET_KINDS,
  MAX_ASSET_ATTRIBUTION,
  MAX_ASSET_DESCRIPTION,
  MAX_ASSET_MODERATION_NOTE,
  MAX_ASSET_NAME,
  MAX_ASSET_REPORT_DETAILS,
  bumpAssetDownloads,
  creatorAssetModerationStatusOf,
  creatorAssetReportStatusOf,
  getSharedAssetContent,
  type CreatorAssetCatalogPage,
  type CreatorAssetModerationQueueItem,
  type CreatorSharedAsset,
  type CreatorSharedAssetCatalogItem,
  type CreatorSharedAssetContent,
  type CreatorSharedAssetSummary,
  type SharedAssetListOptions,
} from "./shared-assets-projection";
import { sharedAssetCatalogOrder } from "./shared-assets-query-order";

import type {
  CreatorAssetModerationStatus,
  CreatorAssetReportReason,
} from "@toonstudio/contracts/creator-asset-contract";
import type { SQL } from "drizzle-orm";

export {
  MAX_ASSET_NAME,
  bumpAssetDownloads,
  getSharedAssetContent,
};
export type {
  CreatorAssetCatalogPage,
  CreatorAssetModerationQueueItem,
  CreatorSharedAsset,
  CreatorSharedAssetCatalogItem,
  CreatorSharedAssetContent,
  CreatorSharedAssetSummary,
};

function sharedAssetQueryParts(opts: SharedAssetListOptions): { wheres: SQL[]; order: SQL[] } {
  const wheres: SQL[] = [eq(creatorAssets.hidden, false)];
  if (opts.mineUserId) wheres.push(eq(creatorAssets.userId, opts.mineUserId));
  const ownerView = Boolean(opts.mineUserId && opts.viewerId === opts.mineUserId);
  if (!ownerView) {
    wheres.push(eq(creatorAssets.moderationStatus, "published"));
    wheres.push(isNotNull(creatorAssets.rightsConfirmedAt));
    wheres.push(excludeTestUserId(creatorAssets.userId));
  }
  const search = clampText(opts.search, 80);
  if (search) {
    const pattern = `%${escapeLikePattern(search)}%`;
    wheres.push(
      or(
        ilike(creatorAssets.name, pattern),
        ilike(creatorAssets.description, pattern),
        ilike(users.name, pattern),
        sql`${creatorAssets.tags}::text ILIKE ${pattern}`
      )!
    );
  }
  const [tag] = normalizeCreatorAssetTags(opts.tag);
  if (tag) wheres.push(sql`${creatorAssets.tags} @> ${JSON.stringify([tag])}::jsonb`);
  if (isCreatorAssetLicenseId(opts.license)) wheres.push(eq(creatorAssets.license, opts.license));
  if (ASSET_KINDS.has(opts.kind ?? "")) wheres.push(eq(creatorAssets.kind, opts.kind!));
  return { wheres, order: sharedAssetCatalogOrder(opts.sort) };
}

async function selectSharedAssets(
  opts: SharedAssetListOptions,
  requestedLimit: number
): Promise<CreatorSharedAsset[]> {
  const limit = Math.max(1, Math.min(121, requestedLimit));
  const offset = Math.max(0, opts.offset ?? 0);
  const { wheres, order } = sharedAssetQueryParts(opts);
  const rows = await db
    .select({
      id: creatorAssets.id,
      userId: creatorAssets.userId,
      name: creatorAssets.name,
      description: creatorAssets.description,
      tags: creatorAssets.tags,
      dataUrl: creatorAssets.dataUrl,
      width: creatorAssets.width,
      height: creatorAssets.height,
      kind: creatorAssets.kind,
      mimeType: creatorAssets.mimeType,
      byteSize: creatorAssets.byteSize,
      contentHash: creatorAssets.contentHash,
      license: creatorAssets.license,
      attributionText: creatorAssets.attributionText,
      containsAi: creatorAssets.containsAi,
      moderationStatus: creatorAssets.moderationStatus,
      reportCount: creatorAssets.reportCount,
      downloads: creatorAssets.downloads,
      createdAt: creatorAssets.createdAt,
      author: users.name,
      avatar: users.avatar,
    })
    .from(creatorAssets)
    .leftJoin(users, eq(creatorAssets.userId, users.id))
    .where(wheres.length > 0 ? and(...wheres) : undefined)
    .orderBy(...order)
    .limit(limit)
    .offset(offset);
  return rows.map((row) => {
    const license = creatorAssetLicenseOf(row.license);
    return {
      id: row.id,
      name: row.name,
      description: row.description ?? "",
      tags: Array.isArray(row.tags) ? row.tags : [],
      dataUrl: row.dataUrl,
      width: row.width,
      height: row.height,
      kind: row.kind,
      license: license.id,
      licenseLabel: license.shortLabel,
      licenseUrl: license.url,
      attributionRequired: license.attributionRequired,
      commercialUse: license.commercialUse,
      attributionText: row.attributionText ?? "",
      containsAi: row.containsAi ?? false,
      moderationStatus: creatorAssetModerationStatusOf(row.moderationStatus),
      reportCount: row.reportCount ?? 0,
      downloads: row.downloads,
      author: authorOf(row),
      isOwner: !!opts.viewerId && opts.viewerId === row.userId,
      createdAt: safeDate(row.createdAt),
    };
  });
}

async function selectSharedAssetCatalogItems(
  opts: SharedAssetListOptions,
  requestedLimit: number
): Promise<CreatorSharedAssetCatalogItem[]> {
  const limit = Math.max(1, Math.min(CREATOR_ASSET_CATALOG_MAX_PAGE_SIZE + 1, requestedLimit));
  const offset = Math.max(0, opts.offset ?? 0);
  const { wheres, order } = sharedAssetQueryParts(opts);
  const rows = await db
    .select({
      id: creatorAssets.id,
      userId: creatorAssets.userId,
      name: creatorAssets.name,
      description: creatorAssets.description,
      tags: creatorAssets.tags,
      previewDataUrl: sql<string | null>`CASE
        WHEN octet_length(${creatorAssets.previewDataUrl}) BETWEEN 1 AND ${CREATOR_ASSET_PREVIEW_MAX_DATA_URL_CHARACTERS}
        THEN ${creatorAssets.previewDataUrl}
        ELSE NULL
      END`,
      previewWidth: creatorAssets.previewWidth,
      previewHeight: creatorAssets.previewHeight,
      previewMimeType: creatorAssets.previewMimeType,
      previewByteSize: creatorAssets.previewByteSize,
      previewContentHash: creatorAssets.previewContentHash,
      width: creatorAssets.width,
      height: creatorAssets.height,
      kind: creatorAssets.kind,
      license: creatorAssets.license,
      attributionText: creatorAssets.attributionText,
      containsAi: creatorAssets.containsAi,
      moderationStatus: creatorAssets.moderationStatus,
      reportCount: creatorAssets.reportCount,
      downloads: creatorAssets.downloads,
      createdAt: creatorAssets.createdAt,
      author: users.name,
      avatar: users.avatar,
    })
    .from(creatorAssets)
    .leftJoin(users, eq(creatorAssets.userId, users.id))
    .where(and(...wheres))
    .orderBy(...order)
    .limit(limit)
    .offset(offset);
  return rows.map((row) => {
    const license = creatorAssetLicenseOf(row.license);
    const preview = resolveCreatorAssetPreviewForResponse({
      dataUrl: row.previewDataUrl,
      width: row.previewWidth,
      height: row.previewHeight,
      mimeType: row.previewMimeType,
      byteSize: row.previewByteSize,
      contentHash: row.previewContentHash,
    });
    return {
      id: row.id,
      name: row.name,
      description: row.description ?? "",
      tags: Array.isArray(row.tags) ? row.tags : [],
      previewDataUrl: preview.dataUrl,
      previewWidth: preview.width,
      previewHeight: preview.height,
      previewAvailable: preview.available,
      width: row.width,
      height: row.height,
      kind: row.kind,
      license: license.id,
      licenseLabel: license.shortLabel,
      licenseUrl: license.url,
      attributionRequired: license.attributionRequired,
      commercialUse: license.commercialUse,
      attributionText: row.attributionText ?? "",
      containsAi: row.containsAi ?? false,
      moderationStatus: creatorAssetModerationStatusOf(row.moderationStatus),
      reportCount: row.reportCount ?? 0,
      downloads: row.downloads,
      author: authorOf(row),
      isOwner: !!opts.viewerId && opts.viewerId === row.userId,
      createdAt: safeDate(row.createdAt),
    };
  });
}

export async function listSharedAssets(opts: SharedAssetListOptions = {}): Promise<CreatorSharedAsset[]> {
  const assets = await selectSharedAssets(
    opts,
    Math.max(1, Math.min(CREATOR_ASSET_LEGACY_FULL_MAX_PAGE_SIZE, opts.limit ?? 1))
  );
  assertCreatorAssetListResponseBudget(assets);
  return assets;
}

export async function listSharedAssetCatalog(
  opts: SharedAssetListOptions = {}
): Promise<CreatorAssetCatalogPage> {
  const limit = Math.max(
    1,
    Math.min(CREATOR_ASSET_CATALOG_MAX_PAGE_SIZE, opts.limit ?? CREATOR_ASSET_CATALOG_MAX_PAGE_SIZE)
  );
  const offset = Math.max(0, opts.offset ?? 0);
  const rows = await selectSharedAssetCatalogItems({ ...opts, offset }, limit + 1);
  const hasMore = rows.length > limit;
  const page = {
    items: hasMore ? rows.slice(0, limit) : rows,
    limit,
    offset,
    hasMore,
    nextOffset: hasMore ? offset + limit : null,
  };
  assertCreatorAssetListResponseBudget(page);
  return page;
}

export async function publishAsset(
  userId: string,
  input: {
    name?: unknown;
    description?: unknown;
    tags?: unknown;
    dataUrl?: unknown;
    width?: unknown;
    height?: unknown;
    previewDataUrl?: unknown;
    previewWidth?: unknown;
    previewHeight?: unknown;
    kind?: unknown;
    license?: unknown;
    attributionText?: unknown;
    containsAi?: unknown;
    rightsConfirmed?: unknown;
  }
): Promise<CreatorSharedAsset> {
  if (input.rightsConfirmed !== true) {
    throw new Error("직접 제작했거나 공유 권한을 가진 소재인지 확인해 주세요.");
  }
  const name = clampText(input.name, MAX_ASSET_NAME) || "내 소재";
  const description = normalizeMultiline(input.description, MAX_ASSET_DESCRIPTION);
  const tags = normalizeCreatorAssetTags(input.tags);
  if (!isCreatorAssetLicenseId(input.license)) throw new Error("소재 사용권을 선택해 주세요.");
  const license = creatorAssetLicenseOf(input.license);
  const kind = ASSET_KINDS.has(input.kind as string) ? (input.kind as string) : "image";
  const inspected = inspectCreatorAssetPayload(input.dataUrl, kind, input.width, input.height);
  const preview = inspectCreatorAssetPreviewDataUrl(
    input.previewDataUrl,
    input.previewWidth,
    input.previewHeight
  );
  const aspectError = Math.abs(
    preview.width / preview.height - inspected.width / inspected.height
  ) / Math.max(preview.width / preview.height, inspected.width / inspected.height);
  if (
    preview.width > inspected.width ||
    preview.height > inspected.height ||
    !Number.isFinite(aspectError) ||
    aspectError > 0.03
  ) {
    throw new Error("미리보기 크기 비율이 원본 이미지와 일치하지 않아요.");
  }
  const id = crypto.randomUUID();
  const now = new Date();
  const [user] = await db.select().from(users).where(eq(users.id, userId)).limit(1);
  const attributionText =
    clampText(input.attributionText, MAX_ASSET_ATTRIBUTION) ||
    (license.attributionRequired ? user?.name || "원저작자" : "");
  try {
    await db.insert(creatorAssets).values({
      id,
      userId,
      name,
      description,
      tags,
      dataUrl: inspected.dataUrl,
      width: inspected.width,
      height: inspected.height,
      kind,
      mimeType: inspected.mimeType,
      byteSize: inspected.byteSize,
      contentHash: inspected.sha256,
      previewDataUrl: preview.dataUrl,
      previewWidth: preview.width,
      previewHeight: preview.height,
      previewMimeType: preview.mimeType,
      previewByteSize: preview.byteSize,
      previewContentHash: preview.sha256,
      license: license.id,
      attributionText,
      containsAi: input.containsAi === true,
      rightsConfirmedAt: now,
      moderationStatus: "published",
      createdAt: now,
    });
  } catch (error) {
    if (postgresErrorCode(error) === "23505") {
      throw new Error("같은 소재를 이미 공유했어요.", { cause: error });
    }
    throw error;
  }
  return {
    id,
    name,
    description,
    tags,
    dataUrl: inspected.dataUrl,
    width: inspected.width,
    height: inspected.height,
    kind,
    license: license.id,
    licenseLabel: license.shortLabel,
    licenseUrl: license.url,
    attributionRequired: license.attributionRequired,
    commercialUse: license.commercialUse,
    attributionText,
    containsAi: input.containsAi === true,
    moderationStatus: "published",
    reportCount: 0,
    downloads: 0,
    author: { id: userId, name: user?.name ?? "익명", avatar: user?.avatar ?? "#7c5cfc" },
    isOwner: true,
    createdAt: safeDate(now),
  };
}

export async function deleteSharedAsset(userId: string, id: string, isAdmin: boolean): Promise<{ deleted: boolean }> {
  return db.transaction(async (tx) => {
    const [existing] = await tx
      .select({
        id: creatorAssets.id,
        ownerId: creatorAssets.userId,
        reportCount: creatorAssets.reportCount,
        moderationStatus: creatorAssets.moderationStatus,
        reviewedAt: creatorAssets.reviewedAt,
      })
      .from(creatorAssets)
      .where(eq(creatorAssets.id, id))
      .limit(1)
      .for("update");
    if (!existing) return { deleted: false };
    if (existing.ownerId !== userId && !isAdmin) throw new Error("올린 사람만 삭제할 수 있어요.");

    if (existing.reportCount > 0) {
      const now = new Date();
      let approvedAssetHasOpenReport = false;
      if (
        !isAdmin &&
        existing.moderationStatus === "published" &&
        existing.reviewedAt !== null
      ) {
        const [openReport] = await tx
          .select({ id: creatorAssetReports.id })
          .from(creatorAssetReports)
          .where(
            and(
              eq(creatorAssetReports.assetId, id),
              eq(creatorAssetReports.status, "open")
            )
          )
          .limit(1);
        approvedAssetHasOpenReport = Boolean(openReport);
      }
      const ownerMustPreserveFinalModeration =
        !isAdmin &&
        (existing.moderationStatus === "rejected" ||
          (existing.moderationStatus === "published" &&
            existing.reviewedAt !== null &&
            !approvedAssetHasOpenReport));
      await tx
        .update(creatorAssets)
        .set({
          hidden: true,
          ...(isAdmin
            ? {
                moderationStatus: "rejected" as const,
                moderationNote: "관리자가 신고 증거를 보존한 채 에셋을 비공개 처리했습니다.",
                reviewedBy: userId,
                reviewedAt: now,
              }
            : ownerMustPreserveFinalModeration
              ? {}
              : {
                  moderationStatus: "under_review" as const,
                  moderationNote: "소유자가 신고 검수 중 공유를 철회했습니다.",
                }),
        })
        .where(eq(creatorAssets.id, id));
      return { deleted: true };
    }

    await tx.delete(creatorAssets).where(eq(creatorAssets.id, id));
    return { deleted: true };
  });
}

export async function reportSharedAsset(
  reporterId: string,
  assetId: string,
  input: { reason?: unknown; details?: unknown }
): Promise<{ reported: true; reportCount: number }> {
  if (!isCreatorAssetReportReason(input.reason)) throw new Error("신고 사유를 선택해 주세요.");
  const reportId = crypto.randomUUID();
  const details = normalizeMultiline(input.details, MAX_ASSET_REPORT_DETAILS);
  try {
    const reportCount = await db.transaction(async (tx) => {
      // Serialize reporting, moderation, owner withdrawal, and admin deletion on the asset row.
      // Eligibility must be checked after the lock is acquired so a report cannot slip in after
      // the asset became hidden/rejected, and every caller observes the authoritative counter.
      const [asset] = await tx
        .select({
          ownerId: creatorAssets.userId,
          hidden: creatorAssets.hidden,
          moderationStatus: creatorAssets.moderationStatus,
        })
        .from(creatorAssets)
        .where(eq(creatorAssets.id, assetId))
        .limit(1)
        .for("update");
      if (!asset || asset.hidden || asset.moderationStatus !== "published") {
        throw new Error("신고할 수 있는 공개 소재를 찾지 못했어요.");
      }
      if (asset.ownerId === reporterId) {
        throw new Error("자신이 공유한 소재는 신고할 수 없어요.");
      }

      await tx.insert(creatorAssetReports).values({
        id: reportId,
        assetId,
        reporterId,
        reason: input.reason as CreatorAssetReportReason,
        details,
      });
      const [updated] = await tx
        .update(creatorAssets)
        .set({ reportCount: sql`${creatorAssets.reportCount} + 1` })
        .where(eq(creatorAssets.id, assetId))
        .returning({ reportCount: creatorAssets.reportCount });
      if (!updated) {
        throw new Error("신고할 수 있는 공개 소재를 찾지 못했어요.");
      }
      return updated.reportCount;
    });
    return { reported: true, reportCount };
  } catch (error) {
    if (postgresErrorCode(error) === "23505") {
      throw new Error("이미 이 소재를 신고했어요.", { cause: error });
    }
    throw error;
  }
}

export async function listAssetModerationQueue(opts: {
  limit?: number;
  offset?: number;
  status?: "open" | "resolved" | "dismissed";
} = {}): Promise<CreatorAssetModerationQueueItem[]> {
  const limit = Math.max(
    1,
    Math.min(
      CREATOR_ASSET_MODERATION_MAX_PAGE_SIZE,
      opts.limit ?? CREATOR_ASSET_MODERATION_MAX_PAGE_SIZE
    )
  );
  const offset = Math.max(0, opts.offset ?? 0);
  const rows = await db
    .select({
      reportId: creatorAssetReports.id,
      reason: creatorAssetReports.reason,
      details: creatorAssetReports.details,
      reportStatus: creatorAssetReports.status,
      reportedAt: creatorAssetReports.createdAt,
      reporterId: creatorAssetReports.reporterId,
      assetId: creatorAssets.id,
      assetUserId: creatorAssets.userId,
      assetName: creatorAssets.name,
      assetDescription: creatorAssets.description,
      assetTags: creatorAssets.tags,
      assetPreviewDataUrl: sql<string | null>`CASE
        WHEN octet_length(${creatorAssets.previewDataUrl}) BETWEEN 1 AND ${CREATOR_ASSET_PREVIEW_MAX_DATA_URL_CHARACTERS}
        THEN ${creatorAssets.previewDataUrl}
        ELSE NULL
      END`,
      assetPreviewWidth: creatorAssets.previewWidth,
      assetPreviewHeight: creatorAssets.previewHeight,
      assetPreviewMimeType: creatorAssets.previewMimeType,
      assetPreviewByteSize: creatorAssets.previewByteSize,
      assetPreviewContentHash: creatorAssets.previewContentHash,
      assetWidth: creatorAssets.width,
      assetHeight: creatorAssets.height,
      assetKind: creatorAssets.kind,
      assetLicense: creatorAssets.license,
      assetAttributionText: creatorAssets.attributionText,
      assetContainsAi: creatorAssets.containsAi,
      assetModerationStatus: creatorAssets.moderationStatus,
      assetReportCount: creatorAssets.reportCount,
      assetDownloads: creatorAssets.downloads,
      assetCreatedAt: creatorAssets.createdAt,
      assetAuthor: users.name,
      assetAvatar: users.avatar,
    })
    .from(creatorAssetReports)
    .innerJoin(creatorAssets, eq(creatorAssetReports.assetId, creatorAssets.id))
    .leftJoin(users, eq(creatorAssets.userId, users.id))
    .where(eq(creatorAssetReports.status, opts.status ?? "open"))
    .orderBy(desc(creatorAssetReports.createdAt), desc(creatorAssetReports.id))
    .limit(limit)
    .offset(offset);
  const items = rows.map((row) => {
    const license = creatorAssetLicenseOf(row.assetLicense);
    const preview = resolveCreatorAssetPreviewForResponse({
      dataUrl: row.assetPreviewDataUrl,
      width: row.assetPreviewWidth,
      height: row.assetPreviewHeight,
      mimeType: row.assetPreviewMimeType,
      byteSize: row.assetPreviewByteSize,
      contentHash: row.assetPreviewContentHash,
    });
    return {
      reportId: row.reportId,
      reason: isCreatorAssetReportReason(row.reason) ? row.reason : "other",
      details: row.details,
      reportStatus: creatorAssetReportStatusOf(row.reportStatus),
      reportedAt: safeDate(row.reportedAt),
      reporter: { id: row.reporterId, name: "신고 회원", avatar: "#64748b" },
      asset: {
        id: row.assetId,
        name: row.assetName,
        description: row.assetDescription,
        tags: Array.isArray(row.assetTags) ? row.assetTags : [],
        previewDataUrl: preview.dataUrl,
        previewWidth: preview.width,
        previewHeight: preview.height,
        previewAvailable: preview.available,
        width: row.assetWidth,
        height: row.assetHeight,
        kind: row.assetKind,
        license: license.id,
        licenseLabel: license.shortLabel,
        licenseUrl: license.url,
        attributionRequired: license.attributionRequired,
        commercialUse: license.commercialUse,
        attributionText: row.assetAttributionText,
        containsAi: row.assetContainsAi,
        moderationStatus: creatorAssetModerationStatusOf(row.assetModerationStatus),
        reportCount: row.assetReportCount,
        downloads: row.assetDownloads,
        author: {
          id: row.assetUserId,
          name: row.assetAuthor ?? "익명",
          avatar: row.assetAvatar ?? "#7c5cfc",
        },
        isOwner: false,
        createdAt: safeDate(row.assetCreatedAt),
      },
    };
  });
  assertCreatorAssetListResponseBudget(items);
  return items;
}

export async function moderateSharedAsset(
  reviewerId: string,
  assetId: string,
  input: { status?: unknown; note?: unknown }
): Promise<{ updated: true; status: CreatorAssetModerationStatus }> {
  const status = creatorAssetModerationStatusOf(input.status);
  if (status !== input.status) throw new Error("검수 상태가 올바르지 않아요.");
  const note = normalizeMultiline(input.note, MAX_ASSET_MODERATION_NOTE);
  const now = new Date();
  const updated = await db.transaction(async (tx) => {
    const rows = await tx
      .update(creatorAssets)
      .set({
        moderationStatus: status,
        moderationNote: note,
        reviewedBy: reviewerId,
        reviewedAt: now,
      })
      .where(eq(creatorAssets.id, assetId))
      .returning({ id: creatorAssets.id });
    if (rows.length === 0) return false;
    if (status !== "under_review") {
      await tx
        .update(creatorAssetReports)
        .set({
          status: status === "rejected" ? "resolved" : "dismissed",
          resolutionNote: note,
          reviewedBy: reviewerId,
          reviewedAt: now,
        })
        .where(and(eq(creatorAssetReports.assetId, assetId), eq(creatorAssetReports.status, "open")));
    }
    return true;
  });
  if (!updated) throw new Error("검수할 소재를 찾지 못했어요.");
  return { updated: true, status };
}

// ═══════════════════════════════════════════════════════════════════
// 연재 시리즈 (코미코 베스트도전 스타일) — 회차는 creator_work.seriesId 로 연결
// ═══════════════════════════════════════════════════════════════════

