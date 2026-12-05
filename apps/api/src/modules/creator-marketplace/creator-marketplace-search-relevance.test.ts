import { describe, expect, it } from "vitest";

import {
  compareListCandidates,
  starterListCandidates,
  starterRelevanceScore,
} from "./creator-marketplace-list-helpers";
import { buildMarketplaceSearchSqlCondition } from "./creator-marketplace.repository-filters";

describe("creator-marketplace server hybrid search & relevance ranking", () => {
  it("matches multi-token Korean/English synonyms, Choseong, and -exclude tokens in starterListCandidates", () => {
    const hanok = starterListCandidates({
      search: "hanok",
      sort: "relevance",
    });
    expect(hanok.length).toBeGreaterThanOrEqual(1);
    expect(hanok.some((c) => c.record.packageId === "official/3d-preset/joseon-hanok-room")).toBe(true);

    const choseong = starterListCandidates({
      search: "ㅈㅈㅅ",
      sort: "relevance",
    });
    expect(choseong.some((c) => c.record.packageId === "official/brush/action-speedlines-dynamic")).toBe(true);

    const excluded = starterListCandidates({
      search: "로판 -드레스",
      sort: "relevance",
    });
    expect(excluded.length).toBeGreaterThanOrEqual(1);
    expect(excluded.every((c) => !c.record.name.includes("드레스") && !c.record.tags.includes("드레스"))).toBe(true);
  });

  it("orders exact/title matches ahead of partial/synonym matches under compareListCandidates", () => {
    const candidates = starterListCandidates({
      search: "리얼 G펜",
      sort: "relevance",
    });
    candidates.sort((a, b) => compareListCandidates(a, b, "relevance"));
    expect(candidates[0]?.record.packageId).toBe("official/brush/pro-real-g-pen");
    expect(starterRelevanceScore(candidates[0]!.record, "리얼 G펜")).toBeGreaterThan(400);
  });

  it("builds pg_trgm-compatible SQL conditions for multi-token synonyms and -exclude filters", () => {
    expect(buildMarketplaceSearchSqlCondition("   ")).toBeNull();
    expect(buildMarketplaceSearchSqlCondition("로판 드레스 -사이버펑크")).not.toBeNull();
  });
});
