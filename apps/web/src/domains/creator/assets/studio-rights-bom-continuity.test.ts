import { describe, expect, it } from "vitest";

import {
  buildStudioAssetRightsManifest,
  isToonStudioStandardLicenseId,
} from "./asset-rights-manifest";
import { projectStudioAssetRightsUsages } from "./asset-rights-projection";
import {
  createStudioMarketplaceImageRecord,
  createStudioMarketplaceRecordProvenance,
} from "./marketplace-assets";
import { studioAssetInsertMetadataPatch } from "../catalog/studio-bundle-source-credit";
import {
  resolveVerifiedBg3dCc0Rights,
  resolveVerifiedBg3dSceneRights,
} from "../contracts/studio-bg3d-lt-layer-element";
import {
  createDefaultStudioBg3dSceneDocument,
  normalizeStudioBg3dSceneDocument,
  serializeStudioBg3dSceneDocument,
  type StudioBg3dSceneDocument,
} from "../bg3d/studio-bg3d-scene-document";
import { collectStudioPublishPackageCreditsText } from "../cuttoon-edit/studio-host-publish-continuity-helpers";
import { createStudioCommunityAssetCredit } from "../workspace/community-asset-license";
import {
  createStudioOriginalFreeAssetRecord,
  STUDIO_ORIGINAL_FREE_ASSETS,
} from "../workspace/original-free-asset-packs";
import type { El } from "../studio-element-model";
import type { PageState } from "../project/page-state";

const ATTESTATION = {
  status: "confirmed" as const,
  reviewedAt: "2026-12-25T10:00:00.000Z",
  reviewer: "납품 검수자",
};

function makeImageEl(overrides: Partial<Extract<El, { type: "image" }>> = {}): Extract<El, { type: "image" }> {
  return {
    id: "img-1",
    type: "image",
    src: "data:image/png;base64,iVBORw0KGgo=",
    x: 0,
    y: 0,
    width: 320,
    height: 180,
    rotation: 0,
    ...overrides,
  };
}

function makeProceduralScene(
  marketplaceProvenance?: StudioBg3dSceneDocument["marketplaceProvenance"],
): StudioBg3dSceneDocument {
  return normalizeStudioBg3dSceneDocument({
    ...createDefaultStudioBg3dSceneDocument(),
    attachments: [],
    nodes: [
      {
        id: "node-room-floor",
        name: "바닥",
        kind: "primitive",
        primitiveKind: "box",
        color: "#e6dfd3",
        transform: { position: [0, 0, 0], rotation: [0, 0, 0], scale: [6, 0.2, 6] },
        visible: true,
        locked: false,
        castsShadow: true,
        receivesShadow: true,
      },
    ],
    ...(marketplaceProvenance ? { marketplaceProvenance } : {}),
  });
}

