import { describe, expect, it } from "vitest";

import {
  COMIC_EXPRESSION_STAMPS,
  MONOCHROME_SCREENTONE_CONVERSION_PRESETS,
  buildMonochromeScreentoneOverlaySvg,
  convertRgbaToMonochromeScreentone,
  filterComicExpressionStamps,
  filterMonochromeScreentonePresets,
} from "./studio-manga-tone-and-stamps";

describe("studio-manga-tone-and-stamps", () => {
  it("converts color RGBA buffers into pure monochrome screentone dots while preserving alpha", () => {
    const w = 16;
    const h = 16;
    const rgba = new Uint8ClampedArray(w * h * 4);
    for (let y = 0; y < h; y += 1) {
      for (let x = 0; x < w; x += 1) {
        const idx = (y * w + x) * 4;
        if (x === 0 && y === 0) {
          rgba[idx] = 200;
          rgba[idx + 1] = 100;
          rgba[idx + 2] = 50;
          rgba[idx + 3] = 0; // transparent pixel
        } else if (x < w / 2) {
          // Dark color area -> should produce black/white halftone mix
          rgba[idx] = 45;
          rgba[idx + 1] = 30;
          rgba[idx + 2] = 60;
          rgba[idx + 3] = 255;
        } else {
          // Highlight area -> white dots background
          rgba[idx] = 248;
          rgba[idx + 1] = 246;
          rgba[idx + 2] = 240;
          rgba[idx + 3] = 200;
        }
      }
    }

    const mono = convertRgbaToMonochromeScreentone(rgba, w, h, "print-60lpi");
    expect(mono).toHaveLength(rgba.length);
    // Transparent pixel stays alpha 0
    expect(mono[3]).toBe(0);
    // Every opaque pixel is pure monochrome (0 or 255) and preserves alpha
    let darkInkCount = 0;
    let lightPaperCount = 0;
    for (let i = 4; i < mono.length; i += 4) {
      expect(mono[i]).toBe(mono[i + 1]);
      expect(mono[i]).toBe(mono[i + 2]);
      expect(mono[i] === 0 || mono[i] === 255).toBe(true);
      if (mono[i] === 0) darkInkCount += 1;
      else lightPaperCount += 1;
    }
    expect(darkInkCount).toBeGreaterThan(0);
    expect(lightPaperCount).toBeGreaterThan(0);
    expect(mono[(1 * w + (w - 1)) * 4 + 3]).toBe(200);
  });

  it("builds valid SVG overlays for every monochrome screentone preset and comic expression stamp", () => {
    expect(MONOCHROME_SCREENTONE_CONVERSION_PRESETS.length).toBe(3);
    for (const preset of MONOCHROME_SCREENTONE_CONVERSION_PRESETS) {
      const svg = buildMonochromeScreentoneOverlaySvg(preset.id);
      expect(svg).toContain("<svg");
      expect(svg).toContain("<pattern");
      expect(svg).toContain("fill=\"url(#");
    }

    expect(COMIC_EXPRESSION_STAMPS.map((s) => s.id)).toEqual([
      "sweat-drop",
      "anger-vein",
      "question-mark",
      "exclamation-double",
      "sparkle-bloom",
      "focus-burst",
    ]);
    for (const stamp of COMIC_EXPRESSION_STAMPS) {
      expect(stamp.svg).toContain("<svg");
      expect(stamp.svg).not.toContain("<script");
    }
  });

  it("filters presets and comic stamps accurately by Korean keywords", () => {
    expect(filterMonochromeScreentonePresets("인쇄").map((p) => p.id)).toEqual(["print-60lpi"]);
    expect(filterComicExpressionStamps("땀").map((s) => s.id)).toEqual(["sweat-drop"]);
    expect(filterComicExpressionStamps("집중선").map((s) => s.id)).toEqual(["focus-burst"]);
  });
});
