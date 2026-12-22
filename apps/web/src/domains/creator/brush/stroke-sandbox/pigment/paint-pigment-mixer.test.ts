/**
 * 물감 혼합기 시험. 기대값은 모두 성질(무손실·교환·방향성·매끄러움·거부)과 OKLab/OKLCH 범위에서 나온다.
 * 다른 제품이나 다른 구현의 출력값을 상수로 쓰지 않는다. 난수는 고정 시드 생성기만 쓴다.
 *
 * 두 경로를 함께 본다: 반복 풀이 경로(mixRgbPaintPigments)와 표를 쓰는 고속 경로(mixSrgb8PaintPigmentInto).
 */
import { describe, expect, it, vi } from "vitest";

import * as mixer from "./paint-pigment-mixer";
import {
  PAINT_PIGMENT_MODEL_ID,
  mixPaintPigments,
  mixRgbPaintPigments,
  mixSrgb8PaintPigmentInto,
  paintPigmentToRgb,
  rgbToPaintPigment,
} from "./paint-pigment-mixer";
import type { PaintPigment, PaintPigmentRgb } from "./paint-pigment-mixer";

type Bytes = readonly [number, number, number];

/** Park–Miller 선형 합동 생성기. 같은 시드면 같은 수열이다. */
function createRandom(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state * 48271) % 2147483647;
    return state / 2147483647;
  };
}

function randomBytes(random: () => number): Bytes {
  return [Math.floor(random() * 256), Math.floor(random() * 256), Math.floor(random() * 256)];
}

function hex(code: string): Bytes {
  return [1, 3, 5].map((start) => Number.parseInt(code.slice(start, start + 2), 16)) as [number, number, number];
}

function unit(bytes: Bytes): PaintPigmentRgb {
  return [bytes[0] / 255, bytes[1] / 255, bytes[2] / 255];
}

const rounded = (values: readonly number[]): number[] => values.map((value) => Math.round(value));

/** 고속 경로로 섞은 0~255 실수 채널. */
function mixFast(a: Bytes, b: Bytes, t: number): Bytes {
  const out = new Float64Array(3);
  mixSrgb8PaintPigmentInto(a[0], a[1], a[2], b[0], b[1], b[2], t, out);
  return [out[0], out[1], out[2]];
}

/** 반복 풀이 경로로 섞은 0~255 실수 채널. */
function mixExact(a: Bytes, b: Bytes, t: number): Bytes {
  const [red, green, blue] = mixRgbPaintPigments([{ rgb: unit(a), weight: 1 - t }, { rgb: unit(b), weight: t }]);
  return [red * 255, green * 255, blue * 255];
}

const average = (a: Bytes, b: Bytes): Bytes => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2];

function largestChange(a: readonly number[], b: readonly number[]): number {
  return Math.max(Math.abs(a[0] - b[0]), Math.abs(a[1] - b[1]), Math.abs(a[2] - b[2]));
}

interface Lch {
  readonly l: number;
  readonly c: number;
  readonly h: number;
}

/** 0~255 감마 인코딩 sRGB → OKLCH(Ottosson 공개 행렬). 색상각은 0~360도다. */
function oklch(bytes: readonly number[]): Lch {
  const [r, g, b] = bytes.map((value) => {
    const encoded = value / 255;
    return encoded <= 0.04045 ? encoded / 12.92 : ((encoded + 0.055) / 1.055) ** 2.4;
  });
  const long = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const middle = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const short = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  const l = 0.2104542553 * long + 0.793617785 * middle - 0.0040720468 * short;
  const aAxis = 1.9779984951 * long - 2.428592205 * middle + 0.4505937099 * short;
  const bAxis = 0.0259040371 * long + 0.7827717662 * middle - 0.808675766 * short;
  return { l, c: Math.hypot(aAxis, bAxis), h: (Math.atan2(bAxis, aAxis) * 180 / Math.PI + 360) % 360 };
}

/** 색상각 a 에서 b 로 가는 부호 있는 최단 각도(-180~180). */
const hueShift = (from: number, to: number): number => ((to - from + 540) % 360) - 180;

