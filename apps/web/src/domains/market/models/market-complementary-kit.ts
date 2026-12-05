import { expandMarketSearchTerm } from "./market-search-operators";

import type {
  CreatorMarketplaceResourceKind,
  CreatorMarketplaceResourceRecord,
} from "@/shared/lib/creator-marketplace-resource-contract";

export type MarketProductionStageSlot = "stage-space" | "line-brush" | "color-mood" | "layout-template";

export interface MarketComplementaryKitSummary {
  readonly companions: readonly CreatorMarketplaceResourceRecord[];
  readonly coveredSlots: readonly MarketProductionStageSlot[];
  readonly readinessPercent: number;
  readonly totalManifestBytes: number;
  readonly allCommercialSafe: boolean;
}

export function stageSlotForKind(kind: CreatorMarketplaceResourceKind): MarketProductionStageSlot {
  if (kind === "3d-asset" || kind === "3d-preset" || kind === "asset") return "stage-space";
  if (kind === "brush") return "line-brush";
  if (kind === "palette" || kind === "filter") return "color-mood";
  return "layout-template";
}

function expandedTagSet(record: CreatorMarketplaceResourceRecord): Set<string> {
  const out = new Set<string>();
  for (const tag of record.tags) {
    for (const syn of expandMarketSearchTerm(tag)) out.add(syn);
  }
  return out;
}

export function scoreComplementarySceneKit(
  target: CreatorMarketplaceResourceRecord,
  candidates: readonly CreatorMarketplaceResourceRecord[],
  limit = 4,
): MarketComplementaryKitSummary {
  const targetSlot = stageSlotForKind(target.kind);
  const targetTags = expandedTagSet(target);
  const targetEngines = new Set(target.compatibility.engines);

  const scored = candidates
    .filter((item) => item.id !== target.id && item.kind !== target.kind)
    .map((candidate) => {
      let score = 0;
      const candSlot = stageSlotForKind(candidate.kind);
      if (candSlot !== targetSlot) score += 35;

      const candTags = expandedTagSet(candidate);
      let sharedTags = 0;
      for (const t of candTags) {
        if (targetTags.has(t)) sharedTags += 1;
      }
      score += Math.min(sharedTags * 18, 72);
      score += candidate.compatibility.engines.filter((e) => targetEngines.has(e)).length * 10;
      if (candidate.license !== "cc-by-nc-4.0") score += 12;
      if (!candidate.containsAi) score += 6;
      return { candidate, slot: candSlot, score };
    })
    .filter((entry) => entry.score > 20)
    .sort((a, b) => b.score - a.score || a.candidate.id.localeCompare(b.candidate.id));

  const picked: CreatorMarketplaceResourceRecord[] = [];
  const seenSlots = new Set<MarketProductionStageSlot>([targetSlot]);
  for (const entry of scored) {
    if (picked.length >= limit) break;
    if (!seenSlots.has(entry.slot)) {
      seenSlots.add(entry.slot);
      picked.push(entry.candidate);
    }
  }
  for (const entry of scored) {
    if (picked.length >= limit) break;
    if (!picked.some((p) => p.id === entry.candidate.id)) picked.push(entry.candidate);
  }

  const allItems = [target, ...picked];
  const coveredSlots = [...new Set(allItems.map((item) => stageSlotForKind(item.kind)))];
  return {
    companions: picked,
    coveredSlots,
    readinessPercent: Math.min(100, coveredSlots.length * 25),
    totalManifestBytes: allItems.reduce((sum, item) => sum + item.manifestByteSize, 0),
    allCommercialSafe: allItems.every((item) => item.license !== "cc-by-nc-4.0"),
  };
}
