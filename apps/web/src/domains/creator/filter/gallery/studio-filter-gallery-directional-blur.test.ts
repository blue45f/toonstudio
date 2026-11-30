/**
 * 필터 갤러리 · 방향 흐림(blur.motion·blur.radial·blur.spin) 시험.
 *
 * - 계약: id·분류·참조·매개변수 명세, 등록부 순서(흐림 분류 끝), 시드 무관, 작은 그림·양 끝 값, 명세 범위로 읽기, context.scale.
 * - 공통: 한 가지 색 그림은 그대로이고 알파를 곱해 평균하므로 투명 픽셀의 숨은 RGB 가 새지 않는다.
 * - 움직임: 어두운 바탕의 밝은 점이 양쪽은 좌우 대칭, 앞으로는 각도 방향, 뒤로는 반대쪽으로만 꼬리를 끌고, 가운데 무겁게는 원래 자리가
 *   더 밝다.
 * - 방사: 중심 픽셀은 그대로, 점의 꼬리는 중심을 지나는 직선 위에 있고 바깥쪽은 중심에서 먼 쪽, 안쪽은 가까운 쪽으로 끈다.
 * - 회전: 중심 픽셀은 그대로, 꼬리는 중심 둘레 같은 반지름(모양 100%) 또는 같은 타원 위에 있고, 오른쪽 회전은 화면 시계 방향으로 끈다.
 * - 슬라이더: 이웃한 두 칸이 언제나 다른 그림을 낸다(세기 0 은 원본).
 */
import { describe, expect, it } from "vitest";

import { STUDIO_FILTER_GALLERY_DIRECTIONAL_BLUR_EFFECTS as EFFECTS } from "./studio-filter-gallery-directional-blur";
import { STUDIO_FILTER_GALLERY_EFFECTS, findStudioFilterGalleryEffect } from "./studio-filter-gallery-registry";
import { isStudioFilterGalleryEffectId } from "./studio-filter-gallery-types";

import type { StudioFilterGalleryEffectDef, StudioFilterGalleryImage, StudioFilterGalleryParams } from "./studio-filter-gallery-types";

type Rgba = readonly [number, number, number, number];

const byId = (id: string): StudioFilterGalleryEffectDef => {
  const effect = EFFECTS.find((candidate) => candidate.id === id);
  if (!effect) throw new Error(`효과 없음: ${id}`);
  return effect;
};
const MOTION = byId("blur.motion"), RADIAL = byId("blur.radial"), SPIN = byId("blur.spin");
const CASES = EFFECTS.map((effect) => [effect.id, effect] as const);

const defaults = (effect: StudioFilterGalleryEffectDef): StudioFilterGalleryParams =>
  Object.fromEntries(effect.params.map((spec) => [spec.key, spec.default]));

function hash(x: number, y: number, seed: number): number {
  let n = Math.imul(x + 0x5bd1, 0x27d4eb2d) ^ Math.imul(y + 0x1b87, 0x165667b1) ^ Math.imul(seed, 0x9e3779b1);
  n = Math.imul(n ^ (n >>> 15), 0x85ebca6b);
  return ((n ^ (n >>> 13)) >>> 0) / 4294967296;
}

function paint(width: number, height: number, color: (x: number, y: number) => Rgba): StudioFilterGalleryImage {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y += 1) for (let x = 0; x < width; x += 1) data.set(color(x, y), (y * width + x) * 4);
  return { width, height, data };
}

function photo(width: number, height: number, garbage?: readonly [number, number, number]): StudioFilterGalleryImage {
  return paint(width, height, (x, y) => {
    const u = x / Math.max(1, width - 1), v = y / Math.max(1, height - 1), noise = (hash(x, y, 5) - 0.5) * 40;
    const rgb: Rgba = [30 + 190 * u + noise, 40 + 180 * v - noise, 255 * hash(x, y, 9), 255];
    if (!garbage) return rgb;
    const alpha = u < 0.1 || (x + 3 * y) % 11 === 0 ? 0 : v > 0.85 ? 128 : 60 + Math.floor(195 * hash(x, y, 13));
    return alpha === 0 ? [garbage[0], garbage[1], garbage[2], 0] : [rgb[0], rgb[1], rgb[2], alpha];
  });
}

