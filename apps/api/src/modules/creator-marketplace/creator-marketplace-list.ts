import { BadRequestException } from "@nestjs/common";

import {
  CreatorMarketplaceOwnedHeadPageSchema,
  CreatorMarketplaceResourceListPageSchema,
} from "@toonstudio/contracts/creator-marketplace-resource-contract";
import {
  isCreatorMarketplaceCatalogSort,
  isCreatorMarketplacePriceSort,
} from "@toonstudio/contracts/creator-marketplace-resource-sorting";
import { cursorQueryHash, encodeCursor, encodeListCursor, parseCursor } from "./creator-marketplace-cursor";
import {
  compareListCandidates,
  isAfterListCursor,
  projectOwnedRelease,
  projectRecord,
  starterListCandidates,
} from "./creator-marketplace-list-helpers";
import {
  creatorMarketplaceCatalogSummary,
  requireCreatorMarketplaceCatalogValue,
} from "./creator-marketplace-catalog-order";
import type {
  CreatorMarketplaceOwnedHeadPage,
  CreatorMarketplaceResourceListPage,
} from "@toonstudio/contracts/creator-marketplace-resource-contract";
import type { CreatorMarketplaceResourceListQueryDto } from "./creator-marketplace.dto";
import type { CreatorMarketplaceResourceRepository } from "./creator-marketplace.repository-contract";

export async function listCreatorMarketplaceResources(
  repository: CreatorMarketplaceResourceRepository,
  query: CreatorMarketplaceResourceListQueryDto,
  options: { publisherId?: string; viewerId?: string } = {}
): Promise<CreatorMarketplaceResourceListPage> {
  const publisherId = options.publisherId ?? query.publisher;
  const sort = query.sort ?? (query.search ? "relevance" : "newest");
  if (sort === "relevance" && !query.search) {
    throw new BadRequestException({
      code: "creator_marketplace_relevance_requires_search",
      message: "관련도순 정렬에는 검색어가 필요해요.",
    });
  }
  // 공식 스타터 카탈로그는 DB가 아니라 contracts 정적 데이터가 정본이다.
  // 상세(getById)와 결제 정책은 이미 스타터를 실물 리소스로 취급하므로,
  // 공개 목록도 같은 필터·정렬·키셋 경계로 스타터를 병합한다.
  // (브라우저 QA R1 실측: 목록만 스타터가 빠져 상세와 비대칭이었다.)
  const starters = starterListCandidates({
    publisherId,
    search: query.search,
    tag: query.tag,
    kind: query.kind,
    license: query.license,
    containsAi: query.containsAi,
    engine: query.engine,
    commercial: query.commercial,
    origin: query.origin,
    sort,
  });
  const context = isCreatorMarketplaceCatalogSort(sort)
    ? await repository.getCatalogSortContext(sort, starters.map(({ record }) => ({
        id: record.id, publisherId: record.publisher.id, packageId: record.packageId,
      })))
    : undefined;
  const queryHash = cursorQueryHash({
    scope: "public-heads",
    pricePolicyKey: context && isCreatorMarketplacePriceSort(sort)
      ? JSON.stringify(context.pricePolicy)
      : undefined,
    publisherId,
    sort,
    search: query.search,
    tag: query.tag,
    kind: query.kind,
    license: query.license,
    containsAi: query.containsAi,
    engine: query.engine,
    commercial: query.commercial,
    origin: query.origin,
  });
  const cursor = parseCursor(query.cursor, sort, queryHash);
  const rows = await repository.list({
    publisherId,
    viewerId: options.viewerId,
    // 병합 정렬의 첫 페이지를 정확히 구성하려면 커서 이후 DB 행을
    // 스타터 후보 수만큼 더 읽어야 한다. 초과분은 hasMore 판정에 쓴다.
    limit: query.limit + starters.length,
    cursor,
    sort,
    catalogPricePolicy: context?.pricePolicy,
    search: query.search,
    tag: query.tag,
    kind: query.kind,
    license: query.license,
    containsAi: query.containsAi,
    engine: query.engine,
    commercial: query.commercial,
    origin: query.origin,
  });
  // 같은 id가 공개 목록에 실릴 수 있는 DB 행으로 있으면 DB 행이 정본이다
  // (getById와 같은 우선순위). 조회 창이 아니라 존재 기준으로 가려야
  // 페이지가 넘어간 뒤 스타터가 되살아나 중복되지 않는다.
  const listedDbIds = new Set(
    (await repository.findListedIds(
      starters.map((candidate) => candidate.record.id)
    )).map((id) => id.toLowerCase())
  );
  const candidates = [
    ...rows.map((row) => ({
      record: projectRecord(row, options.viewerId),
      createdAtMs: row.createdAt.getTime(),
      idKey: row.id.toLowerCase(),
      relevanceScore: row.relevanceScore ?? 0,
      sortValue: context ? requireCreatorMarketplaceCatalogValue(row.sortValue, sort) : undefined,
    })),
    ...starters.filter((candidate) => !listedDbIds.has(candidate.idKey)).map((candidate) => ({
      ...candidate,
      sortValue: context
        ? requireCreatorMarketplaceCatalogValue(context.values.get(candidate.record.id), sort)
        : undefined,
    })),
  ]
    .filter((candidate) => isAfterListCursor(candidate, cursor))
    .sort((a, b) => compareListCandidates(a, b, sort));
  const pageCandidates = candidates.slice(0, query.limit);
  const hasMore = candidates.length > query.limit
    || rows.length > query.limit + starters.length;
  return CreatorMarketplaceResourceListPageSchema.parse({
    items: pageCandidates.map((candidate) => ({
      ...candidate.record,
      ...(context ? {
        catalog: creatorMarketplaceCatalogSummary(candidate.sortValue, sort),
      } : {}),
    })),
    limit: query.limit,
    hasMore,
    nextCursor: hasMore && pageCandidates.length > 0
      ? encodeListCursor(pageCandidates[pageCandidates.length - 1]!, sort, queryHash)
      : null,
  });
}

