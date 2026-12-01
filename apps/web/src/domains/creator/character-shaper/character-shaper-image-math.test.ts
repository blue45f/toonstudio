import { describe, expect, it } from "vitest";

import {
  CHARACTER_INK_HEX,
  alphaOnly,
  deriveCharacterShadingLayers,
  isEmptyPass,
  lumaOf,
  maskMultiply,
  nearBlackAlpha,
  sobelEdgeAlpha,
  sobelEdgeSplit,
  splitCharacterOutlineInk,
  subtractClamped,
  unionAlpha,
} from "./character-shaper-image-math";

/** Build an RGBA buffer from `[r, g, b, a]` tuples, one per pixel. */
function rgba(...pixels: readonly (readonly [number, number, number, number])[]): Uint8ClampedArray {
  return new Uint8ClampedArray(pixels.flatMap((pixel) => [...pixel]));
}

function alphaChannel(buffer: Uint8ClampedArray): number[] {
  const out: number[] = [];
  for (let i = 3; i < buffer.length; i += 4) out.push(buffer[i]);
  return out;
}

/** A solid square on a transparent field — the shape a character silhouette has. */
function square(size: number, inset: number, color: readonly [number, number, number]): Uint8ClampedArray {
  const buffer = new Uint8ClampedArray(size * size * 4);
  for (let y = inset; y < size - inset; y += 1) {
    for (let x = inset; x < size - inset; x += 1) {
      const i = (y * size + x) * 4;
      buffer[i] = color[0];
      buffer[i + 1] = color[1];
      buffer[i + 2] = color[2];
      buffer[i + 3] = 255;
    }
  }
  return buffer;
}

describe("character shaper image math — luma", () => {
  it("keeps the VRM texture-analysis weights and the 0–255 range", () => {
    expect(lumaOf(0, 0, 0)).toBe(0);
    expect(lumaOf(255, 255, 255)).toBe(255);
    expect(lumaOf(255, 0, 0)).toBe(54);
    expect(lumaOf(0, 255, 0)).toBe(182);
    expect(lumaOf(0, 0, 255)).toBe(19);
  });
});

describe("character shaper image math — pass difference", () => {
  it("keeps only the positive channel difference and gates it by shared coverage", () => {
    const flat = rgba([200, 180, 160, 255], [100, 100, 100, 255], [10, 10, 10, 0]);
    const beauty = rgba([100, 180, 200, 255], [100, 100, 100, 255], [10, 10, 10, 0]);

    const shadow = subtractClamped(flat, beauty);

    // Pixel 0 darkened by 100 on red: colour carries the difference, alpha carries its strength.
    expect([...shadow.slice(0, 4)]).toEqual([100, 0, 0, 100]);
    // Pixel 1 is identical in both passes — a shadow layer must not paint it at all.
    expect([...shadow.slice(4, 8)]).toEqual([0, 0, 0, 0]);
    // Pixel 2 is outside the silhouette in both passes.
    expect(shadow[11]).toBe(0);
  });

  it("is directional: highlight is the mirror of shadow and neither mutates its inputs", () => {
    const flat = rgba([120, 120, 120, 255]);
    const beauty = rgba([200, 120, 90, 255]);
    const before = { flat: flat.slice(), beauty: beauty.slice() };

    expect([...subtractClamped(beauty, flat)]).toEqual([80, 0, 0, 80]);
    expect([...subtractClamped(flat, beauty)]).toEqual([0, 0, 30, 30]);
    expect([...flat]).toEqual([...before.flat]);
    expect([...beauty]).toEqual([...before.beauty]);
  });

  it("refuses passes of different sizes instead of reading past the end", () => {
    expect(() => subtractClamped(rgba([1, 1, 1, 1]), rgba([1, 1, 1, 1], [2, 2, 2, 2])))
      .toThrow(/크기가 다릅니다/u);
  });
});