/** 어두운 바탕(0,0,0)에 밝은 점 하나(255). */
const point = (width: number, height: number, px: number, py: number): StudioFilterGalleryImage =>
  paint(width, height, (x, y) => (x === px && y === py ? [255, 255, 255, 255] : [0, 0, 0, 255]));

function run(
  effect: StudioFilterGalleryEffectDef,
  params: StudioFilterGalleryParams,
  input: StudioFilterGalleryImage,
  context: { seed: number; scale: number } = { seed: 7, scale: 1 },
): StudioFilterGalleryImage {
  const image = { width: input.width, height: input.height, data: new Uint8ClampedArray(input.data) };
  effect.apply(image, { ...defaults(effect), ...params }, context);
  return image;
}

const red = (image: StudioFilterGalleryImage, x: number, y: number): number => image.data[(y * image.width + x) * 4]!;
const sameBytes = (left: Uint8ClampedArray, right: Uint8ClampedArray): boolean => left.every((value, index) => value === right[index]);

/** 빨강이 threshold 를 넘는 픽셀 좌표. */
function lit(image: StudioFilterGalleryImage, threshold = 0): [number, number][] {
  const out: [number, number][] = [];
  for (let y = 0; y < image.height; y += 1) for (let x = 0; x < image.width; x += 1) if (red(image, x, y) > threshold) out.push([x, y]);
  return out;
}