export async function listOwnedCreatorMarketplaceResources(
  repository: CreatorMarketplaceResourceRepository,
  publisherId: string,
  query: CreatorMarketplaceResourceListQueryDto
): Promise<CreatorMarketplaceOwnedHeadPage> {
  const sort = query.sort ?? (query.search ? "relevance" : "newest");
  if (sort === "relevance" && !query.search) {
    throw new BadRequestException({
      code: "creator_marketplace_relevance_requires_search",
      message: "관련도순 정렬에는 검색어가 필요해요.",
    });
  }
  const context = isCreatorMarketplaceCatalogSort(sort)
    ? await repository.getCatalogSortContext(sort, [])
    : undefined;
  const queryHash = cursorQueryHash({
    scope: "owned-heads",
    pricePolicyKey: context && isCreatorMarketplacePriceSort(sort)
      ? JSON.stringify(context.pricePolicy)
      : undefined,
    publisherId,
    sort,
    search: query.search,
    tag: query.tag,
    kind: query.kind,
    license: query.license,
    containsAi: query.containsAi,
    engine: query.engine,
    commercial: query.commercial,
    origin: query.origin,
  });
  const cursor = parseCursor(query.cursor, sort, queryHash);
  const rows = await repository.listOwnedHeads({
    publisherId,
    limit: query.limit,
    cursor,
    sort,
    catalogPricePolicy: context?.pricePolicy,
    search: query.search,
    tag: query.tag,
    kind: query.kind,
    license: query.license,
    containsAi: query.containsAi,
    engine: query.engine,
    commercial: query.commercial,
    origin: query.origin,
  });
  const hasMore = rows.length > query.limit;
  const pageRows = hasMore ? rows.slice(0, query.limit) : rows;
  return CreatorMarketplaceOwnedHeadPageSchema.parse({
    items: pageRows.map((row) => {
      const release = projectOwnedRelease(row);
      return context ? {
        ...release,
        resource: {
          ...release.resource,
          catalog: creatorMarketplaceCatalogSummary(row.sortValue, sort),
        },
      } : release;
    }),
    limit: query.limit,
    hasMore,
    nextCursor: hasMore && pageRows.length > 0
      ? encodeCursor(pageRows[pageRows.length - 1]!, sort, queryHash)
      : null,
  });
}

