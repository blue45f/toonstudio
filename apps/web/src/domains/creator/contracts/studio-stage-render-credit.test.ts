import { describe, expect, it } from "vitest";
import { buildStudioAssetRightsManifest } from "../assets/asset-rights-manifest";
import { projectStudioAssetRightsUsages } from "../assets/asset-rights-projection";
import type { ImageEl } from "../studio-element-model";
import { CERAMIC_SHELVES, POTTERY_MENTOR } from "./studio-bg3d-attributed-props";
import { remapStudioBg3dLtCopiedBundles } from "./studio-bg3d-lt-copy-remap";
import {
  makeStudioBg3dLtLayerElement, resolveVerifiedBg3dCc0Rights, resolveVerifiedBg3dSceneRights,
} from "./studio-bg3d-lt-layer-element";
import { ILLUSTRATED_STAGE_FILES } from "./studio-stage-licensed-models";
import { attributedStageModelsForElement, stageModelCreditLine } from "./studio-stage-render-credit";

const geometry = { x: 0, y: 0, width: 360, height: 480, rotation: 0, flipped: false, flippedY: false, skewX: 0, skewY: 0 };
const base = { ...geometry, id: "frame", type: "image" as const, src: "data:image/png;base64,iVBORw0KGgo=" };
function render(scene: unknown, role: "color" | "main-line", image: ImageEl = base): ImageEl {
  return makeStudioBg3dLtLayerElement<ImageEl, unknown>(image, { role, pngDataUrl: image.src },
    role, "scene", "group", "separated", geometry, "main-line", scene, role, true);
}
const shelf = {
  id: "window", hash: CERAMIC_SHELVES.sha256, byteSize: CERAMIC_SHELVES.byteSize, source: "bundled",
  rights: { status: "licensed", commercialUse: true, attributionRequired: true, licenseName: "CC BY 4.0",
    attribution: CERAMIC_SHELVES.provenance.attribution },
};
const friend = {
  id: "mochi", source: "local-library", hash: "sha256:" + "f".repeat(64),
  rights: { status: "public-domain", commercialUse: true, attributionRequired: false, licenseName: "CC0-1.0" },
};
function model(profile: "desktop" | "mobile") {
  const file = ILLUSTRATED_STAGE_FILES.seoyun[profile];
  return {
    id: "actor", hash: "sha256:" + file.sha256, byteSize: file.byteLength, source: "local-library",
    rights: { status: "licensed", licenseName: "paid-api-commercial", commercialUse: true, attributionRequired: false },
  };
}
function shot(...attachments: { id: string }[]) {
  return { attachments, nodes: attachments.map(({ id }) => ({ kind: "model", attachmentId: id })) };
}
const rights = (image: ImageEl) => projectStudioAssetRightsUsages([{ id: "page", elements: [image] }]);

