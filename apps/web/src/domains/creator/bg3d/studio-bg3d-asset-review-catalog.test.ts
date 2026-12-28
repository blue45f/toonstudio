import { afterEach, describe, expect, it, vi } from "vitest";

import { ATTRIBUTED_STAGE_MODELS } from "../contracts/studio-bg3d-attributed-props";
import { STUDIO_BG3D_REVIEWED_PROPS, STUDIO_BG3D_REVIEWED_PROPS_MOBILE } from "./studio-bg3d-reviewed-prop-catalog";
import { evaluateStudioBg3dAssetReview, isStudioBg3dAssetReviewReceipt, type StudioBg3dAssetReviewReceipt } from "./studio-bg3d-asset-review";

const state = vi.hoisted(() => ({ receipts: [] as readonly unknown[] }));
vi.mock("./studio-bg3d-asset-review-receipts", () => ({ get STUDIO_BG3D_ASSET_REVIEW_RECEIPTS() { return state.receipts; } }));

async function loadCatalog(receipts: readonly unknown[]) {
  state.receipts = receipts;
  vi.resetModules();
  const catalog = await import("./studio-bg3d-environment-catalog");
  const library = await import("./studio-bg3d-bundled-environment-library");
  return { ...catalog, ...library };
}

afterEach(() => {
  state.receipts = [];
  vi.resetModules();
});

