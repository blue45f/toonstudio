/**
 * 필터 갤러리 · 수미나가시(render.suminagashi) 시험.
 *
 * - 계약: id·분류·참조·매개변수 명세, 등록부 순서(렌더 분류 끝), 작업량(자리·소용돌이 비례, 흐름·빗질·원본 그림 더함), 작은 그림·
 *   양 끝 값·모든 선택지, 명세 범위로 읽기.
 * - 방울: 한 자리의 고리 경계가 반지름 r√k 에 있고(가운데 원은 마지막 방울), 먹 고리 넓이 합이 먹 방울 수 × πr² 와 같다.
 * - 넓이 보존: 흐름·소용돌이·빗질을 걸어도 먹 넓이가 그대로다(모든 변환이 넓이를 지킴).
 * - 빗질 방향: 한 방향 빗질은 먹의 무게중심을 빗질 방향(0° 오른쪽, 90° 위)으로 옮기고, 오가기는 그 1/4 도 옮기지 않는다.
 * - 원본 그림: 방울 밖은 원본 그림이 바깥으로 밀린 자리의 색이고, 멀리 떨어진 고른 색은 그대로다.
 * - 알파·숨은 RGB·불투명도, 시드(자리가 하나이고 흐름·소용돌이·고르지 않음이 없으면 시드와 무관), scale(2배 그림·scale 2 는 넓이 4배).
 * - 슬라이더: 이웃한 두 칸이 언제나 다른 그림을 낸다(빗질 설정은 빗질이 있을 때, 방울 크기는 가운데 원이 그림을 다 덮기 전까지,
 *   방울·흐름·빗질은 소용돌이를 끈 맥락에서 — 기본 소용돌이는 작은 시험 그림 전체를 돌려 작은 방울을 그림 밖으로 보낼 수 있다).
 */
import { describe, expect, it } from "vitest";

import { STUDIO_FILTER_GALLERY_EFFECTS, findStudioFilterGalleryEffect } from "./studio-filter-gallery-registry";
import { STUDIO_FILTER_GALLERY_SUMINAGASHI_EFFECTS } from "./studio-filter-gallery-suminagashi";
import { isStudioFilterGalleryEffectId } from "./studio-filter-gallery-types";

import type { StudioFilterGalleryImage, StudioFilterGalleryParams } from "./studio-filter-gallery-types";

const effect = STUDIO_FILTER_GALLERY_SUMINAGASHI_EFFECTS[0]!;
const DEFAULTS: StudioFilterGalleryParams = Object.fromEntries(effect.params.map((spec) => [spec.key, spec.default]));
const PAPER = [0xf3, 0xee, 0xe3] as const, INK = [0x1b, 0x1f, 0x2c] as const;
/** 흐름·소용돌이·고르지 않음을 끈 한 자리(그림 가운데). */
const STILL: StudioFilterGalleryParams = { sites: 1, flow: 0, swirls: 0, variation: 0 };

function paint(width: number, height: number, color: (x: number, y: number) => readonly [number, number, number, number]): StudioFilterGalleryImage {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y += 1) for (let x = 0; x < width; x += 1) data.set(color(x, y), (y * width + x) * 4);
  return { width, height, data };
}

function run(
  params: StudioFilterGalleryParams, input: StudioFilterGalleryImage, context: { seed: number; scale: number } = { seed: 7, scale: 1 },
): StudioFilterGalleryImage {
  const image = { width: input.width, height: input.height, data: new Uint8ClampedArray(input.data) };
  effect.apply(image, { ...DEFAULTS, ...params }, context);
  return image;
}

const white = (width: number, height: number): StudioFilterGalleryImage => paint(width, height, () => [255, 255, 255, 255]);
const sameBytes = (left: Uint8ClampedArray, right: Uint8ClampedArray): boolean => left.every((value, index) => value === right[index]);
const pixel = (image: StudioFilterGalleryImage, x: number, y: number): number[] =>
  Array.from(image.data.subarray((y * image.width + x) * 4, (y * image.width + x) * 4 + 3));

