import { describe, expect, it } from "vitest";

import { createPanelImportRights } from "../panel-detect/panel-import-rights";
import type { SerialReverseAssetMetadata } from "../assets/serial-reverse-asset-store";
import type { NamedFrequencyEntry } from "../storyworld/reverse-analysis/reverse-analysis-types";
import type { StudioAsyncKeyValueStore } from "../workspace/local-database";
import {
  deleteRecurringLocation,
  importLocationsFromReverseWorldview,
  listRecurringLocations,
  persistImportedLocationsFromReverseWorldview,
  slugifyLocationId,
  upsertRecurringLocation,
} from "./recurring-location-bank-store";

function makeKvStore(): StudioAsyncKeyValueStore {
  const map = new Map<string, string>();
  return {
    async get(key) { return map.get(key) ?? null; },
    async set(key, value) { map.set(key, value); },
    async delete(key) { map.delete(key); },
    async listKeys() { return [...map.keys()]; },
  };
}

function makeSerialBg(): SerialReverseAssetMetadata {
  const sha = "c".repeat(64);
  return {
    assetId: "bg-rooftop-sunset",
    contentHash: `sha256:${sha}`,
    name: "학교 옥상 노을",
    role: "serial-bg",
    episode: "1화",
    tags: ["학교 옥상", "노을"],
    palette: ["#d97757", "#2c3e50"],
    sourceRights: createPanelImportRights({
      confirmed: true,
      attestedAt: "2026-12-28T00:00:00.000Z",
      source: { fileName: "bg.png", mimeType: "image/png", sizeBytes: 1000, width: 800, height: 600, sha256: sha },
    }),
    savedAt: 1_000,
  };
}

describe("recurring-location-bank-store", () => {
  it("CRUD 및 자기 확인 배경 연결 시 verifiedCommercial=false 유지를 보장한다", async () => {
    const store = makeKvStore();
    expect(slugifyLocationId("학교 옥상 (밤)")).toBe("학교-옥상-밤");

    const saved = await upsertRecurringLocation({
      nameKo: "학교 옥상",
      appearances: [3, 1, 3, 7],
      bgAssetIds: ["bg-rooftop-sunset"],
      paletteHex: ["#D97757", "not-a-color", "#2c3e50"],
      lightingNote: "노을 역광",
      verifiedCommercial: true, // 자기 확인 자산이 붙었으므로 무시되고 false 가 되어야 함
      now: () => 500,
    }, store);

    expect(saved.appearances).toEqual([1, 3, 7]);
    expect(saved.paletteHex).toEqual(["#d97757", "#2c3e50"]);
    expect(saved.verifiedCommercial).toBe(false);
    expect(await listRecurringLocations(store)).toHaveLength(1);
    expect(await deleteRecurringLocation(saved.locationId, store)).toBe(true);
    expect(await listRecurringLocations(store)).toHaveLength(0);
  });

  it("트랙 E 역세계관 location 빈도표를 import 하고 트랙 A serial-bg 자산을 자동 매핑한다", async () => {
    const entries: NamedFrequencyEntry[] = [
      {
        id: "loc-rooftop",
        name: "학교 옥상",
        kind: "location",
        count: 5,
        episodeNumbers: [1, 2, 5],
        basis: "measured",
        evidence: [],
      },
      {
        id: "prop-ring",
        name: "은반지",
        kind: "prop",
        count: 3,
        episodeNumbers: [1],
        basis: "measured",
        evidence: [],
      },
    ];

    const merged = importLocationsFromReverseWorldview(entries, {
      serialBgAssets: [makeSerialBg()],
      now: () => 2_000,
    });
    expect(merged).toHaveLength(1);
    expect(merged[0]?.locationId).toBe("loc-rooftop");
    expect(merged[0]?.bgAssetIds).toEqual(["bg-rooftop-sunset"]);
    expect(merged[0]?.paletteHex).toEqual(["#d97757", "#2c3e50"]);
    expect(merged[0]?.verifiedCommercial).toBe(false);
    expect(merged[0]?.sourceRightsSummary).toContain("상업 검증 별도 필요");

    const store = makeKvStore();
    const persisted = await persistImportedLocationsFromReverseWorldview(entries, {
      serialBgAssets: [makeSerialBg()],
      store,
      now: () => 2_000,
    });
    expect(persisted).toHaveLength(1);
    expect(await listRecurringLocations(store)).toEqual(persisted);
  });
});