describe("character shaper image math — PSD shading reconstruction", () => {
  /** Independent opaque-backdrop source-over reference with RGBA8 rounding after each layer. */
  function compositeChannel(flat: number, multiply: number, multiplyAlpha: number, screen: number, screenAlpha: number) {
    const darkened = Math.round(flat * (1 - multiplyAlpha / 255) + flat * multiply / 255 * multiplyAlpha / 255);
    return Math.round(darkened * (1 - screenAlpha / 255) + (255 - (255 - darkened) * (255 - screen) / 255) * screenAlpha / 255);
  }

  it("separates mixed channel directions using neutral factors for the other channels", () => {
    const flat = rgba([200, 180, 160, 255]);
    const beauty = rgba([100, 180, 200, 255]);
    const beforeFlat = flat.slice();
    const beforeBeauty = beauty.slice();
    const { shadow, highlight } = deriveCharacterShadingLayers(flat, beauty);

    expect([...shadow]).toEqual([128, 255, 255, 255]);
    expect([...highlight]).toEqual([0, 0, 107, 255]);
    for (let channel = 0; channel < 3; channel += 1) {
      expect(Math.abs(compositeChannel(flat[channel], shadow[channel], shadow[3], highlight[channel], highlight[3]) - beauty[channel]))
        .toBeLessThanOrEqual(1);
    }
    expect(flat).toEqual(beforeFlat);
    expect(beauty).toEqual(beforeBeauty);
    expect(shadow.buffer).not.toBe(flat.buffer);
    expect(highlight.buffer).not.toBe(beauty.buffer);
    expect(highlight.buffer).not.toBe(shadow.buffer);
  });

  it("reconstructs all 65,536 opaque channel pairs, including black/white and mixed RGB directions", () => {
    const flat = new Uint8ClampedArray(256 * 256 * 4);
    const beauty = new Uint8ClampedArray(flat.length);
    for (let source = 0; source <= 255; source += 1) {
      for (let target = 0; target <= 255; target += 1) {
        const index = (source * 256 + target) * 4;
        flat.set([source, 255 - source, (source * 73) % 256, 255], index);
        beauty.set([target, 255 - target, (target * 17) % 256, 255], index);
      }
    }
    const { shadow, highlight } = deriveCharacterShadingLayers(flat, beauty);
    let maximumError = 0;
    for (let i = 0; i < flat.length; i += 4) {
      for (let channel = 0; channel < 3; channel += 1) {
        const result = compositeChannel(flat[i + channel], shadow[i + channel], shadow[i + 3], highlight[i + channel], highlight[i + 3]);
        maximumError = Math.max(maximumError, Math.abs(result - beauty[i + channel]));
      }
    }
    expect(maximumError).toBeLessThanOrEqual(1);
  });

  it("keeps unchanged factors transparent and leaves silhouette coverage to the parent mask", () => {
    const flat = rgba([100, 110, 120, 255], [240, 0, 0, 0], [100, 100, 100, 128], [100, 100, 100, 255]);
    const beauty = rgba([100, 110, 120, 255], [0, 240, 0, 255], [50, 150, 100, 64], [100, 100, 100, 128]);
    const { shadow, highlight } = deriveCharacterShadingLayers(flat, beauty);
    expect(alphaChannel(shadow)).toEqual([0, 255, 255, 0]);
    expect(alphaChannel(highlight)).toEqual([0, 255, 255, 0]);
    expect([...shadow.slice(4, 8)]).toEqual([0, 255, 255, 255]);
    expect([...highlight.slice(4, 8)]).toEqual([0, 240, 0, 255]);
  });

  it("rejects invalid buffers and different dimensions without partial output", () => {
    expect(() => deriveCharacterShadingLayers(new Uint8ClampedArray(), rgba([0, 0, 0, 255]))).toThrow(TypeError);
    expect(() => deriveCharacterShadingLayers(rgba([0, 0, 0, 255]), new Uint8ClampedArray(3))).toThrow(TypeError);
    expect(() => deriveCharacterShadingLayers(rgba([0, 0, 0, 255]), rgba([0, 0, 0, 255], [0, 0, 0, 255])))
      .toThrow(/크기가 다릅니다/u);
  });
});