/** 먹 덮임(빨강 채널로 종이 0 ~ 먹 1)의 합과 무게중심. 먹·물 고리 색만 쓰는 그림에서 쓴다. */
function ink(image: StudioFilterGalleryImage): { area: number; x: number; y: number } {
  let area = 0, sumX = 0, sumY = 0;
  for (let y = 0; y < image.height; y += 1) {
    for (let x = 0; x < image.width; x += 1) {
      const cover = Math.min(1, Math.max(0, (PAPER[0] - image.data[(y * image.width + x) * 4]!) / (PAPER[0] - INK[0])));
      area += cover; sumX += cover * (x + 0.5); sumY += cover * (y + 0.5);
    }
  }
  return { area, x: sumX / area, y: sumY / area };
}

/** 그림 테두리 한 줄이 모두 종이 색인지(먹이 그림 밖으로 나가지 않았는지). */
function paperBorder(image: StudioFilterGalleryImage): boolean {
  for (let x = 0; x < image.width; x += 1) {
    for (const y of [0, image.height - 1]) if (pixel(image, x, y).some((value, channel) => value !== PAPER[channel])) return false;
  }
  for (let y = 0; y < image.height; y += 1) {
    for (const x of [0, image.width - 1]) if (pixel(image, x, y).some((value, channel) => value !== PAPER[channel])) return false;
  }
  return true;
}

/** 사진형 그림(투명 구멍 포함): 기울기·잡음·어두운 원판, 오른쪽 위 원 밖과 왼쪽 40% 밖은 투명(숨은 RGB 쓰레기). */
function photo(width: number, height: number): StudioFilterGalleryImage {
  return paint(width, height, (x, y) => {
    const u = x / (width - 1), v = y / (height - 1), noise = (((x * 37 + y * 91) % 17) - 8) * 4;
    const visible = Math.hypot(x - width * 0.7, y - height * 0.4) < height * 0.3 || x < width * 0.4;
    if (!visible) return [(x * 37) & 255, (y * 91) & 255, ((x ^ y) * 13) & 255, 0];
    if ((u - 0.3) ** 2 + (v - 0.6) ** 2 < 0.03) return [10, 8, 16, 255];
    return [30 + 190 * u + noise, 50 + 160 * v + noise, 200 - 160 * u - noise, y % 7 === 0 ? 160 : 255];
  });
}

describe("필터 갤러리 · 수미나가시 계약", () => {
  it("정해진 id·분류·참조·매개변수를 갖고 등록부 렌더 분류 끝 쪽(두 색 노이즈 뒤·비 내리기 앞)에 들어간다", () => {
    expect(effect.id).toBe("render.suminagashi");
    expect(isStudioFilterGalleryEffectId(effect.id)).toBe(true);
    expect(effect.category).toBe("render");
    expect(effect.references).toContain("https://people.csail.mit.edu/jaffer/Marbling/Dropping-Paint");
    expect(effect.references).toContain("https://people.csail.mit.edu/jaffer/Marbling/Mathematics");
    expect(effect.params.map((spec) => spec.key)).toEqual([
      "source", "palette", "ink", "second", "paper", "sites", "rings", "dropSize", "variation", "flow", "flowScale", "flowAngle", "swirls",
      "swirlStrength", "swirlSize", "comb", "teeth", "combShift", "combAngle", "amount",
    ]);
    const render = STUDIO_FILTER_GALLERY_EFFECTS.filter((candidate) => candidate.category === "render").map((candidate) => candidate.id);
    expect(render.slice(-3)).toEqual(["render.two-tone-noise", "render.suminagashi", "render.rain"]);
    const registered = findStudioFilterGalleryEffect(effect.id)!;
    expect(registered.costFor?.(DEFAULTS) ?? registered.cost).toBe(effect.cost);
  });

  it("작업량은 자리·소용돌이 수에 비례하고 흐름·빗질·원본 그림 바탕이 더한다", () => {
    const registered = findStudioFilterGalleryEffect(effect.id)!, cost = (params: StudioFilterGalleryParams) => registered.costFor!({ ...DEFAULTS, ...params });
    expect(effect.cost).toBe(6.8);
    expect(cost({ sites: 40, swirls: 12, comb: "one-way", source: "image" })).toBe(34.4);
    expect(cost({ sites: 5 }) - cost({ sites: 4 })).toBeCloseTo(0.6, 6);
    expect(cost({ swirls: 0 })).toBe(cost({ swirlStrength: 0 }));
    expect(cost({ flow: 0 })).toBeLessThan(effect.cost);
    expect(cost({ comb: "one-way" })).toBeGreaterThan(effect.cost);
    expect(cost({ comb: "one-way", combShift: 0 })).toBe(effect.cost);
    expect(cost({ source: "image" })).toBeGreaterThan(effect.cost);
  });

  it("작은 그림·양 끝 값·모든 선택지에서 던지지 않고 명세 범위로 읽는다", () => {
    for (const [width, height] of [[1, 1], [2, 3], [3, 2]] as const) {
      for (const side of ["min", "max"] as const) {
        const params = Object.fromEntries(effect.params.map((spec) => (
          spec.control === "slider" ? [spec.key, side === "min" ? spec.min : spec.max] : [spec.key, spec.default]
        )));
        for (const comb of ["none", "one-way", "back-and-forth"]) {
          expect(run({ ...params, comb }, paint(width, height, () => [120, 130, 140, 200])).data).toHaveLength(width * height * 4);
        }
      }
    }
    const input = photo(48, 36);
    for (const spec of effect.params) {
      if (spec.control !== "select") continue;
      for (const option of spec.options) expect(() => run({ [spec.key]: option.value }, input)).not.toThrow();
    }
    const baseline = run({}, input).data;
    for (const spec of effect.params) {
      if (spec.control !== "slider") continue;
      expect(run({ [spec.key]: spec.max + 1000 }, input).data).toEqual(run({ [spec.key]: spec.max }, input).data);
      expect(run({ [spec.key]: spec.min - 1000 }, input).data).toEqual(run({ [spec.key]: spec.min }, input).data);
      expect(run({ [spec.key]: Number.NaN }, input).data).toEqual(baseline);
    }
  });
});

