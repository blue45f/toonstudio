import { describe, expect, it } from "vitest";

import { STUDIO_FILTER_GALLERY_POLAR_EFFECTS } from "./studio-filter-gallery-polar";

import type { StudioFilterGalleryImage, StudioFilterGalleryParams } from "./studio-filter-gallery-types";

const polar = STUDIO_FILTER_GALLERY_POLAR_EFFECTS[0]!;
const S = 96;

function stripes(): StudioFilterGalleryImage {
  const data = new Uint8ClampedArray(S * S * 4);
  for (let y = 0; y < S; y += 1) {
    for (let x = 0; x < S; x += 1) data.set([(x * 255) / (S - 1), (y * 255) / (S - 1), (x >> 4) % 2 === 0 ? 60 : 200, 255], (y * S + x) * 4);
  }
  return { width: S, height: S, data };
}

function run(params: StudioFilterGalleryParams, source = stripes()): StudioFilterGalleryImage {
  const image = { ...source, data: source.data.slice() };
  polar.apply(image, params, { seed: 1, scale: 1 });
  return image;
}

const base = { direction: "toPolar", phase: 0, radialMargin: 0, angularMargin: 0 };
const alphaAt = (image: StudioFilterGalleryImage, x: number, y: number): number => image.data[(y * S + x) * 4 + 3]!;

describe("gallery polar coordinates", () => {
  it("wraps the picture into a disc with the top edge outside and leaves the corners transparent", () => {
    const result = run(base);
    expect(alphaAt(result, 0, 0)).toBe(0);
    expect(alphaAt(result, S / 2, S / 2 - 10)).toBe(255);
    // 바깥 고리(반지름 ≈ R)는 원본 위쪽(G ≈ 0), 가운데 근처는 원본 아래쪽(G ≈ 255) 색이다.
    const outer = (S / 2 * S + (S - 3)) * 4, near = ((S / 2) * S + S / 2 + 2) * 4;
    expect(result.data[outer + 1]).toBeLessThan(40);
    expect(result.data[near + 1]).toBeGreaterThan(200);
  });

  it("round-trips through polar → rect with the same phase and margins", () => {
    const params = { ...base, phase: 30, radialMargin: 20, angularMargin: 10 };
    const wrapped = run(params);
    const back = run({ ...params, direction: "toRect" }, wrapped);
    const source = stripes();
    let error = 0, samples = 0;
    // 가장자리 몇 칸(표본화로 흐려지는 이음매)과 가운데 구멍 쪽(아래 끝)을 빼고 비교한다.
    for (let y = 4; y < S - 12; y += 1) {
      for (let x = 4; x < S - 4; x += 1) {
        const offset = (y * S + x) * 4;
        for (let channel = 0; channel < 3; channel += 1) error += Math.abs(back.data[offset + channel]! - source.data[offset + channel]!);
        samples += 3;
      }
    }
    expect(error / samples).toBeLessThan(12);
  });

  it("opens a hole and a gap for the margins and rotates the seam with the phase", () => {
    const holed = run({ ...base, radialMargin: 50 });
    expect(alphaAt(holed, S / 2, S / 2)).toBe(0);
    // 좌우 여백 25% 면 위상 0°(오른쪽)에서 시계 방향으로 270° 까지만 감겨, 오른쪽 위 사분면이 빈다.
    const gapped = run({ ...base, angularMargin: 25 });
    expect(alphaAt(gapped, S / 2 + 20, S / 2 - 20)).toBe(0);
    expect(alphaAt(gapped, S / 2 + 20, S / 2 + 20)).toBe(255);
    const rotated = run({ ...base, angularMargin: 25, phase: 90 });
    expect(alphaAt(rotated, S / 2 + 20, S / 2 - 20)).toBe(255);
    expect(alphaAt(rotated, S / 2 + 20, S / 2 + 20)).toBe(0);
  });
});
