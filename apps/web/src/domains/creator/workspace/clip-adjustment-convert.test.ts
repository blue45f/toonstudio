import { describe, expect, it } from "vitest";

import { clipToneCurveTable } from "../../../../../../packages/studio-format-gateway/src/chunked-sqlite-adjustment-paint";
import type { ClipAdjustmentParameters, ClipGradientStop } from "../../../../../../packages/studio-format-gateway/src/chunked-sqlite-document-types";
import { clipGradientMapColors } from "../../../../../../packages/studio-format-gateway/src/chunked-sqlite-gradient-paint";
import { applyAdjustmentKindPixels } from "../layer/studio-adjustment-composite-executor";

import { convertClipAdjustment, type StudioClipConvertedAdjustment } from "./clip-adjustment-convert";

type Rgb = readonly [number, number, number];

const FULL = 65_535;
const NEUTRAL = { r: 0, g: 0, b: 0 };
const PLAIN = { inputBlack: 0, gamma: 0x7fff, inputWhite: FULL, outputBlack: 0, outputWhite: FULL };
const LINE = [{ x: 0, y: 0 }, { x: FULL, y: FULL }];
const GRAYS: readonly Rgb[] = Array.from({ length: 256 }, (_, value) => [value, value, value] as const);

function convert(parameters: ClipAdjustmentParameters): StudioClipConvertedAdjustment {
  const result = convertClipAdjustment(parameters);
  if (result.status !== "converted") throw new Error(result.reason);
  return result.adjustment;
}

/** 변환한 보정을 Studio의 실행기로 색에 적용한 결과. */
function shown(parameters: ClipAdjustmentParameters, colors: readonly Rgb[]): readonly Rgb[] {
  const { kind, parameters: values } = convert(parameters);
  const image = { data: new Uint8ClampedArray(colors.flatMap((color) => [...color, 255])), width: colors.length, height: 1 };
  expect(applyAdjustmentKindPixels(image, kind, values)).toBe(true);
  return colors.map((_color, index) => [image.data[index * 4]!, image.data[index * 4 + 1]!, image.data[index * 4 + 2]!]);
}

const shownColor = (parameters: ClipAdjustmentParameters, color: Rgb): Rgb => shown(parameters, [color])[0]!;

/** 회색 256개의 결과가 `wanted`와 가장 많이 어긋난 크기. */
const worst = (parameters: ClipAdjustmentParameters, wanted: (value: number) => Rgb): number =>
  Math.max(...shown(parameters, GRAYS).flatMap((color, value) => color.map((channel, index) => Math.abs(channel - wanted(value)[index]!))));
const gray = (value: number): Rgb => [value, value, value];

