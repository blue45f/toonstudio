/** 화소마다 거는 종이 질감을, 설계 문서 3.20·3.25절의 식을 큰 정수로 따로 셈한 값과 견준다. */
import { describe, expect, it } from "vitest";

import { seededRandom, strokeStyle } from "../../../../tests/corpus/formats/chunked-sqlite-stroke-fixtures";
import { clipPaperGrain, type ClipPaperPress } from "../chunked-sqlite-paper-grain";

import type { ClipBrushTexture } from "../chunked-sqlite-brush-texture";
import type { ClipBrushIntegerColumn, ClipBrushValueColumn } from "../chunked-sqlite-brush-types";

const FULL = 32_768;
const HALF = 16_384;
const [ON, PER_STAMP, REVERSED, STRESSED] = [0x1, 0x10, 0x100, 0x200];

const textureOf = (width: number, height: number, alphaAt: (x: number, y: number) => number): ClipBrushTexture => ({
  id: 7,
  width,
  height,
  alpha: Uint8Array.from({ length: width * height }, (_value, index) => alphaAt(index % width, Math.floor(index / width))),
});
const flat = (alpha: number): ClipBrushTexture => textureOf(4, 4, () => alpha);

function pressWith(texture: ClipBrushTexture, integers: Partial<Record<ClipBrushIntegerColumn, number>>, values: Partial<Record<ClipBrushValueColumn, number>> = {}, density = 1, limit = FULL): ClipPaperPress {
  const grain = clipPaperGrain(strokeStyle({ TexturePattern: 7, TextureFlag: ON, ...integers }, values), new Map([[7, texture]]));
  if (grain === null) throw new Error("질감이 없다");
  return grain.press(density, limit);
}

const clamp = (value: number): number => Math.min(FULL, Math.max(0, value));
const divide = (value: bigint, by: bigint): number => Number(value / by) - (value < 0 && Number(value % by) !== 0 ? 1 : 0);
/** 두 수를 곱해 `by`로 나누고 버린다. */
const share = (a: number, b: number, by: number): number => divide(BigInt(a) * BigInt(b), BigInt(by));

interface Rule {
  readonly mode: number;
  readonly density: number;
  readonly limit: number;
  /** 농도를 강조할 때의 가운데. */
  readonly middle?: number;
}

/** 덮임 `cover`에 값이 `shade`인 질감을 건 결과. */
function expected(cover: number, shade: number, { mode, density, limit, middle }: Rule): number {
  const isHeight = mode === 9;
  const unit = Math.trunc((middle !== undefined || isHeight ? density * 10 : density) * 1024);
  if (isHeight) return clamp(Math.min(limit, share(unit, cover, 1024) - share(FULL - shade, limit, FULL)));
  const weight = middle === undefined ? share(shade, unit, 1024) : clamp(share(shade - middle, unit, 1024) + middle);
  const limited = (amount: number): number => (middle === undefined ? amount : share(limit, amount, FULL));
  const results: Record<number, () => number> = {
    0: () => share(cover, (middle ?? HALF) + FULL - weight, FULL),
    1: () => share(cover, FULL - weight, FULL),
    2: () => cover - limited(weight),
    3: () => Math.min(cover, limited(FULL - weight)),
    4: () => (middle === undefined ? share(unit + 1024, cover, 1024) : share(unit, cover - HALF, 1024) + HALF) - limited(weight),
    5: () => (cover < HALF ? share(2 * (FULL - weight), cover, FULL) : 2 * (FULL - weight + cover - share(FULL - weight, cover, FULL)) - FULL),
    6: () => (weight < cover ? FULL : weight < 1 ? 0 : share(cover, FULL, weight)),
    7: () => (cover < weight ? 0 : cover >= FULL || weight === FULL ? FULL : FULL - share(FULL - cover, FULL, FULL - weight)),
    8: () => 2 * cover - weight,
  };
  return clamp((results[mode] ?? ((): number => cover))());
}