describe("Studio Rights BOM & publish preflight continuity", () => {
  it("Break 1: toonstudio-standard와 toonspectrum-standard를 ZodError 없이 표준 사용권(재배포 금지)으로 일관 처리한다", () => {
    expect(isToonStudioStandardLicenseId("toonstudio-standard")).toBe(true);
    expect(isToonStudioStandardLicenseId("toonspectrum-standard")).toBe(true);
    expect(isToonStudioStandardLicenseId("cc0-1.0")).toBe(false);

    const credit = createStudioCommunityAssetCredit({
      assetId: "market-std-1",
      assetVersion: "1.2.0",
      authorName: "스튜디오 작가",
      license: "toonstudio-standard",
    });
    expect(credit).not.toBeNull();
    expect(credit?.assetVersion).toBe("1.2.0");

    const usages = projectStudioAssetRightsUsages([
      {
        id: "page-1",
        elements: [makeImageEl({ id: "std-img", communityAssetCredit: credit! })],
      },
    ]);
    expect(usages[0]).toMatchObject({
      assetId: "market-std-1",
      assetVersion: "1.2.0",
      licenseId: "toonstudio-standard",
      redistribution: "prohibited",
      commercialUse: true,
    });

    const result = buildStudioAssetRightsManifest({
      workId: "work-std-1",
      usages,
      attestation: ATTESTATION,
    });
    expect(result.readyForPublishPreflight).toBe(true);
    expect(result.errors).toHaveLength(0);
    expect(result.assets[0]?.license.id).toBe("toonstudio-standard");
    expect(result.assets[0]?.redistribution).toBe("prohibited");
    expect(result.assets[0]?.commercialUse).toBe("allowed");
  });

  it("Break 2 & 3: 원본 무료 2D 소재는 1차 표준 권리를 갖고, 마켓 provenance가 CC-BY/CC-BY-NC/표준 사용권을 우선 덮어쓴다", async () => {
    const sampleOriginal = STUDIO_ORIGINAL_FREE_ASSETS[0]!;
    const standalone = createStudioOriginalFreeAssetRecord(sampleOriginal);
    expect(standalone.rights).toMatchObject({
      licenseId: "toonstudio-standard",
      version: "1.0.0",
      status: "first-party",
      rightsConfirmed: true,
    });
    const standalonePatch = studioAssetInsertMetadataPatch(standalone);
    expect(standalonePatch.communityAssetCredit).toMatchObject({
      licenseId: "toonstudio-standard",
      assetVersion: "1.0.0",
    });

    const ccByProvenance = createStudioMarketplaceRecordProvenance({
      id: "rel-ccby-01",
      packageId: "community/asset/ccby-01",
      resourceVersion: "2.1.0",
      name: "저작자 표시 배경",
      license: "cc-by-4.0",
      attributionText: "홍길동 스튜디오 (https://example.org/hong)",
      publisher: { id: "pub-1", name: "홍길동", avatar: null },
      containsAi: false,
    });
    const ccByRecord = await createStudioMarketplaceImageRecord(sampleOriginal, undefined, ccByProvenance);
    const ccByPatch = studioAssetInsertMetadataPatch(ccByRecord);
    expect(ccByPatch.communityAssetCredit).toMatchObject({
      assetId: "rel-ccby-01",
      assetVersion: "2.1.0",
      licenseId: "cc-by-4.0",
      attributionRequired: true,
      attributionText: "홍길동 스튜디오 (https://example.org/hong)",
      commercialUse: true,
    });

    const ccByUsages = projectStudioAssetRightsUsages([
      { id: "page-1", elements: [makeImageEl({ id: "el-ccby", ...ccByPatch })] },
    ]);
    const ccByManifest = buildStudioAssetRightsManifest({
      workId: "work-ccby",
      usages: ccByUsages,
      attestation: ATTESTATION,
    });
    expect(ccByManifest.readyForPublishPreflight).toBe(true);
    expect(ccByManifest.diagnostics.map((d) => d.code)).not.toContain("ASSET_VERSION_MISSING");

    const ccByNcProvenance = createStudioMarketplaceRecordProvenance({
      id: "rel-nc-01",
      packageId: "community/asset/nc-01",
      resourceVersion: "1.0.0",
      name: "비상업 전용 소품",
      license: "cc-by-nc-4.0",
      attributionText: "김작가",
      publisher: { id: "pub-2", name: "김작가", avatar: null },
      containsAi: false,
    });
    const ccByNcRecord = await createStudioMarketplaceImageRecord(sampleOriginal, undefined, ccByNcProvenance);
    const ccByNcPatch = studioAssetInsertMetadataPatch(ccByNcRecord);
    const ncUsages = projectStudioAssetRightsUsages([
      { id: "page-1", elements: [makeImageEl({ id: "el-nc", ...ccByNcPatch })] },
    ]);
    const ncManifest = buildStudioAssetRightsManifest({
      workId: "work-nc",
      usages: ncUsages,
      attestation: ATTESTATION,
    });
    expect(ncManifest.readyForPublishPreflight).toBe(false);
    expect(ncManifest.errors.map((e) => e.code)).toContain("COMMERCIAL_USE_PROHIBITED");
  });

  it("Break 4: BG3D 마켓 출처는 직렬화 왕복 후에도 cc0/cc-by/표준 사용권을 투영하고 비상업·VRM·미검증 업로드는 차단한다", () => {
    const ccByScene = makeProceduralScene({
      recordId: "rel-3d-ccby",
      packageId: "community/3d-preset/school-hall",
      resourceVersion: "1.4.0",
      license: "cc-by-4.0",
      attributionText: "3D 공방 하나",
      publisherName: "하나",
      title: "학교 복도 3D",
    });
    expect(serializeStudioBg3dSceneDocument(ccByScene)).not.toBeNull();
    expect(ccByScene.marketplaceProvenance?.license).toBe("cc-by-4.0");
    expect(resolveVerifiedBg3dCc0Rights(ccByScene)).toBeNull();
    expect(resolveVerifiedBg3dSceneRights(ccByScene)).toMatchObject({
      licenseId: "cc-by-4.0",
      assetVersion: "1.4.0",
      attributionRequired: true,
      attributionText: "3D 공방 하나",
      commercialUse: "allowed",
      redistribution: "allowed",
    });

    const stdScene = makeProceduralScene({
      recordId: "rel-3d-std",
      packageId: "community/3d-preset/cafe",
      resourceVersion: "1.0.0",
      license: "toonstudio-standard",
      attributionText: "",
      publisherName: "카페제작자",
    });
    expect(resolveVerifiedBg3dSceneRights(stdScene)).toMatchObject({
      licenseId: "toonstudio-standard",
      redistribution: "prohibited",
      commercialUse: "allowed",
      attributionRequired: false,
    });

    const ncScene = makeProceduralScene({
      recordId: "rel-3d-nc",
      packageId: "community/3d-preset/noncomm",
      resourceVersion: "1.0.0",
      license: "cc-by-nc-4.0",
      attributionText: "비상업 3D 작가",
      publisherName: "비상업 3D 작가",
    });

    // VRM 결합 장면은 fail-closed 차단
    expect(resolveVerifiedBg3dSceneRights(ccByScene, { hasVrmScene: true })).toBeNull();

    const pages: PageState[] = [
      {
        id: "page-1",
        bg: "#ffffff",
        bgGrad: null,
        canvasH: 1080,
        elements: [
          makeImageEl({ id: "bg3d-ccby", bg3dScene: ccByScene }),
          makeImageEl({ id: "bg3d-std", bg3dScene: stdScene }),
        ],
      },
    ];
    const okUsages = projectStudioAssetRightsUsages(pages);
    const okManifest = buildStudioAssetRightsManifest({
      workId: "work-3d-ok",
      usages: okUsages,
      attestation: ATTESTATION,
    });
    expect(okManifest.readyForPublishPreflight).toBe(true);
    expect(okManifest.assets.find((a) => a.assetId === "market-3d:rel-3d-std")?.redistribution).toBe("prohibited");

    const credits = collectStudioPublishPackageCreditsText("", pages);
    expect(credits).toContain("3D 공방 하나");
    expect(credits).toContain("CC BY");

    const ncManifest = buildStudioAssetRightsManifest({
      workId: "work-3d-nc",
      usages: projectStudioAssetRightsUsages([
        { id: "page-1", elements: [makeImageEl({ id: "bg3d-nc", bg3dScene: ncScene })] },
      ]),
      attestation: ATTESTATION,
    });
    expect(ncManifest.readyForPublishPreflight).toBe(false);
    expect(ncManifest.errors.map((e) => e.code)).toContain("COMMERCIAL_USE_PROHIBITED");

    const ncCredits = collectStudioPublishPackageCreditsText("", [
      { id: "page-1", bg: "#ffffff", bgGrad: null, canvasH: 1080, elements: [makeImageEl({ id: "bg3d-nc", bg3dScene: ncScene })] },
    ]);
    expect(ncCredits).toContain("비상업 전용");
  });
});
