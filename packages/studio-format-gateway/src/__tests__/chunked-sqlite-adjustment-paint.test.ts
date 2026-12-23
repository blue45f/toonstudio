import { describe, expect, it } from "vitest";

import { clipBrightnessContrastLevels, clipColorBalanceLevels, clipToneCurveTable, clipToneLevels, type ClipToneLevels } from "../chunked-sqlite-adjustment-paint";
import { clipGradientMapColors, createClipFillPainter } from "../chunked-sqlite-gradient-paint";

import type { ClipGradientStop } from "../chunked-sqlite-document-types";

const FULL = 65_535;
const NEUTRAL = { r: 0, g: 0, b: 0 };
const INPUTS = Array.from({ length: 256 }, (_, input) => input);

/** 레벨 한 벌을 입력 0~255에 적용한 값. */
const apply = ({ black, white, exponent, outBlack, outWhite }: ClipToneLevels, input: number): number => {
  const share = Math.min(1, Math.max(0, (input - black) / (white - black)));
  return outBlack + share ** exponent * (outWhite - outBlack);
};
const rounded = (levels: ClipToneLevels): Record<string, number> =>
  Object.fromEntries(Object.entries(levels).map(([key, value]) => [key, Math.round(value * 1000) / 1000]));
/** 16비트로 저장된 값의 세 번째 자리까지. */
const level = (value: number): number => Math.round((value / 257) * 1000) / 1000;
/** 두 계산이 가장 많이 어긋난 크기. */
const worst = (mine: (input: number) => number, theirs: (input: number) => number): number => Math.max(...INPUTS.map((input) => Math.abs(mine(input) - theirs(input))));

describe("clipToneLevels", () => {
  it("감마점은 결과가 한가운데가 되는 입력의 자리다", () => {
    const levels = clipToneLevels({ inputBlack: 0, gamma: 16_384, inputWhite: FULL, outputBlack: 0, outputWhite: FULL });
    expect(levels.exponent).toBeCloseTo(0.5, 4);
    expect(apply(levels, 16_384 / 257)).toBeCloseTo(127.5, 1);
    // 표본에 있는 설정: 가운데보다 밝은 곳에 감마점이 있어 그림이 어두워진다.
    const darker = clipToneLevels({ inputBlack: 8548, gamma: 41_186, inputWhite: FULL, outputBlack: 0, outputWhite: FULL });
    expect(rounded(darker)).toEqual({ black: 33.261, white: 255, exponent: 1.244, outBlack: 0, outWhite: 255 });
    expect(apply(darker, 41_186 / 257)).toBeCloseTo(127.5, 1);
  });

  it("출력의 끝을 옮기고 뒤집는다", () => {
    const levels = clipToneLevels({ inputBlack: 0, gamma: 32_767, inputWhite: FULL, outputBlack: FULL, outputWhite: 25_700 });
    expect(rounded(levels)).toEqual({ black: 0, white: 255, exponent: 1, outBlack: 255, outWhite: 100 });
  });

  it("감마점이 검정점이나 흰색점에 있거나 그 밖이면 굽히지 않는다", () => {
    const exponents = [0, 1000, 5000, 60_000, 65_000].map((gamma) => clipToneLevels({ inputBlack: 5000, gamma, inputWhite: 60_000, outputBlack: 0, outputWhite: FULL }).exponent);
    expect(exponents).toEqual([1, 1, 1, 1, 1]);
  });

  it("지수는 1/4096보다 작아지거나 16보다 커지지 않는다", () => {
    const exponent = (gamma: number, inputBlack = 0): number => clipToneLevels({ inputBlack, gamma, inputWhite: FULL, outputBlack: 0, outputWhite: FULL }).exponent;
    expect(exponent(65_534)).toBeCloseTo(16, 2);
    expect(exponent(1)).toBeCloseTo(Math.log(0.5) / Math.log(1 / FULL), 9);
  });

  it("검정점과 흰색점이 8비트 한 단계보다 가까우면 흰색점부터 한 번에 바뀐다", () => {
    const step = (inputBlack: number, inputWhite: number): readonly number[] => {
      const levels = clipToneLevels({ inputBlack, gamma: 0, inputWhite, outputBlack: 0, outputWhite: FULL });
      return [levels.black, levels.white];
    };
    expect(step(32_767, 32_768)).toEqual([127, 128]);
    expect(step(30_000, 20_000)).toEqual([77, 78]);
    expect(step(257 * 9, 257 * 9)).toEqual([8, 9]);
    expect(step(0, 0)).toEqual([0, 1]);
    expect(step(257, 514)).toEqual([1, 2]);
  });
});

