/**
 * 필터 갤러리 · 두 색 노이즈(render.two-tone-noise) 시험.
 *
 * - 계약: id·분류·참조·매개변수 명세, 등록부 순서(전통 문양 뒤·수미나가시 앞), 작업량(옥타브 비례), 작은 그림·양 끝 값, 명세 범위로 읽기,
 *   context.scale, 시드로 바뀌는 무늬, 왼쪽 위 원점(큰 그림을 자른 결과와 같음).
 * - 색: 바꾸기·불투명도 100% 에서 모든 픽셀이 색 2 와 색 1 사이 선분 위에 있고, 알파와 알파 0 픽셀(숨은 RGB)은 그대로다.
 * - 값 다듬기: 컷오프는 색 2, 감마·오프셋은 색 1 의 몫을 늘리고, 포스터화 N 단계는 색이 N 가지 이하다.
 * - 무늬: 지속성이 크면 잔무늬가 세지고, 가로 늘이기는 가로로 길쭉한 무늬, 각도 90° 는 세로로 길쭉한 무늬를 만든다.
 * - 섞기: 불투명도 0 은 원본, 50% 는 원본과 100% 결과의 가운데, 곱하기는 검정 위에서 검정이다.
 * - 슬라이더: 이웃한 두 칸이 언제나 다른 그림을 낸다.
 */
import { describe, expect, it } from "vitest";

import { STUDIO_FILTER_GALLERY_EFFECTS, findStudioFilterGalleryEffect } from "./studio-filter-gallery-registry";
import { STUDIO_FILTER_GALLERY_TWO_TONE_NOISE_EFFECTS } from "./studio-filter-gallery-two-tone-noise";
import { isStudioFilterGalleryEffectId } from "./studio-filter-gallery-types";

import type { StudioFilterGalleryEffectDef, StudioFilterGalleryImage, StudioFilterGalleryParams } from "./studio-filter-gallery-types";

const effect: StudioFilterGalleryEffectDef = STUDIO_FILTER_GALLERY_TWO_TONE_NOISE_EFFECTS[0]!;
const DEFAULTS: StudioFilterGalleryParams = Object.fromEntries(effect.params.map((spec) => [spec.key, spec.default]));
const PRIMARY = [0x24, 0x39, 0x5c] as const, SECONDARY = [0xef, 0xe8, 0xda] as const;

function paint(width: number, height: number, color: (x: number, y: number) => readonly [number, number, number, number]): StudioFilterGalleryImage {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y += 1) for (let x = 0; x < width; x += 1) data.set(color(x, y), (y * width + x) * 4);
  return { width, height, data };
}

const flat = (width: number, height: number, rgb: readonly [number, number, number] = [200, 180, 150]): StudioFilterGalleryImage =>
  paint(width, height, () => [rgb[0], rgb[1], rgb[2], 255]);

function run(params: StudioFilterGalleryParams, input: StudioFilterGalleryImage, context = { seed: 7, scale: 1 }): StudioFilterGalleryImage {
  const image = { width: input.width, height: input.height, data: new Uint8ClampedArray(input.data) };
  effect.apply(image, { ...DEFAULTS, ...params }, context);
  return image;
}

/** 색 2 → 색 1 선분 위 위치 t(빨강 채널로 잰다). */
const shares = (image: StudioFilterGalleryImage): number[] => {
  const out: number[] = [];
  for (let offset = 0; offset < image.data.length; offset += 4) out.push((image.data[offset]! - SECONDARY[0]) / (PRIMARY[0] - SECONDARY[0]));
  return out;
};
const mean = (values: readonly number[]): number => values.reduce((sum, value) => sum + value, 0) / values.length;

/** 이웃 픽셀 빨강 차이의 평균(dx, dy 방향). */
function roughness(image: StudioFilterGalleryImage, dx: number, dy: number): number {
  let sum = 0, count = 0;
  for (let y = 0; y + dy < image.height; y += 1) {
    for (let x = 0; x + dx < image.width; x += 1) {
      sum += Math.abs(image.data[(y * image.width + x) * 4]! - image.data[((y + dy) * image.width + x + dx) * 4]!);
      count += 1;
    }
  }
  return sum / count;
}

const sameBytes = (left: Uint8ClampedArray, right: Uint8ClampedArray): boolean => left.every((value, index) => value === right[index]);

