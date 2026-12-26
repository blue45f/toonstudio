import { bg3dPanelStatusText } from "../studio-bg3d-panel-status-i18n";
import { STUDIO_BG3D_ENVIRONMENT_ASSETS } from "./studio-bg3d-environment-catalog";
import { evaluateStudioBg3dAssetReview } from "./studio-bg3d-asset-review";
import { STUDIO_BG3D_ASSET_REVIEW_RECEIPTS } from "./studio-bg3d-asset-review-receipts";

import type { Bg3dModelLibraryEntry } from "./bg3d-model-library";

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
