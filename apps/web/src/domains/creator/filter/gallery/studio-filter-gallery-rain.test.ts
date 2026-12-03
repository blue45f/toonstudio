/**
 * 필터 갤러리 · 비 내리기 시험.
 *
 * ibisPaint Filter (Movie): Rain 의 공개 설명(빗방울 색·양·길이·굵기·바람·속도를 바꿔 비나 눈을 만들고 움직이는 영상으로 저장)을
 * 기능으로 보고: 양·불투명도가 0 이면 그대로인지, 빗줄기 밖은 숨은 RGB 까지 건드리지 않고 투명한 곳에는 빗방울 색 그대로 그리는지,
 * 바람이 기울기를 정하는지, 원근이 먼 빗줄기를 줄이는지, 시간 100% 가 0% 와 같은지, 길이 0 이 둥근 점(눈송이)인지, 시드가 자리를
 * 바꾸는지, 길이·굵기·자리가 문서 px 인지, 작업량 추정이 양·길이·굵기를 따르는지 본다.
 */
import { describe, expect, it } from "vitest";

import { studioFilterGalleryPickPairs } from "./studio-filter-gallery-center-pick";
import { STUDIO_FILTER_GALLERY_RAIN_EFFECTS } from "./studio-filter-gallery-rain";
import { STUDIO_FILTER_GALLERY_EFFECTS } from "./studio-filter-gallery-registry";
import { isStudioFilterGalleryEffectId } from "./studio-filter-gallery-types";

import type { StudioFilterGalleryContext, StudioFilterGalleryImage, StudioFilterGalleryParams } from "./studio-filter-gallery-types";

const rain = STUDIO_FILTER_GALLERY_RAIN_EFFECTS[0]!;
const W = 96, H = 72;

function paint(width: number, height: number, rgba: (x: number, y: number) => readonly number[]): StudioFilterGalleryImage {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y += 1) for (let x = 0; x < width; x += 1) data.set(rgba(x, y), (y * width + x) * 4);
  return { width, height, data };
}

/** 모두 투명하고 숨은 RGB 가 쓰레기 값인 그림. */
const CLEAR = paint(W, H, (x, y) => [(x * 37) & 255, (y * 91) & 255, ((x ^ y) * 13) & 255, 0]);
/** 불투명 남색. */
const NAVY = paint(W, H, () => [20, 30, 80, 255]);

function run(
  params: StudioFilterGalleryParams,
  source = CLEAR,
  context: StudioFilterGalleryContext = { seed: 7, scale: 1 },
): Uint8ClampedArray {
  const defaults = Object.fromEntries(rain.params.map((spec) => [spec.key, spec.default])) as StudioFilterGalleryParams;
  const image = { ...source, data: source.data.slice() };
  rain.apply(image, { ...defaults, ...params }, context);
  return image.data;
}

const alphaAt = (data: Uint8ClampedArray, width: number, x: number, y: number): number => data[(y * width + x) * 4 + 3]!;
const alphaSum = (data: Uint8ClampedArray): number => {
  let total = 0;
  for (let index = 3; index < data.length; index += 4) total += data[index]!;
  return total;
};

/** 알파 평면을 (dx, dy) 만큼 옮겨 곱한 합(빗줄기 방향을 따라가면 커진다). */
function correlation(data: Uint8ClampedArray, dx: number, dy: number): number {
  let total = 0;
  for (let y = 0; y + dy < H; y += 1) {
    for (let x = Math.max(0, -dx); x < W && x + dx < W; x += 1) total += alphaAt(data, W, x, y) * alphaAt(data, W, x + dx, y + dy);
  }
  return total;
}

describe("필터 갤러리 · 비 내리기 계약", () => {
  it("정해진 id·분류·매개변수로 수미나가시(먹 흘리기) 바로 뒤에 오고 중심 끌기 쌍은 없다", () => {
    expect(isStudioFilterGalleryEffectId(rain.id)).toBe(true);
    expect(rain.id).toBe("render.rain");
    expect(rain.category).toBe("render");
    expect(rain.params.map((spec) => spec.key)).toEqual([
      "amount", "length", "thickness", "wind", "sway", "depth", "opacity", "color", "time",
    ]);
    expect(studioFilterGalleryPickPairs(rain, {})).toEqual([]);
    const ids = STUDIO_FILTER_GALLERY_EFFECTS.map((effect) => effect.id);
    expect(ids.indexOf("render.rain")).toBe(ids.indexOf("render.suminagashi") + 1);
  });

  it("양이나 불투명도가 0 이면 그림을 그대로 둔다", () => {
    expect(Array.from(run({ amount: 0 }))).toEqual(Array.from(CLEAR.data));
    expect(Array.from(run({ opacity: 0 }, NAVY))).toEqual(Array.from(NAVY.data));
  });

  it("빗줄기 밖은 숨은 RGB 까지 그대로이고, 투명한 곳에는 빗방울 색 그대로 덮인 몫만큼의 알파로 그린다", () => {
    const data = run({ color: "#3366cc" });
    let drawn = 0;
    for (let index = 0; index < data.length; index += 4) {
      if (data[index + 3] === 0) {
        expect(Array.from(data.subarray(index, index + 4))).toEqual(Array.from(CLEAR.data.subarray(index, index + 4)));
      } else {
        expect(Array.from(data.subarray(index, index + 3))).toEqual([0x33, 0x66, 0xcc]);
        drawn += 1;
      }
    }
    expect(drawn).toBeGreaterThan(100);
  });

  it("불투명한 그림은 알파가 그대로이고 빗줄기 자리만 빗방울 색 쪽으로 섞인다", () => {
    const data = run({ color: "#ffffff" }, NAVY);
    let lighter = 0;
    for (let index = 0; index < data.length; index += 4) {
      expect(data[index + 3]).toBe(255);
      if (data[index]! > 20) lighter += 1;
    }
    expect(lighter).toBeGreaterThan(100);
  });
});

