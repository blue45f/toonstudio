/** 레이어 효과 '톤'의 노이즈 망점. 문턱은 Perlin이 공개한 절차를 글자 그대로 옮긴 계산과 견준다. */
import { describe, expect, it } from "vitest";

import { createClipToneNoise, type ClipToneNoise } from "../chunked-sqlite-tone-noise";

import type { ClipToneValues } from "../chunked-sqlite-tone-screen";

const noiseOf = (partial: Partial<Omit<ClipToneNoise, "noise">> & Partial<ClipToneNoise["noise"]> = {}) => {
  const { size = 100, stretch = 0, angle = 0, calculation = 100, offset = { x: 0, y: 0 } } = partial;
  return createClipToneNoise({ noise: { size, stretch }, angle, calculation, offset });
};

/**
 * Perlin이 공개한 2차원 노이즈(1985)를 표까지 배열 하나씩 옮긴 것. 난수는 씨앗이 1이고 `상태 × 22695477 + 1`의 위쪽 15비트다.
 * 표의 값은 소수 여섯 자리로 적은 것을 쓴다.
 */
function classicNoise(): (x: number, y: number) => number {
  let state = BigInt(1);
  const random = (): number => {
    state = (state * BigInt(22_695_477) + BigInt(1)) % BigInt(2 ** 32);
    return Number((state / BigInt(65_536)) % BigInt(32_768));
  };
  const p: number[] = [];
  const g: [number, number][] = [];
  for (let i = 0; i < 256; i += 1) {
    p[i] = i;
    const drawn = Array.from({ length: 6 }, () => ((random() % 512) - 256) / 256);
    const [, x, y] = drawn as [number, number, number];
    const s = Math.fround(1 / Math.sqrt(x ** 2 + y ** 2));
    g[i] = [Number(Math.fround(x * s).toFixed(6)), Number(Math.fround(y * s).toFixed(6))];
  }
  for (let i = 255; i >= 1; i -= 1) {
    const j = random() % 256;
    [p[i], p[j]] = [p[j]!, p[i]!];
  }
  const curve = (t: number): number => 3 * t ** 2 - 2 * t ** 3;
  const mix = (t: number, a: number, b: number): number => a * (1 - t) + b * t;
  return (x, y) => {
    // 자리는 1/128칸으로 끊긴다(단정도로 65536을 더하기 때문이다).
    const [sx, sy] = [x, y].map((value) => Math.fround(Math.fround(value) + 65_536)) as [number, number];
    const [i, j] = [Math.floor(sx), Math.floor(sy)];
    const [fx, fy] = [sx - i, sy - j];
    const dot = (a: number, b: number): number => {
      const slope = g[p[(p[(i + a) % 256]! + j + b) % 256]!]!;
      return slope[0] * (fx - a) + slope[1] * (fy - b);
    };
    return mix(curve(fy), mix(curve(fx), dot(0, 0), dot(1, 0)), mix(curve(fx), dot(0, 1), dot(1, 1)));
  };
}
const reference = classicNoise();

/** 왼쪽 위가 (−40, −30)인 80 × 60px의 값. */
const [LEFT, TOP, WIDTH, HEIGHT] = [-40, -30, 80, 60];
const patchOf = (values: ClipToneValues): readonly number[] =>
  Array.from({ length: HEIGHT }, (_value, y) => {
    const row = new Int16Array(WIDTH);
    values.readRow(LEFT, TOP + y, row);
    return [...row];
  }).flat();
/** 같은 자리마다 `valueAt`이 내는 값. */
const placesOf = <Value,>(valueAt: (x: number, y: number) => Value): readonly Value[] =>
  Array.from({ length: WIDTH * HEIGHT }, (_value, at) => valueAt(LEFT + (at % WIDTH), TOP + Math.floor(at / WIDTH)));

const unit = (value: number): number => Math.min(1, Math.max(0, value));
/** 높이(0~1)가 뜻하는 문턱: 농도(0~255)가 `⌊높이 × 255 − 0.5⌋`보다 커야 찍는다. 농도 `level`은 4096 단계로 `level × 4096 ÷ 255`다. */
const thresholdAt = (height: number): number => Math.floor(((Math.trunc(height * 255 - 0.5) + 1) * 4096) / 255) - 1;

