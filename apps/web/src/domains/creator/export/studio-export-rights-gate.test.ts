import { describe, expect, it } from "vitest";

import {
  assertExportRightsGateCleared,
  evaluateExportRightsGate,
  EXPORT_RIGHTS_OVERRIDE_AUDIT_KEY,
  ExportRightsGateBlockedError,
  listExportRightsOverrideAudits,
  type ExportRightsAuditStorage,
  type ExportRightsGateAsset,
} from "./studio-export-rights-gate";

function createMemoryStorage(): ExportRightsAuditStorage {
  const store = new Map<string, string>();
  return {
    getItem: (key) => store.get(key) ?? null,
    setItem: (key, value) => { store.set(key, value); },
  };
}

const RESTRICTED_ASSETS: readonly ExportRightsGateAsset[] = [
  { assetId: "a-nc", name: "비상업 배경", licenseCode: "CC-BY-NC", commercialAllowed: false, verified: true },
  { assetId: "a-ed", name: "보도 사진", licenseCode: "EDITORIAL-ONLY", commercialAllowed: false, verified: true },
  { assetId: "a-gpl", name: "오픈소스 텍스처", licenseCode: "UNKNOWN", rawLicenseCode: "GPL-3.0", commercialAllowed: false, verified: true },
  { assetId: "a-agpl", name: "AGPL 셰이더", licenseCode: "UNKNOWN", rawLicenseCode: "AGPL-3.0", commercialAllowed: false, verified: true },
  { assetId: "a-unverified", name: "미검증 브러시", licenseCode: "CC0", commercialAllowed: true, verified: false },
];

describe("studio-export-rights-gate", () => {
  it.each(RESTRICTED_ASSETS)("commercial 모드에서 제한/미검증 소재($assetId)가 1건만 있어도 block한다", (asset) => {
    const result = evaluateExportRightsGate({ mode: "commercial", assets: [asset] });
    expect(result.decision).toBe("block");
    expect(result.canExport).toBe(false);
    expect(result.blockedItems).toHaveLength(1);
    expect(() => assertExportRightsGateCleared({ mode: "commercial", assets: [asset] }))
      .toThrow(ExportRightsGateBlockedError);
  });

  it("personal-backup 모드는 명시 체크박스 없이 require-override로 저장을 차단한다", () => {
    const blocked = evaluateExportRightsGate({
      mode: "personal-backup",
      assets: [RESTRICTED_ASSETS[0]!],
    });
    expect(blocked.decision).toBe("require-override");
    expect(blocked.overrideRequired).toBe(true);
    expect(blocked.canExport).toBe(false);
    expect(blocked.acknowledgementLabelKo).toContain("비상업·미확인 소재 1건");

    const storage = createMemoryStorage();
    expect(() => assertExportRightsGateCleared({
      mode: "personal-backup",
      assets: [RESTRICTED_ASSETS[0]!],
      personalBackupAcknowledged: false,
    }, { storage })).toThrow(ExportRightsGateBlockedError);
    expect(storage.getItem(EXPORT_RIGHTS_OVERRIDE_AUDIT_KEY)).toBeNull();
  });

  it("personal-backup 모드에서 명시 확인 체크 시 허용하고 감사 기록을 저장한다", () => {
    const storage = createMemoryStorage();
    const result = assertExportRightsGateCleared({
      mode: "personal-backup",
      assets: [RESTRICTED_ASSETS[0]!, RESTRICTED_ASSETS[2]!],
      personalBackupAcknowledged: true,
    }, { storage, nowIso: "2026-12-28T04:00:00.000Z" });

    expect(result.decision).toBe("require-override");
    expect(result.canExport).toBe(true);
    expect(result.overrideSatisfied).toBe(true);

    const audits = listExportRightsOverrideAudits(storage);
    expect(audits).toHaveLength(1);
    expect(audits[0]).toMatchObject({
      recordedAtIso: "2026-12-28T04:00:00.000Z",
      mode: "personal-backup",
      blockedCount: 2,
      blockedAssetIds: ["a-nc", "a-gpl"],
    });
  });

  it("모든 소재가 검증된 상업 라이선스일 때만 allow한다", () => {
    const result = evaluateExportRightsGate({
      mode: "commercial",
      assets: [
        { assetId: "ok-1", name: "CC0 브러시", licenseCode: "CC0", commercialAllowed: true, verified: true },
        { assetId: "ok-2", name: "상업 폰트", licenseCode: "COMMERCIAL-PERPETUAL", commercialAllowed: true, verified: true },
      ],
    });
    expect(result.decision).toBe("allow");
    expect(result.canExport).toBe(true);
    expect(result.metadataStatus).toBe("verified");
    expect(result.emptyNoticeKo).toBeNull();
  });

  it("소재가 0건일 때 통과로 포장하지 않고 emptyNoticeKo를 유지한다", () => {
    const result = evaluateExportRightsGate({ mode: "commercial", assets: [] });
    expect(result.metadataStatus).toBe("empty");
    expect(result.emptyNoticeKo).toContain("통과로 간주하지 않음");

    const strict = evaluateExportRightsGate({
      mode: "commercial",
      assets: [],
      requireMetadataForCommercial: true,
    });
    expect(strict.decision).toBe("block");
    expect(strict.canExport).toBe(false);
  });

  it("미승인 영수증이 전달되면 commercial 모드에서 block한다", () => {
    const result = evaluateExportRightsGate({
      mode: "commercial",
      assets: [],
      receipt: {
        attached: true,
        clearedForCommercialExport: false,
        filename: "rights-bom-receipt.json",
        content: "{}",
        pngKeyword: "ToonStudioRightsBOM",
        pngText: "{}",
        summary: "비상업 소재 포함 영수증",
      },
    });
    expect(result.decision).toBe("block");
    expect(result.canExport).toBe(false);
  });
});
