import { describe, expect, it } from "vitest";

import {
  deleteSerialAssetDrawerEntry,
  drawerEntryToSerialAssetPack,
  loadSerialAssetDrawerEntries,
  saveSerialAssetDrawerEntry,
  SERIAL_ASSET_DRAWER_MAX_ENTRIES,
  SERIAL_ASSET_DRAWER_MAX_PREVIEW_CHARS,
  SERIAL_ASSET_DRAWER_STORAGE_KEY,
  type StorageLike,
} from "./serial-asset-drawer-store";
import type { SerialExtractedAssetPack } from "../serial-asset-automation/serial-asset-automation-types";

function createMemoryStorage(): StorageLike & { readonly map: Map<string, string> } {
  const map = new Map<string, string>();
  return { map, getItem: (k) => map.get(k) ?? null, setItem: (k, v) => { map.set(k, v); }, removeItem: (k) => { map.delete(k); } };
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
  it("저장·조회·복원·삭제를 왕복 처리하고 큰 미리보기 URL은 생략한다", () => {
    const storage = createMemoryStorage();
    const oversized = `data:image/png;base64,${"A".repeat(SERIAL_ASSET_DRAWER_MAX_PREVIEW_CHARS + 10)}`;
    const afterSave = saveSerialAssetDrawerEntry(makePack("1화 주인공 기준 시트"), { angleLabelsKo: ["정면", "반측면"], previewDataUrl: oversized }, storage);
    expect(afterSave).toHaveLength(1);
    expect(afterSave[0]!.previewDataUrl).toBeUndefined();
    expect(afterSave[0]!.angleLabelsKo).toEqual(["정면", "반측면"]);

    const loaded = loadSerialAssetDrawerEntries(storage);
    const restored = drawerEntryToSerialAssetPack(loaded[0]!);
    expect(restored.labelKo).toBe("1화 주인공 기준 시트");
    expect(restored.paletteHexes).toEqual(["#2F3E56", "#E8C7B2", "#1E1C24"]);
    expect(restored.styleDna.estimatedLineWeightPx).toBe(2.1);
    expect(restored.perspective.horizonYRatio).toBe(0.42);
    expect(restored.rightsDefault.status).toBe("unknown");

    expect(deleteSerialAssetDrawerEntry(loaded[0]!.id, storage)).toHaveLength(0);
    expect(loadSerialAssetDrawerEntries(storage)).toHaveLength(0);
  });

  it("최대 24개 한도를 넘기면 가장 오래된 항목부터 정리한다", () => {
    const storage = createMemoryStorage();
    for (let i = 1; i <= SERIAL_ASSET_DRAWER_MAX_ENTRIES + 4; i += 1) {
      saveSerialAssetDrawerEntry(makePack(`시트 ${i}`), undefined, storage);
    }
    const entries = loadSerialAssetDrawerEntries(storage);
    expect(entries).toHaveLength(SERIAL_ASSET_DRAWER_MAX_ENTRIES);
    expect(entries[0]!.labelKo).toBe(`시트 ${SERIAL_ASSET_DRAWER_MAX_ENTRIES + 4}`);
    expect(entries.some((entry) => entry.labelKo === "시트 1")).toBe(false);
  });

  it("손상 JSON과 QuotaExceededError를 예외 없이 안전하게 처리한다", () => {
    const broken = createMemoryStorage();
    broken.map.set(SERIAL_ASSET_DRAWER_STORAGE_KEY, "{broken-json");
    expect(loadSerialAssetDrawerEntries(broken)).toEqual([]);

    const quotaStorage: StorageLike = {
      getItem: () => null,
      setItem: () => { const err = new Error("quota exceeded"); err.name = "QuotaExceededError"; throw err; },
    };
    expect(saveSerialAssetDrawerEntry(makePack("용량 초과 테스트"), { previewDataUrl: "data:image/png;base64,AAAA" }, quotaStorage)).toEqual([]);
  });
});