describe("clipPaperGrain", () => {
  it("질감을 켜지 않았거나 그림을 찾지 못하면 null이다", () => {
    const textures = new Map([[7, flat(0)]]);
    expect(clipPaperGrain(strokeStyle({ TexturePattern: 7, TextureFlag: 0x100 }), textures)).toBeNull();
    expect(clipPaperGrain(strokeStyle({ TexturePattern: 8, TextureFlag: ON }), textures)).toBeNull();
    expect(clipPaperGrain(strokeStyle({ TexturePattern: 7, TextureFlag: ON }), null)).toBeNull();
    expect(clipPaperGrain(strokeStyle({ TexturePattern: 7, TextureFlag: ON }), new Map([[7, { ...flat(0), width: 0, height: 0, alpha: new Uint8Array() }]]))).toBeNull();
  });

  it("거는 때를 알린다", () => {
    const when = (TextureFlag: number): boolean | undefined => clipPaperGrain(strokeStyle({ TexturePattern: 7, TextureFlag }), new Map([[7, flat(0)]]))?.isPerStamp;
    expect([when(ON), when(ON | PER_STAMP)]).toEqual([false, true]);
  });

  it.each([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10])("합성 %s: 농도와 한도가 달라도 정수로 셈한 값과 같다", (mode) => {
    const random = seededRandom(mode + 1);
    for (let round = 0; round < 200; round += 1) {
      const [alpha, cover, density, limit] = [Math.floor(random() * 256), 1 + Math.floor(random() * FULL), random(), Math.floor(random() * (FULL + 1))];
      const isReversed = round % 2 === 0;
      const shade = ((isReversed ? alpha : 255 - alpha) * 257 + 1) >> 1;
      const press = pressWith(flat(alpha), { TextureComposite: mode, TextureFlag: ON | (isReversed ? REVERSED : 0) }, {}, density, limit);
      // 겹치는 합성은 반올림한다. 나머지는 버린다.
      expect(Math.abs(press(cover, 0, 0) - expected(cover, shade, { mode, density, limit }))).toBeLessThanOrEqual(mode === 5 ? 2 : 0);
    }
  });

  it.each([0, 1, 2, 3, 4, 5, 6, 7, 8, 9])("합성 %s: 농도를 강조하면 열 배로 하고 가장 작은 단계의 평균에서 벌린다", (mode) => {
    const random = seededRandom(mode + 50);
    for (let round = 0; round < 60; round += 1) {
      const values = Array.from({ length: 64 }, () => Math.floor(random() * 256));
      const texture = textureOf(8, 8, (x, y) => values[y * 8 + x]!);
      // 반씩 두 번 줄인 2×2의 평균. 줄일 때마다 네 화소를 반올림한다.
      const halved = (side: number, at: (x: number, y: number) => number): number[] => Array.from({ length: side * side }, (_value, index) => {
        const [x, y] = [(index % side) * 2, Math.floor(index / side) * 2];
        return (at(x, y) + at(x + 1, y) + at(x, y + 1) + at(x + 1, y + 1) + 2) >> 2;
      });
      const half = halved(4, (x, y) => values[y * 8 + x]!);
      const least = halved(2, (x, y) => half[y * 4 + x]!);
      const mean = 255 - Math.floor(least.reduce((sum, value) => sum + value, 0) / 4);
      const [cover, density, limit] = [1 + Math.floor(random() * FULL), random(), Math.floor(random() * (FULL + 1))];
      const press = pressWith(texture, { TextureComposite: mode, TextureFlag: ON | STRESSED }, {}, density, limit);
      const [x, y] = [Math.floor(random() * 8), Math.floor(random() * 8)];
      const shade = ((255 - values[y * 8 + x]!) * 257 + 1) >> 1;
      const rule = { mode, density, limit, ...(mode === 9 ? {} : { middle: (mean * 257 + 1) >> 1 }) };
      expect(Math.abs(press(cover, x, y) - expected(cover, shade, rule))).toBeLessThanOrEqual(mode === 5 ? 2 : 0);
    }
  });
});

