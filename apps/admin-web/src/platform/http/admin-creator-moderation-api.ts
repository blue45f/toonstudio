import {
  CREATOR_MARKETPLACE_RESOURCE_MODERATION_MAX_PAGE_SIZE,
  CREATOR_MARKETPLACE_RESOURCE_MODERATION_NOTE_MAX_CHARACTERS,
  CreatorMarketplaceOrphanReportDismissReceiptSchema,
  CreatorMarketplaceResourceListPageSchema,
  CreatorMarketplaceResourceModerationActionSchema,
  CreatorMarketplaceResourceModerationQueuePageSchema,
  CreatorMarketplaceResourceModerationReceiptSchema,
  CreatorMarketplaceResourceReportStatusSchema,
  type CreatorMarketplaceOrphanReportDismissReceipt,
  type CreatorMarketplaceResourceListPage,
  type CreatorMarketplaceResourceModerationQueuePage,
  type CreatorMarketplaceResourceModerationReceipt,
} from "@toonstudio/contracts/creator-marketplace-resource-contract";
import { z } from "zod";

import { api, toApiError } from "./web-api";

import type {
  CreatorAssetLicenseId,
  CreatorAssetModerationStatus,
  CreatorAssetReportReason,
} from "@toonstudio/contracts/creator-asset-contract";

const MARKETPLACE_BASE = "/creator/marketplace/resources";

const ResourceIdSchema = z.string().uuid();
const ModerationListParamsSchema = z.object({
  status: CreatorMarketplaceResourceReportStatusSchema.default("open"),
  limit: z.number().int().min(1).max(CREATOR_MARKETPLACE_RESOURCE_MODERATION_MAX_PAGE_SIZE).default(CREATOR_MARKETPLACE_RESOURCE_MODERATION_MAX_PAGE_SIZE),
  offset: z.number().int().min(0).max(1_000_000).default(0),
}).strict();
const ModerationInputSchema = z.object({
  action: CreatorMarketplaceResourceModerationActionSchema,
  sourceReportId: ResourceIdSchema.optional(),
  note: z.string().trim().min(1).max(CREATOR_MARKETPLACE_RESOURCE_MODERATION_NOTE_MAX_CHARACTERS),
}).strict();
const OrphanDismissInputSchema = z.object({
  action: z.literal("dismiss"),
  note: z.string().trim().min(1).max(CREATOR_MARKETPLACE_RESOURCE_MODERATION_NOTE_MAX_CHARACTERS),
}).strict();

export type CreatorMarketplaceModerationListParams = z.input<typeof ModerationListParamsSchema>;
export type CreatorMarketplaceModerationInput = z.input<typeof ModerationInputSchema>;

export interface WorkAuthor {
  id: string;
  name: string | null;
  email?: string | null;
}

export interface SharedAssetCatalogItem {
  id: string;
  name: string;
  description?: string;
  tags?: string[];
  width: number;
  height: number;
  kind: string;
  license?: CreatorAssetLicenseId;
  licenseLabel?: string;
  licenseUrl?: string | null;
  attributionRequired?: boolean;
  commercialUse?: boolean;
  attributionText?: string;
  containsAi?: boolean;
  moderationStatus?: CreatorAssetModerationStatus;
  reportCount?: number;
  downloads: number;
  author: WorkAuthor;
  isOwner: boolean;
  createdAt: string;
  previewDataUrl: string;
  previewWidth: number;
  previewHeight: number;
  previewAvailable: boolean;
}

export interface SharedAssetContent {
  id: string;
  dataUrl: string;
  width: number;
  height: number;
  kind: string;
  mimeType: "image/png" | "image/jpeg" | "image/webp";
  byteSize: number;
  contentHash: string;
}

export interface SharedAssetModerationQueueItem {
  reportId: string;
  reason: CreatorAssetReportReason;
  details: string;
  reportStatus: "open" | "resolved" | "dismissed";
  reportedAt: string;
  reporter: WorkAuthor;
  asset: SharedAssetCatalogItem;
}