const PATHS: readonly (readonly [name: string, mix: (a: Bytes, b: Bytes, t: number) => Bytes])[] = [
  ["고속 경로", mixFast],
  ["반복 풀이 경로", mixExact],
];

/** 순색·흑백 여덟 꼭짓점. */
const CORNERS: readonly Bytes[] = Array.from({ length: 8 }, (_, mask): Bytes => [
  (mask & 1) * 255, ((mask >> 1) & 1) * 255, ((mask >> 2) & 1) * 255,
]);

const CRITERIA_PAIRS: readonly (readonly [string, string])[] = [
  ["#002185", "#fcd300"], ["#2a6fdb", "#fdd835"], ["#0091c8", "#ffe000"], ["#4fc3f7", "#fdd835"],
  ["#d8232a", "#fdd835"], ["#e0218a", "#ffdd00"], ["#d6006c", "#1f4fd8"],
  ["#1e40af", "#ffffff"], ["#002185", "#ffffff"], ["#d8232a", "#ffffff"], ["#d6006c", "#ffffff"],
  ["#d8232a", "#1b8a3a"], ["#fb8c00", "#2a6fdb"], ["#8e24aa", "#fdd835"],
  ["#f5cba7", "#6e4b3a"], ["#f5cba7", "#d8232a"], ["#81d4fa", "#ffffff"],
];

describe("공개 표면과 지연 굽기", () => {
  it("약속한 이름만 내보내고 모델 식별자가 고정되어 있다", () => {
    expect(Object.keys(mixer).sort()).toEqual([
      "PAINT_PIGMENT_MODEL_ID",
      "isPaintPigmentTableBaked",
      "mixPaintPigments",
      "mixRgbPaintPigments",
      "mixSrgb8PaintPigmentInto",
      "paintPigmentToRgb",
      "rgbToPaintPigment",
    ]);
    expect(PAINT_PIGMENT_MODEL_ID).toBe("toonstudio-paint-pigment-v1");
  });

  it("모듈을 불러오거나 반복 풀이 경로만 쓰면 표를 굽지 않고, 고속 경로를 처음 쓸 때 굽는다", async () => {
    vi.resetModules();
    const fresh = await import("./paint-pigment-mixer");
    expect(fresh.isPaintPigmentTableBaked()).toBe(false);
    fresh.paintPigmentToRgb(fresh.rgbToPaintPigment([0.2, 0.4, 0.8]));
    fresh.mixRgbPaintPigments([{ rgb: [0, 0.1, 0.5], weight: 1 }, { rgb: [1, 0.8, 0], weight: 1 }]);
    expect(fresh.isPaintPigmentTableBaked()).toBe(false);
    fresh.mixSrgb8PaintPigmentInto(0, 33, 133, 252, 211, 0, 0.5, new Float64Array(3));
    expect(fresh.isPaintPigmentTableBaked()).toBe(true);
  }, 60_000);

  it("따로 불러온 두 모듈이 비트 단위로 같은 결과를 낸다(결정성)", async () => {
    vi.resetModules();
    const fresh = await import("./paint-pigment-mixer");
    const random = createRandom(41);
    const out = new Float64Array(3);
    for (let index = 0; index < 400; index += 1) {
      const a = randomBytes(random);
      const b = randomBytes(random);
      const t = random();
      fresh.mixSrgb8PaintPigmentInto(a[0], a[1], a[2], b[0], b[1], b[2], t, out);
      expect(Array.from(out)).toEqual(Array.from(mixFast(a, b, t)));
      expect(fresh.rgbToPaintPigment(unit(a))).toEqual(rgbToPaintPigment(unit(a)));
    }
  }, 60_000);
});

