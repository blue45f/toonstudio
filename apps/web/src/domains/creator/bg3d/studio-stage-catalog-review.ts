import { evaluateStudioBg3dAssetReview } from "./studio-bg3d-asset-review";
import { STUDIO_BG3D_ASSET_REVIEW_RECEIPTS } from "./studio-bg3d-asset-review-receipts";

const orangerieReview = {
  id: "webtoon-orangerie",
  disposition: "hold-new-selection",
  reasonKo: "Blender와 실제 제품 Three에서 재현된 후면 가림을 보완·재검토할 때까지 신규 선택을 보류합니다.",
  reportSha256: "sha256:eeb64eb5a909848e47bef208fb79c5eca6a360ed64452bfeaf8a5df2c02e9a55",
} as const;

/** 정확한 원본 두 파일의 선택 보류다. 원본·권리·저장 장면 복원과 새 해시의 판정은 유지한다. */
export const STUDIO_STAGE_VISUAL_REVIEW_HOLDS = Object.freeze([
  Object.freeze({ ...orangerieReview,
    sha256: "b02b11fc7070ef7aff63984f1d04e594b8b5d942b31c7d194f6c01b0f2cd66e0",
    reportRef: "three-runtime-probe/orangerie-runtime-review.json#/records/0",
  }),
  Object.freeze({ ...orangerieReview,
    sha256: "37c7a68cf98afae0c99375b65091067cc63920a6e729d74b378ac8c982777630",
    reportRef: "three-runtime-probe/orangerie-runtime-review.json#/records/1",
  }),
]);

/** Stage 카탈로그의 원시 SHA를 공통 검사 계약에 맞춘다. 기존 문서 복원에는 적용하지 않는다. */
export function canSelectStudioStageCatalogEntry(entry: { readonly id: string; readonly sha256: string }): boolean {
  if (STUDIO_STAGE_VISUAL_REVIEW_HOLDS.some((hold) => hold.id === entry.id && hold.sha256 === entry.sha256)) return false;
  return evaluateStudioBg3dAssetReview(
    { id: entry.id, sha256: `sha256:${entry.sha256}` },
    STUDIO_BG3D_ASSET_REVIEW_RECEIPTS,
  ).allowNewSelection;
}
