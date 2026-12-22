/**
 * `.clip` 획의 폭 있는 선을 페이지 좌표로 옮기고 Studio 펜 획으로 만든다.
 *
 * 게이트웨이의 `clipVectorStrokeLine`은 선을 따라 보이는 폭과 진하기를 준다. Studio 펜 획은 폭이 점마다 다를 수 있지만 진하기는 획 하나에 하나뿐이라,
 * 획의 진하기는 칠한 양의 평균으로 하고, 가는 선에서는 자리마다 다른 진하기를 폭으로 바꿔 싣는다. 화면에서 두 화소보다 가는 선은 폭과 진하기가 구별되지
 * 않으므로 칠하는 양이 같으면 같아 보인다.
 *
 * 획은 캡슐 윤곽(`croquis-capsule-v1`)으로 그린다. 이웃한 두 점의 원을 감싸는 모양을 채우므로 폭이 필압과 정확히 같고, 한 화소보다 가는 선도 연해지지
 * 않는다. 점을 찍는 펜은 간격이 0.5px 아래로 내려가지 않아 그런 선이 연해진다.
 */
import type { ClipVectorStrokeLine } from "../../../../../../packages/studio-format-gateway/src/chunked-sqlite-vector-stroke";
import { STUDIO_INK_PRESSURE_MODEL_LINEAR_RESIDUAL_PATH_V3 } from "../brush/studio-ink-pressure-model";
import type { DrawEl } from "../studio-element-model";
import { STUDIO_CROQUIS_CAPSULE_PEN_PROGRAMS } from "./croquis-capsule-pen";
import {
  STUDIO_CROQUIS_CAPSULE_OUTLINE_PACKAGE_ALGORITHM,
  STUDIO_CROQUIS_CAPSULE_OUTLINE_STROKE_ENGINE,
  STUDIO_OUTLINE_STROKE_ADAPTER_VERSION,
  STUDIO_OUTLINE_STROKE_CONTRACT_KIND,
  STUDIO_OUTLINE_STROKE_CONTRACT_VERSION,
  type StudioOutlineStrokeContractV1,
} from "./outline-stroke-contract";

/** 레이어의 좌표(캔버스 px)를 페이지 좌표로 옮기는 방법. */
export interface ClipPagePlacement {
  /** 캔버스 1px의 페이지 크기. */
  readonly scale: number;
  /** 레이어 오프셋(캔버스 px). */
  readonly offsetX: number;
  readonly offsetY: number;
}

/** 폭이 있는 선(페이지 px). 이웃한 두 꼭짓점의 원을 감싸는 모양이 이어진다. */
export interface ClipInk {
  readonly x: readonly number[];
  readonly y: readonly number[];
  /** 폭의 절반. */
  readonly radius: readonly number[];
}

/** 진하기가 하나인 선. */
export interface ClipInkStroke {
  readonly ink: ClipInk;
  /** 선 전체의 진하기(0~1). */
  readonly density: number;
}

/** 이보다 진하면 다 채운 것으로 본다. */
const SOLID_DENSITY = 0.95;
/** 폭이 이보다 가늘면 진하기의 차이를 모두 폭으로 바꾼다(페이지 px). */
const FINE_WIDTH = 1.5;
/** 폭이 이보다 굵으면 진하기의 차이를 폭으로 바꾸지 않는다(페이지 px). */
const BROAD_WIDTH = 4;
/** 가장 굵은 자리의 반지름이 이보다 작은 선은 보이지 않는다(페이지 px). */
export const CLIP_INK_MIN_RADIUS = 0.02;
/** 잘린 조각이 이보다 가늘거나 작으면 버린다(페이지 px, px²). */
const MIN_PIECE_RADIUS = 0.1;
const MIN_PIECE_AREA = 0.1;
/** 옮긴 선이 원래 자리에서 벗어나도 되는 거리(페이지 px). 곡선을 나눌 때와 꼭짓점을 뺄 때에 같이 쓴다. */
export const CLIP_PAGE_TOLERANCE = 0.05;
/** 옮긴 선의 폭이 달라져도 되는 비율과 그 한도(페이지 px). */
const RADIUS_TOLERANCE = 0.05;
const MIN_RADIUS_TOLERANCE = 0.01;
/** 한 번에 줄이는 꼭짓점의 수. 가장 나쁜 모양에서도 계산이 이 수에 비례해 늘게 한다. */
const SIMPLIFY_WINDOW = 1024;