describe("필터 갤러리 · 두 색 노이즈 계약", () => {
  it("정해진 id·분류·참조·매개변수를 갖고 등록부 렌더 분류 끝 쪽(전통 문양 뒤·수미나가시 앞)에 들어간다", () => {
    expect(effect.id).toBe("render.two-tone-noise");
    expect(isStudioFilterGalleryEffectId(effect.id)).toBe(true);
    expect(effect.category).toBe("render");
    expect(effect.references).toContain("https://medibangpaint.com/en/medibang-pro/manual/effects/custom_noise/");
    expect(effect.params.map((spec) => spec.key)).toEqual([
      "color1", "color2", "scale", "octaves", "persistence", "cutoff", "gamma", "offset", "stretchX", "stretchY", "angle", "levels", "blend",
      "amount",
    ]);
    const render = STUDIO_FILTER_GALLERY_EFFECTS.filter((candidate) => candidate.category === "render").map((candidate) => candidate.id);
    expect(render.slice(-4)).toEqual(["render.traditional-pattern", "render.two-tone-noise", "render.suminagashi", "render.rain"]);
  });

  it("작업량은 옥타브 수에 비례하고 기본값에서 선언 cost 와 같다", () => {
    const registered = findStudioFilterGalleryEffect(effect.id)!;
    expect(registered.costFor?.(DEFAULTS)).toBe(effect.cost);
    const costs = [1, 4, 8].map((octaves) => registered.costFor!({ ...DEFAULTS, octaves }));
    expect(costs[0]).toBeLessThan(costs[1]!);
    expect(costs[1]).toBeLessThan(costs[2]!);
  });

  it("작은 그림·양 끝 값에서 던지지 않고, 명세와 같은 최소·최대·기본값으로 읽는다", () => {
    for (const [width, height] of [[1, 1], [2, 3], [3, 2]] as const) {
      for (const side of ["min", "max"] as const) {
        const params = Object.fromEntries(effect.params.map((spec) => (
          spec.control === "slider" ? [spec.key, side === "min" ? spec.min : spec.max] : [spec.key, spec.default]
        )));
        expect(run(params, flat(width, height)).data).toHaveLength(width * height * 4);
      }
    }
    const input = flat(40, 30), baseline = run({}, input).data;
    const read = (params: StudioFilterGalleryParams) => {
      const image = { width: input.width, height: input.height, data: new Uint8ClampedArray(input.data) };
      effect.apply(image, params, { seed: 7, scale: 1 });
      return image.data;
    };
    expect(read(DEFAULTS)).toEqual(baseline);
    for (const spec of effect.params) {
      if (spec.control !== "slider") continue;
      expect(read({ [spec.key]: spec.max + 1000 })).toEqual(read({ [spec.key]: spec.max }));
      expect(read({ [spec.key]: spec.min - 1000 })).toEqual(read({ [spec.key]: spec.min }));
      expect(read({ [spec.key]: Number.NaN })).toEqual(baseline);
    }
  });

  it("시드로 무늬가 바뀌고, 크기는 문서 px 라 context.scale 을 곱하며, 왼쪽 위가 원점이라 큰 그림을 자른 결과와 같다", () => {
    const input = flat(64, 48);
    expect(sameBytes(run({}, input, { seed: 8, scale: 1 }).data, run({}, input).data)).toBe(false);
    expect(run({ scale: 32 }, input, { seed: 7, scale: 2 }).data).toEqual(run({ scale: 64 }, input).data);
    const big = run({}, flat(96, 72)), small = run({}, flat(40, 30));
    for (let y = 0; y < 30; y += 1) {
      expect(Array.from(small.data.subarray(y * 160, y * 160 + 160))).toEqual(Array.from(big.data.subarray(y * 384, y * 384 + 160)));
    }
  });
});

