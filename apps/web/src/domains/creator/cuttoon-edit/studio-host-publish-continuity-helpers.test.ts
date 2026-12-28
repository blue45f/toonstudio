import { describe, expect, it } from "vitest";

import { planStudioBg3dLtLayers, preserveStudioBg3dLtSceneAnchorAfterRemoval } from "../bg3d/studio-bg3d-lt-layer-plan";
import {
  CERAMIC_SHELVES, GALLERY_CURATOR, POTTERY_MENTOR, POTTERY_WHEEL, type AttributedStageModel,
} from "../contracts/studio-bg3d-attributed-props";
import {
  createDefaultStudioBg3dSceneDocument, STUDIO_BG3D_GLB_MIME,
  type StudioBg3dModelAttachment, type StudioBg3dModelNode, type StudioBg3dSceneDocument,
} from "../contracts/studio-bg3d-scene-document";
import type { PageState } from "../project/page-state";
import type { ImageEl } from "../studio-element-model";
import { createStudioCommunityAssetCredit } from "../workspace/community-asset-license";
import { collectStudioPublishPackageCreditsText } from "./studio-host-publish-continuity-runtime";

const workshop = [CERAMIC_SHELVES, POTTERY_MENTOR, GALLERY_CURATOR];
const image: ImageEl = {
  id: "image", type: "image", src: "data:image/png;base64,iVBORw0KGgo=", x: 0, y: 0, width: 640, height: 360, rotation: 0,
};

function attachment(model: AttributedStageModel, index: number): StudioBg3dModelAttachment {
  return {
    id: `model-${index}`, name: model.title, source: "local-library",
    mime: STUDIO_BG3D_GLB_MIME, hash: model.sha256, byteSize: model.byteSize,
    rights: {
      status: "licensed", commercialUse: true, attributionRequired: true,
      attribution: model.provenance.attribution, licenseName: model.provenance.license,
    },
  };
}

function scene(attachments: StudioBg3dModelAttachment[]): StudioBg3dSceneDocument {
  return {
    ...createDefaultStudioBg3dSceneDocument(), attachments,
    nodes: attachments.map<StudioBg3dModelNode>(({ id, name }, index) => ({
      id: `node-${index}`, name, kind: "model", attachmentId: id, visible: true, locked: false,
      castsShadow: true, receivesShadow: true,
      transform: { position: [index, 0, 0], rotation: [0, 0, 0], scale: [1, 1, 1] },
    })),
  };
}

function layers() {
  const { width, height, src } = image;
  const plan = planStudioBg3dLtLayers<ImageEl, StudioBg3dSceneDocument>({
    elements: [], groups: [], newElementTemplate: image,
    allocations: { bundleId: "workshop", groupId: "group", elementIds: { color: "color", "main-line": "line" } },
    render: {
      kind: "separated", width, height, bg3dScene: scene(workshop.map(attachment)),
      layers: [
        { role: "color", pngDataUrl: "data:image/png;base64,Q09MT1I=", width, height },
        { role: "main-line", pngDataUrl: src, width, height },
      ],
    },
  });
  if (!plan.ok) throw new Error(plan.code);
  return plan.nextElements;
}

function page(id: string, elements: ImageEl[]): PageState {
  return { id, elements, canvasH: 1080, bg: "#ffffff", bgGrad: null };
}

function expectCredits(lines: string[], models: readonly AttributedStageModel[]) {
  expect(lines).toHaveLength(models.length);
  for (const { title, provenance } of models) {
    const matching = lines.filter(line => line.includes(title));
    expect(matching).toHaveLength(1);
    expect(matching[0]).toContain(provenance.author);
    expect(matching[0]).toContain(provenance.sourceUrl);
    expect(matching[0]).toContain(provenance.licenseUrl);
  }
}

