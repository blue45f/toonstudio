/**
 * `.clip` 채움 레이어의 색과 자리, 그라데이션 맵의 색을 CSP의 식으로 계산한다. 사실의 출처는 설계 문서 3.12절에 있다(R1). 섞은 색은 제3자 명세 S1의 검증 기록 V6b가 잰
 * 값과 맞춰 보았다.
 *
 * - 단색 채움은 캔버스 전체를 한 색으로 칠한다. 아래는 그라데이션의 규칙이다.
 * - 이웃한 두 스톱 사이의 비율은 앞 스톱의 곡선을 거친다. 앞 스톱에 저장된 곡선이 없으면 CSP의 기본 S자 곡선이다.
 * - 투명한 스톱의 색은 쓰지 않는다. 상대의 색을 그대로 두고 불투명도만 섞는다.
 * - 혼색 방법은 섞는 색 공간이다: 0 sRGB 값 그대로, 1 CSP의 지각적 공간, 2 Oklab, 3 선형 빛. 지각적 공간은 LMS(Hunt–Pointer–Estevez, 백색 D65)를 최대
 *   80nit인 화면의 PQ 곡선으로 편 값이고, 밝기 보정이 RGB를 LMS로 옮기기 전에 감마를 얼마나 풀지 정한다.
 * - 자리는 화소의 왼쪽 위 모서리에서 잰다.
 */
import { evaluateClipBrushGraph } from "./chunked-sqlite-brush";

import type { ClipAdjustmentParameters, ClipGradientStop, ClipLayerGradient } from "./chunked-sqlite-document-types";

/** 스톱의 플래그 가운데 저장된 곡선을 쓰는 비트. */
const STOP_FLAG_CURVE = 0x10;
/** 그라데이션을 나누는 색의 수. 원고 길이의 그라데이션도 화소 두세 개마다 색이 하나씩 있다. */
const COLOR_COUNT = 4096;
/** 곡선의 기울기를 재는 구간의 수. */
const CURVE_STEPS = 32;

type Shape = NonNullable<ClipLayerGradient["shape"]>;
type Triple = readonly [number, number, number];
/** 가로 줄 셋. */
type Matrix = readonly [Triple, Triple, Triple];

/** 색을 섞는 공간. 두 함수는 서로의 역이고 RGB는 0~1이다. */
interface MixSpace {
  readonly enter: (rgb: Triple) => Triple;
  readonly leave: (mixed: Triple) => Triple;
}

const DEFAULT_CURVE = { x: Float64Array.of(0, 0.25, 0.75, 1), y: Float64Array.of(0, 0.1, 0.9, 1) };
/** `GradationData`가 없을 때 CSP가 쓰는 색: 검정에서 흰색으로, 지각적 공간에서 섞는다. */
const DEFAULT_STOPS: readonly ClipGradientStop[] = [
  { color: { r: 0, g: 0, b: 0, a: 255 }, flags: 0, position: 0, positionRaw: 0, curve: [] },
  { color: { r: 255, g: 255, b: 255, a: 255 }, flags: 0, position: 1, positionRaw: 32_768, curve: [] },
];
const DEFAULT_MIX = { blendMethod: 1, luminanceCorrection: 3 } as const;
/** `GradationSetting`이 없을 때 CSP가 쓰는 모양. */
const DEFAULT_SHAPE: Shape = {
  kind: "linear",
  code: 0,
  repeat: "clamp",
  repeatCode: 0,
  antiAlias: true,
  ellipseWidth: 100,
  ellipseHeight: 100,
  rotation: 0,
  start: { x: 0, y: 0 },
  end: { x: 0, y: 100 },
};

const D65: Triple = [0.95047, 1, 1.08883];
const RGB_TO_XYZ: Matrix = [
  [0.4124, 0.3576, 0.1805],
  [0.2126, 0.7152, 0.0722],
  [0.0193, 0.1192, 0.9505],
];
const XYZ_TO_LMS: Matrix = [
  [0.38971, 0.68898, -0.07868],
  [-0.22981, 1.1834, 0.04641],
  [0, 0, 1],
];
const RGB_TO_OKLAB_LMS: Matrix = [
  [0.4122214708, 0.5363325363, 0.0514459929],
  [0.2119034982, 0.6806995451, 0.1073969566],
  [0.0883024619, 0.2817188376, 0.6299787005],
];

/** 밝기 보정 0~4가 감마를 푸는 정도. 1이면 sRGB를 선형 빛으로 모두 푼다. */
const LINEARITIES = [0, 0.25, 0.5, 0.75, 1] as const;
/** 감마 곡선에서 곧은 구간이 끝나는 값. */
const LINEAR_KNEE = 0.03928;

