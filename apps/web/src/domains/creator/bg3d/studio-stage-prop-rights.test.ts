import { describe, expect, it } from "vitest";
import { FOLDING_CAMERA, PETAL_CUP } from "../contracts/studio-bg3d-attributed-props";
import { findLicensedStageModel } from "../contracts/studio-stage-licensed-models";
import { resolveStageRenderSources, stageModelCreditLine } from "../contracts/studio-stage-render-credit";
import { STUDIO_BG3D_REVIEWED_PROPS, STUDIO_BG3D_REVIEWED_PROPS_MOBILE } from "./studio-bg3d-reviewed-prop-catalog";
import { STUDIO_STAGE_TRIPO_SET_PACK, STUDIO_STAGE_VERIFIED_PROP_PACK } from "./studio-stage-mcp-asset-packs";

const cup = {
  id: "cup", hash: PETAL_CUP.sha256, byteSize: PETAL_CUP.byteSize, source: "bundled",
  rights: { status: "licensed", licenseName: "CC BY 4.0", attributionRequired: true, commercialUse: true,
    attribution: PETAL_CUP.provenance.attribution },
};

function stage<T extends { id: string }>(asset: T) {
  const attachments = [cup, asset];
  return { id: "page", bg3dScene: { attachments,
    nodes: attachments.map(({ id }) => ({ kind: "model", attachmentId: id })) } };
}

describe("공방 소품과 다른 가구의 이용 조건", () => {
  it("따로 모델링한 꽃잎 찻잔과 필름카메라에는 참고한 시안의 출처와 제작 내용을 넣는다", () => {
    for (const item of [PETAL_CUP, FOLDING_CAMERA]) {
      const line = stageModelCreditLine(item);
      expect(line).toContain('Design reference "' + item.title + '"');
      expect(line).toContain(item.provenance.sourceUrl);
      expect(line).toContain(item.changesEn);
    }
  });

  it("같은 장면의 장소와 소품을 카탈로그에 등록된 해시와 바이트 수로 각각 검증한다", () => {
    const pack = [...STUDIO_STAGE_VERIFIED_PROP_PACK, ...STUDIO_STAGE_TRIPO_SET_PACK];
    expect(new Set(pack.map(item => item.sha256)).size).toBe(pack.length);
    for (const item of pack) {
      const hash = "sha256:" + item.sha256;
      const asset = { id: "furniture", hash, byteSize: item.byteLength, source: "local-library",
        rights: { status: "licensed", licenseName: item.rightsLicenseTier, attributionRequired: false, commercialUse: true } };
      expect(resolveStageRenderSources(stage(asset)), item.id).toEqual({
        attributed: [PETAL_CUP], licensed: [{
          id: item.id, sha256: hash, source: asset.source, byteSize: asset.byteSize, license: item.rightsLicenseTier,
        }],
      });
      expect(resolveStageRenderSources(stage({ ...asset, byteSize: item.byteLength + 1 }))).toBeUndefined();
      expect(resolveStageRenderSources(stage({ ...asset, source: "bundled" }))).toBeUndefined();
    }
  });

  it("원목 책상과 벤치는 기기별 내장 파일의 사용권을 유지하고 관계없는 출처를 덮지 않는다", () => {
    const all = [...STUDIO_BG3D_REVIEWED_PROPS, ...STUDIO_BG3D_REVIEWED_PROPS_MOBILE];
    expect(all.length).toBeGreaterThan(1);
    for (const { id, sha256, byteSize, provenance } of all) {
      const asset = { id, hash: sha256, byteSize, source: "bundled",
        rights: { status: "licensed", licenseName: provenance.license, attributionRequired: false, commercialUse: true } };
      const model = findLicensedStageModel(sha256);
      expect(model).toEqual({ id, sha256, byteSize, source: asset.source, license: provenance.license });
      expect(resolveStageRenderSources(stage(asset))).toEqual({ attributed: [PETAL_CUP], licensed: [model] });
      expect(resolveStageRenderSources(stage({ ...asset, source: "local-library" }))).toBeUndefined();
      expect(resolveStageRenderSources({ ...stage(asset), communityAssetCredit: { assetId: "separate" } })).toBeNull();
    }
  });
});