describe("필터 갤러리 · 방향 흐림 계약", () => {
  it("정해진 id·분류·참조를 갖고 등록부 흐림 분류 끝에 차례대로 들어간다", () => {
    expect(EFFECTS.map((effect) => effect.id)).toEqual(["blur.motion", "blur.radial", "blur.spin"]);
    const blur = STUDIO_FILTER_GALLERY_EFFECTS.filter((effect) => effect.category === "blur").map((effect) => effect.id);
    expect(blur.slice(-3)).toEqual(["blur.motion", "blur.radial", "blur.spin"]);
    for (const effect of EFFECTS) {
      expect(isStudioFilterGalleryEffectId(effect.id)).toBe(true);
      expect(effect.category).toBe("blur");
      expect(effect.references).toContain("https://help.clip-studio.com/en-us/manual_en/390_filters/Filters.htm");
      const registered = findStudioFilterGalleryEffect(effect.id)!;
      expect(registered.costFor?.(defaults(effect)) ?? registered.cost).toBe(effect.cost);
    }
    expect(MOTION.params.map((spec) => spec.key)).toEqual(["distance", "angle", "direction", "mode"]);
    expect(RADIAL.params.map((spec) => spec.key)).toEqual(["amount", "centerX", "centerY", "direction", "mode"]);
    expect(SPIN.params.map((spec) => spec.key)).toEqual(["angle", "centerX", "centerY", "direction", "shape", "tilt", "mode"]);
  });

  it.each(CASES)("%s 는 시드와 무관하고, 작은 그림·양 끝 값·모든 선택지에서 던지지 않는다", (_id, effect) => {
    const input = photo(40, 30);
    expect(run(effect, {}, input, { seed: 991, scale: 1 }).data).toEqual(run(effect, {}, input).data);
    const extremes = (side: "min" | "max"): StudioFilterGalleryParams => Object.fromEntries(effect.params.map((spec) => (
      spec.control === "slider" ? [spec.key, side === "min" ? spec.min : spec.max] : [spec.key, spec.default]
    )));
    for (const [width, height] of [[1, 1], [2, 3], [3, 2]] as const) {
      for (const params of [{}, extremes("min"), extremes("max")]) {
        expect(run(effect, params, photo(width, height, [9, 9, 9])).data).toHaveLength(width * height * 4);
      }
    }
    for (const spec of effect.params) {
      if (spec.control !== "select") continue;
      for (const option of spec.options) expect(() => run(effect, { ...extremes("max"), [spec.key]: option.value }, input)).not.toThrow();
    }
  });

  it.each(CASES)("%s 는 명세와 같은 최소·최대·기본값으로 매개변수를 읽는다", (_id, effect) => {
    const input = photo(36, 28);
    const read = (params: StudioFilterGalleryParams) => {
      const image = { width: input.width, height: input.height, data: new Uint8ClampedArray(input.data) };
      effect.apply(image, params, { seed: 7, scale: 1 });
      return image.data;
    };
    const baseline = read({});
    expect(read(defaults(effect))).toEqual(baseline);
    for (const spec of effect.params) {
      if (spec.control === "slider") {
        expect(read({ [spec.key]: spec.max + 1000 })).toEqual(read({ [spec.key]: spec.max }));
        expect(read({ [spec.key]: spec.min - 1000 })).toEqual(read({ [spec.key]: spec.min }));
        expect(read({ [spec.key]: Number.NaN })).toEqual(baseline);
      } else {
        expect(read({ [spec.key]: "목록에 없는 값" })).toEqual(baseline);
      }
    }
  });

  it("작업량은 경로를 따라 늘고(방사·회전은 2048² 그림 기준), 세기·회전각 0 은 거의 없다", () => {
    const cost = (effect: StudioFilterGalleryEffectDef, params: StudioFilterGalleryParams): number =>
      findStudioFilterGalleryEffect(effect.id)!.costFor!({ ...defaults(effect), ...params });
    expect(cost(MOTION, { distance: 1 })).toBeLessThan(cost(MOTION, {}));
    expect(cost(MOTION, {})).toBeLessThan(cost(MOTION, { distance: 200 }));
    expect(cost(MOTION, {})).toBeLessThan(cost(MOTION, { mode: "smooth" }));
    expect(cost(RADIAL, { amount: 0 })).toBe(0.1);
    expect(cost(RADIAL, {})).toBeLessThan(cost(RADIAL, { amount: 100 }));
    expect(cost(RADIAL, {})).toBeLessThan(cost(RADIAL, { centerX: 0, centerY: 0 }));
    expect(cost(SPIN, { angle: 0 })).toBe(0.1);
    expect(cost(SPIN, {})).toBeLessThan(cost(SPIN, { angle: 90 }));
    expect(cost(SPIN, {})).toBeLessThan(cost(SPIN, { shape: 500 }));
    // 패스마다 16칸이 상한이라 가장 무거운 설정도 표본 64개(세 패스·삼각 무게)를 넘지 않는다.
    const heaviest = cost(SPIN, { angle: 90, shape: 500, centerX: 100, centerY: 100, mode: "smooth" });
    expect(heaviest).toBeLessThanOrEqual(Math.ceil((3 * 0.95 + 64 * 0.65) * 1.15 * 10) / 10);
    for (const effect of EFFECTS) expect(effect.cost).toBe(cost(effect, {}));
  });

  it("움직임 흐림의 거리는 문서 px 이라 context.scale 을 곱한다(방사·회전은 비율·각도라 scale 과 무관)", () => {
    const input = photo(48, 36);
    expect(run(MOTION, { distance: 7 }, input, { seed: 7, scale: 2 }).data).toEqual(run(MOTION, { distance: 14 }, input).data);
    expect(run(RADIAL, {}, input, { seed: 7, scale: 2 }).data).toEqual(run(RADIAL, {}, input).data);
    expect(run(SPIN, {}, input, { seed: 7, scale: 2 }).data).toEqual(run(SPIN, {}, input).data);
  });
});

