import { describe, expect, it } from "vitest";
import type { StudioAssetRightsManifestAsset } from "./asset-rights-manifest";
import { assetLicenseBadge, summarizeAssetUsage, teamShelfState } from "./asset-license-badge";

const asset = (over: Partial<StudioAssetRightsManifestAsset>): StudioAssetRightsManifestAsset => ({
  assetId: "bg-1", assetVersion: "1",
  source: { kind: "builtin", id: "bg-1" } as StudioAssetRightsManifestAsset["source"],
  scope: ["current-work"],
  license: { id: "creator-owned", declaredId: null, label: "직접 제작", url: null },
  attribution: { requirement: "not-required", text: "" },
  commercialUse: "allowed", aiTraining: "unknown", redistribution: "allowed",
  expiryState: "none", expiresAt: null,
  usages: [{ pageId: "p1", elementId: "e1" }, { pageId: "p1", elementId: "e2" }, { pageId: null, elementId: null }],
  ...over,
});

describe("소재 라이선스 배지", () => {
  it("미확인은 허용으로 바꾸지 않는다", () => {
    expect(assetLicenseBadge(asset({ commercialUse: "unknown" })).labelKo).toBe("라이선스 미확인");
    expect(assetLicenseBadge(asset({ commercialUse: "prohibited" })).tone).toBe("bad");
    expect(assetLicenseBadge(asset({
      attribution: { requirement: "required", text: "출처: 작가" },
    })).labelKo).toContain("출처 표시");
  });

  it("사용 위치는 페이지 단위로만 센다", () => {
    expect(summarizeAssetUsage(asset({}))).toMatchObject({
      totalPlaces: 3, pageCount: 1, workWideCount: 1,
    });
  });

  it("재배포 미확인이면 팀 공유 확인 필요다", () => {
    expect(teamShelfState(asset({})).state).toBe("shareable");
    expect(teamShelfState(asset({ redistribution: "unknown" })).state).toBe("needs-confirmation");
    expect(teamShelfState(asset({ redistribution: "prohibited" })).state).toBe("not-shareable");
  });
});