describe("무손실·교환·값 범위", () => {
  it.each(PATHS)("%s: 비율 0과 1은 입력 색을 8비트로 그대로 돌려준다", (_name, mix) => {
    const random = createRandom(3);
    const colors = [...CORNERS, ...Array.from({ length: 1200 }, () => randomBytes(random))];
    colors.forEach((a, index) => {
      const b = colors[(index * 7 + 3) % colors.length];
      expect(rounded(mix(a, b, 0))).toEqual([...a]);
      expect(rounded(mix(a, b, 1))).toEqual([...b]);
    });
  });

  it.each(PATHS)("%s: 같은 색끼리는 어떤 비율로 섞어도 입력 색 그대로다", (_name, mix) => {
    const random = createRandom(5);
    const colors = [...CORNERS, ...Array.from({ length: 400 }, () => randomBytes(random))];
    for (const color of colors) {
      for (const t of [0, 0.001, 0.25, 0.5, random(), 0.999, 1]) expect(rounded(mix(color, color, t))).toEqual([...color]);
    }
  });

  it("회색·채널 램프 256단계와 임의 부동소수 색이 잠재 색을 거쳐 그대로 돌아온다", () => {
    for (let level = 0; level < 256; level += 1) {
      const ramps: readonly Bytes[] = [[level, level, level], [level, 0, 0], [0, level, 0], [0, 0, level], [255 - level, level, 255]];
      for (const ramp of ramps) {
        expect(rounded(paintPigmentToRgb(rgbToPaintPigment(unit(ramp))).map((value) => value * 255))).toEqual([...ramp]);
      }
    }
    const random = createRandom(20261015);
    for (let index = 0; index < 1000; index += 1) {
      const rgb: PaintPigmentRgb = [random(), random(), random()];
      expect(largestChange(paintPigmentToRgb(rgbToPaintPigment(rgb)), rgb)).toBeLessThanOrEqual(1e-12);
    }
  });

  it.each(PATHS)("%s: a와 b를 t로 섞은 값은 b와 a를 1-t로 섞은 값과 같다", (_name, mix) => {
    const random = createRandom(9);
    for (let index = 0; index < 800; index += 1) {
      const a = randomBytes(random);
      const b = randomBytes(random);
      const t = random();
      expect(largestChange(mix(a, b, t), mix(b, a, 1 - t))).toBeLessThanOrEqual(1e-9);
    }
  });

  it("8비트 입력 격자와 임의 비율에서 NaN이 없고 결과가 0~255 안이다", () => {
    const random = createRandom(13);
    const out = new Float64Array(3);
    for (let red = 0; red <= 255; red += 15) {
      for (let green = 0; green <= 255; green += 15) {
        for (let blue = 0; blue <= 255; blue += 15) {
          const other = randomBytes(random);
          mixSrgb8PaintPigmentInto(red, green, blue, other[0], other[1], other[2], random(), out);
          for (const value of out) {
            if (!(value >= 0 && value <= 255)) throw new Error(`범위 밖 결과: ${[red, green, blue, ...other].join(",")} → ${String(value)}`);
          }
        }
      }
    }
  });

  it("고속 경로는 NaN·무한대·범위 밖 입력을 예외 없이 정리하고 셋째 칸 뒤는 건드리지 않는다", () => {
    const out = new Float64Array([0, 0, 0, 123]);
    mixSrgb8PaintPigmentInto(Number.NaN, -40, 999, Number.POSITIVE_INFINITY, 12, Number.NEGATIVE_INFINITY, Number.NaN, out);
    expect(rounded(Array.from(out))).toEqual([0, 0, 255, 123]);
    mixSrgb8PaintPigmentInto(10, 20, 30, 200, 210, 220, 7, out);
    expect(rounded(Array.from(out))).toEqual([200, 210, 220, 123]);
    mixSrgb8PaintPigmentInto(10, 20, 30, 200, 210, 220, -7, out);
    expect(rounded(Array.from(out))).toEqual([10, 20, 30, 123]);
  });
});

