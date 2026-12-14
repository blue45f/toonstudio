import {
  STUDIO_BG3D_PROCEDURAL_DETAIL_ASSETS,
  STUDIO_BG3D_PROCEDURAL_STARTER_ASSETS,
  type StudioBg3dProceduralStarterAsset,
} from "./studio-bg3d-procedural-starter-pack";

export type StudioBg3dProceduralMaturity = "detail-draft" | "blockout";

/** 기본 목록과 기존 블록아웃을 분리한다. 원본 ID 조회와 저장 장면 복원은 그대로 둔다. */
export const STUDIO_BG3D_PROCEDURAL_SELECTIONS = Object.freeze([
  ...STUDIO_BG3D_PROCEDURAL_DETAIL_ASSETS.map((asset) => Object.freeze({ asset, maturity: "detail-draft" as const })),
  ...STUDIO_BG3D_PROCEDURAL_STARTER_ASSETS.map((asset) => Object.freeze({ asset, maturity: "blockout" as const })),
]);

export function listStudioBg3dProceduralSelections(includeBlockouts = false): readonly StudioBg3dProceduralStarterAsset[] {
  return STUDIO_BG3D_PROCEDURAL_SELECTIONS
    .filter((entry) => includeBlockouts || entry.maturity === "detail-draft")
    .map((entry) => entry.asset);
}

export function getStudioBg3dProceduralMaturity(assetId: string): StudioBg3dProceduralMaturity | null {
  return STUDIO_BG3D_PROCEDURAL_SELECTIONS.find((entry) => entry.asset.id === assetId)?.maturity ?? null;
}
