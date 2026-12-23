/**
 * `.clip` 벡터 객체의 점을 곡선으로 잇고 꺾은선으로 나눈다(31차 개정, 설계 문서 3.9절). 좌표는 레이어 화소다.
 *
 * 사실의 출처: CLIP STUDIO PAINT 5.1.5(macOS)가 채움 객체와 말풍선의 안쪽을 다각형으로 만드는 코드와 구간 하나의 좌표를 구하는 코드를 정적 분석해(R1)
 * 식과 상수를 알아냈다. 디컴파일한 코드는 옮기지 않았고 식만 자체 표현으로 적었다. CELSYS 공식 샘플(R0)에서 렌더가 저장된 말풍선 레이어 네 장은 이
 * 식으로 그린 안쪽과 화소가 모두 같았다(설계 문서 7.1절).
 *
 * - `clipVectorSegmentCurve`: 구간 하나의 좌표 식(직선, 2차·3차 베지에, 스플라인).
 * - `clipVectorFillPolygon`: CSP가 안쪽을 채울 때 만드는 다각형(4px 간격, 구간마다 4~255조각).
 * - `clipVectorPolyline`: 선을 옮기기 위한 꺾은선. 나누는 수는 이 저장소의 규칙이다(곡선에서 `tolerance` 이상 벗어나지 않게 나눈다). CSP는 선을
 *   꺾은선으로 만들지 않고 곡선을 따라가며 찍는다.
 *
 * 좌표가 유한하지 않은 점이 있으면 결과에도 유한하지 않은 좌표가 섞인다(CSP도 거르지 않는다). 부르는 쪽이 `isClipVectorPathFinite`로 거른다.
 */

import { CLIP_VECTOR_POINT_FLAG, type ClipVectorObject } from "./chunked-sqlite-vector-types";

/** 좌표 하나(레이어 화소). */
export interface ClipVectorPosition {
  readonly x: number;
  readonly y: number;
}

/** 구간의 좌표 식. `t`는 0(구간이 시작하는 점)에서 1(다음 점)까지다. */
export type ClipVectorSegmentCurve = (t: number) => ClipVectorPosition;

type ClipVectorPath = Pick<ClipVectorObject, "curve" | "closed" | "points">;

/** 구간 수: 닫힌 모양이면 점 수, 아니면 점 수 - 1이다. 구간 i는 점 i에서 다음 점(닫힌 모양의 마지막 점이면 첫 점)으로 간다. */
export function clipVectorSegmentCount(object: ClipVectorPath): number {
  return object.closed ? object.points.count : Math.max(0, object.points.count - 1);
}

/** 점과 조종점의 좌표가 모두 유한한지. */
export function isClipVectorPathFinite(object: ClipVectorPath): boolean {
  const { x, y, controls } = object.points;
  return x.every(Number.isFinite) && y.every(Number.isFinite) && (controls === null || controls.every(Number.isFinite));
}

/** 이웃 점을 당기기 시작하는 거리의 제곱(10px). */
const PULL_DISTANCE_SQUARED = 100;
/** 구간 길이의 제곱에 곱하는 수(2.5²). */
const PULL_RATIO_SQUARED = 6.25;

/**
 * 스플라인의 바깥쪽 이웃 `neighbor`가 구간에 견주어 너무 멀면 끝 점 `anchor` 쪽으로 당긴다(R1). `anchor`에서 이웃까지가 10px 이상이고 구간 길이
 * (`anchor`에서 `other`까지)의 2.5배 이상이면, 방향은 그대로 두고 거리를 max(10, 구간 길이 × 2.5)로 줄인다.
 */