describe.each(PATHS)("실제 물감다운 1:1 혼합 - %s", (_name, mix) => {
  const middle = (first: string, second: string) => {
    const a = hex(first);
    const b = hex(second);
    const ends = [oklch(a), oklch(b)] as const;
    return { mixed: oklch(mix(a, b, 0.5)), plain: oklch(average(a, b)), ends, meanLightness: (ends[0].l + ends[1].l) / 2 };
  };

  it.each([
    ["#002185", "#fcd300", 0.12],
    ["#2a6fdb", "#fdd835", 0.1],
    ["#0091c8", "#ffe000", 0.12],
    ["#4fc3f7", "#fdd835", 0.1],
  ] as const)("파랑 %s + 노랑 %s 는 맑은 초록이다(채도 %d 이상)", (blue, yellow, minimumChroma) => {
    const { mixed, ends, meanLightness } = middle(blue, yellow);
    expect(mixed.h).toBeGreaterThanOrEqual(120);
    expect(mixed.h).toBeLessThanOrEqual(160);
    expect(mixed.c).toBeGreaterThanOrEqual(minimumChroma);
    expect(mixed.l).toBeGreaterThanOrEqual(Math.min(ends[0].l, ends[1].l));
    expect(Math.abs(mixed.l - meanLightness)).toBeLessThanOrEqual(0.12);
  });

  it.each([["#d8232a", "#fdd835"], ["#e0218a", "#ffdd00"]] as const)("%s + %s 는 맑은 주황·다홍이다", (red, yellow) => {
    const { mixed } = middle(red, yellow);
    expect(mixed.h).toBeGreaterThanOrEqual(35);
    expect(mixed.h).toBeLessThanOrEqual(70);
    expect(mixed.c).toBeGreaterThanOrEqual(0.15);
  });

  it("자홍 #d6006c + 파랑 #1f4fd8 은 맑은 보라다", () => {
    const { mixed } = middle("#d6006c", "#1f4fd8");
    expect(mixed.h).toBeGreaterThanOrEqual(290);
    expect(mixed.h).toBeLessThanOrEqual(325);
    expect(mixed.c).toBeGreaterThanOrEqual(0.13);
  });

  it.each(["#1e40af", "#002185", "#d8232a", "#d6006c"])("%s 에 흰색을 섞으면 단순 평균보다 채도가 높고 명도는 가운데에 머문다", (color) => {
    const { mixed, plain, meanLightness } = middle(color, "#ffffff");
    expect(mixed.c).toBeGreaterThan(plain.c);
    expect(Math.abs(mixed.l - meanLightness)).toBeLessThanOrEqual(0.08);
  });

  it.each(["#1e40af", "#002185"])("파랑 %s 의 옅은 색은 원색보다 청록 쪽으로 돈다", (blue) => {
    const { mixed, ends } = middle(blue, "#ffffff");
    const shift = hueShift(ends[0].h, mixed.h);
    expect(shift).toBeLessThanOrEqual(-5);
    expect(shift).toBeGreaterThanOrEqual(-60);
  });

  it.each([["#d8232a", "#1b8a3a"], ["#fb8c00", "#2a6fdb"], ["#8e24aa", "#fdd835"]] as const)("보색 %s + %s 는 갈색·올리브·회색 쪽으로 가라앉는다", (first, second) => {
    const { mixed, ends } = middle(first, second);
    expect(mixed.c).toBeLessThanOrEqual(0.13);
    expect(mixed.c).toBeLessThan(Math.min(ends[0].c, ends[1].c));
    expect(mixed.l).toBeLessThanOrEqual(Math.max(ends[0].l, ends[1].l));
  });

  it("살색·하늘색처럼 흔한 색은 예상한 색상 안에 머문다", () => {
    const shaded = middle("#f5cba7", "#6e4b3a");
    expect(Math.abs(hueShift(shaded.ends[0].h, shaded.mixed.h))).toBeLessThanOrEqual(20);
    expect(shaded.mixed.c).toBeLessThanOrEqual(Math.max(shaded.ends[0].c, shaded.ends[1].c) + 0.01);
    expect(Math.abs(shaded.mixed.l - shaded.meanLightness)).toBeLessThanOrEqual(0.08);

    const blushed = middle("#f5cba7", "#d8232a");
    expect(hueShift(blushed.ends[1].h, blushed.mixed.h)).toBeGreaterThanOrEqual(-10);
    expect(hueShift(blushed.ends[0].h, blushed.mixed.h)).toBeLessThanOrEqual(5);
    expect(Math.abs(blushed.mixed.l - blushed.meanLightness)).toBeLessThanOrEqual(0.08);

    const sky = middle("#81d4fa", "#ffffff");
    expect(Math.abs(hueShift(sky.ends[0].h, sky.mixed.h))).toBeLessThanOrEqual(15);
    expect(sky.mixed.c).toBeLessThanOrEqual(sky.ends[0].c);
    expect(sky.mixed.l).toBeGreaterThan(sky.ends[0].l);
    expect(sky.mixed.l).toBeLessThan(sky.ends[1].l);
  });
});

