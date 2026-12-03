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

  it("spherizes the inscribed ellipse like a sphere seen head-on and keeps everything outside (CSP Spherize)", () => {
    const source = stripes();
    const result = run({ ...base, direction: "spherize" });
    // 모서리(내접 타원 밖)는 바이트 그대로이고 투명해지는 곳이 없다.
    for (const [x, y] of [[0, 0], [S - 1, 0], [0, S - 1], [S - 1, S - 1], [3, 5]] as const) {
      const offset = (y * S + x) * 4;
      expect(Array.from(result.data.subarray(offset, offset + 4))).toEqual(Array.from(source.data.subarray(offset, offset + 4)));
    }
    for (let index = 3; index < result.data.length; index += 4) expect(result.data[index]).toBe(255);
    // 가운데는 2/π 배 좁은 원본을 가져와 약 1.57배 커진다: 가로 ±10 px 의 R 차이가 원본의 약 0.64배다.
    const red = (image: StudioFilterGalleryImage, x: number) => image.data[((S / 2) * S + x) * 4]!;
    const sourceSpan = red(source, S / 2 + 10) - red(source, S / 2 - 10);
    const spherizedSpan = red(result, S / 2 + 10) - red(result, S / 2 - 10);
    expect(spherizedSpan / sourceSpan).toBeGreaterThan(0.6);
    expect(spherizedSpan / sourceSpan).toBeLessThan(0.68);
    // 위상·여백·뒤집기·원은 구면화에 쓰지 않는다.
    const tuned = run({
      ...base, direction: "spherize", phase: 120, radialMargin: 40, angularMargin: 30, radialMarginTop: 10, angularMarginLeft: 70,
      flipVertical: true, flipHorizontal: true, circle: false,
    });
    expect(Array.from(tuned.data)).toEqual(Array.from(result.data));
  });
});

/** 바꾸기 전 커널과 비교할 그림: 기울기·줄무늬에 투명·반투명 픽셀이 섞여 있다. */
function picture(width: number, height: number): StudioFilterGalleryImage {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const transparent = (x * 7 + y * 3) % 11 === 0;
      data.set([(x * 255) / (width - 1), (y * 255) / (height - 1), (x >> 4) % 2 === 0 ? 60 : 200, transparent ? 0 : 255 - ((x + y) % 5) * 20], (y * width + x) * 4);
    }
  }
  return { width, height, data };
}

function fnv(data: Uint8ClampedArray): string {
  let hash = 0x811c9dc5;
  for (const value of data) hash = Math.imul(hash ^ value, 0x01000193) >>> 0;
  return hash.toString(16).padStart(8, "0");
}

const OPTION_DEFAULTS = { radialMarginTop: 50, angularMarginLeft: 0, flipVertical: false, flipHorizontal: false, circle: true };