describe("필터 갤러리 · 방향 흐림 공통", () => {
  it.each(CASES)("%s 는 한 가지 색 그림을 그대로 두고, 투명 픽셀의 숨은 RGB 를 보이는 결과에 섞지 않는다", (_id, effect) => {
    const flat = paint(30, 24, () => [90, 140, 200, 255]), extras: StudioFilterGalleryParams[] = [{}, { mode: "smooth" }];
    for (const extra of extras) {
      const output = run(effect, extra, flat);
      for (let offset = 0; offset < output.data.length; offset += 4) {
        expect(Math.abs(output.data[offset]! - 90)).toBeLessThanOrEqual(1);
        expect(output.data[offset + 3]).toBe(255);
      }
    }
    const green = photo(44, 32, [0, 255, 0]), magenta = photo(44, 32, [255, 0, 255]);
    const a = run(effect, {}, green), b = run(effect, {}, magenta);
    for (let offset = 0; offset < a.data.length; offset += 4) {
      expect(a.data[offset + 3]).toBe(b.data[offset + 3]);
      if (a.data[offset + 3] === 0) continue;
      for (let channel = 0; channel < 3; channel += 1) expect(Math.abs(a.data[offset + channel]! - b.data[offset + channel]!)).toBeLessThanOrEqual(1);
    }
  });
});

describe("필터 갤러리 · 움직임 흐림", () => {
  it("양쪽은 좌우 대칭, 앞으로는 각도 방향, 뒤로는 반대쪽으로만 꼬리를 끈다", () => {
    const input = point(61, 41, 30, 20);
    const both = lit(run(MOTION, { distance: 20, angle: 0 }, input));
    expect(Math.min(...both.map(([x]) => x))).toBeLessThanOrEqual(21);
    expect(Math.max(...both.map(([x]) => x))).toBeGreaterThanOrEqual(39);
    for (const [, y] of both) expect(Math.abs(y - 20)).toBeLessThanOrEqual(1);
    const forward = lit(run(MOTION, { distance: 20, angle: 0, direction: "forward" }, input));
    for (const [x] of forward) expect(x).toBeGreaterThanOrEqual(29);
    expect(Math.max(...forward.map(([x]) => x))).toBeGreaterThanOrEqual(48);
    const backward = lit(run(MOTION, { distance: 20, angle: 0, direction: "backward" }, input));
    for (const [x] of backward) expect(x).toBeLessThanOrEqual(31);
    // 90° 앞으로는 화면 위쪽(y 감소)으로 꼬리를 끈다.
    const up = lit(run(MOTION, { distance: 12, angle: 90, direction: "forward" }, input));
    for (const [x, y] of up) {
      expect(Math.abs(x - 30)).toBeLessThanOrEqual(1);
      expect(y).toBeLessThanOrEqual(21);
    }
  });

  it("가운데 무겁게는 원래 자리가 고르게(Box)보다 밝고 꼬리 끝은 더 어둡다", () => {
    const input = point(61, 41, 30, 20);
    const box = run(MOTION, { distance: 24, angle: 0 }, input), smooth = run(MOTION, { distance: 24, angle: 0, mode: "smooth" }, input);
    expect(red(smooth, 30, 20)).toBeGreaterThan(red(box, 30, 20));
    expect(red(smooth, 41, 20)).toBeLessThan(red(box, 41, 20));
  });
});

