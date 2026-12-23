/**
 * `.clip` 색조 보정 레이어를 Studio 조정 요소로 변환한다.
 *
 * CSP의 식(설계 문서 3.10절)과 같은 그림이 나오도록 Studio 조정의 종류와 값을 고른다. 화소마다의 차이는 1~3단계 안이다. 값은 PSD 조정 변환
 * (`studio-psd-adjustment-import.ts`)과 같은 약속으로 적는다.
 *
 * - 밝기·대비와 컬러 밸런스는 레벨로 옮긴다. CSP의 두 보정은 곧은 선과 레벨이라 결과가 같고, Studio의 같은 이름 보정은 식이 다르다.
 * - 톤 커브는 CSP의 곡선이 지나는 자리를 다시 재서 점으로 적는다. CSP의 점은 곡선을 끌어당길 뿐 곡선이 지나지 않는다.
 * - 그레이스케일은 채널 믹서로 옮긴다. CSP의 밝기 비율을 PSD가 받는 정수로 적는다.
 *
 * 변환할 수 없는 종류는 throw 하지 않고 `unsupported`로 돌려준다 — 가져오기 전체를 막지 않고 리포트 정밀도만 높이는 것이 목적이다.
 */
import {
  clipBrightnessContrastLevels,
  clipColorBalanceLevels,
  clipToneCurveTable,
  clipToneLevels,
  type ClipToneLevels,
} from "../../../../../../packages/studio-format-gateway/src/chunked-sqlite-adjustment-paint";
import type { ClipAdjustmentParameters } from "../../../../../../packages/studio-format-gateway/src/chunked-sqlite-document-types";
import { clipGradientMapColors } from "../../../../../../packages/studio-format-gateway/src/chunked-sqlite-gradient-paint";
import type { StudioAdjustmentKind } from "../filter/studio-adjustment-effect-graph";
import { STUDIO_CURVE_MAX_CONTROL_POINTS } from "./curves";
import { LEVELS_RANGES } from "./levels";

type Parameters = Record<string, number | string | boolean | readonly number[]>;

export interface StudioClipConvertedAdjustment {
  readonly kind: StudioAdjustmentKind;
  readonly parameters: Parameters;
  readonly notes: readonly string[];
}

type Conversion = { readonly status: "converted"; readonly adjustment: StudioClipConvertedAdjustment } | { readonly status: "unsupported"; readonly reason: string };

/** 레벨과 커브의 기록이 놓인 차례. 0번이 마스터다. */
const CHANNELS = ["rgb", "red", "green", "blue"] as const;
/** CSP가 색을 밝기로 바꾸는 비율(29.89 : 58.66 : 11.45)을 정수로 적은 것(%). */
const GRAY_SHARES = { grayFromRed: 30, grayFromGreen: 59, grayFromBlue: 11, grayConstant: 0 } as const;
/** PSD 그라데이션의 위치 눈금. */
const LOCATIONS = 4096;

const limit = (value: number, least: number, most: number): number => Math.min(most, Math.max(least, value));
const round = (value: number, digits: number): number => Math.round(value * 10 ** digits) / 10 ** digits;

/** 여러 값의 줄을 곧은 선으로 이었을 때 어디서도 `tolerance`보다 벗어나지 않게 남길 순번. 첫 줄과 마지막 줄은 늘 남는다. */
function straightRuns(rows: readonly (readonly number[])[], tolerance: number): readonly number[] {
  const isStraight = (from: number, to: number): boolean => {
    const [start, end] = [rows[from]!, rows[to]!];
    for (let at = from + 1; at < to; at += 1) {
      const share = (at - from) / (to - from);
      if (rows[at]!.some((value, index) => Math.abs(value - start[index]! - (end[index]! - start[index]!) * share) > tolerance)) return false;
    }
    return true;
  };
  const kept = [0];
  for (let from = 0; from < rows.length - 1; from = kept.at(-1)!) {
    let to = rows.length - 1;
    while (!isStraight(from, to)) to -= 1;
    kept.push(to);
  }
  return kept;
}

/** 표를 Studio 커브의 점으로 바꾼다. 한 단계까지는 어긋나도 되고, 점의 수가 한도를 넘으면 그 안에 들 때까지 조금씩 더 허락한다. */
function curvePoints(table: Uint8Array): readonly number[] {
  const rows = Array.from(table, (value) => [value]);
  let tolerance = 1;
  let kept = straightRuns(rows, tolerance);
  while (kept.length > STUDIO_CURVE_MAX_CONTROL_POINTS) kept = straightRuns(rows, (tolerance += 0.25));
  return kept.flatMap((input) => [input, table[input]!]);
}