/** PQ 곡선. `scale`은 CSP가 쓰는 값으로, 표준(18.8515625)보다 조금 크다. */
const PQ = { inner: 0.1593017578125, outer: 78.84375, base: 0.8359375, scale: 18.875, damp: 18.6875, white: 80 / 10_000 } as const;

const dot = (row: Triple, [x, y, z]: Triple): number => row[0] * x + row[1] * y + row[2] * z;
const transform = (matrix: Matrix, vector: Triple): Triple => [dot(matrix[0], vector), dot(matrix[1], vector), dot(matrix[2], vector)];
const each = ([x, y, z]: Triple, change: (value: number) => number): Triple => [change(x), change(y), change(z)];
const unit = (value: number): number => Math.min(1, Math.max(0, value));

function invert([[a, b, c], [d, e, f], [g, h, i]]: Matrix): Matrix {
  const [first, second, third] = [e * i - f * h, f * g - d * i, d * h - e * g];
  const scale = 1 / (a * first + b * second + c * third);
  return [
    [first * scale, (c * h - b * i) * scale, (b * f - c * e) * scale],
    [second * scale, (a * i - c * g) * scale, (c * d - a * f) * scale],
    [third * scale, (b * g - a * h) * scale, (a * e - b * d) * scale],
  ];
}

/** RGB를 백색이 (1, 1, 1)인 LMS로 옮기는 행렬. */
function rgbToLms(): Matrix {
  const column = (index: 0 | 1 | 2): Triple => [RGB_TO_XYZ[0][index], RGB_TO_XYZ[1][index], RGB_TO_XYZ[2][index]];
  const row = (cone: Triple): Triple => {
    const white = dot(cone, D65);
    return [dot(cone, column(0)) / white, dot(cone, column(1)) / white, dot(cone, column(2)) / white];
  };
  return [row(XYZ_TO_LMS[0]), row(XYZ_TO_LMS[1]), row(XYZ_TO_LMS[2])];
}

/** 감마를 `linearity`만큼 푸는 식과 그 역. 0이면 그대로 두고 1이면 sRGB를 선형 빛으로 바꾼다. */
function gamma(linearity: number): { readonly expand: (value: number) => number; readonly compress: (value: number) => number } {
  const shift = 0.055 * linearity;
  const power = 1 + 1.4 * linearity;
  const curve = (value: number): number => ((value + shift) / (1 + shift)) ** power;
  const knee = curve(LINEAR_KNEE);
  return {
    expand: (value) => (value > LINEAR_KNEE ? curve(value) : (value * knee) / LINEAR_KNEE),
    compress: (value) => (value > knee ? value ** (1 / power) * (1 + shift) - shift : (value * LINEAR_KNEE) / knee),
  };
}

function toPq(light: number): number {
  const lifted = (light * PQ.white) ** PQ.inner;
  return ((PQ.base + PQ.scale * lifted) / (1 + PQ.damp * lifted)) ** PQ.outer;
}

function fromPq(value: number): number {
  const lifted = value ** (1 / PQ.outer);
  return (Math.max(0, lifted - PQ.base) / (PQ.scale - PQ.damp * lifted)) ** (1 / PQ.inner) / PQ.white;
}

/** 원뿔 세포의 값으로 옮겨 `bend`로 편 공간. */
function coneSpace(matrix: Matrix, linearity: number, bend: (light: number) => number, straighten: (value: number) => number): MixSpace {
  const { expand, compress } = gamma(linearity);
  const inverse = invert(matrix);
  return {
    enter: (rgb) => each(transform(matrix, each(rgb, expand)), (light) => bend(unit(light))),
    leave: (mixed) => each(transform(inverse, each(mixed, (value) => unit(straighten(value)))), (light) => compress(unit(light))),
  };
}

function mixSpace(blendMethod: number, luminanceCorrection: number): MixSpace {
  if (blendMethod === 1) return coneSpace(rgbToLms(), LINEARITIES[luminanceCorrection] ?? 1, toPq, fromPq);
  if (blendMethod === 2) return coneSpace(RGB_TO_OKLAB_LMS, 1, Math.cbrt, (value) => value ** 3);
  if (blendMethod === 3) {
    const { expand, compress } = gamma(1);
    return { enter: (rgb) => each(rgb, expand), leave: (mixed) => each(mixed, compress) };
  }
  return { enter: (rgb) => rgb, leave: (mixed) => mixed };
}