describe("필터 갤러리 · 방사 흐림", () => {
  // 81×61 의 중심(기본 50%) (40.5, 30.5) 은 픽셀 (40, 30) 의 중심이다.
  it("중심 픽셀은 어느 방향에서도 그대로다", () => {
    const input = paint(81, 61, (x, y) => (x === 40 && y === 30 ? [200, 200, 200, 255] : [0, 0, 0, 255]));
    for (const direction of ["both", "outward", "inward"] as const) {
      for (const mode of ["box", "smooth"] as const) expect(red(run(RADIAL, { amount: 100, direction, mode }, input), 40, 30)).toBe(200);
    }
  });

  it("점의 꼬리는 중심을 지나는 직선 위에 있고, 바깥쪽은 중심에서 먼 쪽·안쪽은 가까운 쪽으로 끌린다", () => {
    const input = point(81, 61, 60, 30);
    for (const direction of ["both", "outward", "inward"] as const) {
      const tail = lit(run(RADIAL, { amount: 100, direction }, input), 1);
      for (const [, y] of tail) expect(Math.abs(y - 30)).toBeLessThanOrEqual(1);
      const xs = tail.map(([x]) => x);
      if (direction === "outward") expect([Math.min(...xs), Math.max(...xs) >= 75]).toEqual([60, true]);
      if (direction === "inward") expect([Math.max(...xs), Math.min(...xs) <= 54]).toEqual([60, true]);
      if (direction === "both") expect(Math.max(...xs) - Math.min(...xs)).toBeGreaterThan(10);
    }
    // 대각선 위의 점도 중심을 지나는 대각선을 따라서만 끌린다(수직 거리 2px 안).
    const diagonal = lit(run(RADIAL, { amount: 100 }, point(81, 61, 60, 50)), 1);
    for (const [x, y] of diagonal) expect(Math.abs((x - 40) - (y - 30)) / Math.SQRT2).toBeLessThanOrEqual(2.1);
    expect(Math.max(...diagonal.map(([x]) => x)) - Math.min(...diagonal.map(([x]) => x))).toBeGreaterThan(10);
  });

  it("세기 0 은 원본 그대로다", () => {
    const input = photo(40, 30);
    expect(run(RADIAL, { amount: 0 }, input).data).toEqual(input.data);
  });
});

describe("필터 갤러리 · 회전 흐림", () => {
  it("중심 픽셀은 그대로, 꼬리는 같은 반지름 위에 있고 오른쪽 회전은 화면 시계 방향(오른쪽 점은 아래로)으로 끈다", () => {
    const input = paint(81, 81, (x, y) => (x === 60 && y === 40 ? [255, 255, 255, 255] : [0, 0, 0, 255]));
    const params = { angle: 40, centerX: (40.5 / 81) * 100, centerY: (40.5 / 81) * 100 };
    for (const direction of ["both", "right", "left"] as const) {
      const tail = lit(run(SPIN, { ...params, direction }, input), 1);
      for (const [x, y] of tail) expect(Math.abs(Math.hypot(x - 40, y - 40) - 20)).toBeLessThanOrEqual(1.5);
      const ys = tail.map(([, y]) => y);
      if (direction === "right") expect(Math.min(...ys)).toBeGreaterThanOrEqual(39);
      if (direction === "left") expect(Math.max(...ys)).toBeLessThanOrEqual(41);
      if (direction === "both") expect(Math.max(...ys) - Math.min(...ys)).toBeGreaterThan(8);
    }
    expect(red(run(SPIN, params, paint(81, 81, (x, y) => (x === 40 && y === 40 ? [255, 255, 255, 255] : [0, 0, 0, 255]))), 40, 40)).toBe(255);
  });

  it("모양 200% 는 세로로 긴 타원을 따라 끌고, 기울기는 그 타원을 돌린다", () => {
    const input = paint(81, 81, (x, y) => (x === 40 && y === 10 ? [255, 255, 255, 255] : [0, 0, 0, 255]));
    const params = { angle: 60, centerX: (40.5 / 81) * 100, centerY: (40.5 / 81) * 100, shape: 200 };
    // 점 (40, 10) 은 중심에서 위로 30px: 가로 반지름 15·세로 30 인 타원 위에 있다.
    const tail = lit(run(SPIN, params, input), 1);
    for (const [x, y] of tail) expect(Math.abs(((x - 40) / 15) ** 2 + ((y - 40) / 30) ** 2 - 1)).toBeLessThan(0.25);
    expect(sameBytes(run(SPIN, { ...params, tilt: 30 }, input).data, run(SPIN, params, input).data)).toBe(false);
    // 원(100%)에서는 기울기가 아무것도 바꾸지 않는다.
    const circle = { angle: 60, shape: 100 }, tilted = run(SPIN, { ...circle, tilt: 30 }, photo(40, 30)).data;
    const flat = run(SPIN, circle, photo(40, 30)).data;
    expect(Math.max(...tilted.map((value, index) => Math.abs(value - flat[index]!)))).toBeLessThanOrEqual(1);
  });
});