/** 두 열에서 값이 다른 자리의 비율. */
const strayOf = (found: readonly number[], wanted: readonly number[]): number => found.filter((value, at) => value !== wanted[at]).length / wanted.length;

describe("노이즈 망점의 문턱", () => {
  it("공개된 절차로 만든 노이즈의 높이를 따른다. 크기가 100이면 6.375px가 격자의 한 칸이다", () => {
    const wanted = placesOf((x, y) => thresholdAt(unit(reference(x * (40 / 255), y * (40 / 255)) * 1.5 + 0.5)));
    expect(new Set(wanted).size).toBeGreaterThan(200);
    expect(strayOf(patchOf(noiseOf().thresholds()), wanted)).toBeLessThan(0.002);
  });

  it("알갱이는 크기에 비례해 커지고, 크기는 10~1000으로 자른다", () => {
    const at = (size: number) => patchOf(noiseOf({ size }).thresholds());
    const wantedAt = (frequency: number, gain = 1.5) => placesOf((x, y) => thresholdAt(unit(reference(x * frequency, y * frequency) * gain + 0.5)));
    expect(strayOf(at(400), wantedAt(10 / 255))).toBeLessThan(0.002);
    expect(strayOf(at(5000), wantedAt(4 / 255))).toBeLessThan(0.002);
    // 한 칸이 1px쯤이면 진동수를 0.998에서 멈추고 1.5배 촘촘하게 한다. 높이는 그만큼 낮아진다.
    expect(strayOf(at(10), wantedAt(1.5 * Math.fround(0.998), 1))).toBeLessThan(0.002);
    expect(at(1)).toEqual(at(10));
    expect(at(15)).toEqual(at(10));
    expect(strayOf(at(16), wantedAt(250 / 255))).toBeLessThan(0.002);
  });

  it("각도만큼 돌리고, 각도의 방향으로 늘인다", () => {
    const wantedAt = (degrees: number, along: number, across: number) => {
      const turn = (degrees * Math.PI) / 180;
      return placesOf((x, y) => thresholdAt(unit(reference((x * Math.cos(turn) + y * Math.sin(turn)) * along, (y * Math.cos(turn) - x * Math.sin(turn)) * across) * 1.5 + 0.5)));
    };
    const base = 40 / 255;
    const at = (angle: number, stretch: number) => patchOf(noiseOf({ angle, stretch }).thresholds());
    expect(strayOf(at(30, 0), wantedAt(30, base, base))).toBeLessThan(0.002);
    expect(strayOf(at(30, 40), wantedAt(30, base / 5, base))).toBeLessThan(0.002);
    // 90도를 넘은 만큼만 돌리고 다른 변을 늘인다. 180도를 돌면 처음과 같다.
    expect(strayOf(at(120, 40), wantedAt(30, base, base / 5))).toBeLessThan(0.002);
    expect(at(210, 40)).toEqual(at(30, 40));
    expect(at(300, 40)).toEqual(at(120, 40));
    expect(at(90, 40)).not.toEqual(at(0, 40));
    expect([at(-5, 40), at(700, 40)]).toEqual([at(0, 40), at(359, 40)]);
    // 가장 길쭉한 알갱이도 한 칸이 500px을 넘지 않는다.
    expect(strayOf(at(0, 1000), wantedAt(0, Math.fround(0.002), base))).toBeLessThan(0.002);
    expect(at(0, 4000)).toEqual(at(0, 1000));
    expect(at(0, -4)).toEqual(at(0, 0));
  });
});

/** 512px 네모에서 값이 `isInked`인 화소의 비율. */
const inkedOf = (values: ClipToneValues, isInked: (value: number) => boolean): number => {
  let count = 0;
  const row = new Int16Array(512);
  for (let y = 0; y < 512; y += 1) {
    values.readRow(0, y, row);
    count += row.filter(isInked).length;
  }
  return count / (512 * 512);
};
/** 밝기가 `gray`인 회색을 찍는 넓이. */
const areaOf = (values: ClipToneValues, gray: number): number => inkedOf(values, (value) => value < 4096 - Math.floor((gray * 4096) / 255));