/** 스톱에서 다음 스톱까지 `share`(0~1)만큼 갔을 때 섞는 비율. */
function bendShare({ flags, curve }: ClipGradientStop, share: number): number {
  if ((flags & STOP_FLAG_CURVE) === 0) return unit(evaluateClipBrushGraph(DEFAULT_CURVE, share));
  if (curve.length === 0) return share;
  return unit(evaluateClipBrushGraph({ x: Float64Array.from(curve, ({ x }) => x), y: Float64Array.from(curve, ({ y }) => y) }, share));
}

/** 그라데이션을 `count`개로 고르게 나눈 색(RGBA). 스톱은 저장된 차례로 본다. */
function gradientColors(stops: readonly ClipGradientStop[], space: MixSpace, count: number): Uint8Array {
  const colors = new Uint8Array(count * 4);
  if (stops.length === 0) return colors;
  const entered = stops.map(({ color }) => space.enter([color.r / 255, color.g / 255, color.b / 255]));
  let next = 0;
  for (let index = 0; index < count; index += 1) {
    const position = index / (count - 1);
    while (next < stops.length && stops[next]!.position <= position) next += 1;
    const from = Math.max(0, next - 1);
    const to = Math.min(stops.length - 1, next);
    const [first, second] = [stops[from]!, stops[to]!];
    const share = from === to ? 0 : bendShare(first, (position - first.position) / (second.position - first.position));
    const { r, g, b, a } = first.color;
    let rgb: Triple = [r, g, b];
    if (a === 0) rgb = second.color.a === 0 ? [255, 255, 255] : [second.color.r, second.color.g, second.color.b];
    else if (second.color.a > 0 && share > 0) {
      const [near, far] = [entered[from]!, entered[to]!];
      const mixed = space.leave([near[0] + (far[0] - near[0]) * share, near[1] + (far[1] - near[1]) * share, near[2] + (far[2] - near[2]) * share]);
      rgb = each(mixed, (value) => value * 255);
    }
    colors.set([...rgb, a + (second.color.a - a) * share].map((value) => Math.round(value)), index * 4);
  }
  return colors;
}

/** 그라데이션 맵이 밝기 0~255에 놓는 색(RGBA). 보정 설정에 그라데이션이 없으면 CSP의 기본 그라데이션이다. 알파는 쓰지 않는다. */
export function clipGradientMapColors(gradient: Extract<ClipAdjustmentParameters, { kind: "gradient-map" }>["gradient"]): Uint8Array {
  const { blendMethod, luminanceCorrection } = gradient ?? DEFAULT_MIX;
  return gradientColors(gradient?.stops ?? DEFAULT_STOPS, mixSpace(blendMethod, luminanceCorrection), 256);
}

/** 0~1 밖으로 나간 자리를 되돌린다. 칠하지 않는 곳이면 null이다. */
function wrapPosition(position: number, repeat: Shape["repeat"]): number | null {
  if (repeat === "clamp") return unit(position);
  if (repeat === "repeat") return position - Math.floor(position);
  if (repeat === "mirror") {
    const turn = position - 2 * Math.floor(position / 2);
    return turn > 1 ? 2 - turn : turn;
  }
  return position >= 0 && position <= 1 ? position : null;
}

/** 직선 그라데이션이 가는 길. 시작점과 끝점이 같으면 아래로 1px이고, 1px보다 짧으면 1px보다 긴 만큼 늘려 그린다. */
function lineReach({ start, end }: Shape): ClipFillPoint {
  const reach = { x: end.x - start.x, y: end.y - start.y };
  if (Math.abs(reach.x) <= 1e-8 && Math.abs(reach.y) <= 1e-8) return { x: 0, y: 1 };
  const square = reach.x * reach.x + reach.y * reach.y;
  return square >= 1 ? reach : { x: reach.x / square, y: reach.y / square };
}

/** 캔버스의 점에서 그라데이션이 간 거리. 시작점이 0, 끝이 1이고 그 밖으로도 이어진다. */
function positionOf(shape: Shape, { x: left, y: top }: ClipFillPoint): (x: number, y: number) => number {
  const { kind, ellipseWidth, ellipseHeight, rotation } = shape;
  if (kind === "linear") {
    const reach = lineReach(shape);
    const square = reach.x * reach.x + reach.y * reach.y;
    return (x, y) => ((x - left) * reach.x + (y - top) * reach.y) / square;
  }
  const angle = (rotation * Math.PI) / 180;
  const [cos, sin] = [Math.cos(angle), Math.sin(angle)];
  const long = Math.max(1, ellipseWidth / 2);
  const short = kind === "circle" ? long : Math.max(1, ellipseHeight / 2);
  return (x, y) => Math.hypot(((x - left) * cos + (y - top) * sin) / long, ((y - top) * cos - (x - left) * sin) / short);
}