/** 레이어 좌표의 꺾은선을 페이지 좌표의 폭 없는 선으로 옮긴다. */
export function clipPagePath(line: { readonly x: ArrayLike<number>; readonly y: ArrayLike<number> }, { scale, offsetX, offsetY }: ClipPagePlacement): ClipInk {
  return {
    x: Array.from(line.x, (value) => (value + offsetX) * scale),
    y: Array.from(line.y, (value) => (value + offsetY) * scale),
    radius: new Array<number>(line.x.length).fill(0),
  };
}

/** 칠한 양으로 무게를 준 진하기의 평균. */
function meanDensity({ x, y, radius, density }: ClipVectorStrokeLine): number {
  let ink = 0;
  let weighted = 0;
  for (let index = 1; index < x.length; index += 1) {
    const length = Math.hypot(x[index]! - x[index - 1]!, y[index]! - y[index - 1]!);
    for (const at of [index - 1, index]) {
      const paint = length * radius[at]! * density[at]!;
      ink += paint;
      weighted += paint * density[at]!;
    }
  }
  return ink > 0 ? weighted / ink : density.reduce((widest, value) => Math.max(widest, value), 0);
}

/**
 * 진하기를 바꾼 만큼 고친 반지름(페이지 px). `ratio`는 원래 진하기를 새 진하기로 나눈 값이다. 가는 선은 폭과 진하기가 구별되지 않아 칠하는 양을 맞추고,
 * 굵은 선은 폭을 그대로 둔다.
 */
export function clipInkRadiusAtDensity(radius: number, ratio: number): number {
  const share = Math.min(1, Math.max(0, (BROAD_WIDTH - 2 * radius) / (BROAD_WIDTH - FINE_WIDTH)));
  return radius * ratio ** share;
}

/** 선을 페이지 좌표로 옮긴다. 보이지 않는 선이면 null이다. */
export function clipInkStroke(line: ClipVectorStrokeLine, placement: ClipPagePlacement): ClipInkStroke | null {
  const mean = meanDensity(line);
  const density = mean >= SOLID_DENSITY ? 1 : mean;
  if (!(density > 0)) return null;
  let widest = 0;
  const radius = Array.from(line.radius, (value, index) => {
    const fitted = clipInkRadiusAtDensity(value * placement.scale, line.density[index]! / density);
    widest = Math.max(widest, fitted);
    return fitted;
  });
  return widest >= CLIP_INK_MIN_RADIUS ? { ink: { ...clipPagePath(line, placement), radius }, density } : null;
}

export interface ClipInkBounds {
  readonly left: number;
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
  /** 가장 굵은 자리의 반지름. */
  readonly widest: number;
}

export function clipInkBounds({ x, y, radius }: ClipInk): ClipInkBounds {
  let left = Infinity;
  let top = Infinity;
  let right = -Infinity;
  let bottom = -Infinity;
  let widest = 0;
  for (let index = 0; index < x.length; index += 1) {
    const own = radius[index]!;
    left = Math.min(left, x[index]! - own);
    top = Math.min(top, y[index]! - own);
    right = Math.max(right, x[index]! + own);
    bottom = Math.max(bottom, y[index]! + own);
    widest = Math.max(widest, own);
  }
  return { left, top, right, bottom, widest };
}

/** 지우개나 마스크로 잘린 조각이 눈에 보이는 크기인지. `widestBefore`는 자르기 전 선의 가장 굵은 반지름이다. */
export function isClipInkPieceVisible({ x, y, radius }: ClipInk, widestBefore: number): boolean {
  const widest = radius.reduce((most, value) => Math.max(most, value), 0);
  if (widest < Math.max(CLIP_INK_MIN_RADIUS, Math.min(MIN_PIECE_RADIUS, widestBefore / 4))) return false;
  let length = 2 * widest;
  for (let index = 1; index < x.length; index += 1) length += Math.hypot(x[index]! - x[index - 1]!, y[index]! - y[index - 1]!);
  return length * 2 * widest >= MIN_PIECE_AREA;
}

/** 꼭짓점 `from`과 `to`를 곧게 이은 선에서 `index`가 벗어난 정도(1이면 한도다). `tolerance`는 자리가 벗어나도 되는 거리다. */
function deviation({ x, y, radius }: ClipInk, from: number, to: number, index: number, tolerance: number): number {
  const dx = x[to]! - x[from]!;
  const dy = y[to]! - y[from]!;
  const square = dx * dx + dy * dy;
  const share = square > 0 ? Math.min(1, Math.max(0, ((x[index]! - x[from]!) * dx + (y[index]! - y[from]!) * dy) / square)) : 0;
  const away = Math.hypot(x[index]! - x[from]! - dx * share, y[index]! - y[from]! - dy * share);
  const own = radius[index]!;
  const change = Math.abs(own - radius[from]! - (radius[to]! - radius[from]!) * share);
  const allowed = Math.min(CLIP_PAGE_TOLERANCE, Math.max(MIN_RADIUS_TOLERANCE, own * RADIUS_TOLERANCE));
  return Math.max(away / tolerance, change / allowed);
}

