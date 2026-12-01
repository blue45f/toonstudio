import { describe, expect, it } from "vitest";

import { STUDIO_FILTER_GALLERY_GLITCH_EFFECTS } from "./studio-filter-gallery-glitch";

import type { StudioFilterGalleryImage, StudioFilterGalleryParams } from "./studio-filter-gallery-types";

const glitch = STUDIO_FILTER_GALLERY_GLITCH_EFFECTS[0]!;
const W = 96, H = 64;

function defaults(): StudioFilterGalleryParams {
  return Object.fromEntries(glitch.params.map((spec) => [spec.key, spec.default]));
}

/** 가로·세로 기울기에 칸 무늬를 섞은 불투명 그림(행마다 색이 달라 가로 이동을 구별할 수 있다). */
function photo(): StudioFilterGalleryImage {
  const data = new Uint8ClampedArray(W * H * 4);
  for (let y = 0; y < H; y += 1) {
    for (let x = 0; x < W; x += 1) {
      const checker = ((x >> 3) + (y >> 3)) % 2 === 0 ? 40 : 0;
      data.set([(x * 255) / (W - 1), (y * 255) / (H - 1), 120 + checker, 255], (y * W + x) * 4);
    }
  }
  return { width: W, height: H, data };
}

function run(params: StudioFilterGalleryParams, seed = 7, source = photo()): StudioFilterGalleryImage {
  const image = { ...source, data: source.data.slice() };
  glitch.apply(image, params, { seed, scale: 1 });
  return image;
}

const changed = (a: StudioFilterGalleryImage, b: StudioFilterGalleryImage): number => {
  let count = 0;
  for (let index = 0; index < a.data.length; index += 1) if (a.data[index] !== b.data[index]) count += 1;
  return count;
};

/** 가로로만 옮겼는지: 시험 그림의 초록 채널은 행마다 한 값이라, 같은 행 안에서 옮기면(보간해도) 초록과 알파가 그대로다. */
function rowsOnlyShiftedHorizontally(source: StudioFilterGalleryImage, result: StudioFilterGalleryImage): boolean {
  for (let offset = 0; offset < source.data.length; offset += 4) {
    if (result.data[offset + 1] !== source.data[offset + 1] || result.data[offset + 3] !== source.data[offset + 3]) return false;
  }
  return true;
}