describe("gallery polar coordinates · ibisPaint margins, flips and circle", () => {
  it("keeps the bytes of the kernel before the options at their defaults (omitted or explicit)", () => {
    const cases: readonly [number, number, StudioFilterGalleryParams, string][] = [
      [96, 96, { direction: "toPolar", phase: 0, radialMargin: 0, angularMargin: 0 }, "f3582a59"],
      [96, 96, { direction: "toPolar", phase: 30, radialMargin: 20, angularMargin: 10 }, "8e25dbef"],
      [96, 96, { direction: "toRect", phase: 30, radialMargin: 20, angularMargin: 10 }, "bd684d6d"],
      [96, 64, { direction: "toPolar", phase: 135, radialMargin: 50, angularMargin: 25 }, "f43b76da"],
      [64, 96, { direction: "toRect", phase: 300, radialMargin: 90, angularMargin: 90 }, "7a68b5ee"],
      [96, 64, { direction: "spherize", phase: 0, radialMargin: 0, angularMargin: 0 }, "a3146765"],
    ];
    for (const [width, height, params, expected] of cases) {
      for (const full of [params, { ...params, ...OPTION_DEFAULTS }]) {
        const image = picture(width, height);
        polar.apply(image, full, { seed: 1, scale: 1 });
        expect(fnv(image.data), JSON.stringify(full)).toBe(expected);
      }
    }
  });

  it("puts the top share of the radial margin outside the ring and the rest into the hole", () => {
    // 위아래 여백 50%: 위 여백 비율 0% 면 바깥 여백 없이 구멍이 반지름 절반, 100% 면 구멍 없이 바깥 절반이 빈다.
    const rim = [S / 2 + 44, S / 2] as const, hole = [S / 2 + 4, S / 2] as const;
    const allBottom = run({ ...base, radialMargin: 50, radialMarginTop: 0 });
    expect(alphaAt(allBottom, ...rim)).toBe(255);
    expect(alphaAt(allBottom, S / 2 + 20, S / 2)).toBe(0);
    const allTop = run({ ...base, radialMargin: 50, radialMarginTop: 100 });
    expect(alphaAt(allTop, ...rim)).toBe(0);
    expect(alphaAt(allTop, ...hole)).toBe(255);
    // 띠 두께는 비율과 상관없이 R·(1 − m) 라 위아래 끝의 색(원본 위·아래)이 띠 바깥·안쪽 경계에 온다.
    const green = (image: StudioFilterGalleryImage, x: number) => image.data[((S / 2) * S + x) * 4 + 1]!;
    expect(green(allBottom, S / 2 + 46)).toBeLessThan(40);
    expect(green(allTop, S / 2 + 1)).toBeGreaterThan(200);
  });

  it("puts the left share of the angular gap just after the phase", () => {
    // 좌우 여백 25% 를 모두 왼쪽에 두면 위상 0°(오른쪽)에서 시계 방향 90° 까지가 비어 오른쪽 아래 사분면이 빈다.
    const left = run({ ...base, angularMargin: 25, angularMarginLeft: 100 });
    expect(alphaAt(left, S / 2 + 20, S / 2 + 20)).toBe(0);
    expect(alphaAt(left, S / 2 + 20, S / 2 - 20)).toBe(255);
    // 반씩 나누면 위상 뒤 45° 와 끝 앞 45° 가 빈다.
    const split = run({ ...base, angularMargin: 25, angularMarginLeft: 50 });
    expect(alphaAt(split, S / 2 + 25, S / 2 + 8)).toBe(0);
    expect(alphaAt(split, S / 2 + 25, S / 2 - 8)).toBe(0);
    expect(alphaAt(split, S / 2 - 25, S / 2)).toBe(255);
  });

  it("flips which edge goes outside and the winding direction, and still round-trips", () => {
    const red = (image: StudioFilterGalleryImage, x: number, y: number) => image.data[(y * S + x) * 4]!;
    const green = (image: StudioFilterGalleryImage, x: number, y: number) => image.data[(y * S + x) * 4 + 1]!;
    // 위아래 뒤집기: 바깥 고리가 원본 아래쪽(G ≈ 255), 가운데 근처가 원본 위쪽(G ≈ 0).
    const vertical = run({ ...base, flipVertical: true });
    expect(green(vertical, S - 3, S / 2)).toBeGreaterThan(200);
    expect(green(vertical, S / 2 + 2, S / 2)).toBeLessThan(40);
    // 좌우 뒤집기: 위상(오른쪽)에서 시계 방향으로 조금 간 곳이 원본 왼쪽(R ≈ 0) 대신 오른쪽(R ≈ 255)이다.
    expect(red(run(base), S / 2 + 30, S / 2 + 2)).toBeLessThan(40);
    expect(red(run({ ...base, flipHorizontal: true }), S / 2 + 30, S / 2 + 2)).toBeGreaterThan(215);
    const params = { ...base, phase: 50, radialMargin: 20, radialMarginTop: 80, angularMargin: 10, angularMarginLeft: 40, flipVertical: true, flipHorizontal: true };
    const back = run({ ...params, direction: "toRect" }, run(params));
    const source = stripes();
    let error = 0, samples = 0;
    for (let y = 12; y < S - 4; y += 1) {
      for (let x = 4; x < S - 4; x += 1) {
        const offset = (y * S + x) * 4;
        for (let channel = 0; channel < 3; channel += 1) error += Math.abs(back.data[offset + channel]! - source.data[offset + channel]!);
        samples += 3;
      }
    }
    expect(error / samples).toBeLessThan(12);
  });

  it("wraps into the ellipse that fits the picture when the circle is off and round-trips through it", () => {
    const width = 128, height = 64;
    const wide = picture(width, height);
    const wrap = (params: StudioFilterGalleryParams, source = wide) => {
      const image = { ...source, data: source.data.slice() };
      polar.apply(image, { ...base, ...params }, { seed: 1, scale: 1 });
      return image;
    };
    const alpha = (image: StudioFilterGalleryImage, x: number, y: number) => image.data[(y * width + x) * 4 + 3]!;
    // 원은 짧은 변에 맞춰 좌우 끝이 비고, 타원은 가로 끝까지 닿는다(위아래 끝은 둘 다 닿는다).
    expect(alpha(wrap({ circle: true }), 3, height / 2)).toBe(0);
    expect(alpha(wrap({ circle: false }), 3, height / 2)).toBeGreaterThan(0);
    expect(alpha(wrap({ circle: false }), width / 2, 2)).toBeGreaterThan(0);
    expect(alpha(wrap({ circle: false }), 4, 4)).toBe(0);
    const params = { circle: false, phase: 20, radialMargin: 10 };
    const back = wrap({ ...params, direction: "toRect" }, wrap(params));
    let error = 0, samples = 0;
    for (let y = 6; y < height - 10; y += 1) {
      for (let x = 6; x < width - 6; x += 1) {
        const offset = (y * width + x) * 4;
        if (wide.data[offset + 3] !== 255 || back.data[offset + 3] === 0) continue;
        for (let channel = 0; channel < 2; channel += 1) error += Math.abs(back.data[offset + channel]! - wide.data[offset + channel]!);
        samples += 2;
      }
    }
    expect(samples).toBeGreaterThan(1000);
    expect(error / samples).toBeLessThan(16);
  });
});