describe("원고 출판용 3D 출처", () => {
  it("LT 주선·보조와 다른 페이지의 동일 모델은 첨부 ID가 달라도 원본마다 한 줄만 기록한다", () => {
    const elements = layers();
    expect(elements[0].communityAssetCredit?.containsAi).toBe(true);
    expect(elements[1].bg3dScene?.attachments).toHaveLength(workshop.length);
    // 첫 페이지의 선반과 두 번째 페이지의 물레는 첨부 ID만 같다. 같은 선생님은 ID가 다르다.
    const other = scene([POTTERY_WHEEL, CERAMIC_SHELVES, POTTERY_MENTOR].map(attachment));
    const credits = collectStudioPublishPackageCreditsText("", [page("first", elements), page("second", [{ ...image, bg3dScene: other }])]);
    expectCredits(credits.split("\n"), [...workshop, POTTERY_WHEEL]);
  });

  it("보조만 남거나 주선의 장면을 승계한 경우에도 단독 3D 이미지와 같은 출처를 만든다", () => {
    const elements = layers();
    const [color, line] = elements;
    expect(color.bg3dScene).toBeUndefined();
    const promoted = preserveStudioBg3dLtSceneAnchorAfterRemoval(elements, [color]);
    expect(promoted[0].bg3dScene).toBe(line.bg3dScene);
    for (const images of [[color], promoted, [{ ...image, bg3dScene: line.bg3dScene }]]) {
      expectCredits(collectStudioPublishPackageCreditsText("", [page("page", images)]).split("\n"), workshop);
    }
  });

  it("원고에 쓴 이름, 스톡·커뮤니티·마켓과 등록되지 않은 첨부의 출처는 그대로 둔다", () => {
    const uploaded: StudioBg3dModelAttachment = {
      ...attachment(POTTERY_WHEEL, 0), source: "upload", hash: "sha256:" + "a".repeat(64),
      rights: { status: "licensed", commercialUse: true, attributionRequired: true, attribution: "개인 소품", licenseName: "개별 허가" },
    };
    const publicModel: StudioBg3dModelAttachment = {
      ...uploaded, id: "vase", source: "local-library", hash: "sha256:" + "b".repeat(64),
      rights: { status: "public-domain", commercialUse: true, attributionRequired: false, attribution: "꽃병 작가", licenseName: "CC0 1.0" },
    };
    const stockImageCredit = {
      photographerName: "사진 작가", photographerProfileUrl: "https://example.org/artist", unsplashPhotoPageUrl: "https://example.org/photo",
    };
    const communityAssetCredit = createStudioCommunityAssetCredit({
      assetId: "pattern", authorName: "무늬 작가", license: "cc-by-4.0", attributionText: "무늬 작가",
    });
    if (!communityAssetCredit) throw new Error("커뮤니티 출처를 만들지 못했습니다.");
    const marketplaceProvenance = {
      recordId: "shop", packageId: "market/cafe", resourceVersion: "1", publisherName: "마켓 작가",
      license: "cc-by-nc-4.0" as const, attributionText: "마켓 작가",
    };
    const lines = collectStudioPublishPackageCreditsText("  배경 감수  ", [page("credits", [
      { ...image, id: "photo", stockImageCredit }, { ...image, id: "photo-copy", stockImageCredit },
      { ...image, id: "upload", bg3dScene: scene([uploaded]) },
      { ...image, id: "market", bg3dScene: { ...scene([publicModel]), marketplaceProvenance } },
      { ...image, id: "community", communityAssetCredit },
      { ...image, id: "wheel", bg3dScene: scene([attachment(POTTERY_WHEEL, 0)]) },
    ])]).split("\n");
    expect(lines).toHaveLength(7);
    expect(lines[0]).toBe("배경 감수");
    expect(lines).toContain("사진 작가 · https://example.org/artist · https://example.org/photo");
    expect(lines).toContain("개인 소품 · 개별 허가");
    expect(lines).toContain("꽃병 작가 · CC0 1.0");
    expect(lines).toContainEqual(expect.stringMatching(/마켓 작가.*비상업 전용/u));
    expect(lines).toContainEqual(expect.stringMatching(/무늬 작가.*CC BY/u));
    expect(lines).toContainEqual(expect.stringContaining(POTTERY_WHEEL.provenance.sourceUrl));
  });

  it("같은 원본 해시를 가진 사용자 업로드의 개별 허가를 등록 모델의 귀속문으로 바꾸지 않는다", () => {
    const copy: StudioBg3dModelAttachment = {
      ...attachment(POTTERY_WHEEL, 0), source: "upload",
      rights: { status: "owned", commercialUse: true, attributionRequired: false, attribution: "사용자 제공" },
    };
    const credits = collectStudioPublishPackageCreditsText("", [page("page", [{ ...image, bg3dScene: scene([copy]) }])]);
    expect(credits).toBe("사용자 제공");
  });

  it("보조의 귀속문을 임의로 바꾸면 등록 모델의 원본 링크를 부여하지 않는다", () => {
    const [color] = layers();
    if (!color.communityAssetCredit) throw new Error("공방 출처가 없습니다.");
    const changed = { ...color, communityAssetCredit: { ...color.communityAssetCredit, attributionText: "다른 작가" } };
    const credits = collectStudioPublishPackageCreditsText("", [page("page", [changed])]);
    expect(credits).toContain("다른 작가");
    for (const model of workshop) expect(credits).not.toContain(model.provenance.sourceUrl);
  });
});
