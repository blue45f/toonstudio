import { describe, expect, it } from "vitest";

import { DEFAULT_LIBRARY_FILTERS, exploreMarketLibrary } from "./market-library-explorer";

import type { CreatorMarketplaceCloudLibraryItem } from "@/shared/lib/creator-marketplace-cloud-library-contract";

function makeLibraryItem(
  id: string,
  name: string,
  kind: CreatorMarketplaceCloudLibraryItem["kind"],
  packageId: string,
  version = "1.0.0",
): CreatorMarketplaceCloudLibraryItem {
  return {
    id,
    logicalPackId: `community:${id.padEnd(64, "0").slice(0, 64)}`,
    packageId,
    name,
    kind,
    membership: "active",
    addedAt: "2026-10-01T00:00:00Z",
    archivedAt: null,
    addedFrom: {
      releaseId: "123e4567-e89b-42d3-a456-426614174001",
      resourceVersion: version,
      releaseOrdinal: 1,
      manifestHash: "1".repeat(64),
    },
    confirmation: { state: "none" },
    catalog: {
      state: "available",
      head: {
        id: "123e4567-e89b-42d3-a456-426614174002",
        name,
        kind,
        resourceVersion: version,
        minimumStudioVersion: "0.1.0",
        releaseOrdinal: 1,
        manifestHash: "2".repeat(64),
      },
    },
    updateState: "no-account-confirmation",
  };
}

describe("exploreMarketLibrary hybrid search & sort", () => {
  const sample = [
    makeLibraryItem("1", "황실 로판 티룸 세트", "3d-asset", "z-pack/rofan-room", "2.1.0"),
    makeLibraryItem("2", "리얼 G펜 선화 브러시", "brush", "a-pack/real-gpen", "1.4.0"),
    makeLibraryItem("3", "황실 드레스 레이스 브러시", "brush", "m-pack/rofan-lace", "1.0.0"),
  ];

  it("matches Korean Choseong, English synonyms, -exclude, inline kind:/v:, and package sort", () => {
    expect(exploreMarketLibrary(sample, { ...DEFAULT_LIBRARY_FILTERS, search: "ㅎㅅ -드레스" }).map((i) => i.id)).toEqual(["1"]);
    expect(exploreMarketLibrary(sample, { ...DEFAULT_LIBRARY_FILTERS, search: "황실 -ㄷㄹㅅ" }).map((i) => i.id)).toEqual(["1"]);
    expect(exploreMarketLibrary(sample, { ...DEFAULT_LIBRARY_FILTERS, search: "gpen" }).map((i) => i.id)).toEqual(["2"]);
    expect(exploreMarketLibrary(sample, { ...DEFAULT_LIBRARY_FILTERS, search: "kind:brush" }).map((i) => i.id)).toEqual(["2", "3"]);
    expect(exploreMarketLibrary(sample, { ...DEFAULT_LIBRARY_FILTERS, search: "v:2.1" }).map((i) => i.id)).toEqual(["1"]);
    expect(exploreMarketLibrary(sample, { ...DEFAULT_LIBRARY_FILTERS, sort: "package" }).map((i) => i.packageId)).toEqual([
      "a-pack/real-gpen",
      "m-pack/rofan-lace",
      "z-pack/rofan-room",
    ]);
  });
});
