import { describe, expect, it } from "vitest";

import { buildStudioAssetRightsManifest } from "../assets/asset-rights-manifest";
import { projectStudioAssetRightsUsages } from "../assets/asset-rights-projection";
import type { El } from "../studio-element-model";
import { POTTERY_MENTOR, POTTERY_WHEEL, type AttributedStageModel } from "./studio-bg3d-attributed-props";
import { makeStudioBg3dLtLayerElement, resolveVerifiedBg3dCc0Rights, resolveVerifiedBg3dSceneRights } from "./studio-bg3d-lt-layer-element";

type ImageElement = Extract<El, { type: "image" }>;
const geometry = { x: 0, y: 0, width: 640, height: 360, rotation: 0, flipped: false, flippedY: false, skewX: 0, skewY: 0 };
const base = { id: "image", type: "image" as const, src: "data:image/png;base64,iVBORw0KGgo=", ...geometry };

function attachment(model: AttributedStageModel, id: string) {
  return {
    id, hash: model.sha256, byteSize: model.byteSize, source: "bundled",
    rights: {
      status: "licensed", commercialUse: true, attributionRequired: true,
      licenseName: model.provenance.license, attribution: model.provenance.attribution,
    },
  };
}

const mentor = attachment(POTTERY_MENTOR, "person");
const wheel = attachment(POTTERY_WHEEL, "wheel");
const scene = {
  attachments: [mentor, wheel],
  nodes: [mentor, wheel, wheel].map(({ id }) => ({ kind: "model", attachmentId: id })),
};

function layer(source: unknown, role: "color" | "main-line"): ImageElement {
  return makeStudioBg3dLtLayerElement<ImageElement, unknown>(base, { role, pngDataUrl: base.src },
    role, "studio", "group", "separated", geometry, "main-line", source, role, true);
}

function project(...elements: ImageElement[]) {
  return projectStudioAssetRightsUsages([{ id: "page", elements }]);
}

describe("한 원고에서 함께 쓴 등록 3D 모델의 출처", () => {
  it("배역과 물레를 각각 한 번씩 기록하고 LT 레이어마다 같은 귀속문과 AI 출처를 유지한다", () => {
    const models = [POTTERY_MENTOR, POTTERY_WHEEL];
    const attributionText = models.map(model => model.provenance.attribution).join(" · ");
    expect(resolveVerifiedBg3dSceneRights(scene)).toMatchObject({
      attributedModels: models, licenseId: "cc-by-4.0", attributionRequired: true, attributionText,
    });
    expect(resolveVerifiedBg3dCc0Rights(scene)).toBeNull();
    const anchor = layer(scene, "main-line");
    const color = layer(scene, "color");
    expect(anchor.communityAssetCredit).toBeUndefined();
    expect(color.communityAssetCredit).toMatchObject({
      containsAi: true, attributionText, authorName: [...new Set(models.map(model => model.provenance.author))].join(" · "),
    });
    const usages = project(anchor, color);
    expect(usages).toHaveLength(4);
    for (const model of models) {
      const applied = usages.filter(item => item.assetId === model.id);
      expect(applied.map(item => item.elementId)).toEqual(["main-line", "color"]);
      for (const item of applied) expect(item).toMatchObject({
        assetVersion: model.sha256, source: { kind: "ai-generated", id: model.id }, licenseId: "cc-by-4.0",
        licenseUrl: model.provenance.licenseUrl, attributionText: model.provenance.attribution, aiTraining: "unknown",
      });
    }
    const manifest = buildStudioAssetRightsManifest({ workId: "pottery", usages, attestation: {
      status: "confirmed", reviewedAt: "2026-12-26T00:00:00.000Z", reviewer: "검증용 원고",
    } });
    expect(manifest.assets).toHaveLength(2);
    expect(manifest.diagnostics).toEqual([]);
    expect(project({ ...color, bg3dScene: anchor.bg3dScene })).toEqual(project(color));
  });

  it("첨부와 배치가 어긋나거나 한 모델의 출처라도 다르면 장면 전체와 분리본의 권리를 확정하지 않는다", () => {
    for (const changed of [
      { ...scene, nodes: scene.nodes.slice(1) },
      { ...scene, marketplaceProvenance: { license: "cc0-1.0" } },
      ...[
        { id: wheel.id }, { hash: wheel.hash }, { byteSize: mentor.byteSize + 1 }, { source: "upload" },
        { rights: wheel.rights }, { rights: { ...mentor.rights, commercialUse: false } },
        { source: "local-library", rights: { ...mentor.rights, status: "public-domain", licenseName: "CC0", attributionRequired: false } },
      ].map(patch => ({ ...scene, attachments: [{ ...mentor, ...patch }, wheel] })),
    ]) {
      expect(resolveVerifiedBg3dSceneRights(changed)).toBeNull();
      expect(layer(changed, "color").communityAssetCredit).toBeUndefined();
      expect(project(layer(changed, "main-line"))).toMatchObject([{ licenseId: "unknown", commercialUse: "unknown" }]);
    }
  });

  it("분리한 레이어의 원본 목록이나 귀속문이 달라지면 등록 모델 권한을 부여하지 않는다", () => {
    const color = layer(scene, "color");
    const credit = color.communityAssetCredit;
    if (!credit) throw new Error("LT 레이어에 출처가 없습니다.");
    for (const patch of [
      { assetId: "bg3d:other:studio" }, { assetVersion: wheel.hash }, { attributionText: mentor.rights.attribution },
      { containsAi: false, licenseId: "cc0-1.0" as const }, { commercialUse: false },
    ]) {
      const changed = { ...color, communityAssetCredit: { ...credit, ...patch } };
      expect(project(changed)).toMatchObject([{ licenseId: "unknown", commercialUse: "unknown" }]);
    }
  });
});