/** 앞 스톱에서 다음 스톱까지, 곡선이 가장 가파른 곳의 기울기. 고르게 섞으면 1이다. */
function steepestBend(stop: ClipGradientStop): number {
  let steepest = 1;
  for (let step = 0; step < CURVE_STEPS; step += 1) {
    steepest = Math.max(steepest, Math.abs(bendShare(stop, (step + 1) / CURVE_STEPS) - bendShare(stop, step / CURVE_STEPS)) * CURVE_STEPS);
  }
  return steepest;
}

/** 색이 가장 빠르게 바뀌는 곳의 빠르기로 두 스톱의 색을 잇는 데 드는 길이(캔버스 px). 끊어진 곳이 있으면 0, 색이 하나뿐이면 무한대다. */
function finestDetail(stops: readonly ClipGradientStop[], { kind, repeat, start, end, ellipseWidth, ellipseHeight }: Shape): number {
  const isSame = ({ color }: ClipGradientStop, { color: other }: ClipGradientStop): boolean =>
    color.a === other.a && (color.a === 0 || (color.r === other.r && color.g === other.g && color.b === other.b));
  const [first] = stops;
  const last = stops.at(-1);
  if (first === undefined || last === undefined) return Number.POSITIVE_INFINITY;
  if (repeat === "none" || (repeat === "repeat" && !isSame(first, last))) return 0;
  const radius = kind === "ellipse" ? Math.min(ellipseWidth, ellipseHeight) / 2 : ellipseWidth / 2;
  const length = Math.max(1, kind === "linear" ? Math.hypot(end.x - start.x, end.y - start.y) : radius);
  return stops.slice(1).reduce((detail, stop, index) => {
    const before = stops[index]!;
    return isSame(before, stop) ? detail : Math.min(detail, (Math.max(0, stop.position - before.position) * length) / steepestBend(before));
  }, Number.POSITIVE_INFINITY);
}

/** 캔버스의 점. 화소의 왼쪽 위 모서리가 정수다. */
export interface ClipFillPoint {
  readonly x: number;
  readonly y: number;
}

/** 채움 레이어를 칠하는 데 필요한 것. */
export interface ClipFillPainter {
  /** 쓸 색들(RGBA가 이어진다). 단색이면 하나다. 부를 때마다 새로 만든 버퍼다. */
  readonly colors: Uint8Array;
  /** 캔버스의 점에 놓이는 색의 순번. 칠하지 않는 곳이면 −1이다. */
  readonly indexAt: (x: number, y: number) => number;
  /** 색이 가장 빠르게 바뀌는 곳의 빠르기로 두 스톱의 색을 잇는 데 드는 길이(캔버스 px). 끊어진 곳이 있으면 0, 색이 하나뿐이면 무한대다. */
  readonly detail: number;
  /** 양 끝 밖을 끝 색으로 채우는 직선 그라데이션의 시작과 끝. 그 밖의 채움은 null이다. */
  readonly line: { readonly start: ClipFillPoint; readonly end: ClipFillPoint } | null;
}

/** 채움 레이어를 칠할 준비를 한다. `offset`은 레이어의 오프셋이다. 설정에 없는 절은 CSP의 기본값을 쓴다. */
export function createClipFillPainter(gradient: ClipLayerGradient, offset: ClipFillPoint): ClipFillPainter {
  const { solidFill } = gradient;
  if (solidFill !== null) return { colors: Uint8Array.of(solidFill.r, solidFill.g, solidFill.b, 255), indexAt: () => 0, detail: Number.POSITIVE_INFINITY, line: null };
  const stops = gradient.stops ?? DEFAULT_STOPS;
  const { blendMethod, luminanceCorrection } = gradient.stops === null ? DEFAULT_MIX : gradient;
  const shape = gradient.shape ?? DEFAULT_SHAPE;
  const start = { x: offset.x + shape.start.x + 0.5, y: offset.y + shape.start.y + 0.5 };
  const at = positionOf(shape, start);
  const reach = lineReach(shape);
  return {
    colors: gradientColors(stops, mixSpace(blendMethod ?? 0, luminanceCorrection ?? 0), COLOR_COUNT),
    indexAt: (x, y) => {
      const position = wrapPosition(at(x, y), shape.repeat);
      return position === null ? -1 : Math.round(position * (COLOR_COUNT - 1));
    },
    detail: finestDetail(stops, shape),
    line: shape.kind === "linear" && shape.repeat === "clamp" ? { start, end: { x: start.x + reach.x, y: start.y + reach.y } } : null,
  };
}