const isPlain = ({ black, white, exponent, outBlack, outWhite }: ClipToneLevels): boolean =>
  black <= 0 && white >= 255 && Math.abs(exponent - 1) < 0.001 && outBlack <= 0 && outWhite >= 255;

/** 채널마다의 레벨을 적는다. 그림을 바꾸지 않는 채널은 뺀다. */
function convertLevels(channels: Readonly<Partial<Record<(typeof CHANNELS)[number], ClipToneLevels | undefined>>>, notes: readonly string[]): Conversion {
  const { min, max } = LEVELS_RANGES.gamma;
  const parameters: Parameters = {};
  let isGammaCut = false;
  for (const name of CHANNELS) {
    const levels = channels[name];
    if (levels === undefined || isPlain(levels)) continue;
    const gamma = limit(1 / levels.exponent, min, max);
    isGammaCut ||= Math.abs(gamma * levels.exponent - 1) > 0.01;
    parameters[`${name}ShadowInput`] = round(levels.black, 2);
    parameters[`${name}MidtoneInput`] = round(gamma, 3);
    parameters[`${name}HighlightInput`] = round(levels.white, 2);
    parameters[`${name}ShadowOutput`] = round(levels.outBlack, 2);
    parameters[`${name}HighlightOutput`] = round(levels.outWhite, 2);
  }
  const cut = isGammaCut ? [`가운데 밝기를 옮긴 정도가 Studio 범위(감마 ${min}~${max})를 넘어 그 안으로 줄였어요.`] : [];
  return { status: "converted", adjustment: { kind: "levels", parameters, notes: [...notes, ...cut] } };
}

export function convertClipAdjustment(parameters: ClipAdjustmentParameters): Conversion {
  const converted = (kind: StudioAdjustmentKind, values: Parameters = {}): Conversion => ({ status: "converted", adjustment: { kind, parameters: values, notes: [] } });
  switch (parameters.kind) {
    case "brightness-contrast":
      return convertLevels({ rgb: clipBrightnessContrastLevels(parameters.brightness, parameters.contrast) }, ["밝기·대비는 결과가 같은 레벨 보정으로 가져왔어요."]);
    case "levels": {
      const [rgb, red, green, blue] = parameters.channels.slice(0, CHANNELS.length).map(clipToneLevels);
      return convertLevels({ rgb, red, green, blue }, []);
    }
    case "color-balance": {
      const [red, green, blue] = clipColorBalanceLevels(parameters);
      return convertLevels({ red, green, blue }, ["컬러 밸런스는 결과가 같은 채널별 레벨 보정으로 가져왔어요."]);
    }
    case "tone-curve": {
      const points = CHANNELS.map((_name, index) => curvePoints(clipToneCurveTable(parameters.curves[index] ?? [])));
      const isStraight = ([, first, , last, ...rest]: readonly number[]): boolean => rest.length === 0 && first === 0 && last === 255;
      return converted("curves", Object.fromEntries(CHANNELS.flatMap((name, index) => (index > 0 && isStraight(points[index]!) ? [] : [[`${name}Points`, points[index]!]]))));
    }
    case "hue-saturation-value": {
      const turn = ((parameters.hue % 360) + 360) % 360;
      const hue = turn > 180 ? turn - 360 : turn;
      const [saturation, lightness] = [limit(parameters.saturation, -100, 100), limit(parameters.value, -100, 100)];
      // 색조만 돌리면 HSL과 HSV의 결과가 같다.
      return converted("hsl", { hue, saturation, lightness, ...(saturation === 0 && lightness === 0 ? {} : { colorModel: "hsv" }) });
    }
    case "invert":
      return converted("invert");
    case "posterize":
      return converted("posterize", { levels: limit(parameters.levels, 2, 20) });
    case "threshold":
      return converted("threshold", { level: limit(parameters.threshold, 1, 255) });
    case "gradient-map": {
      const colors = clipGradientMapColors(parameters.gradient);
      const rows = Array.from({ length: 256 }, (_, index) => [...colors.subarray(index * 4, index * 4 + 3)]);
      const stops = straightRuns(rows, 1).map((index) => `${Math.round((index / 255) * LOCATIONS)}:#${rows[index]!.map((value) => value.toString(16).padStart(2, "0")).join("")}:50`);
      return converted("gradient-map", { stops: stops.join(",") });
    }
    case "grayscale":
      return converted("channel-mixer", { monochrome: true, ...GRAY_SHARES });
    case "texture-map":
      return { status: "unsupported", reason: "텍스처 맵 보정은 Studio 조정으로 바꿀 수 없어요." };
    case "binary-trace":
      return { status: "unsupported", reason: "2값 트레이스 보정은 Studio 조정으로 바꿀 수 없어요." };
  }
}
