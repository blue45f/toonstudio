import { describe, expect, it } from "vitest";

import { findStudioFilterGalleryEffect } from "./studio-filter-gallery-registry";
import { STUDIO_FILTER_GALLERY_PROPAGATE_COLORS_EFFECTS } from "./studio-filter-gallery-propagate-colors";

import type { StudioFilterGalleryImage } from "./studio-filter-gallery-types";

describe("색 퍼뜨리기", () => {
  it("맞닿은 투명 칸으로 색만 옮기고 알파는 그대로 둔다", () => {
    const effect = STUDIO_FILTER_GALLERY_PROPAGATE_COLORS_EFFECTS[0]!;
    expect(findStudioFilterGalleryEffect(effect.id)?.label).toBe("색 퍼뜨리기");
    const data = new Uint8ClampedArray([
      200, 10, 20, 255, 0, 0, 0, 0,
      0, 0, 0, 0, 0, 0, 0, 0,
    ]);
    const image: StudioFilterGalleryImage = { width: 2, height: 2, data };
    effect.apply(image, { radius: 1 }, { seed: 1, scale: 1 });
    expect(Array.from(data)).toEqual([
      200, 10, 20, 255, 200, 10, 20, 0,
      200, 10, 20, 0, 0, 0, 0, 0,
    ]);
  });

  it("알파가 0인 칸의 남은 색만 지운다", () => {
    const effect = STUDIO_FILTER_GALLERY_PROPAGATE_COLORS_EFFECTS[1]!;
    expect(findStudioFilterGalleryEffect(effect.id)?.label).toBe("투명 칸 색 지우기");
    const data = new Uint8ClampedArray([9, 8, 7, 0, 4, 5, 6, 255]);
    effect.apply({ width: 2, height: 1, data }, {}, { seed: 1, scale: 1 });
    expect(Array.from(data)).toEqual([0, 0, 0, 0, 4, 5, 6, 255]);
  });

  it("알파가 있는 칸만 고른 색으로 덮고 농도는 남긴다", () => {
    const effect = STUDIO_FILTER_GALLERY_PROPAGATE_COLORS_EFFECTS[2]!;
    expect(findStudioFilterGalleryEffect(effect.id)?.label).toBe("스케치 단색");
    const data = new Uint8ClampedArray([1, 2, 3, 0, 9, 9, 9, 180]);
    effect.apply({ width: 2, height: 1, data }, { color: "#112233" }, { seed: 1, scale: 1 });
    expect(Array.from(data)).toEqual([1, 2, 3, 0, 0x11, 0x22, 0x33, 180]);
  });
});
