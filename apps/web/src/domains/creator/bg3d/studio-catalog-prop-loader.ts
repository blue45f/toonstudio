import type { Object3D } from "three";

import { lightArcadeDisplay } from "./studio-arcade-display";
import {
  STUDIO_ARCADE_CABINET, STUDIO_BACKPACK, STUDIO_BATHTUB, STUDIO_CAMPFIRE, STUDIO_FIREPLACE, STUDIO_VENDING_MACHINE,
} from "./studio-catalog-prop-surface";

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
    lightArcadeDisplay(root);
    return;
  }
  if (matches(STUDIO_BATHTUB)) {
    return import("./studio-bathtub").then(({ assembleBathtub }) => assembleBathtub(root));
  }
  if (matches(STUDIO_FIREPLACE)) {
    return import("./studio-fireplace").then(({ arrangeFireplace }) => arrangeFireplace(root));
  }
  if (matches(STUDIO_BACKPACK)) {
    return import("./studio-backpack").then(({ joinBackpackStraps }) => joinBackpackStraps(root));
  }
  if (matches(STUDIO_CAMPFIRE)) {
    return import("./studio-campfire").then(({ arrangeCampfire }) => arrangeCampfire(root));
  }
}