describe("필터 갤러리 · 두 색 노이즈 색", () => {
  it("바꾸기·불투명도 100% 에서 모든 픽셀이 색 2 → 색 1 선분 위에 있고, 알파와 알파 0 픽셀은 그대로다", () => {
    const input = paint(48, 36, (x, y) => ((x + y) % 7 === 0 ? [9, 250, 9, 0] : [200, 180, 150, x < 24 ? 255 : 120]));
    const output = run({}, input);
    for (let offset = 0; offset < output.data.length; offset += 4) {
      expect(output.data[offset + 3]).toBe(input.data[offset + 3]);
      if (input.data[offset + 3] === 0) {
        expect(Array.from(output.data.subarray(offset, offset + 3))).toEqual([9, 250, 9]);
        continue;
      }
      const t = (output.data[offset]! - SECONDARY[0]) / (PRIMARY[0] - SECONDARY[0]);
      expect(t).toBeGreaterThanOrEqual(-0.01);
      expect(t).toBeLessThanOrEqual(1.01);
      for (let channel = 1; channel < 3; channel += 1) {
        const expected = SECONDARY[channel]! + (PRIMARY[channel]! - SECONDARY[channel]!) * t;
        expect(Math.abs(output.data[offset + channel]! - expected)).toBeLessThanOrEqual(1.5);
      }
    }
  });

  it("컷오프는 색 2, 감마·오프셋은 색 1 의 몫을 늘린다", () => {
    // 칸이 많도록 작게 둔 무늬(96×72 에 12×9 칸)에서 값 분포를 본다.
    const input = flat(96, 72), small = { scale: 8 };
    const base = mean(shares(run(small, input)));
    const cut = shares(run({ ...small, cutoff: 60 }, input));
    expect(mean(cut)).toBeLessThan(base - 0.2);
    expect(cut.filter((t) => t < 0.01).length).toBeGreaterThan(cut.length / 2);
    expect(mean(shares(run({ ...small, gamma: 300 }, input)))).toBeGreaterThan(base + 0.1);
    expect(mean(shares(run({ ...small, gamma: 40 }, input)))).toBeLessThan(base - 0.1);
    expect(mean(shares(run({ ...small, offset: 60 }, input)))).toBeGreaterThan(base + 0.2);
    expect(mean(shares(run({ ...small, offset: -60 }, input)))).toBeLessThan(base - 0.2);
  });

  it("포스터화 N 단계는 색이 N 가지 이하다(끔인 1 단계는 훨씬 많다)", () => {
    const input = flat(96, 72);
    const colors = (image: StudioFilterGalleryImage): number => {
      const seen = new Set<number>();
      for (let offset = 0; offset < image.data.length; offset += 4) {
        seen.add((image.data[offset]! << 16) | (image.data[offset + 1]! << 8) | image.data[offset + 2]!);
      }
      return seen.size;
    };
    for (const levels of [2, 4, 7]) expect(colors(run({ levels }, input))).toBeLessThanOrEqual(levels);
    expect(colors(run({}, input))).toBeGreaterThan(40);
  });
});

describe("필터 갤러리 · 두 색 노이즈 무늬", () => {
  it("지속성이 크면 잔무늬가 세진다", () => {
    const input = flat(96, 72);
    expect(roughness(run({ persistence: 85, octaves: 8 }, input), 1, 0)).toBeGreaterThan(2 * roughness(run({ persistence: 20, octaves: 8 }, input), 1, 0));
  });

  it("가로 늘이기는 가로로 길쭉한 무늬를, 각도 90° 는 세로로 길쭉한 무늬를 만든다", () => {
    const input = flat(96, 96), params = { stretchX: 600, stretchY: 50, scale: 24 };
    const wide = run(params, input), tall = run({ ...params, angle: 90 }, input);
    expect(roughness(wide, 0, 1)).toBeGreaterThan(4 * roughness(wide, 1, 0));
    expect(roughness(tall, 1, 0)).toBeGreaterThan(4 * roughness(tall, 0, 1));
  });
});

describe("필터 갤러리 · 두 색 노이즈 섞기", () => {
  it("불투명도 0 은 원본, 50% 는 원본과 100% 결과의 가운데, 곱하기는 검정 위에서 검정이다", () => {
    const input = flat(48, 36);
    expect(run({ amount: 0 }, input).data).toEqual(input.data);
    const full = run({}, input), half = run({ amount: 50 }, input);
    for (let offset = 0; offset < input.data.length; offset += 4) {
      for (let channel = 0; channel < 3; channel += 1) {
        const expected = (input.data[offset + channel]! + full.data[offset + channel]!) / 2;
        expect(Math.abs(half.data[offset + channel]! - expected)).toBeLessThanOrEqual(1);
      }
    }
    const black = flat(48, 36, [0, 0, 0]);
    expect(run({ blend: "multiply" }, black).data).toEqual(black.data);
  });
});

describe("필터 갤러리 · 두 색 노이즈 슬라이더", () => {
  it("크기·옥타브·지속성·컷오프·감마·오프셋·늘이기·각도·포스터화·불투명도의 이웃한 두 칸이 언제나 다른 그림을 낸다", () => {
    const input = flat(64, 48);
    const sweep = (key: string, low: number, high: number, extra: StudioFilterGalleryParams = {}) => {
      let previous = run({ ...extra, [key]: low }, input).data;
      for (let value = low + 1; value <= high; value += 1) {
        const next = run({ ...extra, [key]: value }, input).data;
        expect(sameBytes(next, previous), `${key} ${value - 1}→${value}`).toBe(false);
        previous = next;
      }
    };
    sweep("scale", 2, 120);
    sweep("octaves", 1, 8);
    sweep("persistence", 10, 90);
    // 컷오프가 그림에서 가장 큰 값을 넘으면 모두 색 2 라 이웃 칸이 같으므로, 값이 넓게 퍼지는 작은 무늬에서 80% 까지 본다.
    sweep("cutoff", 0, 80, { scale: 8 });
    sweep("gamma", 20, 200);
    sweep("offset", -100, 100);
    sweep("stretchX", 25, 200);
    sweep("stretchY", 25, 200);
    sweep("angle", 0, 90);
    sweep("levels", 1, 16);
    sweep("amount", 0, 100);
  });
});