describe("clipPaperGrain: 밝기와 대비", () => {
  /** 덜어 내는 합성으로 질감의 값을 그대로 읽는다. */
  const shadeOf = (alpha: number, TextureBrightness: number, TextureContrast: number, isReversed = true): number =>
    (FULL - pressWith(flat(alpha), { TextureComposite: 2, TextureFlag: ON | (isReversed ? REVERSED : 0) }, { TextureBrightness, TextureContrast })(FULL, 0, 0)) / FULL;
  const clampUnit = (value: number): number => Math.min(1, Math.max(0, value));

  it.each([
    { brightness: 0.3, contrast: 0 },
    { brightness: -0.4, contrast: 0 },
    { brightness: 0, contrast: 0.5 },
    { brightness: 0.2, contrast: 0.6 },
    { brightness: -0.6, contrast: 0.3 },
    { brightness: 0, contrast: -0.5 },
    { brightness: 0.5, contrast: -0.4 },
    { brightness: -0.7, contrast: -0.2 },
    { brightness: 0.3, contrast: -1 },
    { brightness: 0.6, contrast: 0.2 },
    { brightness: -0.9, contrast: 0.9 },
  ])("밝기 $brightness, 대비 $contrast", ({ brightness, contrast }) => {
    const start = (brightness + contrast) / 2;
    for (const alpha of [0, 1, 40, 100, 127, 128, 180, 230, 254, 255]) {
      const value = alpha / 255;
      const toned = contrast < 0 ? clampUnit((1 + contrast) * value - start) : clampUnit((value - start) / (1 - contrast));
      expect(Math.abs(shadeOf(alpha, brightness, contrast) - toned)).toBeLessThan(0.0002);
      // 정수로 셈한 값: 곧은 부분의 처음에서 잰 거리에 기울기를 곱해 버린다.
      const level = (part: number): number => Math.floor(part * FULL + 0.50000001);
      const slope = contrast < 0 ? 1 + contrast : 1 / (1 - contrast);
      const first = level(slope > 0 ? Math.max(0, contrast < 0 ? start / slope : start) : 0);
      const shade = (alpha * 257 + 1) >> 1;
      const exact = shade <= first ? level(clampUnit(contrast < 0 ? -start : -start * slope)) : share(shade - first, level(slope), FULL) + level(clampUnit(contrast < 0 ? -start : -start * slope));
      expect(Math.round(shadeOf(alpha, brightness, contrast) * FULL)).toBe(Math.min(exact, level(clampUnit(contrast < 0 ? 1 + contrast - start : (1 - Math.max(0, start)) * slope + Math.max(0, -start * slope)))));
      // 뒤집지 않는 질감은 밝기의 부호가 반대다.
      expect(shadeOf(255 - alpha, -brightness, contrast, false)).toBe(shadeOf(alpha, brightness, contrast));
    }
  });

  it("대비가 1이면 한가운데에서 둘로 나눈다", () => {
    expect([0, 127, 128, 255].map((alpha) => shadeOf(alpha, 0, 1))).toEqual([0, 0, 1, 1]);
    expect([0, 51, 52].map((alpha) => shadeOf(alpha, -0.6, 1))).toEqual([0, 0, 1]);
    // 문턱이 0보다 작으면 모두 켜진다.
    expect(shadeOf(1, -1, 1)).toBe(1);
  });
});