/** 자리와 폭이 거의 곧게 이어지는 꼭짓점을 뺀다(Douglas–Peucker). 양 끝은 그대로 둔다. */
export function simplifyClipInk(ink: ClipInk, tolerance: number = CLIP_PAGE_TOLERANCE): ClipInk {
  const last = ink.x.length - 1;
  if (last < 2) return ink;
  const kept = new Uint8Array(last + 1);
  const spans: (readonly [number, number])[] = [];
  for (let from = 0; from < last; from += SIMPLIFY_WINDOW) spans.push([from, Math.min(last, from + SIMPLIFY_WINDOW)]);
  for (let span = spans.pop(); span !== undefined; span = spans.pop()) {
    const [from, to] = span;
    kept[from] = 1;
    kept[to] = 1;
    let farthest = 0;
    let worst = 1;
    for (let index = from + 1; index < to; index += 1) {
      const off = deviation(ink, from, to, index, tolerance);
      if (off > worst) {
        worst = off;
        farthest = index;
      }
    }
    if (farthest > 0) spans.push([from, farthest], [farthest, to]);
  }
  const keep = (values: readonly number[]): number[] => values.filter((_value, index) => kept[index] === 1);
  return { x: keep(ink.x), y: keep(ink.y), radius: keep(ink.radius) };
}

const CAPSULE = STUDIO_CROQUIS_CAPSULE_PEN_PROGRAMS["croquis-capsule-v1"];

/** 가져온 획이 함께 쓰는 윤곽 규약. 폭은 필압 × 획의 굵기다. */
const CLIP_INK_OUTLINE: StudioOutlineStrokeContractV1 = Object.freeze({
  kind: STUDIO_OUTLINE_STROKE_CONTRACT_KIND,
  version: STUDIO_OUTLINE_STROKE_CONTRACT_VERSION,
  engine: STUDIO_CROQUIS_CAPSULE_OUTLINE_STROKE_ENGINE,
  adapterVersion: STUDIO_OUTLINE_STROKE_ADAPTER_VERSION,
  packageAlgorithm: STUDIO_CROQUIS_CAPSULE_OUTLINE_PACKAGE_ALGORITHM,
  pressureSource: "recorded",
  profile: Object.freeze({
    id: CAPSULE.id,
    diameterScale: 1,
    arcTolerancePx: CAPSULE.arcTolerancePx,
    pulledStringLengthPx: CAPSULE.pulledStringLengthPx,
  }),
});

const roundTo = (value: number, steps: number): number => Math.round(value * steps) / steps;

/** 선 하나를 펜 획의 칸으로 만든다. 굵기는 Studio 렌더러의 하한인 1 이상이고, 그보다 가는 선은 필압으로 적는다. */
export function clipInkDrawFields(
  ink: ClipInk,
): Pick<DrawEl, "type" | "mode" | "points" | "strokeWidth" | "pressures" | "pressureModel" | "outlineStroke"> {
  const strokeWidth = Math.max(1, Math.ceil(ink.radius.reduce((widest, value) => Math.max(widest, value), 0) * 200) / 100);
  const points: number[] = [];
  const pressures: number[] = [];
  for (let index = 0; index < ink.x.length; index += 1) {
    let x = roundTo(ink.x[index]!, 100);
    const y = roundTo(ink.y[index]!, 100);
    const pressure = Math.min(1, roundTo((2 * ink.radius[index]!) / strokeWidth, 10_000));
    const last = pressures.length - 1;
    if (last >= 0 && points[2 * last] === x && points[2 * last + 1] === y) {
      if (pressures[last] === pressure) continue;
      // 한자리에서 폭이 바뀌는 곳이다. 자리가 같은 점은 그릴 때 굵은 쪽 하나로 합쳐져 앞 구간까지 굵어지므로 한 눈금 비켜 둔다.
      x = roundTo(x + 0.01, 100);
    }
    points.push(x, y);
    pressures.push(pressure);
  }
  if (pressures.length === 1) {
    // 점 하나는 같은 자리의 두 점으로 적는다. 점이 하나뿐인 획은 고치기·동기화에서 다루지 않는 곳이 있다.
    points.push(points[0]!, points[1]!);
    pressures.push(pressures[0]!);
  }
  return {
    type: "draw",
    mode: "pen",
    points,
    strokeWidth,
    pressures,
    pressureModel: STUDIO_INK_PRESSURE_MODEL_LINEAR_RESIDUAL_PATH_V3,
    outlineStroke: CLIP_INK_OUTLINE,
  };
}