describe("필터 갤러리 · 비 내리기 모양", () => {
  it("바람이 양수면 빗줄기가 오른쪽 아래로, 음수면 왼쪽 아래로 기운다", () => {
    const shared = { amount: 100, length: 40, sway: 0, depth: 0 };
    const right = run({ ...shared, wind: 40 }), left = run({ ...shared, wind: -40 });
    expect(correlation(right, 5, 6)).toBeGreaterThan(correlation(right, -5, 6) * 2);
    expect(correlation(left, -5, 6)).toBeGreaterThan(correlation(left, 5, 6) * 2);
  });

  it("원근을 키우면 먼 빗줄기가 짧고 가늘고 옅어져 덮인 양이 준다", () => {
    expect(alphaSum(run({ depth: 100 }))).toBeLessThan(alphaSum(run({ depth: 0 })) * 0.8);
  });

  it("시간 100% 는 0% 와 같은 그림이고 그 사이는 빗줄기가 옮겨 간다", () => {
    expect(Array.from(run({ time: 100 }))).toEqual(Array.from(run({ time: 0 })));
    expect(Array.from(run({ time: 50 }))).not.toEqual(Array.from(run({ time: 0 })));
    expect(Array.from(run({ time: 1 }))).not.toEqual(Array.from(run({ time: 0 })));
  });

  it("길이 0 이면 방향 없는 둥근 점(눈송이)이라 흔들림과 무관하고 점 가운데는 불투명도 그대로다", () => {
    const snow = { length: 0, thickness: 9, opacity: 100, depth: 0, amount: 30 };
    const still = run({ ...snow, sway: 0 });
    expect(Array.from(run({ ...snow, sway: 30 }))).toEqual(Array.from(still));
    let solid = 0;
    for (let index = 3; index < still.length; index += 4) if (still[index] === 255) solid += 1;
    expect(solid).toBeGreaterThan(20);
    // 길이가 있으면 흔들림이 빗줄기 기울기를 바꾼다.
    expect(Array.from(run({ sway: 30 }))).not.toEqual(Array.from(run({ sway: 0 })));
  });

  it("문맥 시드가 바뀌면 빗줄기 자리가 바뀐다", () => {
    expect(Array.from(run({}, CLEAR, { seed: 8, scale: 1 }))).not.toEqual(Array.from(run({})));
  });

  it("자리·길이·굵기는 문서 px 이라 문서 배율 2 의 두 배 그림을 2×2 평균하면 배율 1 그림과 거의 같다", () => {
    const big = paint(W * 2, H * 2, (x, y) => [(x * 37) & 255, (y * 91) & 255, ((x ^ y) * 13) & 255, 0]);
    const params = { amount: 60, length: 30, thickness: 3 };
    const large = run(params, big, { seed: 7, scale: 2 }), small = run(params);
    let difference = 0, covered = 0;
    for (let y = 0; y < H; y += 1) {
      for (let x = 0; x < W; x += 1) {
        const average = (alphaAt(large, W * 2, 2 * x, 2 * y) + alphaAt(large, W * 2, 2 * x + 1, 2 * y)
          + alphaAt(large, W * 2, 2 * x, 2 * y + 1) + alphaAt(large, W * 2, 2 * x + 1, 2 * y + 1)) / 4;
        difference += Math.abs(average - alphaAt(small, W, x, y));
        covered += alphaAt(small, W, x, y);
      }
    }
    expect(covered).toBeGreaterThan(0);
    expect(difference / covered).toBeLessThan(0.15);
  });

  it("작업량 추정은 양·길이·굵기가 클수록, 원근이 작을수록 커지고 기본값은 cost 와 같다", () => {
    const cost = (params: StudioFilterGalleryParams): number => rain.costFor!({
      ...Object.fromEntries(rain.params.map((spec) => [spec.key, spec.default])), ...params,
    });
    expect(cost({ amount: 0 })).toBeLessThanOrEqual(cost({}));
    expect(cost({})).toBeLessThan(cost({ length: 400 }));
    expect(cost({ length: 400 })).toBeLessThan(cost({ length: 400, thickness: 20 }));
    expect(cost({ amount: 100, length: 400, thickness: 20 })).toBeGreaterThan(cost({ length: 400, thickness: 20 }));
    const heavy = { amount: 100, length: 400, thickness: 20 };
    expect(cost({ ...heavy, depth: 0 })).toBeGreaterThan(cost({ ...heavy, depth: 100 }));
    expect(cost({})).toBe(rain.cost);
  });
});