/** 경로가 그림 안에 다 들어오는 픽셀 판정과 경로 위치·무게(경로 매개변수 구간 [low, high]). */
interface DensePath {
  readonly low: number;
  readonly high: number;
  inside(x: number, y: number): boolean;
  position(px: number, py: number, q: number): readonly [number, number];
  weight?(q: number): number;
}

/**
 * 촘촘한 기준과의 차이: inside 픽셀마다 [low, high] 의 칸 1024개 가운데에서 위치를 쌍선형으로 읽어 알파를 곱해 무게 평균한 값과
 * 결과의 채널 차이(평균·최대).
 */
function denseGap(output: StudioFilterGalleryImage, input: StudioFilterGalleryImage, path: DensePath): { mean: number; max: number } {
  const { width, height, data } = input, count = 1024, sum = new Float64Array(4);
  let gapSum = 0, gapMax = 0, channels = 0;
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      if (!path.inside(x, y)) continue;
      sum.fill(0);
      let total = 0;
      for (let k = 0; k < count; k += 1) {
        const q = path.low + ((k + 0.5) * (path.high - path.low)) / count, w = path.weight?.(q) ?? 1;
        const [sx, sy] = path.position(x + 0.5, y + 0.5, q);
        const fx = sx - 0.5, fy = sy - 0.5, x0 = Math.floor(fx), y0 = Math.floor(fy), tx = fx - x0, ty = fy - y0;
        for (let tap = 0; tap < 4; tap += 1) {
          const dx = tap & 1, dy = tap >> 1, share = (dx ? tx : 1 - tx) * (dy ? ty : 1 - ty) * w;
          const offset = ((y0 + dy) * width + x0 + dx) * 4, alpha = data[offset + 3]! * share;
          sum[0] += data[offset]! * alpha; sum[1] += data[offset + 1]! * alpha; sum[2] += data[offset + 2]! * alpha; sum[3] += alpha;
        }
        total += w;
      }
      const offset = (y * width + x) * 4;
      for (let channel = 0; channel < 4; channel += 1) {
        const expected = channel === 3 ? sum[3]! / total : sum[channel]! / sum[3]!;
        const delta = Math.abs(output.data[offset + channel]! - expected);
        gapSum += delta;
        gapMax = Math.max(gapMax, delta);
        channels += 1;
      }
    }
  }
  return { mean: gapSum / channels, max: gapMax };
}

/** 160×100 장면: 고른 그라데이션 바탕에 흰 원, 어두운 세로 막대, 반투명 빨간 사각형. */
const shapes = (): StudioFilterGalleryImage => paint(160, 100, (x, y) => {
  if (Math.hypot(x - 60, y - 50) < 10) return [255, 255, 255, 255];
  if (x >= 100 && x < 106) return [10, 10, 20, 255];
  if (x >= 20 && x < 40 && y >= 20 && y < 40) return [200, 30, 30, 128];
  return [40 + x, 60 + y, 120, 255];
});