describe("convertClipAdjustment: 레벨로 옮기는 보정", () => {
  it.each([[40, 0], [-40, 0], [0, 50], [0, -50], [60, 25], [-60, 25], [60, -25], [-60, -25], [0, 90], [-20, 100]] as const)("밝기 %i, 대비 %i는 CSP의 선과 같다", (brightness, contrast) => {
    const parameters = { kind: "brightness-contrast", brightness, contrast } as const;
    const lift = (value: number): number => Math.min(255, Math.max(0, value + (brightness * 127.5) / 127));
    const spread = (value: number): number => Math.min(255, Math.max(0, contrast < 0 ? 127.5 + (value - 127.5) * (1 + contrast / 100) : 127.5 + (value - 127.5) / Math.max(1e-9, 1 - contrast / 100)));
    expect(worst(parameters, (value) => gray(contrast < 0 ? lift(spread(value)) : spread(lift(value))))).toBeLessThanOrEqual(1);
    expect(convert(parameters)).toMatchObject({ kind: "levels", notes: ["밝기·대비는 결과가 같은 레벨 보정으로 가져왔어요."] });
  });

  it("레벨의 감마점은 한가운데 밝기가 되는 자리라, 밝은 쪽에 있으면 그림이 어두워진다", () => {
    const parameters = { kind: "levels", channels: [{ ...PLAIN, inputBlack: 8548, gamma: 41_186 }, PLAIN, PLAIN, PLAIN] } as const;
    expect(shownColor(parameters, gray(160))).toEqual(gray(127));
    expect(convert(parameters)).toEqual({ kind: "levels", parameters: { rgbShadowInput: 33.26, rgbMidtoneInput: 0.804, rgbHighlightInput: 255, rgbShadowOutput: 0, rgbHighlightOutput: 255 }, notes: [] });
  });

  it("레벨의 1·2·3번 기록은 빨강·초록·파랑이고, 마스터보다 먼저 거친다", () => {
    const parameters = { kind: "levels", channels: [{ ...PLAIN, outputWhite: 25_700 }, { ...PLAIN, inputWhite: 25_700 }, { ...PLAIN, outputBlack: FULL, outputWhite: 0 }, PLAIN] } as const;
    expect(shownColor(parameters, [50, 0, 255])).toEqual([50, 100, 100]);
    expect(Object.keys(convert(parameters).parameters).filter((key) => key.startsWith("blue"))).toEqual([]);
  });

  it("그림을 바꾸지 않는 채널은 적지 않는다", () => {
    const named = (channels: readonly (typeof PLAIN)[]) => Object.keys(convert({ kind: "levels", channels }).parameters).map((key) => key.replace(/(?:Shadow|Midtone|Highlight).*$/u, ""));
    expect(new Set(named([PLAIN, { ...PLAIN, inputWhite: 25_700 }, PLAIN, PLAIN]))).toEqual(new Set(["red"]));
    expect(named([PLAIN, PLAIN, PLAIN, PLAIN])).toEqual([]);
  });

  it("감마가 Studio 범위를 넘으면 줄이고 알린다", () => {
    const levels = (gamma: number) => convert({ kind: "levels", channels: [{ ...PLAIN, gamma }, PLAIN, PLAIN, PLAIN] });
    expect(levels(1)).toMatchObject({ parameters: { rgbMidtoneInput: 9.9 }, notes: [expect.stringContaining("감마 0.1~9.9")] });
    expect(levels(65_500)).toMatchObject({ parameters: { rgbMidtoneInput: 0.1 }, notes: [expect.stringContaining("감마 0.1~9.9")] });
    expect(levels(200).notes).toEqual([]);
  });

  it("컬러 밸런스는 값을 올린 채널을 밝힌다", () => {
    const parameters = { kind: "color-balance", preserveLuminosity: false, shadows: NEUTRAL, midtones: { r: 50, g: 0, b: -50 }, highlights: NEUTRAL } as const;
    const bent = (value: number, middle: number): number => 255 * (value / 255) ** (Math.log(0.5) / Math.log(middle));
    expect(worst(parameters, (value) => [bent(value, 0.4), value, bent(value, 0.6)])).toBeLessThanOrEqual(1);
    expect(shownColor(parameters, gray(128))[0]).toBeGreaterThan(140);
    expect(convert(parameters)).toMatchObject({ kind: "levels", notes: ["컬러 밸런스는 결과가 같은 채널별 레벨 보정으로 가져왔어요."] });
    expect(convert({ ...parameters, midtones: NEUTRAL }).parameters).toEqual({});
  });
});

describe("convertClipAdjustment: 톤 커브", () => {
  const wave = [0, 9000, 18_000, 27_000, 36_000, 45_000, 54_000, FULL].map((x, index) => ({ x, y: [0, 30_000, 8000, 40_000, 20_000, 60_000, 30_000, FULL][index]! }));

  it.each([
    ["가운데를 내린 커브", [LINE[0]!, { x: 34_695, y: 30_069 }, LINE[1]!]],
    ["점이 다섯인 커브", [LINE[0]!, { x: 25_443, y: 24_415 }, { x: 42_662, y: 40_092 }, { x: 56_026, y: 54_998 }, LINE[1]!]],
    ["뒤집은 커브", [{ x: 0, y: FULL }, { x: 20_000, y: 5000 }, { x: FULL, y: 0 }]],
  ])("%s가 지나는 자리를 점 16개 안에서 적는다", (_name, curve) => {
    const table = clipToneCurveTable(curve);
    const parameters = { kind: "tone-curve", curves: [curve, LINE, LINE, LINE] } as const;
    expect(worst(parameters, (value) => gray(table[value]!))).toBeLessThanOrEqual(1);
    expect(Object.keys(convert(parameters).parameters)).toEqual(["rgbPoints"]);
  });

  it("굽이가 많으면 점이 16개를 넘지 않게 조금 더 어긋난다", () => {
    const parameters = { kind: "tone-curve", curves: [wave, LINE, LINE, LINE] } as const;
    const points = convert(parameters).parameters.rgbPoints;
    expect(Array.isArray(points) && points.length).toBeLessThanOrEqual(32);
    expect(worst(parameters, (value) => gray(clipToneCurveTable(wave)[value]!))).toBeLessThanOrEqual(4);
  });

  it("채널 커브를 먼저, 마스터 커브를 나중에 거친다", () => {
    const flip = [{ x: 0, y: FULL }, { x: FULL, y: 0 }];
    const half = [{ x: 0, y: 0 }, { x: FULL, y: 0x8080 }];
    const parameters = { kind: "tone-curve", curves: [half, flip, LINE, LINE] } as const;
    expect(shownColor(parameters, [255, 255, 0])).toEqual([0, 128, 0]);
    expect(convert(parameters).parameters).toEqual({ rgbPoints: [0, 0, 255, 128], redPoints: [0, 255, 255, 0] });
  });
});