describe("clipPaperGrain: 놓는 자리", () => {
  /** 화소마다 값이 다른 질감. */
  const map = textureOf(16, 8, (x, y) => x * 15 + y);
  const alphaAt = (texture: ClipBrushTexture, values: Partial<Record<ClipBrushValueColumn, number>>, x: number, y: number): number =>
    Math.round(((FULL - pressWith(texture, { TextureComposite: 2, TextureFlag: ON | REVERSED }, values)(FULL, x, y)) * 255) / FULL);

  it("배율이 1이면 레이어의 왼쪽 위에서 시작해 되풀이하고, 자리는 정수로 반올림한다", () => {
    const at = (x: number, y: number, values = {}): number => alphaAt(map, { TextureScale: 1, ...values }, x, y);
    expect([at(0, 0), at(5, 3), at(16, 8), at(-1, -1), at(37, 19)]).toEqual([0, 78, 0, 15 * 15 + 7, 78]);
    expect([at(5, 3, { TextureOffsetX: 2.4, TextureOffsetY: -1.6 }), at(5, 3, { TextureOffsetX: 2.6 }), at(5, 3, { TextureOffsetX: 0.6 })]).toEqual([3 * 15 + 5, 2 * 15 + 3, 4 * 15 + 3]);
  });

  it("줄여 걸면 배율보다 작지 않은 단계에서 하나씩 뽑는다", () => {
    const half = textureOf(8, 8, (x, y) => (x >> 1) * 40 + (y >> 1) * 8);
    // 배율 0.5는 반으로 줄인 단계를 그대로, 0.375는 그 단계를 0.75배로 쓴다.
    const at = (TextureScale: number, x: number, y: number): number => alphaAt(half, { TextureScale }, x, y);
    expect([at(0.5, 0, 0), at(0.5, 3, 2), at(0.5, 5, 2)]).toEqual([0, 136, 56]);
    // 걸음을 2의 32제곱으로 센 정수로 버리므로 4칸째도 아직 셋째 화소다.
    expect([0, 1, 2, 3, 4].map((x) => at(0.375, x, 0))).toEqual([0, 40, 80, 120, 40]);
    // 0.75는 원본을 쓴다.
    expect([0, 1, 2, 3, 4].map((x) => at(0.75, x, 0))).toEqual([0, 0, 40, 40, 80]);
  });

  it("늘려 걸면 이웃한 네 화소를 곧게 섞고, 끝에서는 처음과 섞는다", () => {
    const two = textureOf(2, 2, (x, y) => x * 200 + y * 40);
    const at = (x: number, y: number): number => alphaAt(two, { TextureScale: 4 }, x, y);
    expect([0, 1, 2, 3, 4, 5, 6].map((x) => at(x, 0))).toEqual([0, 50, 100, 150, 200, 150, 100]);
    expect([0, 2, 4, 6].map((y) => at(0, y))).toEqual([0, 20, 40, 20]);
    expect(at(2, 2)).toBe(120);
    // 1보다 조금만 커도 섞는다. 한 걸음은 2/3화소이고, 섞는 몫은 1/256 단위로 버린다: 200 × 170/256, 200 × 171/256.
    expect([0, 1, 2, 3].map((x) => alphaAt(two, { TextureScale: 1.5 }, x, 0))).toEqual([0, 132, 133, 0]);
  });

  it("각도만큼 돌리고, 1도 사이는 곧게 잇는다", () => {
    const at = (TextureRotate: number, x: number, y: number): number => alphaAt(map, { TextureScale: 1, TextureRotate }, x, y);
    // 90도: 질감의 가로가 아래로 간다. (x, y)에는 질감의 (y, −x)가 놓인다.
    expect([at(90, 0, 3), at(90, -2, 5), at(180, -3, -2)]).toEqual([45, 77, 47]);
    expect(at(360, 5, 3)).toBe(78);
    const random = seededRandom(8);
    for (let round = 0; round < 100; round += 1) {
      const [degrees, x, y] = [Math.floor(random() * 360), Math.floor(random() * 200), Math.floor(random() * 200)];
      const [cos, sin] = [Math.cos((degrees * Math.PI) / 180), Math.sin((degrees * Math.PI) / 180)];
      const [u, v] = [x * cos + y * sin, y * cos - x * sin];
      // 경계에 가까운 자리는 고정 소수점의 버림에 따라 갈린다.
      if ([u, v].some((value) => Math.abs(value - Math.round(value)) < 0.001)) continue;
      expect(at(degrees, x, y)).toBe((((Math.floor(u) % 16) + 16) % 16) * 15 + (((Math.floor(v) % 8) + 8) % 8));
    }
  });
});