function pullNeighbor(neighbor: ClipVectorPosition, anchor: ClipVectorPosition, other: ClipVectorPosition): ClipVectorPosition {
  const dx = neighbor.x - anchor.x;
  const dy = neighbor.y - anchor.y;
  const distanceSquared = dx * dx + dy * dy;
  const reachSquared = PULL_RATIO_SQUARED * ((anchor.x - other.x) ** 2 + (anchor.y - other.y) ** 2);
  if (!(distanceSquared >= PULL_DISTANCE_SQUARED && reachSquared <= distanceSquared)) return neighbor;
  const scale = Math.sqrt(Math.max(reachSquared, PULL_DISTANCE_SQUARED) / distanceSquared);
  return { x: anchor.x + dx * scale, y: anchor.y + dy * scale };
}

/** 스플라인의 여섯 점(앞의 앞, 앞, 시작, 끝, 뒤, 뒤의 뒤) 가중치. 앞 절반(t < 0.5)에서 t의 2차식 계수 [t², t, 1]이고 합은 늘 99다(R1). */
const SPLINE_WEIGHTS: readonly (readonly [number, number, number])[] = [
  [-14, 10, 0],
  [96, -68, 0],
  [-164, 0, 99],
  [96, 68, 0],
  [-16, -12, 0],
  [2, 2, 0],
];
const SPLINE_WEIGHT_SUM = 99;

/**
 * 여섯 점을 섞은 좌표 식(R1). 절반마다 t의 2차식이라 계수를 먼저 모아 둔다. 뒤 절반은 여섯 점의 차례와 t를 뒤집은 앞 절반과 같다.
 */
function splineCurve(points: readonly ClipVectorPosition[]): ClipVectorSegmentCurve {
  /** 앞 절반(뒤집으면 뒤 절반)의 계수: x의 t², t, 1과 y의 t², t, 1. */
  const coefficients = (mirrored: boolean): readonly number[] => {
    const sums = [0, 0, 0, 0, 0, 0];
    for (let at = 0; at < SPLINE_WEIGHTS.length; at += 1) {
      const weights = SPLINE_WEIGHTS[at]!;
      const { x, y } = points[mirrored ? points.length - 1 - at : at]!;
      for (let power = 0; power < weights.length; power += 1) {
        sums[power]! += weights[power]! * x;
        sums[power + 3]! += weights[power]! * y;
      }
    }
    return sums;
  };
  const front = coefficients(false);
  const back = coefficients(true);
  return (t) => {
    const u = t < 0.5 ? t : 1 - t;
    const half = t < 0.5 ? front : back;
    return { x: ((half[0]! * u + half[1]!) * u + half[2]!) / SPLINE_WEIGHT_SUM, y: ((half[3]! * u + half[4]!) * u + half[5]!) / SPLINE_WEIGHT_SUM };
  };
}

/**
 * 스플라인 구간 `segment`의 식에 드는 여섯 점(R1). 이웃은 닫힌 모양에서만 처음과 끝을 돌아 찾는다. 모서리 점(플래그 0x1)에서는 곡선이 끊겨, 그 점
 * 바깥의 이웃 자리에 그 점 자신을 쓴다. 이웃이 없을 때도 같다. 있는 이웃은 안쪽부터 `pullNeighbor`로 당긴다.
 */
function splinePoints(object: ClipVectorPath, segment: number): readonly ClipVectorPosition[] {
  const { count, x, y, flags } = object.points;
  const at = (index: number): ClipVectorPosition => ({ x: x[index]!, y: y[index]! });
  const beyond = (index: number, step: 1 | -1): number | null => {
    if ((flags[index]! & CLIP_VECTOR_POINT_FLAG.corner) !== 0) return null;
    const next = index + step;
    if (object.closed) return (next + count) % count;
    return next >= 0 && next < count ? next : null;
  };
  /** 끝 점 `index`의 바깥쪽 이웃 둘. `other`는 구간의 다른 끝 점이다. */
  const neighbors = (index: number, other: number, step: 1 | -1): readonly [ClipVectorPosition, ClipVectorPosition] => {
    const anchor = at(index);
    const nearIndex = beyond(index, step);
    if (nearIndex === null) return [anchor, anchor];
    const near = pullNeighbor(at(nearIndex), anchor, at(other));
    const farIndex = beyond(nearIndex, step);
    return [near, farIndex === null ? near : pullNeighbor(at(farIndex), near, anchor)];
  };
  const end = (segment + 1) % count;
  const [before, beforeThat] = neighbors(segment, end, -1);
  const [after, afterThat] = neighbors(end, segment, 1);
  return [beforeThat, before, at(segment), at(end), after, afterThat];
}

