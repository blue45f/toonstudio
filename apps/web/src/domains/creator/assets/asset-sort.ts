import {
  materialUsageStats,
  sortMaterialsByFrequency,
  sortMaterialsByRecent,
  type MaterialUsageLedger,
} from "../workspace/material-usage";
import { studioAssetUseId, type StudioAssetUseOrigin } from "./asset-usage";

import type { StudioAsset } from "./asset-library";
import type { SharedAssetCatalogItem } from "@/platform/creator-client";

export type StudioAssetSortOrder = "newest" | "recent" | "frequency" | "popular" | "name" | "size";

interface SortableAsset {
  readonly id: string;
  readonly name: string;
  readonly width: number;
  readonly height: number;
}

interface SortRequest<T> {
  readonly origin: StudioAssetUseOrigin;
  readonly query: string;
  readonly sortOrder: StudioAssetSortOrder;
  readonly usage: MaterialUsageLedger;
  readonly registeredAt: (asset: T) => number;
  readonly popularity: (asset: T) => number;
}

function searchAndSort<T extends SortableAsset>(assets: readonly T[], request: SortRequest<T>): T[] {
  const { origin, sortOrder, usage, registeredAt, popularity } = request;
  const query = request.query.trim().toLowerCase();
  const found = assets.filter((asset) => !query || asset.name.toLowerCase().includes(query));
  const newestFirst = (left: T, right: T) => registeredAt(right) - registeredAt(left);
  if (sortOrder === "recent" || sortOrder === "frequency") {
    const useIdOf = (asset: T) => studioAssetUseId(origin, asset.id);
    const stats = materialUsageStats(usage);
    const sortUsed = sortOrder === "recent" ? sortMaterialsByRecent : sortMaterialsByFrequency;
    // 넣은 적 없는 소재끼리는 기록으로 순서를 정할 수 없어 등록순으로 뒤에 둔다.
    return [
      ...sortUsed(found.filter((asset) => stats.has(useIdOf(asset))), usage, useIdOf),
      ...found.filter((asset) => !stats.has(useIdOf(asset))).sort(newestFirst),
    ];
  }
  if (sortOrder === "newest") return found.sort(newestFirst);
  if (sortOrder === "popular") return found.sort((left, right) => popularity(right) - popularity(left));
  if (sortOrder === "name") {
    return found.sort((left, right) => left.name.localeCompare(right.name, "ko", { sensitivity: "base" }));
  }
  return found.sort((left, right) => right.width * right.height - left.width * left.height);
}

/** 내 소재에는 내려받은 횟수가 없어 «인기순»을 고를 수 없다. 공유 소재에서 골라 둔 채 넘어오면 최신순으로 보인다. */
export function studioLocalAssetSortOrder(sortOrder: StudioAssetSortOrder): StudioAssetSortOrder {
  return sortOrder === "popular" ? "newest" : sortOrder;
}

export function sortStudioLocalAssets(
  assets: readonly StudioAsset[],
  query: string,
  sortOrder: StudioAssetSortOrder,
  usage: MaterialUsageLedger,
): StudioAsset[] {
  return searchAndSort(assets, {
    origin: "local", query, sortOrder: studioLocalAssetSortOrder(sortOrder), usage,
    registeredAt: (asset) => asset.createdAt, popularity: () => 0,
  });
}

export function sortStudioSharedAssets(
  assets: readonly SharedAssetCatalogItem[],
  query: string,
  sortOrder: StudioAssetSortOrder,
  usage: MaterialUsageLedger,
): SharedAssetCatalogItem[] {
  return searchAndSort(assets, {
    origin: "community", query, sortOrder, usage,
    registeredAt: (asset) => new Date(asset.createdAt).getTime(), popularity: (asset) => asset.downloads,
  });
}
