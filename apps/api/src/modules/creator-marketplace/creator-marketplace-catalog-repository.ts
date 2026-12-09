import { sql } from "drizzle-orm";

import {
  isCreatorMarketplaceCatalogSort,
  isCreatorMarketplacePriceSort,
} from "@toonstudio/contracts/creator-marketplace-resource-sorting";
import { db } from "../../platform/database";
import { creatorMarketplaceResources } from "../../platform/database/creator-marketplace-resource.schema";
import { getCommerceConfig } from "../commerce/commerce-config";
import {
  buildCreatorMarketplaceCatalogMetricsSql,
  loadCreatorMarketplaceCatalogMetrics,
} from "./creator-marketplace-catalog-metrics";
import { buildCreatorMarketplaceListOrder } from "./creator-marketplace-list-order";

import type { CreatorMarketplaceCatalogSort } from "@toonstudio/contracts/creator-marketplace-resource-sorting";
import type { CreatorMarketplaceCatalogIdentity } from "./creator-marketplace-catalog-metrics";
import type {
  CreatorMarketplaceCatalogSortContext,
  CreatorMarketplaceResourceListInput,
} from "./creator-marketplace.repository-contract";

/** 한 요청의 DB 목록과 기본 소재가 같은 가격 운영 설정을 사용한다. */
export async function loadCreatorMarketplaceCatalogSortContext(
  sort: CreatorMarketplaceCatalogSort,
  identities: readonly CreatorMarketplaceCatalogIdentity[],
): Promise<CreatorMarketplaceCatalogSortContext> {
  const config = isCreatorMarketplacePriceSort(sort)
    ? await getCommerceConfig()
    : { operationMode: "free" as const, defaultMarketPriceKrw: 0 };
  const pricePolicy = {
    operationMode: config.operationMode,
    defaultMarketPriceKrw: config.defaultMarketPriceKrw,
  };
  const values = await loadCreatorMarketplaceCatalogMetrics(
    sort, identities, pricePolicy,
    async (query) => db.execute<Record<string, unknown>>(query),
  );
  return { pricePolicy, values };
}

export function buildCreatorMarketplaceCatalogListOrder(input: CreatorMarketplaceResourceListInput) {
  let sortValue = sql<number>`0`;
  if (isCreatorMarketplaceCatalogSort(input.sort)) {
    if (!input.catalogPricePolicy) throw new Error("creator_marketplace_price_policy_missing");
    const metrics = buildCreatorMarketplaceCatalogMetricsSql({
      publisherId: creatorMarketplaceResources.publisherId,
      packageId: creatorMarketplaceResources.packageId,
    }, input.catalogPricePolicy);
    sortValue = input.sort === "reviewCount"
      ? metrics.reviewCount
      : input.sort === "helpfulCount" ? metrics.helpfulCount : metrics.priceKrw;
  }
  return { sortValue, ...buildCreatorMarketplaceListOrder(input, sortValue) };
}