describe("character shaper image math — line extraction", () => {
  it("inks the silhouette edge of a flat-coloured subject and leaves the interior clean", () => {
    const size = 8;
    const edges = sobelEdgeAlpha(square(size, 2, [180, 170, 160]), size, size, { threshold: 40 });

    const at = (x: number, y: number) => edges[(y * size + x) * 4 + 3];
    // Just inside the boundary of the 4×4 square (x,y ∈ 2..5) the gradient is strong.
    expect(at(2, 3)).toBeGreaterThan(0);
    expect(at(5, 3)).toBeGreaterThan(0);
    // The middle of the square and the far background have no gradient at all.
    expect(at(3, 3)).toBe(0);
    expect(at(0, 0)).toBe(0);
  });

  it("writes the warm ink colour, not black, and honours a custom ink", () => {
    const size = 6;
    const subject = square(size, 2, [200, 200, 200]);
    const [r, g, b] = [0x1b, 0x17, 0x14];

    const inked = sobelEdgeAlpha(subject, size, size);
    expect([...inked.slice(0, 3)]).toEqual([r, g, b]);
    expect(CHARACTER_INK_HEX).toBe("#1b1714");

    const custom = sobelEdgeAlpha(subject, size, size, { inkColor: "#402010" });
    expect([...custom.slice(0, 3)]).toEqual([0x40, 0x20, 0x10]);
  });

  it("finds a luminance edge that carries no alpha edge", () => {
    const size = 6;
    const buffer = new Uint8ClampedArray(size * size * 4);
    for (let y = 0; y < size; y += 1) {
      for (let x = 0; x < size; x += 1) {
        const i = (y * size + x) * 4;
        const value = x < 3 ? 240 : 30;
        buffer[i] = value;
        buffer[i + 1] = value;
        buffer[i + 2] = value;
        buffer[i + 3] = 255;
      }
    }

    const edges = sobelEdgeAlpha(buffer, size, size, { threshold: 40 });
    expect(edges[(2 * size + 2) * 4 + 3]).toBeGreaterThan(0);
    expect(edges[(2 * size + 0) * 4 + 3]).toBe(0);
  });

  it("keeps fully transparent pixels clean instead of ringing the silhouette with a halo", () => {
    const size = 8;
    const subject = square(size, 2, [180, 170, 160]);
    const edges = sobelEdgeAlpha(subject, size, size, { threshold: 40 });

    // No ink where there is no surface — every transparent neighbour of the square stays clean.
    for (let y = 0; y < size; y += 1) {
      for (let x = 0; x < size; x += 1) {
        const i = (y * size + x) * 4;
        if (subject[i + 3] === 0) expect(edges[i + 3]).toBe(0);
      }
    }
    // The contour itself stays inked just inside the boundary of the 4×4 square (x,y ∈ 2..5).
    expect(edges[(3 * size + 2) * 4 + 3]).toBeGreaterThan(0);
    expect(edges[(3 * size + 5) * 4 + 3]).toBeGreaterThan(0);
    expect(edges[(3 * size + 3) * 4 + 3]).toBe(0);
  });

  it("rejects a buffer whose length does not match the given size", () => {
    expect(() => sobelEdgeAlpha(rgba([0, 0, 0, 0]), 4, 4)).toThrow(/맞지 않습니다/u);
  });
});