describe("노이즈 망점이 차지하는 넓이", () => {
  it("계산 번호가 100이면 높이를 그대로 문턱으로 쓴다. 옅은 색은 점이 드물고 진한 색은 빈 곳이 드물다", () => {
    const values = noiseOf({ size: 30 }).thresholds();
    const [light, middle, dark] = [areaOf(values, 204), areaOf(values, 127), areaOf(values, 51)] as [number, number, number];
    expect([light < 0.17, Math.abs(middle - 0.5) < 0.03, dark > 0.83]).toEqual([true, true, true]);
    expect([areaOf(values, 255), areaOf(values, 0)]).toEqual([0, 1]);
  });

  it("계산 번호가 200부터는 농도만큼의 넓이가 찍히도록 문턱을 고친다", () => {
    const screen = noiseOf({ size: 30, calculation: 200 });
    const values = screen.thresholds();
    for (const gray of [250, 204, 160, 127, 80, 40, 6]) expect(Math.abs(areaOf(values, gray) - (255 - gray) / 255)).toBeLessThan(0.012);
    expect([areaOf(values, 255), areaOf(values, 0)]).toEqual([0, 1]);
    for (const percent of [5, 30, 50, 80]) expect(Math.abs(inkedOf(screen.dots(percent), (value) => value === 1) - percent / 100)).toBeLessThan(0.012);
    // 고치는 정도는 격자를 옮긴 자리에서 잰다. 높은 곳의 문턱이 낮은 곳보다 낮아지지는 않는다.
    const moved = noiseOf({ size: 30, calculation: 300, offset: { x: 1000, y: -77 } }).thresholds();
    expect(Math.abs(areaOf(moved, 127) - 128 / 255)).toBeLessThan(0.03);
    const [before, after] = [patchOf(values), patchOf(moved)];
    const order = before.map((_value, at) => at).sort((a, b) => before[a]! - before[b]! || after[a]! - after[b]!);
    expect(order.every((at, index) => index === 0 || after[order[index - 1]!]! <= after[at]!)).toBe(true);
    expect(before).not.toEqual(after);
  });

  it("고친 문턱은 격자를 옮긴 512px 네모에서 잰 높이의 분포로 정한다", () => {
    const offset = { x: 3, y: -8 };
    const heightAt = (x: number, y: number): number => unit(reference(x * (40 / 255), y * (40 / 255)) / 1.1414213 + 0.5);
    const counts = new Array<number>(256).fill(0);
    for (let y = 0; y < 512; y += 1) for (let x = 0; x < 512; x += 1) counts[Math.floor(heightAt(x - offset.x, y - offset.y) * 255)]! += 1;
    const areas = counts.map((_count, level) => counts.slice(0, level + 1).reduce((sum, count) => sum + count, 0) / 512 ** 2);
    /** 농도(0~255)의 점을 찍는 가장 높은 자리. */
    const highest = Array.from({ length: 256 }, (_value, level) => (level === 0 || level === 255 ? level : areas.findIndex((area) => level / 255 < area)));
    const screen = noiseOf({ calculation: 200, offset });
    const wantedLevels = placesOf((x, y) => {
      const level = Math.trunc(heightAt(x, y) * 255 - 0.5);
      return Math.floor((highest.findIndex((top) => top > level) * 4096) / 255) - 1;
    });
    expect(strayOf(patchOf(screen.thresholds()), wantedLevels)).toBeLessThan(0.002);
    for (const percent of [9, 33, 50, 91]) {
      const wantedDots = placesOf((x, y) => (heightAt(x, y) < highest[Math.trunc((percent / 100) * 255 + 0.5)]! / 255 ? 1 : 0));
      expect(strayOf(patchOf(screen.dots(percent)), wantedDots)).toBeLessThan(0.002);
    }
  });

  it("정해 둔 농도의 점은 높이가 농도보다 낮은 곳이다. 0%는 비고 100%는 가득 찬다", () => {
    const screen = noiseOf();
    const wantedAt = (percent: number) => placesOf((x, y) => (unit(reference(x * (40 / 255), y * (40 / 255)) * 1.5 + 0.5) < percent / 100 ? 1 : 0));
    for (const percent of [20, 50, 75]) expect(strayOf(patchOf(screen.dots(percent)), wantedAt(percent))).toBeLessThan(0.002);
    expect([new Set(patchOf(screen.dots(0))), new Set(patchOf(screen.dots(100)))]).toEqual([new Set([0]), new Set([1])]);
    expect(patchOf(screen.dots(170))).toEqual(patchOf(screen.dots(100)));
    expect(screen.isSubstituted).toBe(false);
  });
});