describe("저작자 표시가 필요한 배경과 별도 사용권이 있는 인물", () => {
  it.each(["desktop", "mobile"] as const)("%s에서 공방·서윤·모찌를 재개방해도 원본별 제한과 출처를 구별한다", profile => {
    const actor = model(profile);
    const scene = shot(friend, actor, shelf, { ...actor, id: "second" });
    expect(resolveVerifiedBg3dSceneRights(scene)).toBeNull();
    expect(resolveVerifiedBg3dCc0Rights(scene)).toBeNull();
    const anchor = render(scene, "main-line");
    const color = render(scene, "color");
    expect(color.communityAssetCredit?.attributionText).toBe(CERAMIC_SHELVES.provenance.attribution);
    expect(color.bg3dLtLicensedModelHashes).toEqual([actor.hash]);
    expect(anchor.bg3dLtLicensedModelHashes).toBeUndefined();
    for (const original of [anchor, color, { ...color, bg3dScene: anchor.bg3dScene }]) {
      const image = JSON.parse(JSON.stringify(original)) as ImageEl;
      const entries = rights(image);
      expect(entries).toMatchObject([
        { assetId: CERAMIC_SHELVES.id, assetVersion: shelf.hash, licenseId: "cc-by-4.0",
          attributionRequired: true, attributionText: shelf.rights.attribution, aiTraining: "unknown" },
        { assetId: "webtoon-seoyun", assetVersion: actor.hash, licenseId: "custom", licenseLabel: "paid-api-commercial",
          commercialUse: "allowed", attributionRequired: false, aiTraining: "prohibited", redistribution: "prohibited" },
      ]);
      const manifest = buildStudioAssetRightsManifest({ workId: "work", usages: entries });
      expect(manifest.assets).toHaveLength(2);
      expect(attributedStageModelsForElement(image)).toEqual([CERAMIC_SHELVES]);
      const line = stageModelCreditLine(CERAMIC_SHELVES);
      expect(line).toContain(CERAMIC_SHELVES.provenance.sourceUrl);
      expect(line).toContain(CERAMIC_SHELVES.provenance.licenseUrl);
      expect(line).not.toContain(actor.hash);
    }
  });

  it("배역만 남거나 배경만 남은 경우 다시 그린 레이어에서 이전 조건을 없앤다", () => {
    const actor = model("desktop");
    const mixed = render(shot(actor, shelf), "color");
    const solo = render(shot(actor), "color", mixed);
    expect(solo.communityAssetCredit).toBeUndefined();
    expect(rights(solo)).toMatchObject([{ assetId: "webtoon-seoyun", aiTraining: "prohibited" }]);
    const empty = render(shot(shelf), "color", solo);
    expect(empty.bg3dLtLicensedModelHashes).toBeUndefined();
    expect(rights(empty)).toMatchObject([{ assetId: CERAMIC_SHELVES.id }]);
  });

  it("LT 전체와 보조 한 장, 주선만 복사해도 귀속문과 학습 금지를 새 레이어에 연결한다", () => {
    const scene = shot(shelf, model("desktop"));
    const anchor = render(scene, "main-line");
    const color = render(scene, "color");
    for (const copies of [[anchor], [color], [anchor, color]]) {
      for (const image of remapStudioBg3dLtCopiedBundles(copies, false)) {
        if (image.type !== "image") throw new Error("복사된 이미지가 없습니다.");
        expect(image.bg3dLtBundleId).not.toBe("scene");
        expect(rights(image)).toMatchObject([
          { assetId: CERAMIC_SHELVES.id }, { assetId: "webtoon-seoyun", aiTraining: "prohibited" },
        ]);
        expect(attributedStageModelsForElement(image)).toEqual([CERAMIC_SHELVES]);
      }
    }
  });

  it("단독 복사된 LT 보조 레이어를 다시 복사해도 새 ID로 귀속 정보를 검증·갱신하고 위조 ID는 거부한다", () => {
    const color = render(shot(shelf, model("desktop")), "color");
    const [detached] = remapStudioBg3dLtCopiedBundles([{ ...color, id: "copy-1" }], false, new Map([[color.id, "copy-1"]]));
    if (detached?.type !== "image") throw new Error("첫 복사본이 없습니다.");
    expect(detached.bg3dLtBundleId).toBeUndefined();
    expect(rights(detached)).toMatchObject([
      { assetId: CERAMIC_SHELVES.id, licenseId: "cc-by-4.0", attributionRequired: true },
      { assetId: "webtoon-seoyun", aiTraining: "prohibited" },
    ]);

    const [recopied] = remapStudioBg3dLtCopiedBundles([{ ...detached, id: "copy-2" }], false, new Map([["copy-1", "copy-2"]]));
    if (recopied?.type !== "image") throw new Error("재복사본이 없습니다.");
    expect(recopied.communityAssetCredit?.assetId).toBe(`bg3d:${CERAMIC_SHELVES.id}:copy-2`);
    expect(rights(recopied)).toMatchObject([
      { assetId: CERAMIC_SHELVES.id, licenseId: "cc-by-4.0", attributionRequired: true },
      { assetId: "webtoon-seoyun", aiTraining: "prohibited" },
    ]);
    expect(attributedStageModelsForElement(recopied)).toEqual([CERAMIC_SHELVES]);

    const [tampered] = remapStudioBg3dLtCopiedBundles([{ ...detached, id: "copy-3" }], false, new Map([["wrong-source", "copy-3"]]));
    if (tampered?.type !== "image") throw new Error("위조 비교 복사본이 없습니다.");
    expect(rights(tampered)).toMatchObject([{ licenseId: "unknown" }]);
    expect(attributedStageModelsForElement(tampered)).toEqual([]);
  });

  it("원본·사용 조건·승계한 참조가 하나라도 다르면 권한을 만들지 않는다", () => {
    const actor = model("desktop");
    for (const change of [
      { byteSize: actor.byteSize - 1 }, { source: "upload" }, { hash: friend.hash }, { rights: friend.rights },
      { rights: { ...actor.rights, commercialUse: false } }, { rights: { ...actor.rights, attributionRequired: true } },
      { rights: { ...actor.rights, licenseName: "CC BY 4.0" } }, { id: shelf.id },
    ]) {
      const main = render(shot(shelf, { ...actor, ...change }), "main-line");
      expect(rights(main)).toMatchObject([{ licenseId: "unknown", commercialUse: "unknown" }]);
    }
    const scene = shot(actor, shelf);
    const promotion = { ...render(scene, "color"), bg3dScene: render(scene, "main-line").bg3dScene };
    for (const hashes of [[model("mobile").hash], [POTTERY_MENTOR.sha256], [actor.hash, actor.hash], [], undefined]) {
      const changed = { ...promotion, bg3dLtLicensedModelHashes: hashes };
      expect(rights(changed)).toMatchObject([{ licenseId: "unknown" }]);
      expect(attributedStageModelsForElement(changed)).toEqual([]);
    }
  });
});