describe("필터 갤러리 · 방향 흐림 두 패스", () => {
  // 가장 긴 경로가 31px 를 넘으면 성긴 패스 뒤에 칸을 메우는 패스를 돌린다. 경로가 그림 안에 다 들어오는 픽셀에서 합친 결과는
  // 1024 자리를 고르게(또는 같은 가운데 무게로) 평균한 기준과 거의 같다(쌍선형을 두 번 읽어 굳은 모서리에서 생기는 작은 차이뿐).
  // 경로 길이: 움직임 60px, 방사 0.6 × 꼭짓점 거리 94 ≈ 57px, 회전 94 × π/3 ≈ 98px 로 모두 두 패스다.
  const input = shapes();
  const falloff = (half: number) => (q: number): number => Math.exp(-4.5 * (q / half) ** 2);
  const expectClose = (gap: { mean: number; max: number }): void => {
    expect(gap.mean).toBeLessThan(0.4);
    expect(gap.max).toBeLessThan(10);
  };

  it.each(["box", "smooth"] as const)("움직임 흐림 거리 60·각도 25°(%s)", (mode) => {
    const angle = (25 * Math.PI) / 180, dx = Math.cos(angle), dy = -Math.sin(angle);
    expectClose(denseGap(run(MOTION, { distance: 60, angle: 25, mode }, input), input, {
      low: -30, high: 30,
      inside: (x, y) => x >= 28 && x < 132 && y >= 14 && y < 86,
      position: (px, py, q) => [px + dx * q, py + dy * q],
      ...(mode === "smooth" ? { weight: falloff(30) } : {}),
    }));
  });

  it.each(["box", "smooth"] as const)("방사 흐림 세기 100(%s)", (mode) => {
    expectClose(denseGap(run(RADIAL, { amount: 100, mode }, input), input, {
      low: 0.7, high: 1.3,
      inside: (x, y) => Math.abs(x + 0.5 - 80) <= 61 && Math.abs(y + 0.5 - 50) <= 38,
      position: (px, py, m) => [80 + (px - 80) * m, 50 + (py - 50) * m],
      ...(mode === "smooth" ? { weight: (m: number) => falloff(0.3)(m - 1) } : {}),
    }));
  });

  it.each(["box", "smooth"] as const)("회전 흐림 60°(%s)", (mode) => {
    const sweep = Math.PI / 3;
    expectClose(denseGap(run(SPIN, { angle: 60, mode }, input), input, {
      low: -sweep / 2, high: sweep / 2,
      inside: (x, y) => Math.hypot(x + 0.5 - 80, y + 0.5 - 50) <= 48,
      position: (px, py, phi) => [
        80 + (px - 80) * Math.cos(phi) - (py - 50) * Math.sin(phi),
        50 + (px - 80) * Math.sin(phi) + (py - 50) * Math.cos(phi),
      ],
      ...(mode === "smooth" ? { weight: falloff(sweep / 2) } : {}),
    }));
  });
});

describe("필터 갤러리 · 방향 흐림 슬라이더", () => {
  it("거리·각도·세기·중심·회전각·모양·기울기의 이웃한 두 칸이 언제나 다른 그림을 낸다", () => {
    const input = photo(72, 54);
    const sweep = (effect: StudioFilterGalleryEffectDef, params: StudioFilterGalleryParams, key: string, low: number, high: number, step = 1) => {
      let previous = run(effect, { ...params, [key]: low }, input).data;
      for (let value = low + step; value <= high; value += step) {
        const next = run(effect, { ...params, [key]: value }, input).data;
        expect(sameBytes(next, previous), `${effect.id} ${key} ${value - step}→${value}`).toBe(false);
        previous = next;
      }
    };
    sweep(MOTION, {}, "distance", 1, 60);
    sweep(MOTION, {}, "angle", 0, 90);
    sweep(RADIAL, {}, "amount", 0, 60);
    sweep(RADIAL, {}, "centerX", 30, 70);
    sweep(SPIN, {}, "angle", 0, 45);
    sweep(SPIN, { angle: 30 }, "shape", 50, 200, 5);
    sweep(SPIN, { angle: 30, shape: 200 }, "tilt", -30, 30);
  });
});