/** 구간 `segment`(0 이상 `clipVectorSegmentCount` 미만)의 좌표 식(R1). */
export function clipVectorSegmentCurve(object: ClipVectorPath, segment: number): ClipVectorSegmentCurve {
  const { count, x, y, controls } = object.points;
  const end = (segment + 1) % count;
  const x0 = x[segment]!;
  const y0 = y[segment]!;
  const x1 = x[end]!;
  const y1 = y[end]!;
  if (object.curve === "spline") return splineCurve(splinePoints(object, segment));
  if (object.curve === "quadratic-bezier" && controls !== null) {
    const cx = controls[segment * 2]!;
    const cy = controls[segment * 2 + 1]!;
    return (t) => {
      const u = 1 - t;
      return { x: u * u * x0 + 2 * u * t * cx + t * t * x1, y: u * u * y0 + 2 * u * t * cy + t * t * y1 };
    };
  }
  if (object.curve === "cubic-bezier" && controls !== null) {
    const [ax, ay, bx, by] = controls.subarray(segment * 4, segment * 4 + 4) as unknown as readonly [number, number, number, number];
    return (t) => {
      const u = 1 - t;
      const a = 3 * u * u * t;
      const b = 3 * u * t * t;
      return { x: u * u * u * x0 + a * ax + b * bx + t * t * t * x1, y: u * u * u * y0 + a * ay + b * by + t * t * t * y1 };
    };
  }
  return (t) => ({ x: x0 + (x1 - x0) * t, y: y0 + (y1 - y0) * t });
}

/** 접선의 제곱이 이보다 작으면 CSP는 두 끝 점을 잇는 방향을 쓴다(R1). */
const TANGENT_EPSILON = 1e-8;

/** 스플라인의 접선(길이는 정하지 않는다). 절반마다의 2차식을 미분한 것이다(R1). */
function splineTangent(points: readonly ClipVectorPosition[], t: number): ClipVectorPosition {
  const isBack = t >= 0.5;
  const u = isBack ? 1 - t : t;
  let [x, y] = [0, 0];
  for (let at = 0; at < SPLINE_WEIGHTS.length; at += 1) {
    const [square, linear] = SPLINE_WEIGHTS[at]!;
    const rate = (2 * square * u + linear) * (isBack ? -1 : 1);
    const point = points[isBack ? points.length - 1 - at : at]!;
    x += rate * point.x;
    y += rate * point.y;
  }
  return { x: x / SPLINE_WEIGHT_SUM, y: y / SPLINE_WEIGHT_SUM };
}

/** 구간 `segment`의 자리 t에서 선이 나아가는 방향(R1). 길이는 정하지 않는다. 접선이 없는 자리에서는 두 끝 점을 잇는 방향이다. */
export function clipVectorSegmentTangent(object: ClipVectorPath, segment: number): ClipVectorSegmentCurve {
  const { count, x, y, controls } = object.points;
  const end = (segment + 1) % count;
  const chord = { x: x[end]! - x[segment]!, y: y[end]! - y[segment]! };
  const orChord = (tangent: ClipVectorPosition): ClipVectorPosition => (tangent.x ** 2 + tangent.y ** 2 > TANGENT_EPSILON ? tangent : chord);
  if (object.curve === "spline") {
    const points = splinePoints(object, segment);
    return (t) => orChord(splineTangent(points, t));
  }
  if (controls === null || object.curve === "polyline") return () => chord;
  const inner = object.curve === "cubic-bezier" ? 2 : 1;
  const stops = [{ x: x[segment]!, y: y[segment]! }, ...Array.from({ length: inner }, (_value, at) => ({ x: controls[(segment * inner + at) * 2]!, y: controls[(segment * inner + at) * 2 + 1]! })), { x: x[end]!, y: y[end]! }];
  // 이웃한 조종점의 차를 한 차수 낮은 베지에로 섞는다.
  return (t) => {
    let steps = stops.slice(1).map((stop, at) => ({ x: stop.x - stops[at]!.x, y: stop.y - stops[at]!.y }));
    while (steps.length > 1) steps = steps.slice(1).map((step, at) => ({ x: steps[at]!.x * (1 - t) + step.x * t, y: steps[at]!.y * (1 - t) + step.y * t }));
    return orChord(steps[0]!);
  };
}

