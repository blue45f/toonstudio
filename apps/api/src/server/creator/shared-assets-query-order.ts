import { asc, desc } from "drizzle-orm";

import { parseCreatorAssetCatalogSort } from "@toonstudio/contracts/creator-asset-contract";

import { creatorAssets } from "../../platform/database";

export function sharedAssetCatalogOrder(value: unknown) {
  const sort = parseCreatorAssetCatalogSort(value);
  // 오프셋 페이지네이션에서 동률 행 순서가 흔들리면 페이지 경계에서 중복·누락이 생기므로
  // 모든 정렬의 마지막 키를 유일한 id로 고정한다.
  return sort === "popular"
      ? [desc(creatorAssets.downloads), desc(creatorAssets.createdAt), desc(creatorAssets.id)]
      : sort === "name"
        ? [asc(creatorAssets.name), desc(creatorAssets.createdAt), desc(creatorAssets.id)]
        : [desc(creatorAssets.createdAt), desc(creatorAssets.id)];
}