describe("무채색 축", () => {
  it.each(PATHS)("%s: 회색끼리는 모든 비율에서 채도 0.015 이하이고 명도가 단조롭다", (_name, mix) => {
    for (let dark = 0; dark < 255; dark += 17) {
      for (let light = dark + 17; light <= 255; light += 34) {
        let previous = -1;
        for (let step = 0; step <= 32; step += 1) {
          const { l, c } = oklch(mix([dark, dark, dark], [light, light, light], step / 32));
          if (c > 0.015) throw new Error(`회색 ${dark}+${light} t=${step}/32 의 채도가 ${c.toFixed(4)} 입니다.`);
          if (l < previous - 1e-9) throw new Error(`회색 ${dark}+${light} t=${step}/32 에서 명도가 줄었습니다.`);
          previous = l;
        }
      }
    }
  });
});

describe("매끄러움", () => {
  /** 비율을 1/256 씩 옮길 때의 가장 큰 채널 변화와, 허용치(평균 변화의 3배 + 1/255)에 대한 비. */
  function gradientRatio(mix: (a: Bytes, b: Bytes, t: number) => Bytes, a: Bytes, b: Bytes): number {
    let previous = mix(a, b, 0);
    let largest = 0;
    let total = 0;
    for (let step = 1; step <= 256; step += 1) {
      const current = mix(a, b, step / 256);
      const change = largestChange(previous, current);
      largest = Math.max(largest, change);
      total += change;
      previous = current;
    }
    return largest / (3 * total / 256 + 1);
  }

  it("비율을 따라 어느 한 걸음도 평균 걸음의 3배 + 1/255 를 넘지 않는다(기준 쌍·순색 쌍·임의 쌍 3,000개)", () => {
    const random = createRandom(77);
    const pairs: (readonly [Bytes, Bytes])[] = CRITERIA_PAIRS.map(([a, b]) => [hex(a), hex(b)]);
    CORNERS.forEach((a, index) => CORNERS.slice(index + 1).forEach((b) => pairs.push([a, b])));
    for (let index = 0; index < 3000; index += 1) pairs.push([randomBytes(random), randomBytes(random)]);
    const failures = pairs
      .map(([a, b]) => ({ pair: `${a.join(",")} + ${b.join(",")}`, ratio: gradientRatio(mixFast, a, b) }))
      .filter(({ ratio }) => !(ratio <= 1));
    expect(failures).toEqual([]);
  }, 60_000);

  it("반복 풀이 경로도 기준 쌍에서 같은 한계를 지킨다", () => {
    const failures = CRITERIA_PAIRS
      .map(([a, b]) => ({ pair: `${a} + ${b}`, ratio: gradientRatio(mixExact, hex(a), hex(b)) }))
      .filter(({ ratio }) => !(ratio <= 1));
    expect(failures).toEqual([]);
  }, 60_000);

  it("입력 색이 8비트로 한 단계 달라도 결과는 6/255 넘게 튀지 않는다", () => {
    const random = createRandom(19);
    const worst = { fast: 0, exact: 0 };
    for (let index = 0; index < 5000; index += 1) {
      const a = randomBytes(random);
      const b = randomBytes(random);
      const t = random();
      const channel = Math.floor(random() * 3);
      const neighbor: [number, number, number] = [a[0], a[1], a[2]];
      neighbor[channel] += neighbor[channel] === 255 || (neighbor[channel] > 0 && random() < 0.5) ? -1 : 1;
      worst.fast = Math.max(worst.fast, largestChange(mixFast(a, b, t), mixFast(neighbor, b, t)));
      if (index % 4 === 0) worst.exact = Math.max(worst.exact, largestChange(mixExact(a, b, t), mixExact(neighbor, b, t)));
    }
    expect(worst.fast).toBeLessThanOrEqual(6);
    expect(worst.exact).toBeLessThanOrEqual(6);
  }, 60_000);

  it("물감으로 만들 수 없는 짙은 보라 근처에서도 고속 경로는 끊기지 않는다", () => {
    // 이 구역은 가장 가까운 물감 배합이 둘이라 반복 풀이가 둘 중 하나로 갈아탈 수 있다. 표 경로는 보간이라 이어진다.
    let worst = 0;
    for (let red = 120; red <= 180; red += 1) {
      for (const [green, blue] of [[4, 251], [17, 242], [36, 250]] as const) {
        const here = mixFast([red, green, blue], [255, 255, 255], 0.5);
        worst = Math.max(worst, largestChange(here, mixFast([red + 1, green, blue], [255, 255, 255], 0.5)));
        worst = Math.max(worst, largestChange(here, mixFast([red, green + 1, blue], [255, 255, 255], 0.5)));
        worst = Math.max(worst, largestChange(here, mixFast([red, green, blue - 1], [255, 255, 255], 0.5)));
      }
    }
    expect(worst).toBeLessThanOrEqual(6);
  });
});

