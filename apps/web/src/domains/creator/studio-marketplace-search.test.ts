import { describe, expect, it } from "vitest";

import {
  searchStudioMarketplace,
  type StudioMarketplaceSearchItem,
  type StudioMarketplaceSearchQuery,
} from "./studio-marketplace-search";

const SAMPLE_CATALOG: readonly StudioMarketplaceSearchItem[] = [
  {
    id: "rofan-palace-hall",
    title: "황실 대연회장 3D 배경",
    description: "로맨스 판타지 무도회 장면용 고해상도 성 내부 배경",
    tags: ["로판", "궁전", "3D배경"],
    type: "3d-asset",
    compatibilityTargets: ["three", "webgpu"],
    destinations: ["canvas"],
    priceMinor: 0,
    currency: "KRW",
    rating: 4.9,
    reviewCount: 42,
    qualityScore: 96,
    aiClassification: "none",
    owned: true,
    installed: false,
    saved: true,
    rightsStatus: "allowed",
    updatedAt: "2026-11-20T00:00:00.000Z",
  },
  {
    id: "school-corridor-ai",
    title: "고등학교 석양 복도 배경",
    description: "청춘 학원물 하굣길 연출 배경",
    tags: ["학교", "교실", "석양"],
    type: "asset",
    compatibilityTargets: ["canvas2d"],
    destinations: ["canvas"],
    priceMinor: 1500,
    currency: "KRW",
    rating: 4.2,
    reviewCount: 15,
    qualityScore: 84,
    aiClassification: "assisted",
    owned: false,
    installed: true,
    saved: false,
    rightsStatus: "allowed",
    updatedAt: "2026-11-25T00:00:00.000Z",
  },
  {
    id: "joseon-inn-night",
    title: "조선시대 밤 주막 거리",
    description: "무협·사극 야간 객잔 액션 씬 프리셋",
    tags: ["사극", "주막", "한옥"],
    type: "3d-preset",
    compatibilityTargets: ["three"],
    destinations: ["canvas"],
    priceMinor: 3000,
    currency: "KRW",
    rating: 4.7,
    reviewCount: 28,
    qualityScore: 91,
    aiClassification: "none",
    owned: false,
    installed: false,
    saved: false,
    rightsStatus: "allowed",
    updatedAt: "2026-12-01T00:00:00.000Z",
  },
];

function makeQuery(overrides: Partial<StudioMarketplaceSearchQuery> = {}): StudioMarketplaceSearchQuery {
  return {
    text: "",
    types: [],
    compatibilityTargets: [],
    destinations: [],
    aiClassifications: [],
    minimumPriceMinor: null,
    maximumPriceMinor: null,
    onlyOwned: false,
    onlyInstalled: false,
    onlySaved: false,
    includeBlockedRights: false,
    sort: "relevance",
    limit: 20,
    ...overrides,
  };
}

describe("searchStudioMarketplace", () => {
  it("supports Korean Choseong and domain synonym expansion", () => {
    // 초성 ㅎㅅ -> 황실 대연회장
    const choseongRes = searchStudioMarketplace(SAMPLE_CATALOG, makeQuery({ text: "ㅎㅅ" }));
    expect(choseongRes.hits.map((h) => h.item.id)).toContain("rofan-palace-hall");

    // 동의어 학원 -> 학교/교실/고등학교 매칭
    const synRes = searchStudioMarketplace(SAMPLE_CATALOG, makeQuery({ text: "학원" }));
    expect(synRes.hits.map((h) => h.item.id)).toEqual(["school-corridor-ai"]);
  });

  it("parses inline #tag, -exclude, and noai directives and computes tagFacets", () => {
    const inlineNoAi = searchStudioMarketplace(SAMPLE_CATALOG, makeQuery({ text: "noai -주막" }));
    expect(inlineNoAi.hits.map((h) => h.item.id)).toEqual(["rofan-palace-hall"]);
    expect(inlineNoAi.tagFacets.some((f) => f.value === "로판" && f.count === 1)).toBe(true);

    const inlineTag = searchStudioMarketplace(SAMPLE_CATALOG, makeQuery({ text: "#한옥" }));
    expect(inlineTag.hits.map((h) => h.item.id)).toEqual(["joseon-inn-night"]);
  });

  it("filters by hideOwned, hideInstalled, minimumRating, and explicit excludeTerms", () => {
    const discoveryOnly = searchStudioMarketplace(
      SAMPLE_CATALOG,
      makeQuery({
        hideOwned: true,
        hideInstalled: true,
        minimumRating: 4.5,
      }),
    );
    expect(discoveryOnly.hits.map((h) => h.item.id)).toEqual(["joseon-inn-night"]);

    const excluded = searchStudioMarketplace(
      SAMPLE_CATALOG,
      makeQuery({ excludeTerms: ["석양", "주막"] }),
    );
    expect(excluded.hits.map((h) => h.item.id)).toEqual(["rofan-palace-hall"]);
  });
});