describe("character shaper image math — line split", () => {
  it("sends each Sobel pixel to the silhouette or the colour layer, together exactly sobelEdgeAlpha", () => {
    // A two-tone square: the silhouette edge is outer contour, the colour seam inside it is an inner line.
    const size = 10;
    const source = new Uint8ClampedArray(size * size * 4);
    for (let y = 2; y < 8; y += 1) {
      for (let x = 2; x < 8; x += 1) source.set(x < 5 ? [240, 220, 200, 255] : [40, 50, 90, 255], (y * size + x) * 4);
    }
    const reference = sobelEdgeAlpha(source, size, size);
    const { outer, inner } = sobelEdgeSplit(source, size, size);
    for (let i = 0; i < reference.length; i += 4) {
      expect(outer[i + 3] === 0 || inner[i + 3] === 0).toBe(true);
      expect(Math.max(outer[i + 3], inner[i + 3])).toBe(reference[i + 3]);
      expect([...outer.slice(i, i + 3)]).toEqual([...reference.slice(i, i + 3)]);
      expect([...inner.slice(i, i + 3)]).toEqual([...reference.slice(i, i + 3)]);
    }
    // Left edge of the square (silhouette) is outer; the seam between the two colours is inner.
    expect(outer[(4 * size + 2) * 4 + 3]).toBeGreaterThan(0);
    expect(inner[(4 * size + 2) * 4 + 3]).toBe(0);
    expect(inner[(4 * size + 4) * 4 + 3]).toBeGreaterThan(0);
    expect(outer[(4 * size + 4) * 4 + 3]).toBe(0);
  });

  it("classifies toon outline ink by the clean silhouette, edge pixels included", () => {
    // 5×1: empty | soft edge | body | body | empty.
    const base = rgba([0, 0, 0, 0], [200, 200, 200, 96], [200, 200, 200, 255], [200, 200, 200, 255], [0, 0, 0, 0]);
    const ink = rgba([10, 10, 10, 255], [10, 10, 10, 160], [30, 20, 10, 200], [0, 0, 0, 0], [10, 10, 10, 90]);
    const before = ink.slice();
    const { outer, inner } = splitCharacterOutlineInk(ink, base, 5, 1);
    // Outside the body, and the soft edge pixel touching the outside, are the outer contour.
    expect(alphaChannel(outer)).toEqual([255, 160, 0, 0, 90]);
    // Ink over the fully covered body is an inner line, with its own colour.
    expect(alphaChannel(inner)).toEqual([0, 0, 200, 0, 0]);
    expect([...inner.slice(8, 12)]).toEqual([30, 20, 10, 200]);
    expect(ink).toEqual(before);
    // A soft pixel with no empty neighbour (translucent material inside the body) stays inner.
    const translucent = splitCharacterOutlineInk(rgba([9, 9, 9, 255]), rgba([200, 200, 200, 128]), 1, 1);
    expect(alphaChannel(translucent.inner)).toEqual([255]);
    expect(() => splitCharacterOutlineInk(ink, base, 4, 1)).toThrow(TypeError);
  });
});

describe("character shaper image math — masks and coverage", () => {
  it("multiplies coverage while keeping the flat colours", () => {
    const flat = rgba([200, 100, 50, 255], [200, 100, 50, 255], [200, 100, 50, 200]);
    const mask = rgba([255, 255, 255, 255], [255, 255, 255, 0], [255, 255, 255, 128]);

    const masked = maskMultiply(flat, mask);

    expect([...masked.slice(0, 4)]).toEqual([200, 100, 50, 255]);
    expect([...masked.slice(4, 8)]).toEqual([200, 100, 50, 0]);
    expect(masked[11]).toBe(100);
  });

  it("also accepts a one-byte-per-pixel coverage plane", () => {
    const flat = rgba([10, 20, 30, 255], [10, 20, 30, 255]);
    const masked = maskMultiply(flat, new Uint8ClampedArray([255, 0]));
    expect(alphaChannel(masked)).toEqual([255, 0]);
  });

  it("rejects a mask that is neither RGBA nor a coverage plane", () => {
    expect(() => maskMultiply(rgba([0, 0, 0, 255]), new Uint8ClampedArray(3)))
      .toThrow(/맞지 않습니다/u);
  });

  it("alphaOnly turns a render into a white silhouette", () => {
    const masked = alphaOnly(rgba([12, 34, 56, 200], [12, 34, 56, 0]));
    expect([...masked]).toEqual([255, 255, 255, 200, 255, 255, 255, 0]);
  });

  it("nearBlackAlpha keeps outline pixels and drops lit ones", () => {
    const flat = rgba([8, 8, 8, 255], [220, 210, 200, 255], [8, 8, 8, 0]);
    const outline = nearBlackAlpha(flat, 48);
    expect(alphaChannel(outline)).toEqual([255, 0, 0]);
    expect([...outline.slice(0, 3)]).toEqual([8, 8, 8]);
  });

  it("unionAlpha folds outline coverage into the ink pass without recolouring it", () => {
    const ink = rgba([27, 23, 20, 0], [27, 23, 20, 255]);
    const outline = rgba([8, 8, 8, 180], [8, 8, 8, 10]);

    const merged = unionAlpha(ink, outline);

    expect(alphaChannel(merged)).toEqual([180, 255]);
    expect([...merged.slice(0, 3)]).toEqual([27, 23, 20]);
  });
});

describe("character shaper image math — emptiness", () => {
  it("detects a fully transparent pass", () => {
    expect(isEmptyPass(new Uint8ClampedArray(16))).toBe(true);
    expect(isEmptyPass(rgba([0, 0, 0, 0], [0, 0, 0, 1]))).toBe(false);
    expect(isEmptyPass(new Uint8ClampedArray(0))).toBe(true);
  });
});
