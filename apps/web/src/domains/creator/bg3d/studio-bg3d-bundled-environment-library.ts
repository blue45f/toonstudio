import { findAttributedStageModel } from "../contracts/studio-bg3d-attributed-props";
import { bg3dPanelStatusText } from "../studio-bg3d-panel-status-i18n";
import { STUDIO_BG3D_CC0_ENVIRONMENT_ASSETS, STUDIO_BG3D_ENVIRONMENT_ASSETS, type StudioBg3dEnvironmentAsset } from "./studio-bg3d-environment-catalog";
import { evaluateStudioBg3dAssetReview } from "./studio-bg3d-asset-review";
import { STUDIO_BG3D_ASSET_REVIEW_RECEIPTS } from "./studio-bg3d-asset-review-receipts";

import type { Bg3dModelImportItem, Bg3dModelLibraryEntry } from "./bg3d-model-library";

// Blender 제작 기록과 사용 소재를 확인한 원본만 등록한다. 같은 이름으로 교체한 파일은 다시 검수한다.
const REVIEWED_ORIGINALS = new Map([
  ["ts-bg3d-botanical_glasshouse-v1", "sha256:4b086a8d02981d579d0f59882891e8e055ed89130123f57a846bfa3af7213407"],
  ["ts-bg3d-coastal_signal_station-v1", "sha256:f7f1f46af95514ce270f33df892d5c9011cf06ee0f81db9a2bb7ebfa94666d64"],
  ["ts-bg3d-hanok_market_courtyard-v6", "sha256:c06e58711141e5de2f86de544ec0db20edaffa777b2edfc5ac778e056aa04542"],
]);

function isReviewedOriginal(asset: StudioBg3dEnvironmentAsset): boolean {
  const { provenance } = asset;
  return REVIEWED_ORIGINALS.get(asset.id) === asset.sha256 && STUDIO_BG3D_CC0_ENVIRONMENT_ASSETS.includes(asset)
    && provenance.author === "ToonStudio" && provenance.license === "CC0-1.0"
    && (provenance.origin === "original-procedural" || provenance.origin === "original-procedural-with-cc0-sources")
    && provenance.externalResources === 0 && !provenance.attributionRequired;
}

export function bundledEnvironmentImportMetadata(
  asset: StudioBg3dEnvironmentAsset,
): Omit<Bg3dModelImportItem, "file"> {
  const { provenance, sha256 } = asset;
  const model = findAttributedStageModel(sha256);
  // 상업적 사용과 원본 동봉은 별개다. 실제 바이트는 아래 해시로 검증한 뒤에만 등록한다.
  const canRedistribute = isReviewedOriginal(asset) || (model && model.id === asset.id && model.byteSize === asset.byteSize
    && model.provenance === provenance && provenance.license === "CC BY 4.0");
  return {
    expectedSha256: sha256,
    rights: {
      status: provenance.license === "CC0-1.0" ? "public-domain" : "licensed",
      commercialUse: provenance.commercialUse,
      attributionRequired: provenance.attributionRequired,
      licenseName: provenance.license === "CC0-1.0" ? "CC0 1.0" : provenance.license,
      ...(provenance.attributionRequired && { attribution: provenance.attribution, aiGenerated: "yes" as const }),
    },
    ...(canRedistribute && { ingress: { kind: "studio-generated", modelFileExport: "allowed" } }),
  };
}

/**
 * Deployment-owned environments are available without opening the user's SQLite/OPFS library.
 * Keeping this projection free of persistence imports lets the Models panel remain useful when
 * local storage is unavailable, denied, or corrupt while upload/save operations still fail closed.
 */
export const STUDIO_BG3D_BUNDLED_ENVIRONMENT_LIBRARY_ENTRIES = Object.freeze(
  STUDIO_BG3D_ENVIRONMENT_ASSETS.map((asset): Bg3dModelLibraryEntry => {
    const review = evaluateStudioBg3dAssetReview(asset, STUDIO_BG3D_ASSET_REVIEW_RECEIPTS);
    const license = asset.provenance.attributionRequired ? asset.provenance.license : asset.provenance.license === "CC0-1.0"
      ? bg3dPanelStatusText("studio.bg3dPanelStatus.bundled.cc0License", "CC0 번들")
      : bg3dPanelStatusText("studio.bg3dPanelStatus.bundled.providerLicense", { provider: asset.provenance.provider ?? "Provider" }, "{provider} 약관 번들");
    const quality = review.status === "unreviewed"
      ? bg3dPanelStatusText("studio.bg3dPanelStatus.bundled.unreviewed", "파일별 품질 기록 미연결")
      : bg3dPanelStatusText("studio.bg3dPanelStatus.bundled.reviewCount", { count: review.recordedChecks.length }, "실제 검사 기록 {count}항목");
    return Object.freeze({
      id: asset.id,
      name: asset.name,
      format: "glb",
      source: "sample",
      thumbnail: asset.thumbnailUrl,
      createdAt: 0,
      updatedAt: 0,
      status: "catalog-ready",
      canUse: review.allowNewSelection,
      statusMessage: bg3dPanelStatusText("studio.bg3dPanelStatus.bundled.status", { license, quality }, "{license} · {quality} · 배치할 때 GLB를 검사해요."),
      contentHash: asset.sha256,
      byteSize: asset.byteSize,
      commercialUse: asset.provenance.commercialUse,
    });
  }),
);

export function copyStudioBg3dBundledEnvironmentLibraryEntries(): Bg3dModelLibraryEntry[] {
  return [...STUDIO_BG3D_BUNDLED_ENVIRONMENT_LIBRARY_ENTRIES];
}
