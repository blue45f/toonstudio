import { isStudioVrmMtoonMaterial, type StudioVrmMtoonBrand } from "./studio-vrm-mtoon-brand";

import type { Camera, Material } from "three";

export const STUDIO_VRM_MAX_OUTLINE_GAIN = 3;
export const STUDIO_VRM_STILL_OUTLINE_PX = 2;
export type StudioVrmWorldOutline = Material & StudioVrmMtoonBrand & {
  outlineWidthFactor: number;
  uniformsNeedUpdate?: boolean;
};

export function isStudioVrmWorldOutline(material: Material & StudioVrmMtoonBrand): material is StudioVrmWorldOutline {
  return material.visible && isStudioVrmMtoonMaterial(material)
    && "isOutline" in material && material.isOutline === true
    && "outlineWidthMode" in material && material.outlineWidthMode === "worldCoordinates"
    && "outlineWidthFactor" in material && typeof material.outlineWidthFactor === "number"
    && Number.isFinite(material.outlineWidthFactor) && material.outlineWidthFactor > 0;
}

/** 크롭과 줌이 반영된 투영 행렬 기준이다. 원근 카메라는 배우의 깊이를 따로 곱한다. */
export function studioVrmOutlineWorldUnit(camera: Camera, height: number, pixels: number): number {
  return 2 * pixels / (height * Math.abs(camera.projectionMatrix.elements[5]));
}

/** 정지 화면에서는 모자란 폭의 절반만 더해 작업실과 장면에서 가는 선들의 굵기 순서를 지킨다. */
export function studioVrmStillOutlineWidth(width: number, limit: number): number {
  return Math.min(width * STUDIO_VRM_MAX_OUTLINE_GAIN, (width + limit) / 2);
}
