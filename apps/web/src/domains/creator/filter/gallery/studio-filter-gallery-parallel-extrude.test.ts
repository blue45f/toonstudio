import { describe, expect, it } from "vitest";

import { STUDIO_FILTER_GALLERY_PARALLEL_EXTRUDE_EFFECTS } from "./studio-filter-gallery-parallel-extrude";

import type { StudioFilterGalleryImage, StudioFilterGalleryParams } from "./studio-filter-gallery-types";

const extrude = STUDIO_FILTER_GALLERY_PARALLEL_EXTRUDE_EFFECTS[0]!;
const W = 80, H = 60;

/** 투명 바탕 위 불투명 흰 사각형 [20, 40) × [15, 30). */
function square(): StudioFilterGalleryImage {
  const data = new Uint8ClampedArray(W * H * 4);
  for (let y = 15; y < 30; y += 1) for (let x = 20; x < 40; x += 1) data.set([255, 255, 255, 255], (y * W + x) * 4);
  return { width: W, height: H, data };
}

function run(params: StudioFilterGalleryParams, source = square()): StudioFilterGalleryImage {
  const image = { ...source, data: source.data.slice() };
  const defaults = Object.fromEntries(extrude.params.map((spec) => [spec.key, spec.default]));
  extrude.apply(image, { ...defaults, ...params }, { seed: 1, scale: 1 });
  return image;
}

const at = (image: StudioFilterGalleryImage, x: number, y: number): number[] =>
  Array.from(image.data.subarray((y * W + x) * 4, (y * W + x) * 4 + 4));

describe("gallery parallel extrude", () => {
  it("draws the side behind the shape in the extrusion direction only", () => {
    const result = run({ angle: 0, depth: 10, color: "#ff0000", shading: 0 });
    expect(at(result, 45, 20)).toEqual([255, 0, 0, 255]);
    expect(at(result, 49, 20)).toEqual([255, 0, 0, 255]);
    expect(at(result, 51, 20)[3]).toBe(0);
    // 반대쪽(왼쪽)과 위아래로는 번지지 않고, 불투명한 앞면은 그대로다.
    expect(at(result, 19, 20)[3]).toBe(0);
    expect(at(result, 30, 14)[3]).toBe(0);
    expect(at(result, 30, 20)).toEqual([255, 255, 255, 255]);
  });

  it("darkens the far end of the side by the shading", () => {
    const result = run({ angle: 90, depth: 20, color: "#c8c8c8", shading: 100 });
    const near = at(result, 30, 31)[0]!, far = at(result, 30, 48)[0]!;
    expect(near).toBeGreaterThan(far + 100);
    expect(at(result, 30, 51)[3]).toBe(0);
  });

  it("leaves fully opaque pictures and zero depth unchanged", () => {
    const opaque = { width: W, height: H, data: new Uint8ClampedArray(W * H * 4).fill(255) };
    expect(run({}, opaque).data).toEqual(opaque.data);
    expect(run({ depth: 0 }).data).toEqual(square().data);
  });

  it("extends diagonally for 45° without gaps along the side", () => {
    const result = run({ angle: 45, depth: 12, color: "#0000ff", shading: 0 });
    for (let step = 1; step <= 8; step += 1) expect(at(result, 39 + step, 29 + step)[3]).toBeGreaterThan(200);
  });
});
