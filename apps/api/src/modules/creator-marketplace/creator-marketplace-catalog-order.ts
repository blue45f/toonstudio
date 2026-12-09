import {
  CREATOR_MARKETPLACE_CATALOG_MAX_PRICE_KRW,
  isCreatorMarketplaceCatalogSort,
  isCreatorMarketplacePriceSort,
  type CreatorMarketplaceCatalogSummary,
  type CreatorMarketplaceResourceSort,
} from "@toonstudio/contracts/creator-marketplace-resource-sorting";

/** 집계가 누락되거나 손상되면 0으로 오인해 잘못 정렬하지 않는다. */
export function requireCreatorMarketplaceCatalogValue(
  value: number | undefined,
  sort: CreatorMarketplaceResourceSort,
): number {
  const maximum = isCreatorMarketplacePriceSort(sort)
    ? CREATOR_MARKETPLACE_CATALOG_MAX_PRICE_KRW
    : Number.MAX_SAFE_INTEGER;
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 0 || value > maximum) {
    throw new Error("creator_marketplace_catalog_value_invalid");
  }
  return value;
}

/** 공개 목록과 소유 목록에 선택한 집계값만 같은 계약으로 전달한다. */
export function creatorMarketplaceCatalogSummary(
  value: number | undefined,
  sort: CreatorMarketplaceResourceSort,
): CreatorMarketplaceCatalogSummary {
  if (!isCreatorMarketplaceCatalogSort(sort)) {
    throw new Error("creator_marketplace_catalog_sort_invalid");
  }
  const verified = requireCreatorMarketplaceCatalogValue(value, sort);
  if (sort === "helpfulCount") return { helpfulCount: verified };
  if (sort === "reviewCount") return { reviewCount: verified };
  return { priceKrw: verified };
}