/** 구간의 길이를 어림하고 휘어진 정도를 재는 자리. */
const QUARTERS = [0, 0.25, 0.5, 0.75, 1] as const;

function isStraight(object: ClipVectorPath): boolean {
  return object.curve === "polyline" || (object.curve !== "spline" && object.points.controls === null);
}

/** CSP가 안쪽을 채울 때 곡선을 나누는 간격(px)과 구간 하나의 조각 수 범위(R1). */
const FILL_STEP = 4;
const FILL_MIN_PIECES = 4;
const FILL_MAX_PIECES = 255;
const INT32_MAX = 0x7fffffff;

/**
 * 안쪽을 채울 때 곡선 구간을 나누는 조각 수(R1): t = 0, 0.25, 0.5, 0.75, 1을 잇는 현 넷의 길이 합을 4로 나눠 버리고 4~255로 누른다. CSP는 몫을 32비트
 * 정수로 바꾸는데, 담지 못하는 값(NaN 포함)은 가장 작은 정수가 되어 4조각이 된다.
 */
function fillPieces(curve: ClipVectorSegmentCurve): number {
  const samples = QUARTERS.map(curve);
  let length = 0;
  for (let at = 1; at < samples.length; at += 1) length += Math.hypot(samples[at]!.x - samples[at - 1]!.x, samples[at]!.y - samples[at - 1]!.y);
  const pieces = Math.trunc(length / FILL_STEP);
  return pieces <= INT32_MAX ? Math.min(FILL_MAX_PIECES, Math.max(FILL_MIN_PIECES, pieces)) : FILL_MIN_PIECES;
}

/**
 * CSP가 채움 객체와 말풍선의 안쪽을 채울 때 만드는 다각형(R1). x·y를 번갈아 담고, 짝홀 규칙으로 채운다. 점마다 그 점과 다음 점까지 곡선을 같은 t
 * 간격으로 나눈 안쪽 자리들을 넣는다(직선 구간은 끝 점만). 닫힌 모양(플래그 0x100)은 마지막 점에서 첫 점으로 가는 곡선과 첫 점을 한 번 더 넣고,
 * 아니면 마지막 점에서 끝난다. 어느 쪽이든 채울 때는 끝과 처음을 직선으로 잇는다. `maxVertices`를 주고 꼭짓점이 그보다 많아지면 null이다.
 */
export function clipVectorFillPolygon(object: ClipVectorPath): Float64Array;
export function clipVectorFillPolygon(object: ClipVectorPath, maxVertices: number): Float64Array | null;
export function clipVectorFillPolygon(object: ClipVectorPath, maxVertices = Infinity): Float64Array | null {
  const { count, x, y } = object.points;
  const polygon: number[] = [];
  const segments = clipVectorSegmentCount(object);
  const straight = isStraight(object);
  for (let index = 0; index < count; index += 1) {
    if (polygon.length / 2 >= maxVertices) return null;
    polygon.push(x[index]!, y[index]!);
    if (index >= segments || straight) continue;
    const curve = clipVectorSegmentCurve(object, index);
    const pieces = fillPieces(curve);
    let t = 0;
    for (let piece = 1; piece < pieces; piece += 1) {
      // CSP는 t를 곱해 구하지 않고 1 ÷ 조각 수를 더해 간다.
      t += 1 / pieces;
      const position = curve(t);
      polygon.push(position.x, position.y);
    }
  }
  if (object.closed && count > 0) polygon.push(x[0]!, y[0]!);
  return polygon.length / 2 > maxVertices ? null : Float64Array.from(polygon);
}

