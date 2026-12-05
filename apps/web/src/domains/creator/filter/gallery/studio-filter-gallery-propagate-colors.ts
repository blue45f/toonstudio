/**
 * 필터 갤러리 · 색 퍼뜨리기.
 *
 * 불투명한 픽셀의 색을 맞닿은 투명 칸으로 한 칸씩 옮긴다. 알파는 바꾸지 않아서
 * 투명한 자리의 색만 채워지고, 텍스처를 늘려도 가장자리에 빈 색이 비치지 않는다.
 */
import { paramColor, paramSlider, readColor, readSlider } from "./studio-filter-gallery-param-specs";

import type { StudioFilterGalleryEffectDef, StudioFilterGalleryImage } from "./studio-filter-gallery-types";

const RADIUS = paramSlider("radius", "거리", 1, 8, 2, "px");
const FLAT_COLOR = paramColor("color", "색", "#2a4a88");

function propagateColors(image: StudioFilterGalleryImage, radius: number): void {
  const { width, height, data } = image;
  if (width <= 0 || height <= 0 || radius <= 0) return;
  const count = width * height;
  const colored = new Uint8Array(count);
  for (let index = 0; index < count; index += 1) {
    if ((data[index * 4 + 3] ?? 0) > 0) colored[index] = 1;
  }
  const next = new Uint8Array(count);
  for (let pass = 0; pass < radius; pass += 1) {
    next.set(colored);
    let grew = false;
    for (let y = 0; y < height; y += 1) {
      for (let x = 0; x < width; x += 1) {
        const index = y * width + x;
        if (colored[index]) continue;
        const neighbors = [index - 1, index + 1, index - width, index + width];
        for (const neighbor of neighbors) {
          if (neighbor < 0 || neighbor >= count || !colored[neighbor]) continue;
          if (neighbor === index - 1 && x === 0) continue;
          if (neighbor === index + 1 && x === width - 1) continue;
          const source = neighbor * 4;
          const target = index * 4;
          data[target] = data[source] ?? 0;
          data[target + 1] = data[source + 1] ?? 0;
          data[target + 2] = data[source + 2] ?? 0;
          next[index] = 1;
          grew = true;
          break;
        }
      }
    }
    colored.set(next);
    if (!grew) break;
  }
}

const propagate: StudioFilterGalleryEffectDef = {
  id: "color.propagate",
  category: "color",
  label: "색 퍼뜨리기",
  description: "불투명한 색을 맞닿은 투명 칸으로 옮긴다. 알파는 그대로 둔다.",
  references: ["Krita · Propagate Colors"],
  params: [RADIUS],
  cost: 4,
  costFor: (params) => readSlider(params, RADIUS) * 2,
  apply(image, params) {
    propagateColors(image, Math.round(readSlider(params, RADIUS)));
  },
};

const resetTransparent: StudioFilterGalleryEffectDef = {
  id: "color.reset-transparent",
  category: "color",
  label: "투명 칸 색 지우기",
  description: "알파가 0인 칸의 남은 색을 검정으로 지운다. 보이는 픽셀은 그대로 둔다.",
  references: ["Krita · Reset Transparent"],
  params: [],
  cost: 1,
  apply(image) {
    const { data } = image;
    for (let offset = 0; offset + 3 < data.length; offset += 4) {
      if ((data[offset + 3] ?? 0) !== 0) continue;
      data[offset] = 0;
      data[offset + 1] = 0;
      data[offset + 2] = 0;
    }
  },
};

const flatOverlay: StudioFilterGalleryEffectDef = {
  id: "color.flat-overlay",
  category: "color",
  label: "스케치 단색",
  description: "알파가 있는 칸을 고른 색으로 덮는다. 알파는 그대로 두어 선화 농도가 남는다.",
  references: ["Krita · Fast Color Overlay"],
  params: [FLAT_COLOR],
  cost: 1,
  apply(image, params) {
    const [red, green, blue] = readColor(params, FLAT_COLOR);
    const { data } = image;
    for (let offset = 0; offset + 3 < data.length; offset += 4) {
      if ((data[offset + 3] ?? 0) === 0) continue;
      data[offset] = red;
      data[offset + 1] = green;
      data[offset + 2] = blue;
    }
  },
};

export const STUDIO_FILTER_GALLERY_PROPAGATE_COLORS_EFFECTS: readonly StudioFilterGalleryEffectDef[] = [
  propagate,
  resetTransparent,
  flatOverlay,
];