describe("실제 BG3D 선택 경로의 검사 기록 적용", () => {
  it("등록된 모델별 기술 검사 기록을 미술·렌더·제품 import 승인으로 확대하지 않는다", async () => {
    const { STUDIO_BG3D_ASSET_REVIEW_RECEIPTS: receipts } = await vi.importActual<typeof import("./studio-bg3d-asset-review-receipts")>("./studio-bg3d-asset-review-receipts");
    const positives = receipts.filter((receipt) => receipt.receiptId.startsWith("technical-"));
    const expected = [...STUDIO_BG3D_REVIEWED_PROPS, ...STUDIO_BG3D_REVIEWED_PROPS_MOBILE, ...ATTRIBUTED_STAGE_MODELS];
    expect(positives.map(receipt => receipt.assetId).sort()).toEqual(expected.map(model => model.id).sort());
    expect(positives.filter(receipt => receipt.assetId.endsWith("-mobile")).map(receipt => receipt.sha256).sort())
      .toEqual(STUDIO_BG3D_REVIEWED_PROPS_MOBILE.map(model => model.sha256).sort());
    for (const receipt of positives) {
      expect(isStudioBg3dAssetReviewReceipt(receipt)).toBe(true);
      const checks = ATTRIBUTED_STAGE_MODELS.some(model => model.id === receipt.assetId && model.sha256 === receipt.sha256)
        ? ["integrity", "structure", "geometry", "topology", "grounding", "textures"]
        : ["integrity", "geometry", "topology", "grounding", "textures"];
      expect(receipt.checks).toEqual(Object.fromEntries(checks.map(key => [key, "passed"])));
      expect(evaluateStudioBg3dAssetReview({ id: receipt.assetId, sha256: receipt.sha256 }, receipts)).toMatchObject({
        status: "checks-recorded", allowNewSelection: true,
        recordedChecks: checks,
      });
    }
  });

  it("실측 topology 8종은 카드·보조 패널에서 제외하고 기존 ID·해시·URL은 복구한다", async () => {
    const { STUDIO_BG3D_ASSET_REVIEW_RECEIPTS: receipts } = await vi.importActual<typeof import("./studio-bg3d-asset-review-receipts")>("./studio-bg3d-asset-review-receipts");
    const failures = receipts.filter((receipt) => receipt.checks.topology === "failed");
    expect(failures).toHaveLength(8);
    const catalog = await loadCatalog(receipts);
    const selected = catalog.STUDIO_BG3D_ENVIRONMENT_ASSETS;
    expect(selected.length).toBe(catalog.STUDIO_BG3D_ENVIRONMENT_CANDIDATES.length - failures.length);
    for (const receipt of failures) {
      expect(isStudioBg3dAssetReviewReceipt(receipt)).toBe(true);
      expect(receipt.checks).toEqual({ topology: "failed" });
      const original = catalog.getStudioBg3dEnvironmentAsset(receipt.assetId);
      expect(original?.sha256).toBe(receipt.sha256);
      expect(original?.provenance.commercialUse).toBe(true);
      expect(catalog.getStudioBg3dEnvironmentAssetByHash(receipt.sha256)?.id).toBe(receipt.assetId);
      expect(catalog.resolveStudioBg3dEnvironmentUrl(receipt.assetId)).toBe(original?.url);
      expect(catalog.isStudioBg3dEnvironmentAssetId(receipt.assetId)).toBe(true);
      expect(catalog.canSelectStudioBg3dBundledAsset(receipt.assetId)).toBe(false);
      for (const entries of [selected, catalog.STUDIO_BG3D_CC0_ENVIRONMENT_ASSETS,
        catalog.STUDIO_BG3D_BUNDLED_ENVIRONMENT_LIBRARY_ENTRIES,
        catalog.STUDIO_BG3D_SELECTABLE_AUTHORED_ENVIRONMENTS, catalog.STUDIO_BG3D_SELECTABLE_CYCLES_ENVIRONMENTS]) {
        expect(entries.some((entry) => entry.id === receipt.assetId)).toBe(false);
      }
    }
  });

  it("원본 후보의 권리와 미터 정규화를 유지하고 대체된 구판 쉼터를 새로 노출하지 않는다", async () => {
    const catalog = await loadCatalog([]);
    expect(catalog.STUDIO_BG3D_ENVIRONMENT_ASSETS).toEqual(catalog.STUDIO_BG3D_ENVIRONMENT_CANDIDATES);
    expect(catalog.STUDIO_BG3D_CC0_ENVIRONMENT_ASSETS).toEqual(catalog.STUDIO_BG3D_ENVIRONMENT_ASSETS.filter((asset) => asset.provenance.license === "CC0-1.0"));
    const oldId = "ts-bg3d-webtoon_riverside_park_pavilion-authored-v1";
    expect(catalog.getStudioBg3dEnvironmentAsset(oldId)?.id).toBe(oldId);
    expect(catalog.STUDIO_BG3D_SELECTABLE_AUTHORED_ENVIRONMENTS.some((asset) => asset.id === oldId)).toBe(false);
    expect(catalog.STUDIO_BG3D_SELECTABLE_AUTHORED_ENVIRONMENTS.some((asset) => asset.id === "ts-bg3d-hangang_riverside_pavilion-v2")).toBe(true);
    expect(catalog.canSelectStudioBg3dBundledAsset("unknown-local-id")).toBe(false);
    expect(catalog.canSelectStudioBg3dBundledAsset("ts-bg3d-hangang_riverside_pavilion-v2")).toBe(true);
    for (const entry of catalog.STUDIO_BG3D_BUNDLED_ENVIRONMENT_LIBRARY_ENTRIES) {
      const original = catalog.getStudioBg3dEnvironmentAsset(entry.id);
      expect(entry.status).toBe("catalog-ready");
      expect(entry.statusMessage).toContain("파일별 품질 기록 미연결");
      expect(entry.statusMessage).not.toContain("검사를 확인했어요");
      expect(entry.commercialUse).toBe(original?.provenance.commercialUse);
      expect(original?.normalization).toBe("authored-metres");
    }
  });

  it("부분 검사 기록과 다른 해시의 실패는 카드를 고품질로 승격하거나 잘못 차단하지 않는다", async () => {
    const baseline = await loadCatalog([]);
    const target = baseline.STUDIO_BG3D_ENVIRONMENT_CANDIDATES[0];
    expect(target).toBeDefined();
    if (!target) throw new Error("검사할 번들 후보가 필요합니다.");
    const record: StudioBg3dAssetReviewReceipt = {
      schema: "toonstudio.bg3d-asset-review/1", receiptId: "test-record", assetId: target.id, sha256: target.sha256,
      checkedAt: "2026-12-14T00:00:00Z", checker: "test-validator@1", executed: true,
      reportRef: "fixtures/report.json", reportSha256: "sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
      checks: { geometry: "passed" },
    };
    const recorded = await loadCatalog([record]);
    const card = recorded.STUDIO_BG3D_BUNDLED_ENVIRONMENT_LIBRARY_ENTRIES.find((entry) => entry.id === target.id);
    expect(card?.status).toBe("catalog-ready");
    expect(card?.statusMessage).toContain("실제 검사 기록 1항목");
    const wrongHash = await loadCatalog([{ ...record, sha256: "sha256:bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb", checks: { geometry: "failed" } }]);
    expect(wrongHash.STUDIO_BG3D_BUNDLED_ENVIRONMENT_LIBRARY_ENTRIES.some((entry) => entry.id === target.id)).toBe(true);
  });
});
