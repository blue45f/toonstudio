import { describe, expect, it, vi } from "vitest";

import {
  alphaOnlyCooperatively,
  deriveCharacterShadingLayersCooperatively,
  sobelEdgeAlphaCooperatively,
  sobelEdgeSplitCooperatively,
  splitCharacterOutlineInkCooperatively,
  yieldCharacterRasterWork,
} from "./character-sculpt-cooperative-raster";
import { alphaOnly, deriveCharacterShadingLayers, sobelEdgeAlpha, sobelEdgeSplit, splitCharacterOutlineInk } from "./character-sculpt-image-math";

import type { CharacterRasterWorkOptions } from "./character-sculpt-cooperative-raster";

function raster(pixels: number, seed = 1729): Uint8ClampedArray {
  const bytes = new Uint8ClampedArray(pixels * 4);
  let state = seed;
  for (let index = 0; index < bytes.length; index += 1) {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    bytes[index] = state >>> 24;
  }
  return bytes;
}

// Compare bytes as typed arrays, never rounded image metrics that could hide a stripe seam.
describe("cooperative character raster", () => {
  it("preserves actual fractional toon ink coverage while matching the resolved sRGB frame", async () => {
    // Actual export counterexample from the nightly 2048×1154 artifact, fully covered face.
    const ink = new Uint8ClampedArray([40, 2, 9, 192, 10, 20, 30, 255, 8, 9, 10, 0]);
    const base = new Uint8ClampedArray([226,220,216,255, 150,150,150,255, 100,100,100,255]);
    const shaded = new Uint8ClampedArray([226,219,214,255, 150,150,150,255, 100,100,100,255]);
    const outlined = new Uint8ClampedArray([158,137,130,255, 10,20,30,255, 100,100,100,255]);
    const original = ink.slice();
    const raw = await splitCharacterOutlineInkCooperatively(ink, base, 3, 1);
    const corrected = await splitCharacterOutlineInkCooperatively(ink, base, 3, 1, {}, { shaded, outlined });
    const compose = (line: Uint8ClampedArray, channel: number) =>
      Math.round(line[channel] * line[3] / 255 + shaded[channel] * (1 - line[3] / 255));
    expect(Math.abs(compose(raw.inner, 1) - outlined[1])).toBeGreaterThan(4);
    for (let channel = 0; channel < 3; channel++) {
      expect(Math.abs(compose(corrected.inner, channel) - outlined[channel])).toBeLessThanOrEqual(1);
    }
    expect(corrected.inner[3]).toBe(192);
    expect(corrected.inner.slice(4)).toEqual(raw.inner.slice(4));
    expect(corrected.outer).toEqual(raw.outer);
    expect(ink).toEqual(original);
  });

  it("compensates partial contour pixels using the same trapped body alpha as PSD assembly", async () => {
    const ink = new Uint8ClampedArray([40, 50, 60, 128, 0, 0, 0, 0]);
    const flat = new Uint8ClampedArray([180, 180, 180, 64, 0, 0, 0, 0]);
    const shaded = new Uint8ClampedArray([160, 160, 160, 64, 0, 0, 0, 0]);
    const outlined = new Uint8ClampedArray([130, 135, 140, 192, 0, 0, 0, 0]);
    const result = await splitCharacterOutlineInkCooperatively(ink, flat, 2, 1, {}, { shaded, outlined });
    expect(result.outer[3]).toBe(128);
    expect(result.inner.every(value => value === 0)).toBe(true);
    const trapped = Math.round(255 * (192 - 128) / (255 - 128));
    for (let c = 0; c < 3; c++) {
      const premultiplied = result.outer[c] * 128 / 255 + shaded[c] * trapped / 255 * (1 - 128 / 255);
      expect(Math.abs(premultiplied - outlined[c] * 192 / 255)).toBeLessThanOrEqual(1);
    }
  });

  it.each([[1, 1], [1, 2048], [2048, 1], [257, 131], [1025, 35], [2048, 17]])(
    "preserves every Sobel byte at %i × %i including halo and partial stripes", async (width, height) => {
      const source = raster(width * height);
      const before = source.slice();
      const options = { threshold: 511, inkColor: "#1267ab" };
      expect(await sobelEdgeAlphaCooperatively(source, width, height, options)).toEqual(sobelEdgeAlpha(source, width, height, options));
      expect(source).toEqual(before);
    },
  );

  it.each([[1, 1], [257, 131], [1025, 35], [2048, 17]])(
    "preserves every line-split byte at %i × %i including halo and partial stripes", async (width, height) => {
      const source = raster(width * height);
      const base = raster(width * height, 4242);
      // Give the base real holes and soft edges so both classification branches run across stripes.
      for (let index = 3; index < base.length; index += 4) base[index] = base[index] < 96 ? 0 : base[index] > 200 ? 255 : base[index];
      const before = source.slice();
      expect(await sobelEdgeSplitCooperatively(source, width, height, { threshold: 511 })).toEqual(sobelEdgeSplit(source, width, height, { threshold: 511 }));
      expect(await splitCharacterOutlineInkCooperatively(source, base, width, height)).toEqual(splitCharacterOutlineInk(source, base, width, height));
      expect(source).toEqual(before);
    },
  );

  it.each([1, 16384, 16385, 32769])("matches shading and matte math for %i pixels", async (pixels) => {
    const flat = raster(pixels);
    const beauty = raster(pixels, 99);
    const beforeFlat = flat.slice();
    const beforeBeauty = beauty.slice();
    const result = await deriveCharacterShadingLayersCooperatively(flat, beauty);
    expect(result).toEqual(deriveCharacterShadingLayers(flat, beauty));
    expect(await alphaOnlyCooperatively(flat)).toEqual(alphaOnly(flat));
    expect(result.shadow.buffer).not.toBe(result.highlight.buffer);
    expect(flat).toEqual(beforeFlat);
    expect(beauty).toEqual(beforeBeauty);
  });

  it("handles offset views without reading or detaching surrounding bytes", async () => {
    const backing = raster(16390);
    const view = backing.subarray(12, backing.length - 8);
    const before = backing.slice();
    expect(await alphaOnlyCooperatively(view)).toEqual(alphaOnly(view));
    expect(backing).toEqual(before);
  });

  it("yields actual tasks and reports monotonic bounded work", async () => {
    let heartbeats = 0;
    const tick = setInterval(() => { heartbeats += 1; }, 0);
    const progress: [number, number][] = [];
    try {
      await alphaOnlyCooperatively(raster(65537), { onProgress: (done, total) => progress.push([done, total]) });
    } finally { clearInterval(tick); }
    expect(heartbeats).toBeGreaterThan(0);
    expect(progress.map(([done]) => done)).toEqual([16384, 32768, 49152, 65536, 65537]);
    expect(progress.every(([done, total]) => done <= total && total === 65537)).toBe(true);
  });

  const operations: readonly [string, (options: CharacterRasterWorkOptions) => Promise<unknown>][] = [
    ["matte", (options) => alphaOnlyCooperatively(raster(65536), options)],
    ["shading", (options) => deriveCharacterShadingLayersCooperatively(raster(65536), raster(65536, 55), options)],
    ["line", (options) => sobelEdgeAlphaCooperatively(raster(65536), 256, 256, {}, options)],
  ];
  it.each(operations)("cancels %s after its first chunk without publishing a result", async (_name, operation) => {
    const controller = new AbortController();
    const onProgress = vi.fn(() => controller.abort());
    await expect(operation({ signal: controller.signal, onProgress })).rejects.toMatchObject({ name: "AbortError" });
    expect(onProgress).toHaveBeenCalledTimes(1);
  });
  it.each(operations)("rejects stale authority during %s", async (_name, operation) => {
    let current = true;
    const onProgress = vi.fn(() => { current = false; });
    await expect(operation({ assertCurrent: () => { if (!current) throw new Error("stale"); }, onProgress })).rejects.toThrow("stale");
    expect(onProgress).toHaveBeenCalledTimes(1);
  });
  it("does not publish a success after cancellation in the final progress callback", async () => {
    const controller = new AbortController();
    await expect(alphaOnlyCooperatively(raster(1), {
      signal: controller.signal, onProgress: () => controller.abort(),
    })).rejects.toMatchObject({ name: "AbortError" });
  });
  it("removes the abort listener on success and cancellation of a scheduled task", async () => {
    for (const cancel of [false, true]) {
      const controller = new AbortController();
      const add = vi.spyOn(controller.signal, "addEventListener");
      const remove = vi.spyOn(controller.signal, "removeEventListener");
      const pending = yieldCharacterRasterWork({ signal: controller.signal });
      if (cancel) controller.abort();
      if (cancel) await expect(pending).rejects.toMatchObject({ name: "AbortError" });
      else await pending;
      expect(remove).toHaveBeenCalledWith("abort", add.mock.calls[0][1]);
    }
  });
  it("rejects before work for an already aborted request", async () => {
    const controller = new AbortController();
    controller.abort();
    const onProgress = vi.fn();
    await expect(alphaOnlyCooperatively(raster(1), { signal: controller.signal, onProgress })).rejects.toMatchObject({ name: "AbortError" });
    expect(onProgress).not.toHaveBeenCalled();
  });
  it.each([new Uint8ClampedArray(), new Uint8ClampedArray(3), new Uint8ClampedArray(2048 * 2048 * 4 + 4)])(
    "rejects malformed or over-budget storage", async (bytes) => {
      await expect(alphaOnlyCooperatively(bytes)).rejects.toThrow(TypeError);
    },
  );
  it.each([[0, 1], [1.5, 1], [NaN, 1], [2049, 1], [1, 2049], [2, 2]])(
    "rejects invalid dimensions %s × %s", async (width, height) => {
      await expect(sobelEdgeAlphaCooperatively(raster(1), width, height)).rejects.toThrow(TypeError);
    },
  );
  it("rejects mismatched shading passes", async () => {
    await expect(deriveCharacterShadingLayersCooperatively(raster(1), raster(2))).rejects.toThrow(TypeError);
  });
});
