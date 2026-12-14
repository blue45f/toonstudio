import { describe, expect, it } from "vitest";
import manifest from "../../../../public/assets/3d/environments/hero-v1/material-restored/manifest.json";
import { applyStudioBg3dHeroMaterialRepair } from "./studio-bg3d-hero-material-repairs";
import { STUDIO_BG3D_HERO_V1_ENTRIES, STUDIO_BG3D_HERO_V1_ORIGINAL_ENTRIES } from "./studio-bg3d-hero-v1-catalog-entries";
import { STUDIO_BG3D_ENVIRONMENT_ASSETS, getStudioBg3dEnvironmentAsset, getStudioBg3dEnvironmentAssetByHash, resolveStudioBg3dEnvironmentUrl } from "./studio-bg3d-environment-catalog";
import { STUDIO_BG3D_BUNDLED_ENVIRONMENT_LIBRARY_ENTRIES } from "./studio-bg3d-bundled-environment-library";
import { evaluateStudioBg3dAssetReview, selectStudioBg3dReviewedAssets, type StudioBg3dAssetReviewReceipt } from "./studio-bg3d-asset-review";

describe("Hero 재질 복원 카탈로그", () => {
  it("실제 매니페스트의 새 SHA·바이트만 기본 선택에 연결하고 원본 키는 원본으로 복원한다", () => {
    expect(manifest.models).toHaveLength(6);
    expect(STUDIO_BG3D_HERO_V1_ENTRIES).toHaveLength(6);
    for (const original of STUDIO_BG3D_HERO_V1_ORIGINAL_ENTRIES) {
      const repaired = STUDIO_BG3D_HERO_V1_ENTRIES.find((entry) => entry.slug === original.slug)!;
      const observed = manifest.models.find((item) => item.sceneSlug === original.slug)!;
      expect(repaired.desktopAsset).toMatchObject({
        id: `${original.desktopAsset.id}-material-restored`, url: observed.url,
        sha256: `sha256:${observed.sha256}`, byteSize: observed.byteSize,
        normalization: original.desktopAsset.normalization,
      });
      expect(repaired.desktopAsset.provenance).toBe(original.desktopAsset.provenance);
      expect(repaired.desktopAsset.bounds).toBe(original.desktopAsset.bounds);
      expect(repaired.desktopAsset.camera).toBe(original.desktopAsset.camera);
      expect(repaired.mobileAsset).toBe(original.mobileAsset);
      expect(STUDIO_BG3D_ENVIRONMENT_ASSETS).toContain(repaired.desktopAsset);
      expect(STUDIO_BG3D_ENVIRONMENT_ASSETS).not.toContain(original.desktopAsset);
      for (const asset of [original.desktopAsset, repaired.desktopAsset, original.mobileAsset]) {
        expect(getStudioBg3dEnvironmentAsset(asset.id)).toBe(asset);
        expect(getStudioBg3dEnvironmentAssetByHash(asset.sha256)).toBe(asset);
        for (const key of [asset.id, asset.url, asset.sha256]) {
          expect(resolveStudioBg3dEnvironmentUrl(key)).toBe(asset.url);
          expect(resolveStudioBg3dEnvironmentUrl(key, { preferCc0Counterpart: true })).toBe(asset.url);
        }
      }
    }
  });

  it("파일 검사 기록을 시각·제품 배치 승인으로 승격하지 않는다", () => {
    expect(manifest.visualReview).toBe("pending");
    expect(manifest.runtimeReview).toBe("pending");
    for (const entry of STUDIO_BG3D_HERO_V1_ENTRIES) {
      expect(entry.deliveryStatus).toBe("catalog-ready");
      expect(entry.desktopAsset.description).toContain("시각·제품 배치 검토 대기");
      expect(STUDIO_BG3D_BUNDLED_ENVIRONMENT_LIBRARY_ENTRIES.find((item) => item.id === entry.desktopAsset.id)?.status).toBe("catalog-ready");
    }
  });

  it("원본 실패 영수증을 해제하지 않고 새 identity의 별도 실패도 계속 차단한다", () => {
    const original = STUDIO_BG3D_HERO_V1_ORIGINAL_ENTRIES[0]!.desktopAsset;
    const repaired = STUDIO_BG3D_HERO_V1_ENTRIES[0]!.desktopAsset;
    const originalFailure: StudioBg3dAssetReviewReceipt = {
      schema: "toonstudio.bg3d-asset-review/1", receiptId: "fixture-original-texture-failure",
      assetId: original.id, sha256: original.sha256, checkedAt: "2026-12-14T00:00:00Z",
      checker: "fixture-image-byte-check", executed: true,
      reportRef: "fixture/original-texture.json", reportSha256: `sha256:${"a".repeat(64)}`,
      checks: { textures: "failed" },
    };
    expect(evaluateStudioBg3dAssetReview(original, [originalFailure]).status).toBe("quarantined");
    expect(evaluateStudioBg3dAssetReview(repaired, [originalFailure])).toMatchObject({ status: "unreviewed", allowNewSelection: true, recordedChecks: [] });
    const restoredFailure = { ...originalFailure, receiptId: "fixture-restored-texture-failure", assetId: repaired.id, sha256: repaired.sha256 };
    expect(selectStudioBg3dReviewedAssets([repaired], [originalFailure, restoredFailure])).toEqual([]);
    expect(evaluateStudioBg3dAssetReview(original, [originalFailure]).unresolvedReceiptIds).toEqual([originalFailure.receiptId]);
  });

  it("원본의 파일·권리·카메라·태그를 변경하지 않는다", () => {
    const entry = STUDIO_BG3D_HERO_V1_ORIGINAL_ENTRIES[0]!;
    const before = JSON.stringify(entry);
    const repaired = applyStudioBg3dHeroMaterialRepair(entry.slug, entry.desktopAsset)!;
    expect(JSON.stringify(entry)).toBe(before);
    expect(repaired.provenance).toBe(entry.desktopAsset.provenance);
    expect(repaired.thumbnailUrl).toBe(entry.desktopAsset.thumbnailUrl);
    expect(Object.isFrozen(repaired)).toBe(true);
    expect(Object.isFrozen(repaired.tags)).toBe(true);
    expect(entry.desktopAsset.tags).not.toContain("material-restored");
  });

  it("누락·중복·다른 원본의 기록으로 손상 원본을 다시 기본 선택에 올리지 않는다", () => {
    const original = STUDIO_BG3D_HERO_V1_ORIGINAL_ENTRIES[0]!;
    const selected = manifest.models.find((item) => item.sceneSlug === original.slug)!;
    const invalid = [
      null, {}, { ...manifest, models: [] },
      { ...manifest, models: [selected, selected] },
      { ...manifest, sourceFixSha256: "unverified" },
      { ...manifest, originalFilesPreserved: false },
    ];
    for (const evidence of invalid) expect(applyStudioBg3dHeroMaterialRepair(original.slug, original.desktopAsset, evidence)).toBeNull();
    for (const override of [
      { sourceSha256: "0".repeat(64) }, { sha256: selected.sourceSha256 }, { byteSize: 0 },
      { url: original.desktopAsset.url }, { sourceBinPrefixPreserved: false }, { normalAndOrmMapsReplaced: 3 },
      { inspection: { ...selected.inspection, executed: false } },
      { inspection: { ...selected.inspection, exitCode: 1 } },
      { inspection: { ...selected.inspection, analysisSha256: "missing" } },
    ]) {
      expect(applyStudioBg3dHeroMaterialRepair(original.slug, original.desktopAsset, { ...manifest, models: [{ ...selected, ...override }] })).toBeNull();
    }
  });
});
