/**
 * 필터 갤러리 · 노멀 맵(normal map).
 *
 * CLIP STUDIO PAINT 사용 설명서 Filters › Normal map 의 공개 설명만으로 새로 구현했다. 그림을 3D 텍스처용 노멀 맵으로 바꾸고,
 * 강도는 Z 축 크기(값이 클수록 XY 가 옅어져 표면이 평평해짐), Y 방향은 Y 위(OpenGL·Clip Studio 3D 표준)·Y 아래(DirectX)다.
 *   - 높이 = 휘도(Rec.601) × 알파(0~1). 투명한 곳은 높이 0 이다.
 *   - 기울기는 3×3 소벨이고 그림 밖은 가장자리 반복이다.
 *   - 법선 = 정규화(−dh/dx, ±dh/dy, Z), Z = 강도 ÷ 10. 이미지 y 는 아래로 자라므로 Y 위(OpenGL)는 +dh/dy, Y 아래(DirectX)는
 *     −dh/dy 를 쓴다. 색 = (법선 + 1) ÷ 2 × 255 라 평평한 곳은 (128, 128, 255) 다.
 * 알파는 그대로다. 무작위성은 없다.
 */
import { paramChoices, paramSelect, paramSlider, readSelect, readSlider } from "./studio-filter-gallery-param-specs";

import type { StudioFilterGalleryEffectDef, StudioFilterGalleryImage, StudioFilterGalleryParams } from "./studio-filter-gallery-types";

const NORMAL_STRENGTH = paramSlider("strength", "Z 축 크기(강도)", 1, 100, 20);
const NORMAL_Y = paramSelect("yOrientation", "Y 방향", paramChoices(
  ["up", "Y 위(OpenGL·Clip Studio 3D)"], ["down", "Y 아래(DirectX)"],
), "up");

function applyNormalMap(image: StudioFilterGalleryImage, params: StudioFilterGalleryParams): void {
  const { width, height, data } = image;
  const z = readSlider(params, NORMAL_STRENGTH) / 10;
  const ySign = readSelect(params, NORMAL_Y) === "up" ? 1 : -1;
  const heights = new Float32Array(width * height);
  for (let index = 0, offset = 0; index < heights.length; index += 1, offset += 4) {
    const luma = 0.299 * data[offset] + 0.587 * data[offset + 1] + 0.114 * data[offset + 2];
    heights[index] = (luma / 255) * (data[offset + 3] / 255);
  }
  const at = (x: number, y: number): number =>
    heights[(y < 0 ? 0 : y >= height ? height - 1 : y) * width + (x < 0 ? 0 : x >= width ? width - 1 : x)];
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const gx = at(x + 1, y - 1) + 2 * at(x + 1, y) + at(x + 1, y + 1) - at(x - 1, y - 1) - 2 * at(x - 1, y) - at(x - 1, y + 1);
      const gy = at(x - 1, y + 1) + 2 * at(x, y + 1) + at(x + 1, y + 1) - at(x - 1, y - 1) - 2 * at(x, y - 1) - at(x + 1, y - 1);
      const nx = -gx, ny = ySign * gy;
      const inverse = 1 / Math.sqrt(nx * nx + ny * ny + z * z);
      const offset = (y * width + x) * 4;
      data[offset] = (nx * inverse * 0.5 + 0.5) * 255;
      data[offset + 1] = (ny * inverse * 0.5 + 0.5) * 255;
      data[offset + 2] = (z * inverse * 0.5 + 0.5) * 255;
    }
  }
}

const normalMap: StudioFilterGalleryEffectDef = {
  id: "map.normal-map",
  category: "map",
  label: "노멀 맵",
  description: "밝기를 높이로 보고 3D 텍스처용 노멀 맵(평평한 곳은 연보라)을 만들어요. Z 축 크기가 클수록 표면이 평평해지고, Y 방향은 OpenGL(Y 위)·DirectX(Y 아래) 중에서 골라요.",
  references: [
    "CLIP STUDIO PAINT · 노멀 맵(Normal map)",
    "https://help.clip-studio.com/en-us/manual_en/390_filters/Filters.htm",
  ],
  params: [NORMAL_STRENGTH, NORMAL_Y],
  cost: 0.6,
  apply: applyNormalMap,
};

export const STUDIO_FILTER_GALLERY_NORMAL_MAP_EFFECTS: readonly StudioFilterGalleryEffectDef[] = [normalMap];
