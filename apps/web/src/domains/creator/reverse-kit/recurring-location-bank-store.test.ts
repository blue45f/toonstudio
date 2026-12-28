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

  it("일본어·중국어 등 비ASCII 장소 이름이 location 으로 충돌하지 않고 결정적·멱등 ID를 만든다", () => {
    const tokyo = slugifyLocationId("東京駅");
    const shinjuku = slugifyLocationId("新宿駅");
    const shibuya109 = slugifyLocationId("渋谷 109");
    const shinjuku109 = slugifyLocationId("新宿 109");
    const beijing = slugifyLocationId("北京故宫");
    const shanghai = slugifyLocationId("上海外滩");

    expect(tokyo).not.toBe("location");
    expect(tokyo).not.toBe(shinjuku);
    expect(shibuya109).not.toBe(shinjuku109);
    expect(beijing).not.toBe(shanghai);
    // 결정적 + 멱등성 검증
    expect(slugifyLocationId("東京駅")).toBe(tokyo);
    expect(slugifyLocationId(tokyo)).toBe(tokyo);
    expect(slugifyLocationId(shibuya109)).toBe(shibuya109);
  });

  it("동시 upsert·import·delete 요청이 직렬화되어 서로 덮어쓰지 않고 cameraEstimate 도 보존한다", async () => {
    const map = new Map<string, string>();
    let casInjectedConflict = false;
    const jitterStore = {
      async get(key: string) {
        await new Promise((r) => setTimeout(r, 5));
        return map.get(key) ?? null;
      },
      async set(key: string, value: string) {
        await new Promise((r) => setTimeout(r, 5));
        map.set(key, value);
      },
      async delete(key: string) { map.delete(key); },
      async kvGet(_ns: string, key: string) {
        await new Promise((r) => setTimeout(r, 4));
        return map.get(key) ?? null;
      },
      async kvCompareAndSet(_ns: string, key: string, expected: string | null, next: string | null) {
        await new Promise((r) => setTimeout(r, 4));
        if (!casInjectedConflict) {
          casInjectedConflict = true;
          return false; // 첫 시도에서 CAS 경합을 강제해 재시도를 검증한다.
        }
        if ((map.get(key) ?? null) !== expected) return false;
        if (next === null) map.delete(key);
        else map.set(key, next);
        return true;
      },
    };

    await Promise.all([
      upsertRecurringLocation({
        nameKo: "東京駅",
        appearances: [1],
        cameraEstimate: {
          perspectiveKind: "two-point",
          horizonYRatio: 0.45,
          pitchDeg: 10,
          angleId: "eye-level",
          fovDegrees: 42,
          lensId: "standard",
          confidence: 0.78,
        },
        now: () => 100,
      }, jitterStore),
      upsertRecurringLocation({ nameKo: "新宿駅", appearances: [2], now: () => 200 }, jitterStore),
      upsertRecurringLocation({ nameKo: "옥상 정원", appearances: [3], now: () => 300 }, jitterStore),
      persistImportedLocationsFromReverseWorldview([
        { id: "loc-harbor", name: "부두 창고", kind: "location", count: 4, episodeNumbers: [1, 4], basis: "measured", evidence: [] },
      ], { store: jitterStore, now: () => 400 }),
    ]);

    const all = await listRecurringLocations(jitterStore);
    expect(all).toHaveLength(4);
    const tokyoRecord = all.find((item) => item.nameKo === "東京駅");
    expect(tokyoRecord?.cameraEstimate?.perspectiveKind).toBe("two-point");
    expect(tokyoRecord?.cameraEstimate?.fovDegrees).toBe(42);
  });

  it("mergeExisting=true로 연속 upsert하면 기존 회차·배경 자산·팔레트·조명·카메라를 손실 없이 병합한다", async () => {
    const store = makeKvStore();
    const initialCamera = {
      perspectiveKind: "two-point" as const,
      horizonYRatio: 0.48,
      pitchDeg: 6,
      angleId: "eye-level" as const,
      fovDegrees: 40,
      lensId: "standard" as const,
      confidence: 0.81,
    };

    await upsertRecurringLocation({
      nameKo: "학교 옥상",
      appearances: [1],
      appearanceCount: 2,
      basis: "measured",
      bgAssetIds: ["ep1-cut-01", "ep1-cut-03"],
      bg3dSceneRef: "scene-rooftop-v1",
      paletteHex: ["#111111", "#222222"],
      lightingNote: "서쪽 노을 역광",
      cameraEstimate: initialCamera,
      now: () => 1_000,
    }, store);

    // 2화 병합: 새 회차가 있으므로 appearanceCount 합산(2 + 3 = 5), 새 색 우선 병합, 빈 lightingNote·미지정 cameraEstimate·bg3dSceneRef 유지
    const mergedEp2 = await upsertRecurringLocation({
      nameKo: "학교 옥상",
      appearances: [2],
      appearanceCount: 3,
      basis: "measured",
      bgAssetIds: ["ep2-cut-02", "ep2-cut-05"],
      paletteHex: ["#ff5500", "#111111"],
      lightingNote: "   ",
      verifiedCommercial: true, // bgAssetIds가 있으므로 false 유지
      mergeExisting: true,
      now: () => 2_000,
    }, store);

    expect(mergedEp2.appearances).toEqual([1, 2]);
    expect(mergedEp2.appearanceCount).toBe(5);
    expect(mergedEp2.bgAssetIds).toEqual(["ep1-cut-01", "ep1-cut-03", "ep2-cut-02", "ep2-cut-05"]);
    expect(mergedEp2.paletteHex).toEqual(["#ff5500", "#111111", "#222222"]);
    expect(mergedEp2.lightingNote).toBe("서쪽 노을 역광");
    expect(mergedEp2.cameraEstimate).toEqual(initialCamera);
    expect(mergedEp2.bg3dSceneRef).toBe("scene-rooftop-v1");
    expect(mergedEp2.verifiedCommercial).toBe(false);

    // 같은 회차(2화) 재저장 시 중복 합산하지 않고 max 유지 + cameraEstimate: null은 명시 제거 + 새 lightingNote 반영
    const reSavedEp2 = await upsertRecurringLocation({
      nameKo: "학교 옥상",
      appearances: [2],
      appearanceCount: 3,
      bgAssetIds: ["ep2-cut-02"],
      lightingNote: "야간 가로등",
      cameraEstimate: null,
      mergeExisting: true,
      now: () => 3_000,
    }, store);

    expect(reSavedEp2.appearances).toEqual([1, 2]);
    expect(reSavedEp2.appearanceCount).toBe(5);
    expect(reSavedEp2.bgAssetIds).toEqual(["ep1-cut-01", "ep1-cut-03", "ep2-cut-02", "ep2-cut-05"]);
    expect(reSavedEp2.lightingNote).toBe("야간 가로등");
    expect(reSavedEp2.cameraEstimate).toBeUndefined();
  });
});
