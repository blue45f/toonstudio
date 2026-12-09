import { z } from "zod";

export const CREATOR_MARKETPLACE_RESOURCE_SORTS = [
  "newest",
  "relevance",
  "nameAsc",
  "nameDesc",
  "priceAsc",
  "priceDesc",
  "reviewCount",
] as const;

export type CreatorMarketplaceResourceSort =
  (typeof CREATOR_MARKETPLACE_RESOURCE_SORTS)[number];

export const CreatorMarketplaceResourceSortSchema = z.enum(
  CREATOR_MARKETPLACE_RESOURCE_SORTS,
);

export type CreatorMarketplaceCatalogSort = Extract<
  CreatorMarketplaceResourceSort,
  "priceAsc" | "priceDesc" | "reviewCount"
>;

export function isCreatorMarketplaceCatalogSort(
  sort: CreatorMarketplaceResourceSort,
): sort is CreatorMarketplaceCatalogSort {
  return sort === "priceAsc" || sort === "priceDesc" || sort === "reviewCount";
}

/** 목록을 정렬한 시점의 공개 값이며 결제 확정 금액은 결제 견적에서 확인한다. */
export const CreatorMarketplaceCatalogSummarySchema = z.object({
  priceKrw: z.number().int().min(0).max(10_000_000).optional(),
  reviewCount: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER).optional(),
}).strict();