/** 곡선을 따라가는 꺾은선. 열마다 배열 하나이고 길이가 모두 같다. */
export interface ClipVectorPolyline {
  readonly x: Float64Array;
  readonly y: Float64Array;
  /** 꼭짓점이 놓인 구간의 번호. 점 i에 놓인 꼭짓점은 구간 i의 시작이고, 마지막 꼭짓점만 마지막 구간의 끝(`t` = 1)이다. */
  readonly segment: Uint32Array;
  /** 구간 안의 자리(0~1). */
  readonly t: Float64Array;
}

/** `clipVectorPolyline`이 구간의 절반을 나누는 조각 수의 최대. */
const POLYLINE_MAX_HALF_PIECES = 128;

const distanceFromMiddle = (from: ClipVectorPosition, middle: ClipVectorPosition, to: ClipVectorPosition): ClipVectorPosition => ({
  x: from.x - 2 * middle.x + to.x,
  y: from.y - 2 * middle.y + to.y,
});

/**
 * 구간의 앞 절반과 뒤 절반을 나누는 조각 수. 곡선이 꺾은선에서 벗어나는 거리가 `tolerance` 이하가 되게 정한다. 구간 전체를 직선 하나로 이어도 되면
 * [1, 0]이다. 절반마다 가운데 자리의 2계 차분 D를 재면(간격 0.25) 절반을 n조각으로 나눌 때 벗어나는 거리는 |D| ÷ 2 ÷ n² 이하다: 2차 베지에와
 * 스플라인은 절반마다 2차식이라 D가 일정하고, 3차 베지에는 D가 t의 1차식이라 절반의 두 끝에서 잰 것 가운데 큰 쪽을 쓴다.
 */
function polylinePieces(curve: ClipVectorSegmentCurve, cubic: boolean, tolerance: number): readonly [number, number] {
  const [start, first, middle, last, end] = QUARTERS.map(curve) as [ClipVectorPosition, ClipVectorPosition, ClipVectorPosition, ClipVectorPosition, ClipVectorPosition];
  const front = distanceFromMiddle(start, first, middle);
  const back = distanceFromMiddle(middle, last, end);
  let frontBend = Math.hypot(front.x, front.y);
  let backBend = Math.hypot(back.x, back.y);
  if (cubic) {
    const center = Math.hypot((front.x + back.x) / 2, (front.y + back.y) / 2);
    frontBend = Math.max(center, Math.hypot(1.5 * front.x - 0.5 * back.x, 1.5 * front.y - 0.5 * back.y));
    backBend = Math.max(center, Math.hypot(1.5 * back.x - 0.5 * front.x, 1.5 * back.y - 0.5 * front.y));
  }
  // 구간 전체를 한 조각으로 이으면 벗어나는 거리는 2 × |D| 이하다.
  if (2 * Math.max(frontBend, backBend) <= tolerance) return [1, 0];
  const half = (bend: number): number => Math.min(POLYLINE_MAX_HALF_PIECES, Math.max(1, Math.ceil(Math.sqrt(bend / 2 / tolerance)))) || POLYLINE_MAX_HALF_PIECES;
  return [half(frontBend), half(backBend)];
}

/**
 * 객체의 곡선을 꺾은선으로 만든다. 곡선에서 `tolerance`(px, 0보다 커야 한다)보다 멀어지지 않게 구간마다 나누고, 구간의 절반마다 128조각을 넘기지
 * 않는다. 닫힌 모양은 첫 점으로 돌아와 끝난다. 점이 없으면 빈 꺾은선이고, 구간이 없는 점 하나는 꼭짓점 하나(`t` = 0)다. `maxVertices`를 주고
 * 꼭짓점이 그보다 많아지면 null이다.
 */
