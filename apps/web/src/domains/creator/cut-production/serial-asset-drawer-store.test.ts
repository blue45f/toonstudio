import { describe, expect, it } from "vitest";

import {
  deleteSerialAssetDrawerEntry,
  drawerEntryToSerialAssetPack,
  loadSerialAssetDrawerEntries,
  saveSerialAssetDrawerEntry,
  SERIAL_ASSET_DRAWER_MAX_ENTRIES,
  SERIAL_ASSET_DRAWER_MAX_PREVIEW_CHARS,
  SERIAL_ASSET_DRAWER_SQLITE_KEY,
  SERIAL_ASSET_DRAWER_SQLITE_NAMESPACE,
  type SerialAssetDrawerDatabase,
} from "./serial-asset-drawer-store";
import type { SerialExtractedAssetPack } from "../serial-asset-automation/serial-asset-automation-types";

function createMemoryStorage(): SerialAssetDrawerDatabase & { readonly map: Map<string, string> } {
  const map = new Map<string, string>();
  return {
    map,
    async kvGet(namespace, key) { expect(namespace).toBe(SERIAL_ASSET_DRAWER_SQLITE_NAMESPACE); return map.get(key) ?? null; },
    async kvCompareAndSet(namespace, key, expected, next) {
      expect(namespace).toBe(SERIAL_ASSET_DRAWER_SQLITE_NAMESPACE);
      if ((map.get(key) ?? null) !== expected) return false;
      if (next === null) map.delete(key); else map.set(key, next);
      return true;
    },
  };
}

function makePack(labelKo: string): SerialExtractedAssetPack {
  const perspective = { perspectiveKind: "one-point" as const, horizonYRatio: 0.42, pitchDeg: 5, angleId: "eye-level" as const, fovDegrees: 40, lensId: "standard" as const, confidence: 0.72 };
  const vanishingPoints = [{ xRatio: 0.5, yRatio: 0.42, role: "center" as const }];
  const paletteHexes = ["#2F3E56", "#E8C7B2", "#1E1C24"];
  return {
    labelKo,
    styleDna: { estimatedLineWeightPx: 2.1, rmsContrast: 0.42, contrastRatio: 7.4, celShadingScore: 81, primaryColorHex: "#2F3E56", secondaryColorHex: "#E8C7B2", lineColorHex: "#1E1C24", opaqueSampleCount: 1200, inkCoverageRatio: 0.14 },
    paletteHexes,
    backgroundPaletteHexes: ["#CBD5E1"],
    perspective,
    vanishingPoints,
    summaryKo: `${labelKo} 요약`,
    directingPromptHint: "차분한 야간 실내 대비 유지",
    cutDirectingPayload: { paletteHexes, primaryColorHex: "#2F3E56", secondaryColorHex: "#E8C7B2", lineColorHex: "#1E1C24", recommendedBrushWidthPx: 2.1, contrastRatio: 7.4, celShadingScore: 81, perspective, vanishingPoints, directingPromptHint: "차분한 야간 실내 대비 유지" },
    rightsDefault: { status: "owned", commercialUse: true, provenanceKo: "자체 원고" },
  };
}

describe("serial-asset-drawer-store", () => {
  it("저장·조회·복원·삭제를 왕복 처리하고 큰 미리보기 URL은 생략한다", async () => {
    const storage = createMemoryStorage();
    const oversized = `data:image/png;base64,${"A".repeat(SERIAL_ASSET_DRAWER_MAX_PREVIEW_CHARS + 10)}`;
    const afterSave = await saveSerialAssetDrawerEntry(makePack("1화 주인공 기준 시트"), { angleLabelsKo: ["정면", "반측면"], previewDataUrl: oversized }, storage);
    expect(afterSave).toHaveLength(1);
    expect(afterSave[0]!.previewDataUrl).toBeUndefined();
    expect(afterSave[0]!.angleLabelsKo).toEqual(["정면", "반측면"]);

    const loaded = await loadSerialAssetDrawerEntries(storage);
    const restored = drawerEntryToSerialAssetPack(loaded[0]!);
    expect(restored.labelKo).toBe("1화 주인공 기준 시트");
    expect(restored.paletteHexes).toEqual(["#2F3E56", "#E8C7B2", "#1E1C24"]);
    expect(restored.styleDna.estimatedLineWeightPx).toBe(2.1);
    expect(restored.perspective.horizonYRatio).toBe(0.42);
    expect(restored.rightsDefault.status).toBe("unknown");

    expect(await deleteSerialAssetDrawerEntry(loaded[0]!.id, storage)).toHaveLength(0);
    expect(await loadSerialAssetDrawerEntries(storage)).toHaveLength(0);
  });

  it("최대 24개 한도를 넘기면 가장 오래된 항목부터 정리한다", async () => {
    const storage = createMemoryStorage();
    for (let i = 1; i <= SERIAL_ASSET_DRAWER_MAX_ENTRIES + 4; i += 1) {
      await saveSerialAssetDrawerEntry(makePack(`시트 ${i}`), undefined, storage);
    }
    const entries = await loadSerialAssetDrawerEntries(storage);
    expect(entries).toHaveLength(SERIAL_ASSET_DRAWER_MAX_ENTRIES);
    expect(entries[0]!.labelKo).toBe(`시트 ${SERIAL_ASSET_DRAWER_MAX_ENTRIES + 4}`);
    expect(entries.some((entry) => entry.labelKo === "시트 1")).toBe(false);
  });

  it("손상 JSON과 SQLite 쓰기 실패를 숨기거나 기존 행을 덮어쓰지 않는다", async () => {
    const broken = createMemoryStorage();
    broken.map.set(SERIAL_ASSET_DRAWER_SQLITE_KEY, "{broken-json");
    await expect(loadSerialAssetDrawerEntries(broken)).rejects.toThrow();
    await expect(saveSerialAssetDrawerEntry(makePack("손상"), undefined, broken)).rejects.toThrow();
    expect(broken.map.get(SERIAL_ASSET_DRAWER_SQLITE_KEY)).toBe("{broken-json");

    const quotaStorage: SerialAssetDrawerDatabase = {
      kvGet: async () => null,
      kvCompareAndSet: async () => { throw new Error("quota exceeded"); },
    };
    await expect(saveSerialAssetDrawerEntry(makePack("용량 초과 테스트"), { previewDataUrl: "data:image/png;base64,AAAA" }, quotaStorage)).rejects.toThrow("quota exceeded");
  });

  it("동시 저장에서 원자적 비교 실패를 재시도해 두 항목을 보존한다", async () => {
    const database = createMemoryStorage();
    await Promise.all([
      saveSerialAssetDrawerEntry(makePack("첫 시트"), undefined, database),
      saveSerialAssetDrawerEntry(makePack("둘째 시트"), undefined, database),
    ]);
    const entries = await loadSerialAssetDrawerEntries(database);
    expect(entries.map((entry) => entry.labelKo).sort()).toEqual(["둘째 시트", "첫 시트"]);
  });
});
