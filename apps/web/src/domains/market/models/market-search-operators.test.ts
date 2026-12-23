import { describe, expect, it } from "vitest";

import {
  buildMarketEmptyRecoveryActions,
  expandMarketSearchTerm,
  extractMarketChoseong,
  extractMarketInlineOperators,
  filterVisibleMarketResources,
  isMarketChoseongToken,
  serializeExcludeTerms,
} from "./market-search-operators";
import { parseMarketBrowseQuery } from "./market-query";
import { createMarketComparisonRows, summarizeMarketComparison } from "./market-comparison";

import { CREATOR_MARKETPLACE_STARTER_RECORDS } from "@/shared/lib/creator-marketplace-starter-catalog";

describe("market-search-operators & market-query & market-comparison", () => {
  it("extracts inline operators (tag:, #tag, kind:, license:, engine:, noai, commercial:, hide:acquired, -exclude)", () => {
    const parsed = extractMarketInlineOperators(
      "고딕 성당 #로판 kind:3d-asset license:cc0 engine:three noai 상업:허용 hide:acquired -공포 !폐허",
    );
    expect(parsed.cleanSearch).toBe("고딕 성당");
    expect(parsed.hasInlineOperators).toBe(true);
    expect(parsed.patch).toEqual({
      tag: "로판",
      kind: "3d-asset",
      license: "cc0-1.0",
      engine: "three",
      containsAi: "false",
      commercial: "true",
      hideAcquired: "true",
      exclude: "공포,폐허",
    });
    expect(parsed.addedExcludeTerms).toEqual(["공포", "폐허"]);
  });

  it("extracts standalone commercial token", () => {
    const parsed = extractMarketInlineOperators("배경 commercial");
    expect(parsed.cleanSearch).toBe("배경");
    expect(parsed.hasInlineOperators).toBe(true);
    expect(parsed.patch).toEqual({ commercial: "true" });
  });

  it("handles Korean Choseong extraction and bidirectional webtoon synonyms", () => {
    expect(extractMarketChoseong("로판 황실 드레스")).toBe("ㄹㅍ ㅎㅅ ㄷㄹㅅ");
    expect(isMarketChoseongToken("ㄹㅍ")).toBe(true);
    expect(isMarketChoseongToken("로판")).toBe(false);
    expect(expandMarketSearchTerm("로판")).toEqual(
      expect.arrayContaining(["로판", "황실", "rofan", "palace"]),
    );
  });

  it("parses exclude and hideAcquired from URL query params and filters visible resources", () => {
    const queryState = parseMarketBrowseQuery(
      new URLSearchParams("q=배경&exclude=사이버펑크,네온&hideAcquired=true"),
    );
    expect(queryState.values.excludeTerms).toEqual(["사이버펑크", "네온"]);
    expect(queryState.values.hideAcquired).toBe(true);
    expect(serializeExcludeTerms(["  -네온 ", "사이버펑크", "네온"])).toBe("네온,사이버펑크");

    const sample = CREATOR_MARKETPLACE_STARTER_RECORDS.slice(0, 8);
    const acquiredId = sample[0]!.id;
    const filtered = filterVisibleMarketResources(sample, {
      excludeTerms: [sample[1]!.tags[0] ?? "none"],
      hideAcquired: true,
      isAcquired: (id) => id === acquiredId,
    });
    expect(filtered.some((item) => item.id === acquiredId)).toBe(false);
    expect(filtered.some((item) => item.id === sample[1]!.id)).toBe(false);
  });

  it("builds prioritized empty-state recovery actions and enriched comparison metrics", () => {
    const queryState = parseMarketBrowseQuery(
      new URLSearchParams("tag=로판&engine=webgpu&exclude=호러&hideAcquired=true"),
    );
    const actions = buildMarketEmptyRecoveryActions(queryState.values);
    expect(actions.map((a) => a.id)).toEqual([
      "relax-exclude",
      "relax-hide-acquired",
      "relax-tag",
      "relax-engine",
    ]);

    const pair = CREATOR_MARKETPLACE_STARTER_RECORDS.slice(0, 2);
    const rows = createMarketComparisonRows(pair);
    expect(rows.some((r) => r.key === "commercial-rights")).toBe(true);
    expect(rows.some((r) => r.key === "entry-density")).toBe(true);

    const summary = summarizeMarketComparison(pair);
    expect(summary.noAiCount + summary.aiIncludedCount).toBe(pair.length);
    expect(summary.commercialReadyCount).toBeGreaterThanOrEqual(0);
    expect(summary.lightestRecordId).toBeTruthy();
  });
});