describe("필터 갤러리 · 수미나가시 방울", () => {
  it("한 자리의 고리 경계는 반지름 r√k 에 있고 먹 고리 넓이 합은 먹 방울 수 × πr² 다", () => {
    // 반지름 10 방울 9개(먹·물 번갈아, 첫 방울과 마지막 방울이 먹): 경계 10, 14.1, 17.3, 20, …, 30.
    const output = run({ ...STILL, rings: 9, dropSize: 10 }, white(100, 100));
    expect(pixel(output, 50, 50)).toEqual([...INK]); // 가운데 원(마지막 방울, 먹)
    expect(pixel(output, 62, 50)).toEqual([...PAPER]); // 12.5: 여덟째 방울(물)
    expect(pixel(output, 66, 50)).toEqual([...INK]); // 16.5: 일곱째 방울(먹)
    expect(pixel(output, 68, 50)).toEqual([...PAPER]); // 18.5: 여섯째 방울(물)
    expect(pixel(output, 85, 50)).toEqual([...PAPER]); // 35.5: 자리 밖
    expect(Math.abs(ink(output).area - 5 * Math.PI * 100)).toBeLessThan(5 * Math.PI * 100 * 0.005);
  });

  it("흐름·소용돌이·빗질을 걸어도 먹 넓이가 그대로다", () => {
    const base = { ...STILL, rings: 9, dropSize: 10 };
    const still = ink(run(base, white(240, 240))).area;
    const variants: StudioFilterGalleryParams[] = [
      { flow: 14, flowScale: 90, flowAngle: 30 },
      { swirls: 3, swirlStrength: 200, swirlSize: 50 },
      { comb: "one-way", teeth: 6, combShift: 25, combAngle: 30 },
      { comb: "back-and-forth", teeth: 10, combShift: 30, combAngle: 90 },
      { flow: 10, swirls: 2, swirlStrength: -150, swirlSize: 40, comb: "one-way", teeth: 5, combShift: 15, combAngle: 200 },
    ];
    for (const extra of variants) {
      const output = run({ ...base, ...extra }, white(240, 240));
      expect(paperBorder(output), JSON.stringify(extra)).toBe(true);
      expect(Math.abs(ink(output).area - still) / still, JSON.stringify(extra)).toBeLessThan(0.015);
    }
  });

  it("한 방향 빗질은 먹을 빗질 방향으로 옮기고 오가기는 거의 옮기지 않는다", () => {
    const base = { ...STILL, rings: 9, dropSize: 10, teeth: 4, combShift: 20 };
    const none = ink(run(base, white(160, 160)));
    const right = ink(run({ ...base, comb: "one-way", combAngle: 0 }, white(160, 160)));
    const up = ink(run({ ...base, comb: "one-way", combAngle: 90 }, white(160, 160)));
    const both = ink(run({ ...base, comb: "back-and-forth", combAngle: 0 }, white(160, 160)));
    expect(right.x - none.x).toBeGreaterThan(5);
    expect(Math.abs(right.y - none.y)).toBeLessThan(0.5);
    expect(none.y - up.y).toBeGreaterThan(5);
    expect(Math.abs(both.x - none.x)).toBeLessThan((right.x - none.x) / 4);
  });

  it("먹·물·둘째 색·물 순서와 고르지 않음이 고리 색과 진하기를 바꾼다", () => {
    const second = [0x41, 0x61, 0x8f];
    // 고리 4개(먹·물·둘째·물): 가운데 원(넷째 방울)은 물, 셋째는 둘째 색.
    const output = run({ ...STILL, rings: 4, dropSize: 10, palette: "two-inks" }, white(80, 80));
    expect(pixel(output, 40, 40)).toEqual([...PAPER]);
    expect(pixel(output, 52, 40)).toEqual(second); // 12.5: 셋째 방울
    const jittered = run({ ...STILL, rings: 4, dropSize: 10, palette: "ink-second", variation: 100 }, white(80, 80));
    const colors = new Set<string>();
    for (let offset = 0; offset < jittered.data.length; offset += 4) colors.add(Array.from(jittered.data.subarray(offset, offset + 3)).join(","));
    expect(colors.size).toBeGreaterThan(4);
  });
});