export async function listSharedAssetModerationQueue(
  params: { status?: "open" | "resolved" | "dismissed"; limit?: number; offset?: number } = {},
): Promise<SharedAssetModerationQueueItem[]> {
  try {
    const data = await api.get<unknown>("/creator/assets/moderation", { params });
    return Array.isArray(data) ? (data as SharedAssetModerationQueueItem[]) : [];
  } catch (error) {
    throw await toApiError(error, "소재 검수 대기열을 불러오지 못했어요.");
  }
}

export async function getSharedAssetContent(id: string, signal?: AbortSignal): Promise<SharedAssetContent> {
  try {
    return await api.get<SharedAssetContent>(`/creator/assets/${encodeURIComponent(id)}/content`, { signal });
  } catch (error) {
    throw await toApiError(error, "공유 소재 원본을 불러오지 못했어요.");
  }
}

export async function moderateSharedAsset(
  id: string,
  input: { status: CreatorAssetModerationStatus; note?: string },
): Promise<{ updated: true; status: CreatorAssetModerationStatus }> {
  try {
    return await api.patch(`/creator/assets/${encodeURIComponent(id)}/moderation`, input);
  } catch (error) {
    throw await toApiError(error, "소재 검수 상태를 바꾸지 못했어요.");
  }
}

export async function listCreatorMarketplaceResources(
  params: Record<string, string | number | boolean | undefined> = {},
  signal?: AbortSignal,
): Promise<CreatorMarketplaceResourceListPage> {
  try {
    const response = await api.get<unknown>(MARKETPLACE_BASE, { params, signal });
    return CreatorMarketplaceResourceListPageSchema.parse(response);
  } catch (error) {
    throw await toApiError(error, "공유 리소스 마켓을 불러오지 못했어요.");
  }
}

export async function listCreatorMarketplaceModerationQueue(
  params: CreatorMarketplaceModerationListParams = {},
  signal?: AbortSignal,
): Promise<CreatorMarketplaceResourceModerationQueuePage> {
  const query = ModerationListParamsSchema.parse(params);
  try {
    const response = await api.get<unknown>(`${MARKETPLACE_BASE}/moderation`, { params: query, signal });
    return CreatorMarketplaceResourceModerationQueuePageSchema.parse(response);
  } catch (error) {
    throw await toApiError(error, "마켓 신고 검수 목록을 불러오지 못했어요.");
  }
}

export async function moderateCreatorMarketplaceResource(
  id: string,
  input: CreatorMarketplaceModerationInput,
  signal?: AbortSignal,
): Promise<CreatorMarketplaceResourceModerationReceipt> {
  const resourceId = ResourceIdSchema.parse(id);
  const body = ModerationInputSchema.parse(input);
  try {
    const response = await api.patch<unknown>(`${MARKETPLACE_BASE}/${encodeURIComponent(resourceId)}/moderation`, body, { signal });
    return CreatorMarketplaceResourceModerationReceiptSchema.parse(response);
  } catch (error) {
    throw await toApiError(error, "마켓 리소스 검수 상태를 변경하지 못했어요.");
  }
}

export async function dismissOrphanedReport(
  reportId: string,
  note: string,
  signal?: AbortSignal,
): Promise<CreatorMarketplaceOrphanReportDismissReceipt> {
  const normalizedId = ResourceIdSchema.parse(reportId);
  const body = OrphanDismissInputSchema.parse({ action: "dismiss", note });
  try {
    const response = await api.patch<unknown>(`${MARKETPLACE_BASE}/moderation/reports/${encodeURIComponent(normalizedId)}`, body, { signal });
    return CreatorMarketplaceOrphanReportDismissReceiptSchema.parse(response);
  } catch (error) {
    throw await toApiError(error, "원본이 없는 마켓 신고를 종결하지 못했어요.");
  }
}