describe("물감 모델의 구조", () => {
  const NONE: PaintPigmentRgb = [0, 0, 0];
  const colorOf = (concentrations: PaintPigment["concentrations"]): PaintPigmentRgb => paintPigmentToRgb({ concentrations, residual: NONE });

  it("서로 다른 배합은 서로 다른 색을 낸다: 배합 → 색 → 배합이 되돌아온다", () => {
    const random = createRandom(23);
    const recipes: PaintPigment["concentrations"][] = [];
    for (let white = 0; white <= 6; white += 1) {
      for (let yellow = 0; white + yellow <= 6; yellow += 1) {
        for (let blue = 0; white + yellow + blue <= 6; blue += 1) {
          recipes.push([white / 6, yellow / 6, blue / 6, (6 - white - yellow - blue) / 6]);
        }
      }
    }
    for (let index = 0; index < 300; index += 1) {
      const parts = [random(), random(), random(), random()].map((value) => -Math.log(value));
      const total = parts.reduce((sum, value) => sum + value, 0);
      recipes.push([parts[0] / total, parts[1] / total, parts[2] / total, parts[3] / total]);
    }
    for (const recipe of recipes) {
      const { concentrations, residual } = rgbToPaintPigment(colorOf(recipe));
      concentrations.forEach((value, index) => expect(Math.abs(value - recipe[index])).toBeLessThanOrEqual(1e-4));
      expect(largestChange(residual, NONE)).toBeLessThanOrEqual(1e-6);
    }
  });

  it("색 물감의 세기는 흰색과 1:1로 섞은 명도가 두 끝의 한가운데가 되도록 맞춰져 있다", () => {
    const lightness = (concentrations: PaintPigment["concentrations"]): number => oklch(colorOf(concentrations).map((value) => value * 255)).l;
    const white = lightness([1, 0, 0, 0]);
    expect(Math.abs(lightness([0.5, 0.5, 0, 0]) - (white + lightness([0, 1, 0, 0])) / 2)).toBeLessThanOrEqual(1e-3);
    expect(Math.abs(lightness([0.5, 0, 0.5, 0]) - (white + lightness([0, 0, 1, 0])) / 2)).toBeLessThanOrEqual(1e-3);
    expect(Math.abs(lightness([0.5, 0, 0, 0.5]) - (white + lightness([0, 0, 0, 1])) / 2)).toBeLessThanOrEqual(1e-3);
  });

  it("네 물감은 흰색·노랑·파랑·자홍이고 흰 물감은 무채색이다", () => {
    const [white, yellow, blue, magenta] = ([[1, 0, 0, 0], [0, 1, 0, 0], [0, 0, 1, 0], [0, 0, 0, 1]] as const)
      .map((recipe) => oklch(colorOf(recipe).map((value) => value * 255)));
    expect(white.c).toBeLessThanOrEqual(0.002);
    expect(white.l).toBeGreaterThan(0.95);
    expect(yellow.h).toBeGreaterThan(90);
    expect(yellow.h).toBeLessThan(115);
    expect(blue.h).toBeGreaterThan(240);
    expect(blue.h).toBeLessThan(270);
    expect(Math.abs(hueShift(0, magenta.h))).toBeLessThan(20);
  });

  it("농도는 0 이상이고 합이 1이며, 순백은 흰 물감만으로 풀린다", () => {
    const random = createRandom(29);
    for (let index = 0; index < 1000; index += 1) {
      const { concentrations, residual } = rgbToPaintPigment(unit(randomBytes(random)));
      expect(concentrations.every((value) => value >= 0)).toBe(true);
      expect(concentrations.reduce((sum, value) => sum + value, 0)).toBeCloseTo(1, 12);
      expect(residual.every(Number.isFinite)).toBe(true);
    }
    expect(rgbToPaintPigment([1, 1, 1]).concentrations).toEqual([1, 0, 0, 0]);
  });

  it("고속 경로는 반복 풀이 경로와 거의 같다(p99 1/255, 최대 5/255)", () => {
    const random = createRandom(31);
    const differences = Array.from({ length: 2000 }, () => {
      const a = randomBytes(random);
      const b = randomBytes(random);
      const t = random();
      return largestChange(mixFast(a, b, t), mixExact(a, b, t));
    }).sort((x, y) => x - y);
    expect(differences[Math.floor(differences.length * 0.99)]).toBeLessThanOrEqual(1);
    expect(differences[differences.length - 1]).toBeLessThanOrEqual(5);
  });
});