describe("clipBrightnessContrastLevels", () => {
  /** 두 보정을 차례로 적용하고 그때마다 0~65535로 자르는 식. */
  const twoSteps = (brightness: number, contrast: number) => (input: number): number => {
    const cut = (value: number): number => Math.min(FULL, Math.max(0, value));
    const lift = (value: number): number => cut(value + (brightness * 32_767) / 127);
    const squeeze = (contrast * 32_767) / 100;
    const spread = (value: number): number => cut(contrast > 0 ? ((value - squeeze) * FULL) / (FULL - 2 * squeeze) : -squeeze + (value * (FULL + 2 * squeeze)) / FULL);
    const value = input * 257;
    return (contrast < 0 ? lift(spread(value)) : spread(lift(value))) / 257;
  };

  it.each([[0, 0], [40, 0], [-40, 0], [0, 30], [0, -30], [40, 30], [-40, 30], [40, -30], [-40, -30], [127, 80], [-127, 80], [127, -80], [-100, -100], [100, 90]] as const)("밝기 %i, 대비 %i를 레벨 한 벌로 합친다", (brightness, contrast) => {
    const levels = clipBrightnessContrastLevels(brightness, contrast);
    expect(worst((input) => apply(levels, input), twoSteps(brightness, contrast))).toBeLessThan(0.01);
    expect(levels.exponent).toBeCloseTo(1, 9);
    // 선이 그림의 끝에 닿는 자리에서 잘라, 네 값이 모두 0~255 안에 있다.
    const { black, white, outBlack, outWhite } = levels;
    for (const value of [black, white, outBlack, outWhite]) expect(value).toSatisfy((edge: number) => edge >= -1e-9 && edge <= 255 + 1e-9);
  });

  it("대비를 끝까지 올리면 한가운데에서 둘로 갈린다", () => {
    expect(rounded(clipBrightnessContrastLevels(0, 100))).toEqual({ black: 127, white: 128, exponent: 1, outBlack: 0, outWhite: 255 });
  });

  it("밝기는 127, 대비는 100까지다", () => {
    expect(clipBrightnessContrastLevels(300, 0)).toEqual(clipBrightnessContrastLevels(127, 0));
    expect(clipBrightnessContrastLevels(-300, 0)).toEqual(clipBrightnessContrastLevels(-127, 0));
    expect(clipBrightnessContrastLevels(0, 300)).toEqual(clipBrightnessContrastLevels(0, 100));
    expect(clipBrightnessContrastLevels(0, -300)).toEqual(clipBrightnessContrastLevels(0, -100));
  });
});

describe("clipColorBalanceLevels", () => {
  const balance = (partial: Partial<Parameters<typeof clipColorBalanceLevels>[0]>) =>
    clipColorBalanceLevels({ kind: "color-balance", preserveLuminosity: false, shadows: NEUTRAL, midtones: NEUTRAL, highlights: NEUTRAL, ...partial }).map(rounded);
  /** 결과가 한가운데가 되는 자리가 `middle`일 때의 지수. */
  const bend = (middle: number): number => Math.round((Math.log(0.5) / Math.log(middle)) * 1000) / 1000;
  const same = { black: 0, white: 255, exponent: 1, outBlack: 0, outWhite: 255 };

  it("값이 모두 0이면 그대로다", () => {
    expect(balance({})).toEqual([same, same, same]);
    expect(balance({ preserveLuminosity: true })).toEqual([same, same, same]);
  });

  it("값이 크면 그 채널이 밝아진다. 밝은 영역은 흰색점을, 그림자는 검정점을 안으로 당긴다", () => {
    expect(balance({ midtones: { r: 50, g: 0, b: -50 } })).toEqual([{ ...same, exponent: bend(0.4) }, same, { ...same, exponent: bend(0.6) }]);
    expect(balance({ highlights: { r: 50, g: -50, b: 0 } })).toEqual([{ ...same, white: level(FULL - 12_240), exponent: bend(0.44) }, { ...same, exponent: bend(0.54) }, same]);
    expect(balance({ shadows: { r: 50, g: -50, b: 0 } })).toEqual([{ ...same, exponent: bend(0.46) }, { ...same, black: level(12_240), exponent: bend(0.56) }, same]);
  });

  it("밝기를 유지하면 다른 두 채널과의 차이만 본다", () => {
    const all = { r: 40, g: 40, b: 40 };
    expect(balance({ preserveLuminosity: true, shadows: all, midtones: all, highlights: all })).toEqual([same, same, same]);
    // 표본에 있는 설정.
    const [red, green, blue] = balance({ preserveLuminosity: true, shadows: { r: -25, g: 2, b: 7 }, midtones: { r: 10, g: 2, b: 9 }, highlights: { r: 9, g: -1, b: -7 } });
    expect(red).toEqual({ ...same, black: level(255 * 32), white: level(FULL - 255 * 16), exponent: bend(0.5 - 0.000_75 * 9) });
    expect(green).toEqual({ ...same, black: level(255 * 5), white: level(FULL - 255 * 6), exponent: bend(0.5 + 0.000_75 * 15) });
    expect(blue).toEqual({ ...same, exponent: bend(0.5 - 0.000_75 * 6) });
  });
});

