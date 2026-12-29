import type { Object3D } from "three";

export const STUDIO_VENDING_MACHINE = {
  assetUrl: "/assets/3d/vending_machine.glb",
  byteLength: 597_336,
  sha256: "c260eec10e331561a48dd49163d3d3f8f6e6a3235e485009b86e76a07f178a9e",
} as const;

export const STUDIO_ARCADE_CABINET = {
  assetUrl: "/assets/3d/arcade_game_cabinet.glb",
  byteLength: 309_860,
  sha256: "3a97b349620b8e4651d0a7c6e482492582c9932c42b562cbbfec4bb72d13c279",
} as const;

export const STUDIO_CAMPFIRE = {
  assetUrl: "/assets/3d/campfire.glb",
  byteLength: 579_776,
  sha256: "182d020801b3b6bfa5724af2869e2bca4c1696c8dbc3bad106eb5f9cf1d11697",
} as const;

/** 공식 경로로 불러오거나 원본 검증을 통과한 소품만 보정한다. 검증값이 있으면 경로보다 먼저 확인한다. */
export function prepareCatalogPropSurface(
  root: Object3D,
  source: { readonly verifiedSha256?: string; readonly catalogAssetUrl?: string },
) {
  const matches = (asset: { assetUrl: string; sha256: string }) => source.verifiedSha256 === undefined
    ? source.catalogAssetUrl === asset.assetUrl
    : source.verifiedSha256 === "sha256:" + asset.sha256;
  if (matches(STUDIO_VENDING_MACHINE)) {
    return import("./studio-vending-display").then(({ openProductBay }) => openProductBay(root));
  }
  // 편집용 원본의 화면·간판 재질과 UV는 보존한다. 미리보기와 소품 전용 뷰는 표시 모델을 직접 소유한다.
  if (!source.verifiedSha256 && matches(STUDIO_ARCADE_CABINET)) {
    return import("./studio-arcade-display").then(({ lightArcadeDisplay }) => { lightArcadeDisplay(root); });
  }
  if (matches(STUDIO_CAMPFIRE)) {
    return import("./studio-campfire").then(({ arrangeCampfire }) => arrangeCampfire(root));
  }
}