describe("gallery glitch", () => {
  it("does nothing at 0% glitch in every mode", () => {
    for (const mode of ["artifact", "wave", "signal", "diverge"]) {
      expect(changed(run({ ...defaults(), mode, glitch: 0 }), photo())).toBe(0);
    }
  });

  it("artifact with no amount or block size only scatters horizontal lines", () => {
    const source = photo();
    const result = run({ ...defaults(), mode: "artifact", glitch: 100, amount: 0, blockSize: 0 });
    expect(changed(result, source)).toBeGreaterThan(0);
    expect(rowsOnlyShiftedHorizontally(source, result)).toBe(true);
    // 양을 올리면 어긋난 블록(세로로도 밀림)이 더해진다.
    const blocks = run({ ...defaults(), mode: "artifact", glitch: 100, amount: 100, blockSize: 50 });
    expect(changed(blocks, source)).toBeGreaterThan(changed(result, source));
  });

  it("wave needs both amplitude and frequency, and only moves rows sideways", () => {
    const source = photo();
    expect(changed(run({ ...defaults(), mode: "wave", glitch: 100, amplitude: 0 }), source)).toBe(0);
    expect(changed(run({ ...defaults(), mode: "wave", glitch: 100, frequency: 0 }), source)).toBe(0);
    const result = run({ ...defaults(), mode: "wave", glitch: 40, amplitude: 100, frequency: 50 });
    expect(changed(result, source)).toBeGreaterThan(W * H);
    // 알파는 그대로이고 색만 가로로 재표본된다(세로 기울기 채널은 행마다 그대로).
    for (let y = 0; y < H; y += 1) {
      for (let x = 0; x < W; x += 1) expect(result.data[(y * W + x) * 4 + 3]).toBe(255);
    }
  });

  it("signal does nothing when amount and block size are both 0", () => {
    expect(changed(run({ ...defaults(), mode: "signal", glitch: 100, amount: 0, blockSize: 0 }), photo())).toBe(0);
    expect(changed(run({ ...defaults(), mode: "signal", glitch: 100 }), photo())).toBeGreaterThan(0);
  });

  it("diverge shifts red down-right, green up-right and blue down for positive values", () => {
    const data = new Uint8ClampedArray(W * H * 4);
    for (let index = 0; index < W * H; index += 1) data.set([0, 0, 0, 255], index * 4);
    const dot = { x: 40, y: 30 };
    data.set([255, 255, 255, 255], (dot.y * W + dot.x) * 4);
    const source = { width: W, height: H, data };
    const params = { ...defaults(), mode: "diverge", glitch: 100, redShift: 100, greenShift: 0, blueShift: 0, zoom: 0 };
    const reach = Math.max(8, 0.1 * Math.min(W, H));
    const red = run(params, 1, source);
    expect(red.data[((dot.y + reach) * W + dot.x + reach) * 4]).toBe(255);
    const green = run({ ...params, redShift: 0, greenShift: 100 }, 1, source);
    // 초록은 + 면 오른쪽 위. 초록 이동은 띠도 어긋나게 하므로 점이 놓인 열 근처에서 찾는다.
    let foundGreen = false;
    for (let x = 0; x < W; x += 1) if (green.data[((dot.y - reach) * W + x) * 4 + 1] === 255) foundGreen = true;
    expect(foundGreen).toBe(true);
    const blue = run({ ...params, redShift: 0, blueShift: 100 }, 1, source);
    expect(blue.data[((dot.y + reach) * W + dot.x) * 4 + 2]).toBe(255);
    expect(changed(run({ ...params, redShift: 0 }, 1, source), source)).toBe(0);
  });

  it("gives transparent line art colored fringes instead of dark doubles in diverge", () => {
    const data = new Uint8ClampedArray(W * H * 4);
    for (let y = 20; y < 24; y += 1) for (let x = 10; x < 80; x += 1) data.set([0, 0, 0, 255], (y * W + x) * 4);
    const result = run({ ...defaults(), mode: "diverge", glitch: 100, redShift: 0, greenShift: 0, blueShift: 100 }, 1,
      { width: W, height: H, data });
    // 파랑 평면만 아래로 밀리면(이동 한도 8px) 선 아래 8px 행은 파랑만 덮인 픽셀: 흰 종이 위 파랑 잉크 몫만 빠져 노랑이 된다.
    const below = ((23 + 8) * W + 40) * 4;
    expect(result.data[below + 3]).toBeGreaterThan(0);
    expect(result.data[below]).toBe(255);
    expect(result.data[below + 2]).toBe(0);
  });

  it("is a pure function of the seed", () => {
    const params = { ...defaults(), mode: "artifact", glitch: 100 };
    expect(changed(run(params, 5), run(params, 5))).toBe(0);
    expect(changed(run(params, 5), run(params, 6))).toBeGreaterThan(0);
  });
});

describe("gallery glitch cost", () => {
  it("reports the measured workload per mode and the declared cost at defaults", () => {
    expect(glitch.costFor!(defaults())).toBe(glitch.cost);
    expect(glitch.costFor!({})).toBe(glitch.cost);
    expect(glitch.cost).toBeCloseTo(0.36, 9);
    expect(glitch.costFor!({ ...defaults(), amount: 100, glitch: 100 })).toBeCloseTo(1.2, 9);
    expect(glitch.costFor!({ ...defaults(), amount: 0 })).toBeCloseTo(0.26, 9);
    expect(glitch.costFor!({ ...defaults(), mode: "wave" })).toBe(1);
    expect(glitch.costFor!({ ...defaults(), mode: "signal", glitch: 100, amount: 100 })).toBeCloseTo(1.6, 9);
    expect(glitch.costFor!({ ...defaults(), mode: "diverge" })).toBeCloseTo(2.45, 9);
  });
});
