/**
 * @vitest-environment jsdom
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  clearStudioPaperSurfacePreviewCache,
  getStudioPaperSurfacePreviewTile,
  paintStudioPaperSubstrateTileCanvas,
  studioPaperSurfacePreviewCacheStats,
  studioPaperSurfacePreviewOpacity,
} from "./studio-paper-surface-preview";
import {
  createPaperHeightField,
  STUDIO_PAPER_HEIGHT_CONTRAST_SHAPED_V2,
} from "./studio-paper-texture";

let latestPixels: Uint8ClampedArray | null = null;

function installCanvas2dStub(): void {
  HTMLCanvasElement.prototype.getContext = vi.fn(function (
    this: HTMLCanvasElement,
    type: string,
  ) {
    if (type !== "2d") return null;
    const width = this.width || 128;
    const height = this.height || 128;
    return {
      createImageData: (w: number, h: number) => ({
        data: new Uint8ClampedArray(w * h * 4),
        width: w,
        height: h,
      }),
      putImageData: vi.fn((image: ImageData) => {
        latestPixels = new Uint8ClampedArray(image.data);
      }),
      canvas: this,
      width,
      height,
    } as unknown as CanvasRenderingContext2D;
  }) as typeof HTMLCanvasElement.prototype.getContext;
}

beforeEach(() => {
  latestPixels = null;
  installCanvas2dStub();
});

afterEach(() => {
  clearStudioPaperSurfacePreviewCache();
  vi.restoreAllMocks();
});

describe("studio paper surface preview", () => {
  it("builds a seamless tile canvas and reuses the cache", () => {
    const first = getStudioPaperSurfacePreviewTile({ kind: "canvas", seed: 41 });
    const second = getStudioPaperSurfacePreviewTile({ kind: "canvas", seed: 41 });
    expect(first).not.toBeNull();
    expect(second).toBe(first);
    expect(first!.width).toBe(128);
    expect(first!.height).toBe(128);
    expect(studioPaperSurfacePreviewCacheStats().entries).toBe(1);
  });

  it("varies opacity by paper tooth and isolates cache by kind", () => {
    expect(studioPaperSurfacePreviewOpacity("charcoal")).toBeGreaterThan(
      studioPaperSurfacePreviewOpacity("bristol"),
    );
    getStudioPaperSurfacePreviewTile({ kind: "washi", seed: 1 });
    getStudioPaperSurfacePreviewTile({ kind: "kraft", seed: 1 });
    expect(studioPaperSurfacePreviewCacheStats().entries).toBe(2);
  });

  it("builds a neutral, visibly non-flat relief tile", () => {
    getStudioPaperSurfacePreviewTile({ kind: "cold-press", seed: 41 });
    expect(latestPixels).not.toBeNull();
    const pixels = latestPixels!;
    const levels: number[] = [];
    for (let index = 0; index < pixels.length; index += 4) {
      expect(pixels[index]).toBe(pixels[index + 1]);
      expect(pixels[index]).toBe(pixels[index + 2]);
      levels.push(pixels[index]!);
    }
    expect(Math.max(...levels) - Math.min(...levels)).toBeGreaterThan(40);
    expect(new Set(levels).size).toBeGreaterThan(20);
  });

  it("keeps smooth paper restrained while rough paper carries stronger contrast", () => {
    clearStudioPaperSurfacePreviewCache();
    getStudioPaperSurfacePreviewTile({ kind: "bristol", seed: 9 });
    const bristol = latestPixels!;
    clearStudioPaperSurfacePreviewCache();
    getStudioPaperSurfacePreviewTile({ kind: "sanded-pastel", seed: 9 });
    const sanded = latestPixels!;
    const standardDeviation = (pixels: Uint8ClampedArray) => {
      const values: number[] = [];
      for (let index = 0; index < pixels.length; index += 4) values.push(pixels[index]!);
      const mean = values.reduce((sum, value) => sum + value, 0) / values.length;
      return Math.sqrt(
        values.reduce((sum, value) => sum + (value - mean) ** 2, 0) / values.length,
      );
    };
    expect(standardDeviation(sanded)).toBeGreaterThan(standardDeviation(bristol) * 3);
  });

  it("allows an explicitly flat preview without changing the surface selection", () => {
    getStudioPaperSurfacePreviewTile(
      { kind: "rough", seed: 7 },
      { grainStrength: 0 },
    );
    const levels = new Set<number>();
    for (let index = 0; index < latestPixels!.length; index += 4) {
      levels.add(latestPixels![index]!);
    }
    expect([...levels]).toEqual([255]);
  });

  it("matches the reference wrapped preview and substrate halo indexing bit-for-bit", () => {
    const size = 32;
    const field = createPaperHeightField({
      kind: "cold-press",
      seed: 41,
      width: size,
      height: size,
      contrast: STUDIO_PAPER_HEIGHT_CONTRAST_SHAPED_V2,
    });
    getStudioPaperSurfacePreviewTile(
      { kind: "cold-press", seed: 41 },
      { size, grainStrength: 0.52, tintHex: "#f4efe6", grainOpacity: 0.85 },
    );
    const sample = (x: number, y: number): number => field.values[((y + size) % size) * size + ((x + size) % size)]!;
    const expected = new Uint8ClampedArray(size * size * 4);
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const h = sample(x, y);
        const left = sample(x - 1, y);
        const right = sample(x + 1, y);
        const up = sample(x, y - 1);
        const down = sample(x, y + 1);
        const relief = Math.min(1, Math.max(-1, (h - 0.5) * 4.4));
        const slope = Math.min(1, Math.max(-1, ((left - right) * 0.72 + (up - down) * 0.48) * 8));
        const curvature = Math.min(1, Math.max(-1, (h * 4 - left - right - up - down) * 10));
        const tooth = Math.min(1, Math.max(-1, relief * 0.5 + slope * 0.35 + curvature * 0.15));
        const lit = 1 + tooth * 0.52 * 0.85 * 0.72;
        const o = (y * size + x) * 4;
        expected[o] = Math.round(Math.min(255, Math.max(0, 0xf4 * lit)));
        expected[o + 1] = Math.round(Math.min(255, Math.max(0, 0xef * lit)));
        expected[o + 2] = Math.round(Math.min(255, Math.max(0, 0xe6 * lit)));
        expected[o + 3] = 255;
      }
    }
    expect(Array.from(latestPixels!)).toEqual(Array.from(expected));

    const halo = 2;
    const fieldWidth = size + halo * 2;
    const signed = new Float32Array(fieldWidth * fieldWidth);
    for (let i = 0; i < signed.length; i++) signed[i] = ((i * 19) % 200) / 100 - 1;
    paintStudioPaperSubstrateTileCanvas(signed, size, { halo, relief: "flat", grainStrength: 0.6, tintHex: "#e0d0c0", grainOpacity: 0.9 });
    const expectedSub = new Uint8ClampedArray(size * size * 4);
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const relief = Math.min(1, Math.max(-1, signed[(y + halo) * fieldWidth + (x + halo)]!));
        const lit = 1 + Math.min(1, Math.max(-1, relief)) * 0.6 * 0.9;
        const o = (y * size + x) * 4;
        expectedSub[o] = Math.round(Math.min(255, Math.max(0, 0xe0 * lit)));
        expectedSub[o + 1] = Math.round(Math.min(255, Math.max(0, 0xd0 * lit)));
        expectedSub[o + 2] = Math.round(Math.min(255, Math.max(0, 0xc0 * lit)));
        expectedSub[o + 3] = 255;
      }
    }
    expect(Array.from(latestPixels!)).toEqual(Array.from(expectedSub));
  });
});