describe("검증 경로의 규칙", () => {
  const blue = rgbToPaintPigment([0, 33 / 255, 133 / 255]);
  const yellow = rgbToPaintPigment([252 / 255, 211 / 255, 0]);

  it("결과와 그 안의 배열은 동결되어 있다", () => {
    const mixed = mixPaintPigments([{ latent: blue, weight: 1 }, { latent: yellow, weight: 1 }]);
    for (const value of [blue, blue.concentrations, blue.residual, mixed, mixed.concentrations, mixed.residual, paintPigmentToRgb(mixed)]) {
      expect(Object.isFrozen(value)).toBe(true);
    }
    expect(Object.isFrozen(mixRgbPaintPigments([{ rgb: [0, 0, 0], weight: 1 }]))).toBe(true);
  });

  it("가중치는 비율만 뜻이 있고, 0인 항목은 무시하며, 아주 큰 값도 넘치지 않는다", () => {
    const base = mixPaintPigments([{ latent: blue, weight: 1 }, { latent: yellow, weight: 3 }]);
    const scaled = mixPaintPigments([{ latent: blue, weight: 1e300 }, { latent: yellow, weight: 3e300 }, { latent: blue, weight: 0 }]);
    scaled.concentrations.forEach((value, index) => expect(value).toBeCloseTo(base.concentrations[index], 12));
    scaled.residual.forEach((value, index) => expect(value).toBeCloseTo(base.residual[index], 12));
    expect(largestChange(
      mixRgbPaintPigments([{ rgb: [0, 33 / 255, 133 / 255], weight: 0.25 }, { rgb: [252 / 255, 211 / 255, 0], weight: 0.75 }]),
      paintPigmentToRgb(base),
    )).toBeLessThanOrEqual(1e-12);
  });

  it("세 색 이상도 농도와 잔차의 가중 평균이다", () => {
    const red = rgbToPaintPigment([0.8, 0.1, 0.1]);
    const direct = mixPaintPigments([{ latent: blue, weight: 1 }, { latent: yellow, weight: 1 }, { latent: red, weight: 2 }]);
    const nested = mixPaintPigments([{ latent: mixPaintPigments([{ latent: blue, weight: 1 }, { latent: yellow, weight: 1 }]), weight: 1 }, { latent: red, weight: 1 }]);
    direct.concentrations.forEach((value, index) => expect(value).toBeCloseTo(nested.concentrations[index], 12));
    direct.residual.forEach((value, index) => expect(value).toBeCloseTo(nested.residual[index], 12));
  });

  it("범위 밖·NaN 색과 모양이 틀린 입력을 한국어 해요체 메시지로 거부한다", () => {
    expect(() => rgbToPaintPigment([0, 0, 1.01])).toThrow(/0~1 사이의 유한한 수여야 해요/u);
    expect(() => rgbToPaintPigment([Number.NaN, 0, 0])).toThrow(RangeError);
    expect(() => Reflect.apply(rgbToPaintPigment, undefined, [[0, 0]])).toThrow(/길이 3의 숫자 배열이어야 해요/u);
    expect(() => Reflect.apply(rgbToPaintPigment, undefined, [null])).toThrow(TypeError);
    expect(() => paintPigmentToRgb({ concentrations: [0.5, 0.5, 0.5, 0], residual: [0, 0, 0] })).toThrow(/농도 합은 1이어야 해요/u);
    expect(() => paintPigmentToRgb({ concentrations: [1.5, -0.5, 0, 0], residual: [0, 0, 0] })).toThrow(/0 이상의 유한한 수여야 해요/u);
    expect(() => paintPigmentToRgb({ concentrations: [1, 0, 0, 0], residual: [0, Number.NaN, 0] })).toThrow(/유한한 수여야 해요/u);
    expect(() => Reflect.apply(paintPigmentToRgb, undefined, [{}])).toThrow(/concentrations와 residual이 필요해요/u);
    expect(() => Reflect.apply(paintPigmentToRgb, undefined, [{ concentrations: [1, 0, 0], residual: [0, 0, 0] }]))
      .toThrow(/농도는 길이 4의 숫자 배열이어야 해요/u);
    expect(() => Reflect.apply(paintPigmentToRgb, undefined, [{ concentrations: [1, 0, 0, 0], residual: [0, "0", 0] }]))
      .toThrow(/잔차는 길이 3의 숫자 배열이어야 해요/u);
  });

  it("빈 목록, 음수·NaN 가중치, 합이 0인 가중치, 배열이 아닌 입력을 거부한다", () => {
    expect(() => mixPaintPigments([])).toThrow(/하나 이상 필요해요/u);
    expect(() => mixRgbPaintPigments([])).toThrow(/하나 이상 필요해요/u);
    expect(() => mixPaintPigments([{ latent: blue, weight: -1 }])).toThrow(/0 이상의 유한한 수여야 해요/u);
    expect(() => mixRgbPaintPigments([{ rgb: [0, 0, 0], weight: Number.NaN }])).toThrow(/0 이상의 유한한 수여야 해요/u);
    expect(() => mixRgbPaintPigments([{ rgb: [0, 0, 0], weight: 0 }])).toThrow(/합이 0보다 커야 해요/u);
    expect(() => Reflect.apply(mixPaintPigments, undefined, ["섞어"])).toThrow(/배열이어야 해요/u);
    expect(() => Reflect.apply(mixRgbPaintPigments, undefined, [[{ weight: 1 }]])).toThrow(/rgb와 weight가 필요해요/u);
    expect(() => Reflect.apply(mixPaintPigments, undefined, [[{ weight: 1 }]])).toThrow(/latent와 weight가 필요해요/u);
  });
});

