import { beforeEach, describe, expect, it, vi } from "vitest";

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

import { createSerialAssetTestStore } from "./serial-reverse-asset-store.fixture";

const SHA = "a".repeat(64);
const ASSET_HASH = `sha256:${"b".repeat(64)}`;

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
    const store = createSerialAssetTestStore();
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
    const store = createSerialAssetTestStore();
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

  it("같은 초기 카탈로그를 읽은 동시 저장도 서로의 소재를 잃지 않는다", async () => {
    const store = createSerialAssetTestStore();
    let readers = 0;
    let release!: () => void;
    const bothRead = new Promise<void>((resolve) => { release = resolve; });
    const database = {
      kvGet: async (namespace: string, key: string) => {
        const raw = await store.kvGet(namespace, key);
        if (++readers <= 2) {
          if (readers === 2) release();
          await bothRead;
        }
        return raw;
      },
      kvCompareAndSet: vi.fn(store.kvCompareAndSet),
    };
    const first = { assetId: "asset-a", contentHash: ASSET_HASH, name: "주인공", role: "serial-fg" as const, sourceRights: validRights() };
    const second = { assetId: "asset-b", contentHash: `sha256:${"c".repeat(64)}`, name: "소품", role: "serial-prop" as const, sourceRights: validRights() };
    await Promise.all([saveSerialReverseAssetMetadata(first, database), saveSerialReverseAssetMetadata(second, database)]);
    expect(database.kvCompareAndSet).toHaveBeenCalledTimes(3);
    expect(readers).toBe(3);
    expect((await listSerialReverseAssetMetadata(undefined, store)).map((item) => item.assetId).sort()).toEqual(["asset-a", "asset-b"]);
    expect(peekSerialReverseAssetMetadata("asset-a")?.name).toBe("주인공");
    expect(peekSerialReverseAssetMetadata("asset-b")?.name).toBe("소품");
  });

  it("복구 CAS 경합에서 이미 등록된 동일 소재의 편집 메타데이터를 보존하고 충돌 소재는 거절한다", async () => {
    const store = createSerialAssetTestStore();
    const original = { assetId: "recover", contentHash: ASSET_HASH, name: "소품", role: "serial-prop" as const, sourceRights: validRights() };
    const edited = { ...original, name: "편집 이름", episode: "3화", tags: ["편집"], now: () => 123 };
    const competing = vi.fn(async (namespace: string, key: string, expected: string | null, next: string | null) => {
      await saveSerialReverseAssetMetadata(edited, store);
      return store.kvCompareAndSet(namespace, key, expected, next);
    });
    const recovered = await saveSerialReverseAssetMetadata(original, { kvGet: store.kvGet, kvCompareAndSet: competing }, { insertOnly: true });
    expect(competing).toHaveBeenCalledTimes(1);
    expect(recovered).toMatchObject({ name: "편집 이름", episode: "3화", tags: ["편집"], savedAt: 123 });
    const before = await store.get(SERIAL_ASSET_PROVENANCE_CATALOG_KEY);
    await expect(saveSerialReverseAssetMetadata({ ...original, contentHash: `sha256:${"c".repeat(64)}` }, store, { insertOnly: true }))
      .rejects.toMatchObject({ code: "catalog-identity-conflict" });
    expect(await store.get(SERIAL_ASSET_PROVENANCE_CATALOG_KEY)).toBe(before);
  });

  it("경합 한도 소진이나 저장 오류는 기존 카탈로그와 캐시를 바꾸지 않는다", async () => {
    const store = createSerialAssetTestStore();
    const first = { assetId: "existing", contentHash: ASSET_HASH, name: "주인공", role: "serial-fg" as const, sourceRights: validRights() };
    await saveSerialReverseAssetMetadata(first, store);
    const raw = await store.get(SERIAL_ASSET_PROVENANCE_CATALOG_KEY);
    const input = { ...first, assetId: "failed", contentHash: `sha256:${"c".repeat(64)}` };
    const conflict = vi.fn(async () => false);
    await expect(saveSerialReverseAssetMetadata(input, { kvGet: store.kvGet, kvCompareAndSet: conflict })).rejects.toMatchObject({ code: "catalog-write-conflict" });
    expect(conflict).toHaveBeenCalledTimes(4);
    await expect(saveSerialReverseAssetMetadata(input, {
      kvGet: store.kvGet,
      kvCompareAndSet: async () => { throw new Error("synthetic storage unavailable"); },
    })).rejects.toThrow("synthetic storage unavailable");
    expect(await store.get(SERIAL_ASSET_PROVENANCE_CATALOG_KEY)).toBe(raw);
    expect(peekSerialReverseAssetMetadata("existing")?.name).toBe("주인공");
    expect(peekSerialReverseAssetMetadata("failed")).toBeNull();
  });

  it("손상된 카탈로그 JSON은 조용히 버리지 않고 오류를 던진다", async () => {
    const store = createSerialAssetTestStore();
    await store.set(SERIAL_ASSET_PROVENANCE_CATALOG_KEY, "{not-json");
    await expect(listSerialReverseAssetMetadata(undefined, store)).rejects.toMatchObject({
      code: "corrupt-catalog",
    });
  });
});
