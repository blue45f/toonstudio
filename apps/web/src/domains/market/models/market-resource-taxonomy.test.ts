import { describe, expect, it } from "vitest";
import { buildCreatorMarketplaceProceduralRecord, CREATOR_MARKETPLACE_PROCEDURAL_RECIPES } from "@toonstudio/contracts/creator-marketplace-procedural-recipes";

import {
  MARKET_RESOURCE_FAMILIES,
  marketResourceBrowseHref,
} from "./market-resource-taxonomy";

describe("market-resource-taxonomy", () => {
  it("포즈·공간·씬 링크는 실제 인계 가능한 자산만 포함한다", () => {
    const family = MARKET_RESOURCE_FAMILIES.find((entry) => entry.id === "3d")!;
    for (const [category, count] of [["pose", 8], ["space", 8], ["scene", 1]] as const) {
      const subcategory = family.subcategories.find((entry) => entry.id === category)!;
      const matching = CREATOR_MARKETPLACE_PROCEDURAL_RECIPES.map(buildCreatorMarketplaceProceduralRecord)
        .filter((record) => record.kind === subcategory.kind && record.tags.includes(subcategory.tag!));
      expect(matching).toHaveLength(count);
      const href = new URL(marketResourceBrowseHref(subcategory), "https://example.test");
      expect(href.searchParams.get("kind")).toBe("3d-preset");
      expect(href.searchParams.get("tag")).toBe(subcategory.tag);
    }
  });
  it("does not deep-link template niches that the public catalog cannot fill", () => {
    const templates = MARKET_RESOURCE_FAMILIES.find((family) => family.id === "template");
    expect(templates).toBeDefined();
    for (const subcategory of templates!.subcategories) {
      expect(subcategory.kind).toBe("template");
      expect(subcategory.tag).toBeUndefined();
      expect(marketResourceBrowseHref(subcategory)).toBe("/market/browse?kind=template");
      expect(subcategory.tag).not.toBe("회차");
    }
  });

  it("keeps 2d/3d discovery on tags present in the live public catalog", () => {
    const twoD = MARKET_RESOURCE_FAMILIES.find((family) => family.id === "2d")!;
    const threeD = MARKET_RESOURCE_FAMILIES.find((family) => family.id === "3d")!;
    const twoDTags = twoD.subcategories.map((item) => item.tag).filter(Boolean);
    const threeDTags = threeD.subcategories.map((item) => item.tag).filter(Boolean);
    expect(twoDTags).toEqual(expect.arrayContaining(["배경", "소품", "학교"]));
    expect(threeDTags).toEqual(expect.arrayContaining(["소품", "3D"]));
    expect(twoDTags).not.toContain("오버레이");
    expect(threeDTags).not.toContain("인체");
  });

  it("uses warm/neutral non-violet accent hues across all market families", () => {
    for (const family of MARKET_RESOURCE_FAMILIES) {
      expect(family.accentHue < 265 || family.accentHue > 335).toBe(true);
    }
  });
});
