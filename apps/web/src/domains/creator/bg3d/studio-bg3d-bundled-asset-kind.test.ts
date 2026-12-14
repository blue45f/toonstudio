import { describe, expect, it } from "vitest";

import { canSelectStudioBg3dBundledAsset, getStudioBg3dBundledAssetKind, getStudioBg3dEnvironmentAsset, getStudioBg3dEnvironmentAssetByHash, STUDIO_BG3D_ENVIRONMENT_ASSETS, STUDIO_BG3D_ENVIRONMENT_CANDIDATES } from "./studio-bg3d-environment-catalog";
import { resolveStudioBg3dModelNormalizationScale } from "./studio-bg3d-model-runtime-admission";
import { STUDIO_BG3D_REVIEWED_PROPS, STUDIO_BG3D_REVIEWED_PROPS_MOBILE } from "./studio-bg3d-reviewed-prop-catalog";

describe("번들 소재의 배치 분류와 미터 단위", () => {
  it("검토 소품을 환경과 구분하면서 여섯 파일의 실제 크기는 그대로 유지한다", () => {
    for (const asset of [...STUDIO_BG3D_REVIEWED_PROPS, ...STUDIO_BG3D_REVIEWED_PROPS_MOBILE]) {
      expect(getStudioBg3dBundledAssetKind(asset.id)).toBe("prop");
      expect(resolveStudioBg3dModelNormalizationScale(asset.id, asset.bounds)).toBe(1);
    }
    const desk = STUDIO_BG3D_REVIEWED_PROPS.find(asset => asset.id === "ts-bg3d-study-desk-meshy-v1");
    expect(desk?.bounds[1]).toBeCloseTo(0.75, 6);
  });

  it("기존 번들 배경과 사용자 모델의 분류·정규화는 유지한다", () => {
    for (const asset of STUDIO_BG3D_ENVIRONMENT_CANDIDATES.filter(asset => asset.provenance.license === "CC0-1.0")) {
      expect(getStudioBg3dBundledAssetKind(asset.id)).toBe("environment");
      expect(resolveStudioBg3dModelNormalizationScale(asset.id, asset.bounds)).toBe(1);
    }
    expect(getStudioBg3dBundledAssetKind("user-model")).toBeNull();
    expect(resolveStudioBg3dModelNormalizationScale("user-model", [1, 0.75, 0.6])).toBe(2);
  });

  it("새 선택에서 제외한 번들도 저장 장면의 ID·해시 조회에서는 보존한다", () => {
    for (const asset of STUDIO_BG3D_ENVIRONMENT_CANDIDATES) {
      expect(canSelectStudioBg3dBundledAsset(asset.id)).toBe(STUDIO_BG3D_ENVIRONMENT_ASSETS.includes(asset));
      expect(getStudioBg3dEnvironmentAsset(asset.id)).toBe(asset);
      expect(getStudioBg3dEnvironmentAssetByHash(asset.sha256)).toBe(asset);
    }
    expect(canSelectStudioBg3dBundledAsset("unknown-bundled-id")).toBe(false);
  });
});
