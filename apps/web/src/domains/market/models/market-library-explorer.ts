import type { CreatorMarketplaceCloudLibraryItem } from "@/shared/lib/creator-marketplace-cloud-library-contract";
import type { CreatorMarketplaceResourceKind } from "@/shared/lib/creator-marketplace-resource-contract";

import { MARKET_KINDS, marketKindMeta } from "./market-kind";
import {
  expandMarketSearchTerm,
  extractMarketChoseong,
  isMarketChoseongToken,
} from "./market-search-operators";

export type MarketLibraryStatus = "all" | "available" | "updates" | "unconfirmed" | "unavailable";
export type MarketLibrarySort = "recent" | "oldest" | "name" | "package";
export interface MarketLibraryFilters {
  readonly search: string;
  readonly kind: "all" | CreatorMarketplaceResourceKind;
  readonly status: MarketLibraryStatus;
  readonly sort: MarketLibrarySort;
}
export const DEFAULT_LIBRARY_FILTERS: MarketLibraryFilters = {
  search: "", kind: "all", status: "all", sort: "recent",
};
export const MARKET_LIBRARY_STATUSES: readonly { value: MarketLibraryStatus; label: string; english: string }[] = [
  { value: "all", label: "전체 상태", english: "All statuses" },
  { value: "available", label: "현재 공개 중", english: "Currently listed" },
  { value: "updates", label: "계정 이력상 업데이트", english: "Updates in account history" },
  { value: "unconfirmed", label: "계정 설치 이력 없음", english: "No account install history" },
  { value: "unavailable", label: "현재 공개 안 됨", english: "Not currently listed" },
];

function normalize(value: string): string {
  return value.normalize("NFKC").toLocaleLowerCase("ko-KR");
}

export function matchesLibraryStatus(item: CreatorMarketplaceCloudLibraryItem, status: MarketLibraryStatus): boolean {
  if (status === "all") return true;
  if (status === "unavailable") return item.catalog.state === "unavailable";
  if (item.catalog.state !== "available") return false;
  if (status === "available") return true;
  if (status === "unconfirmed") return item.confirmation.state === "none";
  return item.confirmation.state === "confirmed" && item.updateState === "account-confirmed-update-available";
}

export function exploreMarketLibrary(
  items: readonly CreatorMarketplaceCloudLibraryItem[],
  filters: MarketLibraryFilters,
): CreatorMarketplaceCloudLibraryItem[] {
  const rawTokens = filters.search.trim().split(/\s+/u).filter(Boolean).map((token) => {
    const positive = token.replace(/^[-!#]/u, "");
    return isMarketChoseongToken(positive) ? token : normalize(token);
  });
  let inlineKind: CreatorMarketplaceResourceKind | null = null;
  let versionPrefix: string | null = null;
  const includeTerms: string[] = [];
  const excludeTerms: string[] = [];

  for (const tok of rawTokens) {
    if ((tok.startsWith("-") || tok.startsWith("!")) && tok.length > 1) {
      excludeTerms.push(tok.slice(1));
      continue;
    }
    if ((tok.startsWith("kind:") || tok.startsWith("type:") || tok.startsWith("종류:")) && tok.includes(":")) {
      const val = tok.slice(tok.indexOf(":") + 1);
      const found = MARKET_KINDS.find(
        (entry) => entry.kind === val || normalize(entry.label) === val || normalize(entry.english) === val,
      );
      if (found) {
        inlineKind = found.kind;
        continue;
      }
    }
    if ((tok.startsWith("v:") || tok.startsWith("ver:")) && tok.includes(":")) {
      versionPrefix = tok.slice(tok.indexOf(":") + 1).replace(/^v/u, "");
      continue;
    }
    includeTerms.push(tok.replace(/^#/u, ""));
  }

  const effectiveKind = inlineKind ?? filters.kind;

  return items.filter((item) => {
    if (effectiveKind !== "all" && item.kind !== effectiveKind) return false;
    if (!matchesLibraryStatus(item, filters.status)) return false;
    if (versionPrefix) {
      const addedVer = item.addedFrom.resourceVersion.toLowerCase();
      const headVer = item.catalog.state === "available" ? item.catalog.head.resourceVersion.toLowerCase() : "";
      if (!addedVer.startsWith(versionPrefix) && !headVer.startsWith(versionPrefix)) return false;
    }
    const contentText = normalize([
      item.name, item.packageId,
      item.addedFrom.resourceVersion,
      item.catalog.state === "available" ? `${item.catalog.head.name} ${item.catalog.head.resourceVersion}` : "",
    ].join(" "));
    const kind = marketKindMeta(item.kind);
    const text = `${contentText} ${normalize(kind.label)} ${normalize(kind.english)}`;
    const choseongText = extractMarketChoseong(item.name).replace(/\s+/gu, "");

    for (const ex of excludeTerms) {
      if (text.includes(ex)) return false;
      if (isMarketChoseongToken(ex) && choseongText.includes(ex)) return false;
    }

    return includeTerms.every((term) => {
      if (text.includes(term)) return true;
      if (isMarketChoseongToken(term) && choseongText.includes(term)) return true;
      return expandMarketSearchTerm(term).some((syn) => contentText.includes(syn));
    });
  }).sort((left, right) => {
    const difference = filters.sort === "name"
      ? left.name.localeCompare(right.name, "ko", { numeric: true, sensitivity: "base" })
      : filters.sort === "package"
        ? left.packageId.localeCompare(right.packageId, "en", { numeric: true, sensitivity: "base" })
        : (Date.parse(left.addedAt) - Date.parse(right.addedAt)) * (filters.sort === "recent" ? -1 : 1);
    return difference || left.id.localeCompare(right.id);
  });
}

export function hasLibraryFilters(filters: MarketLibraryFilters): boolean {
  return Boolean(filters.search.trim() || filters.kind !== "all" || filters.status !== "all");
}