describe("성능 기록(느슨한 상한만 단언한다)", () => {
  it("표 굽기 시간과 혼합 한 번의 시간을 기록한다", async () => {
    vi.resetModules();
    const fresh = await import("./paint-pigment-mixer");
    const out = new Float64Array(3);
    const bakeStart = performance.now();
    fresh.mixSrgb8PaintPigmentInto(0, 33, 133, 252, 211, 0, 0.5, out);
    const bakeMilliseconds = performance.now() - bakeStart;
    const random = createRandom(97);
    const colors = Array.from({ length: 1024 }, () => randomBytes(random));
    const mixes = 200_000;
    const mixStart = performance.now();
    for (let index = 0; index < mixes; index += 1) {
      const a = colors[index & 1023];
      const b = colors[(index * 7 + 1) & 1023];
      fresh.mixSrgb8PaintPigmentInto(a[0], a[1], a[2], b[0], b[1], b[2], (index & 255) / 256, out);
    }
    const microseconds = (performance.now() - mixStart) * 1000 / mixes;
    console.info(`[물감 혼합기] 표 굽기 ${bakeMilliseconds.toFixed(0)}ms · 혼합 ${microseconds.toFixed(2)}µs/회`);
    expect(bakeMilliseconds).toBeLessThan(6_000);
    expect(microseconds).toBeLessThan(40);
  }, 60_000);
});
