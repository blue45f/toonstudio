import {
  materialUsageStats,
  sortMaterialsByFrequency,
  sortMaterialsByRecent,
  type MaterialUsageLedger,
} from "../workspace/material-usage";
import { studioAssetUseId } from "./asset-usage";

import type { StudioAsset } from "./asset-library";
import type { SharedAssetCatalogItem } from "@/platform/creator-client";

export type StudioAssetSortOrder = "newest" | "recent" | "frequency" | "popular" | "name" | "size";

interface SortableAsset {
  readonly id: string;
  readonly name: string;
  readonly width: number;
  readonly height: number;
}

function namedLike<T extends SortableAsset>(assets: readonly T[], search: string): T[] {
  const query = search.trim().toLowerCase();
  return assets.filter((asset) => !query || asset.name.toLowerCase().includes(query));
}

function byNameOrSize(sortOrder: "name" | "size"): (left: SortableAsset, right: SortableAsset) => number {
  return sortOrder === "name"
    ? (left, right) => left.name.localeCompare(right.name, "ko", { sensitivity: "base" })
    : (left, right) => right.width * right.height - left.width * left.height;
}

/** 내 소재에는 내려받은 횟수가 없어 «인기순»을 고를 수 없다. 공유 소재에서 골라 둔 채 넘어오면 최신순으로 보인다. */
export function studioLocalAssetSortOrder(sortOrder: StudioAssetSortOrder): Exclude<StudioAssetSortOrder, "popular"> {
  return sortOrder === "popular" ? "newest" : sortOrder;
}

/**
 * 공유 소재는 서버가 준 만큼만 들고 있고 서버는 이 기기의 사용 기록을 모른다. 들고 있는 것만 기록순으로 늘어놓으면 자주 쓰는 소재가 목록에서
 * 빠진 채 순서만 바뀌므로, 사용 기록으로는 줄 세우지 않는다. 내 소재에서 골라 둔 채 넘어오면 최신순으로 보인다.
 */
export function studioSharedAssetSortOrder(sortOrder: StudioAssetSortOrder): Exclude<StudioAssetSortOrder, "recent" | "frequency"> {
  return sortOrder === "recent" || sortOrder === "frequency" ? "newest" : sortOrder;
}

export function sortStudioLocalAssets(
  assets: readonly StudioAsset[],
  query: string,
  sortOrder: StudioAssetSortOrder,
  usage: MaterialUsageLedger,
): StudioAsset[] {
  const found = namedLike(assets, query), order = studioLocalAssetSortOrder(sortOrder);
  const newestFirst = (left: StudioAsset, right: StudioAsset) => right.createdAt - left.createdAt;
  if (order === "name" || order === "size") return found.sort(byNameOrSize(order));
  if (order === "newest") return found.sort(newestFirst);
  const useIdOf = (asset: StudioAsset) => studioAssetUseId(asset.id);
  const stats = materialUsageStats(usage);
  const sortUsed = order === "recent" ? sortMaterialsByRecent : sortMaterialsByFrequency;
  // 넣은 적 없는 소재끼리는 기록으로 순서를 정할 수 없어 등록순으로 뒤에 둔다.
  return [
    ...sortUsed(found.filter((asset) => stats.has(useIdOf(asset))), usage, useIdOf),
    ...found.filter((asset) => !stats.has(useIdOf(asset))).sort(newestFirst),
  ];
}

export function sortStudioSharedAssets(
  assets: readonly SharedAssetCatalogItem[],
  query: string,
  sortOrder: StudioAssetSortOrder,
): SharedAssetCatalogItem[] {
  const found = namedLike(assets, query), order = studioSharedAssetSortOrder(sortOrder);
  if (order === "name" || order === "size") return found.sort(byNameOrSize(order));
  return order === "popular"
    ? found.sort((left, right) => right.downloads - left.downloads)
    : found.sort((left, right) => new Date(right.createdAt).getTime() - new Date(left.createdAt).getTime());
}
