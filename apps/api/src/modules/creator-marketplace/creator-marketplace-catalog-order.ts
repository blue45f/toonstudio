/** 집계가 누락되거나 손상되면 0으로 오인해 잘못 정렬하지 않는다. */
export function requireCreatorMarketplaceCatalogValue(value: number | undefined): number {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 0) {
    throw new Error("creator_marketplace_catalog_value_invalid");
  }
  return value;
}