describe("clipToneCurveTable", () => {
  const LINE = [{ x: 0, y: 0 }, { x: FULL, y: FULL }];

  it("점이 하나 이하면 그대로 두고, 둘이면 곧은 선이다", () => {
    expect([...clipToneCurveTable([])]).toEqual(INPUTS);
    expect([...clipToneCurveTable([{ x: 10, y: 60_000 }])]).toEqual(INPUTS);
    expect([...clipToneCurveTable(LINE)]).toEqual(INPUTS);
    expect([0, 128, 255].map((input) => clipToneCurveTable([{ x: 0, y: FULL }, { x: FULL, y: 0 }])[input])).toEqual([255, 127, 0]);
  });

  /** 양 끝을 잇고 `inner`를 조종점으로 하는 2차 베지에 곡선이 `x`에서 갖는 높이. */
  const bezierHeight = (inner: { readonly x: number; readonly y: number }, x: number): number => {
    const along = (share: number, control: number): number => 2 * share * (1 - share) * control + share * share * FULL;
    let [low, high] = [0, 1];
    for (let turn = 0; turn < 50; turn += 1) {
      const middle = (low + high) / 2;
      if (along(middle, inner.x) < x) low = middle;
      else high = middle;
    }
    return along(low, inner.y);
  };

  // 둘째는 표본에 있는 커브다.
  it.each([[32_768, 49_152], [34_695, 30_069], [5000, 60_000], [60_000, 5000]])("점이 셋이면 가운데 점 (%i, %i)을 지나지 않고 조종점으로 삼는 곡선이다", (x, y) => {
    const table = clipToneCurveTable([LINE[0]!, { x, y }, LINE[1]!]);
    // 표는 소수를 버린 값이고, 곡선을 32조각의 곧은 선으로 이으므로 가파른 곳에서는 조금 더 벌어진다.
    expect(worst((input) => table[input]!, (input) => bezierHeight({ x, y }, input * 257) / 256 - 0.5)).toBeLessThan(0.85);
    expect(Math.abs(table[Math.round(x / 257)]! - y / 257)).toBeGreaterThan(5);
    expect([table[0], table[255]]).toEqual([0, 255]);
  });

  it("점이 넷이면 이웃한 안쪽 점의 한가운데를 지난다", () => {
    const inner = [{ x: 20_000, y: 40_000 }, { x: 40_000, y: 10_000 }];
    const table = clipToneCurveTable([LINE[0]!, ...inner, LINE[1]!]);
    expect(Math.abs(table[Math.round(30_000 / 257)]! - 25_000 / 257)).toBeLessThan(1.5);
  });

  it("첫 점과 마지막 점 사이를 전체로 펴서 본다", () => {
    const table = clipToneCurveTable([{ x: 20_000, y: 0 }, { x: 40_000, y: FULL }]);
    expect([table[0], table[128], table[255]]).toEqual([0, 128, 255]);
  });
});

describe("clipGradientMapColors", () => {
  const stop = (position: number, value: number, alpha = 255): ClipGradientStop =>
    ({ color: { r: value, g: 255 - value, b: 7, a: alpha }, flags: 0x10, position, positionRaw: position * 32_768, curve: [] });

  it("밝기 0~255에 놓는 색 256개를 만든다", () => {
    const colors = clipGradientMapColors({ stops: [stop(0, 0), stop(1, 255)], blendMethod: 0, luminanceCorrection: 0 });
    expect(colors).toHaveLength(1024);
    expect([0, 100, 255].map((index) => [...colors.subarray(index * 4, index * 4 + 3)])).toEqual([[0, 255, 7], [100, 155, 7], [255, 0, 7]]);
  });

  it("설정에 그라데이션이 없으면 채움 레이어와 같은 CSP의 기본 그라데이션이다", () => {
    const fill = createClipFillPainter({ version: 2, stops: null, blendMethod: null, luminanceCorrection: null, shape: null, solidFill: null, dither: false }, { x: 0, y: 0 });
    const count = fill.colors.length / 4 - 1;
    const colors = clipGradientMapColors(null);
    const wanted = [0, 85, 170, 255].map((index) => [...fill.colors.subarray((index / 255) * count * 4, (index / 255) * count * 4 + 4)]);
    expect([0, 85, 170, 255].map((index) => [...colors.subarray(index * 4, index * 4 + 4)])).toEqual(wanted);
    expect([wanted[0], wanted[3]]).toEqual([[0, 0, 0, 255], [255, 255, 255, 255]]);
  });
});
