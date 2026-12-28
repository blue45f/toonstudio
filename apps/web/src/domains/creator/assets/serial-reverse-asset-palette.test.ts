import { describe, expect, it } from "vitest";

import {
  SERIAL_REVERSE_ASSET_ALPHA_THRESHOLD,
  SERIAL_REVERSE_ASSET_MAX_PALETTE_COLORS,
  extractSerialReverseAssetPalette,
  extractSerialReverseAssetPaletteHexes,
} from "./serial-reverse-asset-palette";

function makeRgba(pixels: readonly (readonly [number, number, number, number])[]): Uint8ClampedArray {
  const buffer = new Uint8ClampedArray(pixels.length * 4);
  pixels.forEach(([r, g, b, a], index) => {
    const offset = index * 4;
    buffer[offset] = r;
    buffer[offset + 1] = g;
    buffer[offset + 2] = b;
    buffer[offset + 3] = a;
  });
  return buffer;
}

describe("serial-reverse-asset-palette", () => {
  it("투명 픽셀(alpha < 128)을 제외하고 대표 색을 빈도순으로 추출한다", () => {
    const rgba = makeRgba([
      [255, 0, 0, 0],
      [255, 0, 0, 127],
      [0, 0, 255, 255],
      [0, 0, 255, 255],
      [0, 0, 255, 255],
      [0, 255, 0, 128],
    ]);

    const swatches = extractSerialReverseAssetPalette(rgba, 3, 2);
    expect(swatches).toEqual([
      { hex: "#0000ff", count: 3, ratio: 0.75 },
      { hex: "#00ff00", count: 1, ratio: 0.25 },
    ]);
    expect(SERIAL_REVERSE_ASSET_ALPHA_THRESHOLD).toBe(128);
  });

  it("동일한 빈도일 때 hex 오름차순으로 결정적으로 정렬하고 최대 6색만 돌려준다", () => {
    const pixels: [number, number, number, number][] = [
      [240, 16, 16, 255],
      [16, 240, 16, 255],
      [16, 16, 240, 255],
      [240, 240, 16, 255],
      [240, 16, 240, 255],
      [16, 240, 240, 255],
      [240, 240, 240, 255],
      [16, 16, 16, 255],
    ];
    const rgba = makeRgba(pixels);

    const hexes = extractSerialReverseAssetPaletteHexes(rgba, 4, 2);
    expect(hexes).toHaveLength(SERIAL_REVERSE_ASSET_MAX_PALETTE_COLORS);
    expect(hexes).toEqual(extractSerialReverseAssetPaletteHexes(rgba, 4, 2));
    expect([...hexes].sort()).toEqual(hexes);
  });

  it("모두 투명이거나 버퍼 크기가 부족하면 빈 배열을 돌려준다", () => {
    expect(extractSerialReverseAssetPalette(makeRgba([[255, 255, 255, 10]]), 1, 1)).toEqual([]);
    expect(extractSerialReverseAssetPalette(new Uint8ClampedArray(2), 1, 1)).toEqual([]);
    expect(extractSerialReverseAssetPalette(new Uint8ClampedArray(4), 0, 1)).toEqual([]);
  });
});