describe("convertClipAdjustment: 색상·채도·명도", () => {
  const hsv = (hue: number, saturation: number, value: number) => ({ kind: "hue-saturation-value", hue, saturation, value }) as const;

  it("채도와 명도는 HSV로 계산한다", () => {
    expect(shownColor(hsv(0, 0, 40), [200, 100, 50])).toEqual([222, 155, 122]);
    expect(shownColor(hsv(0, -100, 0), [200, 100, 50])).toEqual([125, 125, 125]);
  });

  it("색조만 돌리는 보정은 HSL과 결과가 같아 계산 방식을 적지 않는다", () => {
    expect(convert(hsv(120, 0, 0)).parameters).toEqual({ hue: 120, saturation: 0, lightness: 0 });
    expect(shownColor(hsv(120, 0, 0), [200, 100, 50])).toEqual([50, 200, 100]);
  });

  it("색조는 −180~180, 채도와 명도는 −100~100으로 적는다", () => {
    expect(convert(hsv(200, 300, -300)).parameters).toEqual({ hue: -160, saturation: 100, lightness: -100, colorModel: "hsv" });
    expect([180, -180, 360, -190].map((hue) => convert(hsv(hue, 0, 0)).parameters.hue)).toEqual([180, 180, 0, 170]);
  });
});

describe("convertClipAdjustment: 그 밖의 보정", () => {
  const stop = (position: number, [r, g, b]: Rgb): ClipGradientStop => ({ color: { r, g, b, a: 255 }, flags: 0, position, positionRaw: position * 32_768, curve: [] });

  it("그라데이션 맵은 CSP가 섞은 색을 따라간다", () => {
    const smooth = { stops: [stop(0, [20, 0, 80]), stop(0.4, [220, 60, 40]), stop(1, [255, 240, 200])], blendMethod: 1, luminanceCorrection: 3 };
    const sharp = { stops: [stop(0, [0, 0, 0]), stop(0.5, [0, 0, 0]), stop(0.5, [255, 0, 0]), stop(1, [255, 0, 0])], blendMethod: 0, luminanceCorrection: 0 };
    for (const gradient of [smooth, sharp, null]) {
      const colors = clipGradientMapColors(gradient);
      expect(worst({ kind: "gradient-map", gradient }, (value) => [colors[value * 4]!, colors[value * 4 + 1]!, colors[value * 4 + 2]!])).toBeLessThanOrEqual(2);
    }
    const stops = String(convert({ kind: "gradient-map", gradient: smooth }).parameters.stops).split(",");
    expect(stops.length).toBeLessThan(40);
    expect([stops[0], stops.at(-1)]).toEqual(["0:#140050:50", "4096:#fff0c8:50"]);
    expect(String(convert({ kind: "gradient-map", gradient: sharp }).parameters.stops)).toBe("0:#000000:50,2040:#000000:50,2056:#ff0000:50,4096:#ff0000:50");
  });

  it("그레이스케일은 CSP의 밝기 비율로 회색을 만든다", () => {
    const parameters = { kind: "grayscale" } as const;
    expect(shownColor(parameters, [200, 100, 50])).toEqual(gray(124));
    for (const color of [[255, 0, 0], [0, 255, 0], [0, 0, 255]] as const) {
      const light = 0.298_912 * color[0] + 0.586_611 * color[1] + 0.114_478 * color[2];
      expect(Math.abs(shownColor(parameters, color)[0] - light)).toBeLessThan(1.5);
    }
    expect(worst(parameters, gray)).toBe(0);
  });

  it("포스터화는 2~20단계, 2값화의 경계는 1~255다", () => {
    expect([1, 5, 40].map((levels) => convert({ kind: "posterize", levels }).parameters.levels)).toEqual([2, 5, 20]);
    expect([0, 127, 300].map((threshold) => convert({ kind: "threshold", threshold }).parameters.level)).toEqual([1, 127, 255]);
    expect(shown({ kind: "threshold", threshold: 127 }, [gray(126), gray(127)])).toEqual([gray(0), gray(255)]);
    expect(shownColor({ kind: "invert" }, [10, 20, 30])).toEqual([245, 235, 225]);
  });

  it("Studio에 없는 보정은 이유를 돌려준다", () => {
    expect(convertClipAdjustment({ kind: "texture-map" })).toMatchObject({ status: "unsupported" });
    expect(convertClipAdjustment({ kind: "binary-trace", firstValue: 0, mainLine: null, colorLines: [] })).toMatchObject({ status: "unsupported" });
  });
});
