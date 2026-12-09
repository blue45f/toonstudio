import { z } from "zod";

export const CREATOR_MARKETPLACE_CATALOG_MAX_PRICE_KRW = 10_000_000;

export const CREATOR_MARKETPLACE_RESOURCE_SORTS = [
  "newest",
  "relevance",
  "nameAsc",
  "nameDesc",
  "priceAsc",
  "priceDesc",
  "reviewCount",
  "helpfulCount",
] as const;

export type CreatorMarketplaceResourceSort =
  (typeof CREATOR_MARKETPLACE_RESOURCE_SORTS)[number];

export const CreatorMarketplaceResourceSortSchema = z.enum(
  CREATOR_MARKETPLACE_RESOURCE_SORTS,
);

export type CreatorMarketplaceCatalogSort = Extract<
  CreatorMarketplaceResourceSort,
  "priceAsc" | "priceDesc" | "reviewCount" | "helpfulCount"
>;

export function isCreatorMarketplaceCatalogSort(
  sort: CreatorMarketplaceResourceSort,
): sort is CreatorMarketplaceCatalogSort {
  return sort === "priceAsc" || sort === "priceDesc"
    || sort === "reviewCount" || sort === "helpfulCount";
}

export function isCreatorMarketplacePriceSort(
  sort: CreatorMarketplaceResourceSort,
): sort is Extract<CreatorMarketplaceResourceSort, "priceAsc" | "priceDesc"> {
  return sort === "priceAsc" || sort === "priceDesc";
}

/** 목록을 정렬한 시점의 공개 값이며 결제 확정 금액은 결제 견적에서 확인한다. */
export const CreatorMarketplaceCatalogSummarySchema = z.object({
  priceKrw: z.number().int().min(0).max(CREATOR_MARKETPLACE_CATALOG_MAX_PRICE_KRW).optional(),
  reviewCount: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER).optional(),
  helpfulCount: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER).optional(),
}).strict();

export type CreatorMarketplaceCatalogSummary = z.infer<typeof CreatorMarketplaceCatalogSummarySchema>;
