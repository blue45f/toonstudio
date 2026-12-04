import type { CreatorMarketplaceResourceRecord } from "@/shared/lib/creator-marketplace-resource-contract";

import {
  expandMarketSearchTerm,
  extractMarketChoseong,
  isMarketChoseongToken,
} from "./market-search-operators";

export type MarketDisplaySortMode =
  | "server"
  | "updatedDesc"
  | "nameAsc"
  | "byteSizeAsc"
  | "entriesDesc"
  | "commercialSafeFirst"
  | "relevanceBoost";

function isCommercialAllowedLicense(license: CreatorMarketplaceResourceRecord["license"]): boolean {
  return license !== "cc-by-nc-4.0";
}

function collectExpandedTagSet(tags: readonly string[]): Set<string> {
  const expanded = new Set<string>();
  for (const tag of tags) {
    const normalized = tag.toLocaleLowerCase("ko-KR");
    expanded.add(normalized);
    for (const synonym of expandMarketSearchTerm(normalized)) {
      expanded.add(synonym);
    }
  }
  return expanded;
}

export function scoreSimilarMarketResources(
  target: CreatorMarketplaceResourceRecord,
  candidates: readonly CreatorMarketplaceResourceRecord[],
  limit = 4,
): CreatorMarketplaceResourceRecord[] {
  if (limit <= 0) return [];
  const targetExactTags = new Set(target.tags.map((tag) => tag.toLocaleLowerCase("ko-KR")));
  const targetExpandedTags = collectExpandedTagSet(target.tags);
  const targetEngines = new Set(target.compatibility.engines);
  const targetCommercial = isCommercialAllowedLicense(target.license);

  const scored: Array<{
    readonly record: CreatorMarketplaceResourceRecord;
    readonly score: number;
  }> = [];

  for (const candidate of candidates) {
    if (candidate.id === target.id) continue;
    let score = 0;

    if (candidate.kind === target.kind) {
      score += 40;
    } else if (
      (target.kind === "3d-asset" && candidate.kind === "3d-preset") ||
      (target.kind === "3d-preset" && candidate.kind === "3d-asset") ||
      (target.kind === "palette" && candidate.kind === "filter") ||
      (target.kind === "filter" && candidate.kind === "palette") ||
      (target.kind === "brush" && candidate.kind === "asset") ||
      (target.kind === "asset" && candidate.kind === "brush")
    ) {
      score += 20;
    }

    let exactSharedTags = 0;
    let synonymSharedTags = 0;
    for (const rawTag of candidate.tags) {
      const lowered = rawTag.toLocaleLowerCase("ko-KR");
      if (targetExactTags.has(lowered)) {
        exactSharedTags += 1;
      } else if (targetExpandedTags.has(lowered)) {
        synonymSharedTags += 1;
      }
    }
    score += Math.min(exactSharedTags, 4) * 14;
    score += Math.min(synonymSharedTags, 3) * 7;

    let sharedEngineCount = 0;
    for (const engine of candidate.compatibility.engines) {
      if (targetEngines.has(engine)) {
        sharedEngineCount += 1;
      }
    }
    score += Math.min(sharedEngineCount, 3) * 6;

    if (candidate.containsAi === target.containsAi) {
      score += 8;
    }
    if (isCommercialAllowedLicense(candidate.license) === targetCommercial) {
      score += 8;
    }
    if (candidate.publisher.id !== target.publisher.id) {
      score += 4;
    }

    if (score > 0) {
      scored.push({ record: candidate, score });
    }
  }

  scored.sort((left, right) => {
    if (right.score !== left.score) return right.score - left.score;
    return right.record.updatedAt.localeCompare(left.record.updatedAt);
  });

  return scored.slice(0, limit).map((entry) => entry.record);
}

export function computeClientQueryMatchBoost(
  record: CreatorMarketplaceResourceRecord,
  rawQuery?: string,
): number {
  const cleaned = (rawQuery ?? "").normalize("NFC").trim().toLowerCase();
  if (!cleaned) {
    return (isCommercialAllowedLicense(record.license) ? 6 : 0) + (!record.containsAi ? 4 : 0);
  }

  const tokens = cleaned.split(/\s+/u).filter(Boolean);
  const name = record.name.normalize("NFC").toLowerCase();
  const desc = record.description.normalize("NFC").toLowerCase();
  const tags = record.tags.map((t) => t.normalize("NFC").toLowerCase());
  const nameChoseong = extractMarketChoseong(record.name).replace(/\s+/gu, "");
  const tagChoseong = record.tags.map((t) => extractMarketChoseong(t).replace(/\s+/gu, ""));

  let boost = 0;
  for (const token of tokens) {
    const compact = token.replace(/\s+/gu, "");
    const synonyms = expandMarketSearchTerm(token);
    if (name === token) boost += 60;
    else if (name.startsWith(token)) boost += 40;
    else if (name.includes(token)) boost += 25;
    else if (isMarketChoseongToken(compact) && nameChoseong.includes(compact)) boost += 22;
    else if (synonyms.some((syn) => name.includes(syn))) boost += 18;

    if (tags.some((tag) => tag === token)) boost += 20;
    else if (tags.some((tag) => synonyms.some((syn) => tag.includes(syn)))) boost += 12;
    else if (isMarketChoseongToken(compact) && tagChoseong.some((tc) => tc.includes(compact))) {
      boost += 12;
    }

    if (desc.includes(token) || synonyms.some((syn) => desc.includes(syn))) {
      boost += 6;
    }
  }
  return boost;
}

export function sortMarketResourcesForDisplay(
  items: readonly CreatorMarketplaceResourceRecord[],
  mode: MarketDisplaySortMode,
  searchQuery?: string,
): readonly CreatorMarketplaceResourceRecord[] {
  if (mode === "server" || items.length <= 1) return items;
  const copy = [...items];
  switch (mode) {
    case "updatedDesc":
      return copy.sort((a, b) => (b.updatedAt ?? "").localeCompare(a.updatedAt ?? ""));
    case "nameAsc":
      return copy.sort((a, b) => (a.name ?? "").localeCompare(b.name ?? "", "ko-KR"));
    case "byteSizeAsc":
      return copy.sort((a, b) => (a.manifestByteSize ?? 0) - (b.manifestByteSize ?? 0));
    case "entriesDesc":
      return copy.sort(
        (a, b) => (b.entries?.length ?? 0) - (a.entries?.length ?? 0),
      );
    case "commercialSafeFirst":
      return copy.sort((a, b) => {
        const aRank = (isCommercialAllowedLicense(a.license) ? 2 : 0) + (!a.containsAi ? 1 : 0);
        const bRank = (isCommercialAllowedLicense(b.license) ? 2 : 0) + (!b.containsAi ? 1 : 0);
        if (bRank !== aRank) return bRank - aRank;
        return (b.updatedAt ?? "").localeCompare(a.updatedAt ?? "");
      });
    case "relevanceBoost":
      return copy.sort((a, b) => {
        const diff =
          computeClientQueryMatchBoost(b, searchQuery)
          - computeClientQueryMatchBoost(a, searchQuery);
        if (diff !== 0) return diff;
        return (b.updatedAt ?? "").localeCompare(a.updatedAt ?? "");
      });
  }
}
