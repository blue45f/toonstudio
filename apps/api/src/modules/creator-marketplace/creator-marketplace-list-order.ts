import { asc, desc, eq, gt, lt, sql, type SQL } from "drizzle-orm";
import { isCreatorMarketplaceCatalogSort } from "@toonstudio/contracts/creator-marketplace-resource-sorting";

import { creatorMarketplaceResources } from "../../platform/database/creator-marketplace-resource.schema";
import { isCreatorMarketplaceNameSort } from "./creator-marketplace-name-order";
import { escapeLikePattern, newestCursorBoundary } from "./creator-marketplace.repository-filters";
import type { CreatorMarketplaceResourceListInput } from "./creator-marketplace.repository-contract";

function relevanceScoreExpression(search: string): SQL<number> {
  const escaped = escapeLikePattern(search);
  const containsPattern = `%${escaped}%`;
  const prefixPattern = `${escaped}%`;
  return sql<number>`(
    case when lower(${creatorMarketplaceResources.name}) = lower(${search}) then 1200 else 0 end
    + case when lower(${creatorMarketplaceResources.packageId}) = lower(${search}) then 1000 else 0 end
    + case when exists (
        select 1
        from jsonb_array_elements_text(${creatorMarketplaceResources.tags}) as market_tag(value)
        where lower(market_tag.value) = lower(${search})
      ) then 800 else 0 end
    + case when lower(${creatorMarketplaceResources.name}) like lower(${prefixPattern}) escape '\\' then 600 else 0 end
    + case when lower(${creatorMarketplaceResources.packageId}) like lower(${prefixPattern}) escape '\\' then 500 else 0 end
    + case when lower(${creatorMarketplaceResources.name}) like lower(${containsPattern}) escape '\\' then 400 else 0 end
    + case when lower(${creatorMarketplaceResources.packageId}) like lower(${containsPattern}) escape '\\' then 300 else 0 end
    + case when lower(${creatorMarketplaceResources.description}) like lower(${containsPattern}) escape '\\' then 160 else 0 end
    + case when lower(${creatorMarketplaceResources.tags}::text) like lower(${containsPattern}) escape '\\' then 80 else 0 end
  )`;
}

/** 공개 목록과 판매자 목록에 같은 정렬·키셋 경계를 적용한다. */
export function buildCreatorMarketplaceListOrder(
  input: Pick<CreatorMarketplaceResourceListInput, "sort" | "search" | "cursor">,
  sortValue?: SQL<number>,
): { relevanceScore: SQL<number>; orderBy: SQL[]; cursorBoundary: SQL | undefined } {
  if (input.cursor && input.cursor.sort !== input.sort) {
    throw new Error("creator_marketplace_cursor_sort_mismatch");
  }
  if (isCreatorMarketplaceCatalogSort(input.sort) && !sortValue) {
    throw new Error("creator_marketplace_catalog_value_missing");
  }
  let relevanceScore = sql<number>`0`;
  if (input.sort === "relevance") {
    if (!input.search) throw new Error("creator_marketplace_relevance_requires_search");
    relevanceScore = relevanceScoreExpression(input.search);
  }
  // DB 기본 언어 설정과 무관하게 기본 소재의 UTF-8 비교와 일치시킨다.
  const nameKey = sql<string>`translate(
    ${creatorMarketplaceResources.name},
    'ABCDEFGHIJKLMNOPQRSTUVWXYZ', 'abcdefghijklmnopqrstuvwxyz'
  ) collate "C"`;
  const orderBy = [
    desc(creatorMarketplaceResources.createdAt),
    desc(creatorMarketplaceResources.id),
  ];
  if (input.sort === "relevance") orderBy.unshift(desc(relevanceScore));
  if (isCreatorMarketplaceCatalogSort(input.sort) && sortValue) {
    orderBy.unshift(input.sort === "priceAsc" ? asc(sortValue) : desc(sortValue));
  }
  if (isCreatorMarketplaceNameSort(input.sort)) {
    orderBy.unshift(input.sort === "nameAsc" ? asc(nameKey) : desc(nameKey));
  }
  let cursorBoundary: SQL | undefined;
  const cursor = input.cursor;
  if (cursor) {
    const newestBoundary = newestCursorBoundary(cursor.createdAt, cursor.id);
    if (cursor.sort === "relevance") {
      cursorBoundary = sql`(
        ${lt(relevanceScore, cursor.relevanceScore)}
        or (${eq(relevanceScore, cursor.relevanceScore)} and ${newestBoundary})
      )`;
    } else if (cursor.sort === "priceAsc" || cursor.sort === "priceDesc"
      || cursor.sort === "reviewCount" || cursor.sort === "helpfulCount") {
      if (!sortValue) throw new Error("creator_marketplace_catalog_value_missing");
      const numericBoundary = cursor.sort === "priceAsc"
        ? gt(sortValue, cursor.sortValue)
        : lt(sortValue, cursor.sortValue);
      cursorBoundary = sql`(
        ${numericBoundary}
        or (${eq(sortValue, cursor.sortValue)} and ${newestBoundary})
      )`;
    } else if (cursor.sort === "nameAsc" || cursor.sort === "nameDesc") {
      const nameBoundary = cursor.sort === "nameAsc"
        ? gt(nameKey, cursor.nameKey)
        : lt(nameKey, cursor.nameKey);
      cursorBoundary = sql`(
        ${nameBoundary}
        or (${eq(nameKey, cursor.nameKey)} and ${newestBoundary})
      )`;
    } else {
      cursorBoundary = newestBoundary;
    }
  }
  return { relevanceScore, orderBy, cursorBoundary };
}
