import { strFromU8, unzipSync } from "fflate";
import { describe, expect, it } from "vitest";

import { ExportRightsGateBlockedError, listExportRightsOverrideAudits } from "../export/studio-export-rights-gate";
import { createPanelImportRights } from "../panel-detect/panel-import-rights";
import { sha256PrefixedBytes, type ExtractedPropResult } from "./slimsam-prop-extractor";
import {
  buildReverseAssetKitPlan,
  bundleReverseAssetKitZip,
  type ReverseAssetKitManifest,
} from "./reverse-asset-kit-bundler";

const PNG_1PX = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";

function confirmedRights(fileName: string) {
  return createPanelImportRights({
    confirmed: true,
    attestedAt: "2026-12-28T00:00:00.000Z",
    source: { fileName, mimeType: "image/png", sizeBytes: 120, width: 1, height: 1, sha256: "d".repeat(64) },
  });
}

function makeStamp(): ExtractedPropResult {
  return {
    stampId: "prop-001",
    name: "검 스탬프",
    role: "serial-prop",
    dataUrl: PNG_1PX,
    width: 1,
    height: 1,
    contentHash: `sha256:${"e".repeat(64)}`,
    palette: [{ hex: "#334455", count: 1, ratio: 1 }],
    boundingBox: { minX: 0, minY: 0, maxX: 0, maxY: 0, width: 1, height: 1, pixelCount: 1 },
    score: 0.9,
    executionProvider: "wasm",
    sourceRights: confirmedRights("stamp.png"),
    savedAt: 100,
  };
}

function makeAuditStorage() {
  const map = new Map<string, string>();
  return {
    getItem(k: string) { return map.get(k) ?? null; },
    setItem(k: string, v: string) { map.set(k, v); },
  };
}

describe("reverse-asset-kit-bundler", () => {
  it("자기 확인 역자산만 있을 때 commercial 모드를 차단하고 personal-backup 미확인도 차단한다", async () => {
    const baseInput = {
      workTitle: "달빛 검객",
      episodeRange: "1~5화",
      stamps: [makeStamp()],
      assets: [
        { assetId: "bg-1", name: "옥상", role: "serial-bg" as const, dataUrl: PNG_1PX, sourceRights: confirmedRights("bg.png") },
      ],
    };

    const commercialPlan = buildReverseAssetKitPlan({ ...baseInput, mode: "commercial" });
    expect(commercialPlan.gate.decision).toBe("block");
    expect(commercialPlan.gate.canExport).toBe(false);
    await expect(bundleReverseAssetKitZip({ ...baseInput, mode: "commercial" })).rejects.toBeInstanceOf(ExportRightsGateBlockedError);

    const backupPlan = buildReverseAssetKitPlan({ ...baseInput, mode: "personal-backup", personalBackupAcknowledged: false });
    expect(backupPlan.gate.decision).toBe("require-override");
    expect(backupPlan.gate.canExport).toBe(false);
    await expect(bundleReverseAssetKitZip({ ...baseInput, mode: "personal-backup", personalBackupAcknowledged: false })).rejects.toBeInstanceOf(ExportRightsGateBlockedError);
  });

  it("personal-backup 명시 확인 시 전체 디렉터리 구조·SHA-256 manifest·경고 README·감사 기록을 생성한다", async () => {
    const auditStorage = makeAuditStorage();
    const bundle = await bundleReverseAssetKitZip({
      workTitle: "Moon Blade",
      episodeRange: "1~3화",
      mode: "personal-backup",
      personalBackupAcknowledged: true,
      auditStorage,
      nowIso: "2026-12-28T04:00:00.000Z",
      assets: [
        { assetId: "fg-1", name: "hero", role: "serial-fg", dataUrl: PNG_1PX, sourceRights: confirmedRights("fg.png") },
        { assetId: "bg-1", name: "rooftop", role: "serial-bg", dataUrl: PNG_1PX, sourceRights: confirmedRights("bg.png") },
        { assetId: "pr-1", name: "cup", role: "serial-prop", dataUrl: PNG_1PX, sourceRights: confirmedRights("cup.png") },
      ],
      stamps: [makeStamp()],
      locations: [{
        locationId: "rooftop",
        nameKo: "학교 옥상",
        appearances: [1, 3],
        appearanceCount: 2,
        basis: "measured",
        bgAssetIds: ["bg-1"],
        paletteHex: ["#112233"],
        lightingNote: "노을",
        sourceRightsSummary: "자기 확인",
        verifiedCommercial: false,
        updatedAt: 100,
      }],
      poses: [{
        preset: {
          id: "p1",
          name: "stand",
          note: "",
          cameraLensId: "standard-35mm-dialogue",
          cameraFovDeg: 42,
          shotId: "bust",
          jointSolverId: "com-gravity-balance",
          posePresetId: null,
          bodyPresetId: "neutral",
          expressionId: "calm",
          lightingMoodId: "morning-sun",
          handGripId: "open-hand",
          createdAt: 100,
        },
        referenceOverlayDataUrl: PNG_1PX,
        referenceOverlayRights: confirmedRights("ref.png"),
      }],
      worldviewMarkdown: "# 달빛 검객 바이블\n- 핵심 인물: 유진",
    });

    expect(bundle.manifest.commercialCleared).toBe(false);
    expect(bundle.manifest.counts.worldviewIncluded).toBe(true);
    expect(listExportRightsOverrideAudits(auditStorage)).toHaveLength(1);

    const unzipped = unzipSync(bundle.zipBytes);
    const paths = Object.keys(unzipped).sort();
    expect(paths).toContain("manifest.json");
    expect(paths).toContain("README-HANDOFF.txt");
    expect(paths).toContain("locations/locations.json");
    expect(paths).toContain("bible/worldview-summary.md");
    expect(paths.some((p) => p.startsWith("assets/fg/"))).toBe(true);
    expect(paths.some((p) => p.startsWith("assets/bg/"))).toBe(true);
    expect(paths.some((p) => p.startsWith("assets/props/"))).toBe(true);
    expect(paths.some((p) => p.startsWith("stamps/"))).toBe(true);
    expect(paths.some((p) => p.startsWith("poses/") && p.endsWith(".ref.png"))).toBe(true);

    const readme = strFromU8(unzipped["README-HANDOFF.txt"]!);
    expect(readme).toContain("경고: 비상업 또는 권리 미확인 자산이 포함되어 있어요");

    const parsedManifest = JSON.parse(strFromU8(unzipped["manifest.json"]!)) as ReverseAssetKitManifest;
    for (const entry of parsedManifest.files) {
      const actualHash = await sha256PrefixedBytes(unzipped[entry.path]!);
      expect(actualHash).toBe(entry.sha256);
    }
  });

  it("검증된 CC0 자산만 있을 때 commercial 모드가 통과하고 세계관 미제공 시 bible 파일을 생략한다", async () => {
    const bundle = await bundleReverseAssetKitZip({
      workTitle: "CC0 Kit",
      mode: "commercial",
      assets: [{
        assetId: "cc0-bg",
        name: "sky",
        role: "serial-bg",
        dataUrl: PNG_1PX,
        licenseCode: "CC0-1.0",
        commercialAllowed: true,
        verified: true,
      }],
    });
    expect(bundle.manifest.commercialCleared).toBe(true);
    const unzipped = unzipSync(bundle.zipBytes);
    expect(unzipped["bible/worldview-summary.md"]).toBeUndefined();
  });
});