describe("필터 갤러리 · 수미나가시 바탕·섞기", () => {
  it("원본 그림 바탕은 방울 밖에서 원본을 바깥으로 민 자리의 색이고, 먼 고른 색은 그대로다", () => {
    // 가로 기울기(빨강 = x): 중심 (100, 100) 반지름 20 방울 하나 밖의 픽셀은 √(s² − 400) 자리의 색이다.
    const gradient = paint(200, 200, (x) => [x, 128, 64, 255]);
    const output = run({ ...STILL, rings: 1, dropSize: 20, source: "image" }, gradient);
    for (const x of [125, 140, 190]) {
      const distance = Math.hypot(x + 0.5 - 100, 0.5), origin = 100 + (Math.sqrt(distance ** 2 - 400) * (x + 0.5 - 100)) / distance;
      expect(Math.abs(output.data[(100 * 200 + x) * 4]! - (origin - 0.5)), `x ${x}`).toBeLessThanOrEqual(1);
    }
    expect(pixel(output, 100, 100)).toEqual([...INK]);
    const uniform = paint(160, 120, () => [90, 160, 60, 255]);
    const pushed = run({ ...STILL, rings: 6, dropSize: 8, source: "image" }, uniform);
    expect(pixel(pushed, 2, 2)).toEqual([90, 160, 60]);
    expect(pixel(pushed, 80, 60)).toEqual([...PAPER]); // 가운데 원(여섯째 방울, 물)
    expect(pixel(run({ ...STILL, rings: 6, dropSize: 8, source: "image", flow: 12 }, uniform), 2, 2)).toEqual([90, 160, 60]);
  });

  it("알파와 알파 0 픽셀(숨은 RGB)은 그대로고, 불투명도 0 은 원본, 50% 는 원본과 100% 결과의 가운데다", () => {
    const input = photo(96, 72);
    const contexts: StudioFilterGalleryParams[] = [{}, { source: "image", palette: "two-inks" }, { comb: "back-and-forth" }];
    for (const params of contexts) {
      const output = run(params, input);
      for (let offset = 0; offset < input.data.length; offset += 4) {
        expect(output.data[offset + 3]).toBe(input.data[offset + 3]);
        if (input.data[offset + 3] === 0) expect(output.data.subarray(offset, offset + 3)).toEqual(input.data.subarray(offset, offset + 3));
      }
    }
    expect(run({ amount: 0 }, input).data).toEqual(input.data);
    const full = run({}, input), half = run({ amount: 50 }, input);
    for (let offset = 0; offset < input.data.length; offset += 1) {
      if (offset % 4 === 3) continue;
      expect(Math.abs(half.data[offset]! - (input.data[offset]! + full.data[offset]!) / 2)).toBeLessThanOrEqual(1);
    }
  });

  it("같은 시드는 같은 그림, 다른 시드는 자리를 옮기고, 한 자리에 흐름·소용돌이·고르지 않음이 없으면 시드와 무관하다", () => {
    const input = white(96, 72);
    expect(run({}, input, { seed: 3, scale: 1 }).data).toEqual(run({}, input, { seed: 3, scale: 1 }).data);
    expect(sameBytes(run({}, input, { seed: 3, scale: 1 }).data, run({}, input, { seed: 4, scale: 1 }).data)).toBe(false);
    expect(run(STILL, input, { seed: 3, scale: 1 }).data).toEqual(run(STILL, input, { seed: 4, scale: 1 }).data);
  });

  it("scale 2 로 두 배 그림을 그리면 먹 넓이가 4배다", () => {
    const params = { ...STILL, rings: 7, dropSize: 9 };
    const small = ink(run(params, white(100, 100))).area, large = ink(run(params, white(200, 200), { seed: 7, scale: 2 })).area;
    expect(Math.abs(large / small - 4)).toBeLessThan(0.04);
  });
});

