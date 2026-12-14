import { describe, expect, it } from "vitest";

import {
  evaluateStudioBg3dAssetReview,
  isStudioBg3dAssetReviewReceipt,
  selectStudioBg3dReviewedAssets,
  type StudioBg3dAssetReviewReceipt,
} from "./studio-bg3d-asset-review";

const HASH = "sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
const OTHER_HASH = "sha256:bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb";
const ASSET = Object.freeze({ id: "test-background", sha256: HASH, provenance: Object.freeze({ commercialUse: true }) });

function receipt(patch: Partial<StudioBg3dAssetReviewReceipt> = {}): StudioBg3dAssetReviewReceipt {
  return {
    schema: "toonstudio.bg3d-asset-review/1",
    receiptId: "geometry-report",
    assetId: ASSET.id,
    sha256: HASH,
    checkedAt: "2026-12-14T00:00:00Z",
    checker: "test-validator@1",
    executed: true,
    reportRef: "fixtures/geometry-report.json",
    reportSha256: OTHER_HASH,
    checks: { geometry: "failed" },
    ...patch,
  };
}

describe("에셋 파일별 검사 기록", () => {
  it("미검사와 일부 항목 검사 기록을 품질 통과로 표시하지 않는다", () => {
    expect(evaluateStudioBg3dAssetReview(ASSET, [])).toEqual({
      status: "unreviewed", allowNewSelection: true, recordedChecks: [], failedChecks: [], receiptIds: [], unresolvedReceiptIds: [],
    });
    expect(evaluateStudioBg3dAssetReview(ASSET, [receipt({ checks: { geometry: "passed" } })])).toMatchObject({
      status: "checks-recorded", allowNewSelection: true, recordedChecks: ["geometry"], failedChecks: [],
    });
  });

  it("실제 실패가 기록된 정확한 ID와 SHA만 신규 선택에서 제외한다", () => {
    const sameIdNewFile = { ...ASSET, sha256: OTHER_HASH };
    const sameFileOtherId = { ...ASSET, id: "other-background" };
    const assets = Object.freeze([ASSET, sameIdNewFile, sameFileOtherId]);
    expect(selectStudioBg3dReviewedAssets(assets, [receipt()])).toEqual([sameIdNewFile, sameFileOtherId]);
    expect(assets).toEqual([ASSET, sameIdNewFile, sameFileOtherId]);
    expect(ASSET.provenance.commercialUse).toBe(true);
    expect(evaluateStudioBg3dAssetReview(ASSET, [receipt()])).toMatchObject({
      status: "quarantined", failedChecks: ["geometry"], unresolvedReceiptIds: ["geometry-report"],
    });
  });

  it("실행·보고서·해시·검사 항목 증빙이 없거나 잘못되면 제외 근거로 쓰지 않는다", () => {
    const invalid = [
      null, {}, { ...receipt(), schema: "unsupported" },
      { ...receipt(), executed: false }, { ...receipt(), reportRef: "" },
      { ...receipt(), reportSha256: undefined }, { ...receipt(), sha256: "unverified" },
      { ...receipt(), checkedAt: "2026-02-30T00:00:00Z" },
      { ...receipt(), checkedAt: "2026-12-14" }, { ...receipt(), checker: "" },
      { ...receipt(), checks: {} }, { ...receipt(), checks: { score: "failed" } },
      { ...receipt(), checks: { geometry: { toString: () => "failed" } } },
      { ...receipt(), resolves: ["geometry-report"] },
    ];
    for (const record of invalid) {
      expect(isStudioBg3dAssetReviewReceipt(record)).toBe(false);
      expect(evaluateStudioBg3dAssetReview(ASSET, [record]).status).toBe("unreviewed");
      expect(selectStudioBg3dReviewedAssets([ASSET], [record])).toEqual([ASSET]);
    }
  });

  it("같은 파일의 실패 항목 모두를 명시적으로 재검사하면 가역적으로 복구한다", () => {
    const failure = receipt({ checks: { geometry: "failed", visual: "failed" } });
    const retest = receipt({
      receiptId: "retest", checkedAt: "2026-12-14T01:00:00.000Z",
      checks: { geometry: "passed", visual: "passed" }, resolves: [failure.receiptId],
    });
    for (const incomplete of [
      { ...retest, resolves: undefined }, { ...retest, checks: { geometry: "passed" as const } },
      { ...retest, checkedAt: failure.checkedAt }, { ...retest, sha256: OTHER_HASH },
      { ...retest, checks: { geometry: "passed" as const, visual: "failed" as const } },
    ]) expect(evaluateStudioBg3dAssetReview(ASSET, [failure, incomplete]).status).toBe("quarantined");
    expect(selectStudioBg3dReviewedAssets([ASSET], [failure, retest])).toEqual([ASSET]);
    expect(selectStudioBg3dReviewedAssets([ASSET], [])).toEqual([ASSET]);
    expect(evaluateStudioBg3dAssetReview(ASSET, [failure, retest]).status).toBe("checks-recorded");
  });

  it("뒤에 발생한 실패나 중복 영수증 ID를 앞선 재검사로 해제하지 않는다", () => {
    const failure = receipt();
    const retest = receipt({ receiptId: "retest", checkedAt: "2026-12-14T01:00:00Z", checks: { geometry: "passed" }, resolves: [failure.receiptId] });
    const later = receipt({ receiptId: "later-failure", checkedAt: "2026-12-14T02:00:00Z", checks: { grounding: "failed" } });
    expect(evaluateStudioBg3dAssetReview(ASSET, [failure, retest, later])).toMatchObject({
      status: "quarantined", failedChecks: ["grounding"], unresolvedReceiptIds: ["later-failure"],
    });
    expect(evaluateStudioBg3dAssetReview(ASSET, [failure, failure, retest]).status).toBe("quarantined");
    expect(evaluateStudioBg3dAssetReview(ASSET, [failure, retest, retest]).status).toBe("quarantined");
  });
});
