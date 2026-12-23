import { CREATOR_MARKETPLACE_CC0_STARTER_RECORDS } from "@toonstudio/contracts/creator-marketplace-cc0-starter.generated";
import { CREATOR_MARKETPLACE_PROCEDURAL_RECIPES } from "@toonstudio/contracts/creator-marketplace-procedural-recipes";
import { describe, expect, it } from "vitest";

import {
  CREATOR_MARKETPLACE_RESOURCE_KINDS,
  CreatorMarketplaceResourceRecordSchema,
} from "./creator-marketplace-resource-contract";
import { CREATOR_MARKETPLACE_GPT25_STARTER_RECORDS } from "@toonstudio/contracts/creator-marketplace-gpt25-starter.generated";
import {
  CREATOR_MARKETPLACE_STARTER_RECORDS,
  computeMarketplaceRelevanceScore,
  extractMarketplaceChoseong,
  filterStarterMarketplaceResources,
  findStarterMarketplaceResourceById,
  matchesMarketplaceSearchQuery,
} from "./creator-marketplace-starter-catalog";

describe("creator-marketplace-starter-catalog", () => {
  it("provides valid starter records that satisfy the strict marketplace record schema", () => {
    expect(CREATOR_MARKETPLACE_STARTER_RECORDS.length).toBeGreaterThanOrEqual(10);
    for (const record of CREATOR_MARKETPLACE_STARTER_RECORDS) {
      expect(() => CreatorMarketplaceResourceRecordSchema.parse(record)).not.toThrow();
    }
  });

  it("covers every single supported resource kind including 3d-asset", () => {
    const coveredKinds = new Set(CREATOR_MARKETPLACE_STARTER_RECORDS.map((r) => r.kind));
    for (const kind of CREATOR_MARKETPLACE_RESOURCE_KINDS) {
      expect(coveredKinds.has(kind)).toBe(true);
    }
  });

  it("filters starter resources by kind, tag, search, and license", () => {
    const assets3d = filterStarterMarketplaceResources({ kind: "3d-asset" });
    expect(assets3d.items.length).toBeGreaterThanOrEqual(2);
    expect(assets3d.items.every((r) => r.kind === "3d-asset")).toBe(true);

    const searched = filterStarterMarketplaceResources({ search: "교실" });
    expect(searched.items.length).toBeGreaterThanOrEqual(1);

    const tagFiltered = filterStarterMarketplaceResources({ tag: "3D" });
    expect(tagFiltered.items.length).toBeGreaterThanOrEqual(2);
  });

  it("ships a diversified reviewed CC0 visual library before example-only fallback records", () => {
    const licensed = CREATOR_MARKETPLACE_STARTER_RECORDS.filter((record) => record.license === "cc0-1.0");
    const cc0 = licensed.filter((record) => record.kind !== "3d-preset");
    expect(cc0.length).toBeGreaterThanOrEqual(100);
    expect(new Set(cc0.map((record) => record.id))).toEqual(new Set(CREATOR_MARKETPLACE_CC0_STARTER_RECORDS.map((record) => record.id)));
    expect(cc0.filter((record) => record.kind === "3d-asset")).toHaveLength(50);
    expect(new Set(cc0.map((record) => record.kind))).toEqual(new Set(["asset", "3d-asset"]));
    expect(cc0.some((record) => record.tags.includes("배경"))).toBe(true);
    expect(cc0.some((record) => record.tags.includes("2D 소품"))).toBe(true);
    expect(cc0.some((record) => record.tags.includes("3D PBR"))).toBe(true);
    expect(cc0.some((record) => record.tags.includes("재질"))).toBe(true);
    expect(cc0.some((record) => record.tags.includes("연출 효과"))).toBe(true);
    const firstPage = filterStarterMarketplaceResources({ limit: 24 }).items;
    expect(firstPage.filter((record) => record.license === "cc0-1.0")).toHaveLength(24);
    for (const tag of ["배경", "2D 소품", "3D PBR", "재질", "연출 효과"]) {
      expect(firstPage.some((record) => record.tags.includes(tag))).toBe(true);
    }
  });

  it("기존 CC0 소재와 별도로 승인된 장면 프리셋 17종만 중복 없이 공개한다", () => {
    const licensed = CREATOR_MARKETPLACE_STARTER_RECORDS.filter((record) => record.license === "cc0-1.0");
    const presets = licensed.filter((record) => record.kind === "3d-preset");
    expect(presets).toHaveLength(17);
    expect(new Set(presets.map((record) => record.id))).toEqual(new Set(CREATOR_MARKETPLACE_PROCEDURAL_RECIPES.map((recipe) => recipe.releaseId)));
    expect(new Set(licensed.map((record) => record.id)).size).toBe(licensed.length);
    expect(new Set(licensed.map((record) => record.packageId)).size).toBe(licensed.length);
    for (const record of presets) {
      expect(record.access).toBe("free");
      expect(record.entries).toHaveLength(1);
      expect(record.entries[0]?.delivery.mode).toBe("procedural-recipe");
    }
  });

  it("publishes every reviewed GPT25 background as a first-party AI asset", () => {
    expect(CREATOR_MARKETPLACE_GPT25_STARTER_RECORDS).toHaveLength(20);
    expect(new Set(CREATOR_MARKETPLACE_GPT25_STARTER_RECORDS.map((record) => record.packageId)).size).toBe(20);
    for (const record of CREATOR_MARKETPLACE_GPT25_STARTER_RECORDS) {
      expect(record.kind).toBe("asset");
      expect(record.license).toBe("toonspectrum-standard");
      expect(record.containsAi).toBe(true);
      expect(record.tags).not.toEqual(expect.arrayContaining(["낮", "밤", "노을", "새벽", "흐림", "눈", "안개", "맑음", "비", "야간"]));
      expect(record.provenance).toEqual({ origin: "original", authoredByPublisher: true });
      expect(record.entries).toHaveLength(1);
      const [entry] = record.entries;
      expect(entry?.delivery.mode).toBe("builtin-ref");
      if (entry?.delivery.mode === "builtin-ref") {
        expect(entry.delivery.runtimeRef).toMatch(/^studio-asset:gpt25\/webtoon-/u);
      }
    }
  });

  it("finds starter resource by ID", () => {
    const first = CREATOR_MARKETPLACE_STARTER_RECORDS[0]!;
    const found = findStarterMarketplaceResourceById(first.id);
    expect(found).toEqual(first);
    expect(findStarterMarketplaceResourceById("00000000-0000-0000-0000-000000000000")).toBeNull();
  });

  it("supports Korean-English synonyms, Choseong, multi-token AND, -exclude, and relevance sorting", () => {
    expect(extractMarketplaceChoseong("황실 티룸")).toBe("ㅎㅅ ㅌㄹ");

    // English synonym 'classroom' matches Korean '교실' starter records
    const classroom = filterStarterMarketplaceResources({ search: "classroom", sort: "relevance" });
    expect(classroom.items.length).toBeGreaterThanOrEqual(1);
    expect(classroom.items.some((r) => r.tags.includes("교실") || r.name.includes("교실"))).toBe(true);

    // Choseong 'ㄹㅍ' matches 로판 starter records
    const rofanChoseong = filterStarterMarketplaceResources({ search: "ㄹㅍ", sort: "relevance" });
    expect(rofanChoseong.items.length).toBeGreaterThanOrEqual(2);

    // Multi-token + negative '-팔레트' excludes palette items
    const rofanNoPalette = filterStarterMarketplaceResources({ search: "로판 -팔레트", limit: 48 });
    expect(rofanNoPalette.items.length).toBeGreaterThanOrEqual(1);
    expect(rofanNoPalette.items.every((r) => r.kind !== "palette")).toBe(true);

    // Relevance sort orders higher-scoring items first
    const ranked = filterStarterMarketplaceResources({ search: "리얼 G펜", sort: "relevance" });
    expect(ranked.items[0]?.packageId).toBe("official/brush/pro-real-g-pen");
    if (ranked.items.length >= 2) {
      expect(
        computeMarketplaceRelevanceScore(ranked.items[0]!, "리얼 G펜"),
      ).toBeGreaterThanOrEqual(
        computeMarketplaceRelevanceScore(ranked.items[1]!, "리얼 G펜"),
      );
    }
    expect(matchesMarketplaceSearchQuery(ranked.items[0]!, "gpen -배경")).toBe(true);
  });
});
