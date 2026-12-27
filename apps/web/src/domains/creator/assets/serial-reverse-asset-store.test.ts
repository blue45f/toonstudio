import { beforeEach, describe, expect, it } from "vitest";

import { createPanelImportRights } from "@toonstudio/contracts/panel-import-rights";

import {
  SERIAL_ASSET_PROVENANCE_CATALOG_KEY,
  SerialReverseAssetStoreError,
  clearSerialReverseAssetCacheForTests,
  listSerialReverseAssetMetadata,
  panelImportRightsToStudioAssetRights,
  peekSerialReverseAssetMetadata,
  readSerialReverseAssetMetadata,
  saveSerialReverseAssetMetadata,
} from "./serial-reverse-asset-store";

import type { StudioAsyncKeyValueStore } from "../workspace/local-database";

const SHA = "a".repeat(64);
const ASSET_HASH = `sha256:${"b".repeat(64)}`;

function createMemoryStore(): StudioAsyncKeyValueStore {
  const map = new Map<string, string>();
  return {
    get: async (key) => map.get(key) ?? null,
    set: async (key, value) => {
      map.set(key, value);
    },
    delete: async (key) => {
      map.delete(key);
    },
  };
}

function validRights() {
  return createPanelImportRights({
    confirmed: true,
    attestedAt: "2026-12-27T10:00:00.000Z",
    note: "직접 작화한 12화 컷",
    source: {
      fileName: "ep12-cut01.png",
      mimeType: "image/png",
      sizeBytes: 2048,
      width: 800,
      height: 1200,
      sha256: SHA,
    },
  });
}

beforeEach(clearSerialReverseAssetCacheForTests);

describe("serial-reverse-asset-store", () => {
  it("권리 확인된 기록을 SQLite KV 사이드카에 저장하고 ID·해시·역할로 조회한다", async () => {
    const store = createMemoryStore();
    const rights = validRights();

    const saved = await saveSerialReverseAssetMetadata(
      {
        assetId: "asset-ep12-fg",
        contentHash: ASSET_HASH,
        name: "주인공 정면",
        role: "serial-fg",
        episode: "12화",
        tags: ["주인공", "교복", "주인공"],
        palette: ["#112233", "#AABBCC", "not-hex"],
        sourceRights: rights,
        aiProvenance: { action: "edited", provider: "local", model: "cutout" },
        now: () => 1_750_000_000_000,
      },
      store,
    );

    expect(saved.tags).toEqual(["주인공", "교복"]);
    expect(saved.palette).toEqual(["#112233", "#aabbcc"]);
    expect(peekSerialReverseAssetMetadata("asset-ep12-fg")?.name).toBe("주인공 정면");
    expect((await readSerialReverseAssetMetadata("asset-ep12-fg", store))?.sourceRights).toEqual(rights);
    expect((await readSerialReverseAssetMetadata(ASSET_HASH, store))?.assetId).toBe("asset-ep12-fg");
    expect(await listSerialReverseAssetMetadata("serial-fg", store)).toHaveLength(1);
    expect(await listSerialReverseAssetMetadata("serial-bg", store)).toHaveLength(0);
  });

  it("panelImportRightsToStudioAssetRights는 commercialUse를 unknown으로 유지한다", () => {
    const mapped = panelImportRightsToStudioAssetRights(validRights());
    expect(mapped.rightsConfirmed).toBe(true);
    expect(mapped.commercialUse).toBe("unknown");
    expect(mapped.licenseId).toBe("custom");
    expect(mapped.sourceKind).toBe("local-upload");
    expect(mapped.attributionText).toBe("직접 작화한 12화 컷");
  });

  it("confirmed!==true 이거나 SHA-256이 빠지면 fail-closed로 거부한다", async () => {
    const store = createMemoryStore();
    const rights = validRights();

    await expect(
      saveSerialReverseAssetMetadata(
        {
          assetId: "bad-1",
          contentHash: ASSET_HASH,
          name: "거부 대상",
          role: "serial-fg",
          sourceRights: { ...rights, confirmed: false },
        },
        store,
      ),
    ).rejects.toMatchObject({ code: "rights-not-confirmed" });

    await expect(
      saveSerialReverseAssetMetadata(
        {
          assetId: "bad-2",
          contentHash: "",
          name: "해시 누락",
          role: "serial-prop",
          sourceRights: rights,
        },
        store,
      ),
    ).rejects.toMatchObject({ code: "missing-sha256" });

    await expect(
      saveSerialReverseAssetMetadata(
        {
          assetId: "bad-3",
          contentHash: ASSET_HASH,
          name: "원본 해시 누락",
          role: "serial-bg",
          sourceRights: { ...rights, source: { ...rights.source, sha256: "" } },
        },
        store,
      ),
    ).rejects.toMatchObject({ code: "missing-sha256" });

    expect(() => panelImportRightsToStudioAssetRights(null)).toThrow(SerialReverseAssetStoreError);
  });

  it("손상된 카탈로그 JSON은 조용히 버리지 않고 오류를 던진다", async () => {
    const store = createMemoryStore();
    await store.set(SERIAL_ASSET_PROVENANCE_CATALOG_KEY, "{not-json");
    await expect(listSerialReverseAssetMetadata(undefined, store)).rejects.toMatchObject({
      code: "corrupt-catalog",
    });
  });
});