describe("필터 갤러리 · 수미나가시 슬라이더", () => {
  // 불투명한 기울기 그림(작은 방울이 투명한 곳에만 떨어져 같은 그림이 되는 일이 없게). 방울·흐름·빗질 설정은 소용돌이를 끈 맥락에서
  // 본다(기본 소용돌이 크기 90px 는 이 작은 그림 전체를 돌려 작은 방울이 그림 밖으로 나갈 수 있다).
  const input = paint(96, 72, (x, y) => [30 + 2 * x, 50 + 2 * y, 120, 255]);
  const small = paint(64, 48, (x, y) => [30 + 3 * x, 50 + 3 * y, 120, 255]);
  const sweep = (key: string, low: number, high: number, extra: StudioFilterGalleryParams = {}, image = input): void => {
    let previous = run({ ...extra, [key]: low }, image).data;
    for (let value = low + 1; value <= high; value += 1) {
      const next = run({ ...extra, [key]: value }, image).data;
      expect(sameBytes(next, previous), `${key} ${value - 1}→${value}`).toBe(false);
      previous = next;
    }
  };
  const still = { swirls: 0 };

  it("방울 자리·고리·크기·고르지 않음·불투명도의 이웃한 두 칸이 다른 그림을 낸다", () => {
    sweep("sites", 1, 40, still);
    sweep("rings", 1, 60, still);
    // 방울 크기는 가운데 원이 그림(반대각선 60px)을 통째로 덮기 전까지 본다(이 시드에서 77 부터 같은 그림).
    sweep("dropSize", 2, 64, still);
    sweep("variation", 0, 100, still);
    sweep("amount", 0, 100, still);
  });

  it("흐름 세기·물결 길이·방향의 이웃한 두 칸이 다른 그림을 낸다", () => {
    sweep("flow", 0, 120, still);
    sweep("flowScale", 20, 800, still);
    sweep("flowAngle", 0, 179, still);
  });

  it("소용돌이 수·크기의 이웃한 두 칸이 다른 그림을 낸다", () => {
    sweep("swirls", 0, 12, {}, small);
    sweep("swirlSize", 10, 500, {}, small);
  });

  it("소용돌이 세기의 이웃한 두 칸이 다른 그림을 낸다", () => {
    sweep("swirlStrength", -720, 720, {}, small);
  });

  it("빗질이 있으면 빗살 수·빗질 거리의 이웃한 두 칸이 다른 그림을 낸다", () => {
    sweep("teeth", 2, 40, { comb: "one-way", swirls: 0 });
    sweep("combShift", 0, 300, { comb: "one-way", swirls: 0 });
  });

  it("빗질이 있으면 빗질 방향의 이웃한 두 칸이 다른 그림을 낸다", () => {
    sweep("combAngle", 0, 359, { comb: "one-way", swirls: 0 });
  });
});