export function clipVectorPolyline(object: ClipVectorPath, tolerance: number): ClipVectorPolyline;
export function clipVectorPolyline(object: ClipVectorPath, tolerance: number, maxVertices: number): ClipVectorPolyline | null;
export function clipVectorPolyline(object: ClipVectorPath, tolerance: number, maxVertices = Infinity): ClipVectorPolyline | null {
  const { count, x, y } = object.points;
  const xs: number[] = [];
  const ys: number[] = [];
  const segments: number[] = [];
  const ts: number[] = [];
  const push = (position: ClipVectorPosition, segment: number, t: number): void => {
    xs.push(position.x);
    ys.push(position.y);
    segments.push(segment);
    ts.push(t);
  };
  const total = clipVectorSegmentCount(object);
  const straight = isStraight(object);
  for (let segment = 0; segment < total; segment += 1) {
    if (xs.length >= maxVertices) return null;
    push({ x: x[segment]!, y: y[segment]! }, segment, 0);
    if (straight) continue;
    const curve = clipVectorSegmentCurve(object, segment);
    const [front, back] = polylinePieces(curve, object.curve === "cubic-bezier", tolerance);
    if (back === 0) continue;
    for (let piece = 1; piece <= front; piece += 1) push(curve((0.5 * piece) / front), segment, (0.5 * piece) / front);
    for (let piece = 1; piece < back; piece += 1) push(curve(0.5 + (0.5 * piece) / back), segment, 0.5 + (0.5 * piece) / back);
  }
  if (count > 0) {
    const last = object.closed ? 0 : count - 1;
    push({ x: x[last]!, y: y[last]! }, Math.max(0, total - 1), total > 0 ? 1 : 0);
  }
  if (xs.length > maxVertices) return null;
  return { x: Float64Array.from(xs), y: Float64Array.from(ys), segment: Uint32Array.from(segments), t: Float64Array.from(ts) };
}

/** 닫힌 모양 하나의 안쪽 판정에 쓰는 값(`clipVectorShape`). */
export interface ClipVectorShape {
  /** 객체의 저장된 외접 사각형(정수). */
  readonly bounds: ClipVectorObject["bounds"];
  /** 둘레의 꺾은선. */
  readonly outline: ClipVectorPolyline;
}

/** 닫힌 모양(플래그 0x100)이면 안쪽 판정에 쓸 값, 아니면 null. CSP는 닫힌 모양이 아닌 객체의 안쪽을 늘 비었다고 본다(R1). */
export function clipVectorShape(object: ClipVectorPath & Pick<ClipVectorObject, "bounds">, tolerance: number): ClipVectorShape | null {
  return object.closed ? { bounds: object.bounds, outline: clipVectorPolyline(object, tolerance) } : null;
}

/**
 * 점이 닫힌 모양의 안쪽인지(R1): 저장된 외접 사각형 [왼쪽, 오른쪽) × [위, 아래) 안이고, 둘레를 가로지른 횟수가 홀수다. CSP는 곡선의 식을 풀어
 * 가로지르는 자리를 찾고 여기서는 꺾은선과의 교차를 센다. 두 답은 둘레에서 `clipVectorShape`의 `tolerance`보다 가까운 자리에서만 다를 수 있다.
 */
export function isInsideClipVectorShape(shape: ClipVectorShape, x: number, y: number): boolean {
  const { bounds, outline } = shape;
  if (!(x >= bounds.left && x < bounds.right && y >= bounds.top && y < bounds.bottom)) return false;
  let inside = false;
  for (let at = 1; at < outline.x.length; at += 1) {
    const y0 = outline.y[at - 1]!;
    const y1 = outline.y[at]!;
    if (y0 > y === y1 > y) continue;
    const x0 = outline.x[at - 1]!;
    if (x < x0 + ((y - y0) / (y1 - y0)) * (outline.x[at]! - x0)) inside = !inside;
  }
  return inside;
}
