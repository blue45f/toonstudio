/**
 * 획의 모양에 보탬이 되지 않는 점을 뺀다.
 *
 * 곡선을 맞춘 뒤 다시 점으로 풀면 매끄럽지만, 점이 듬성한 획에서는 점이 오히려 늘고 곧은 획에서는 양 끝만 남아 가운데 굵기가 사라진다.
 * 그래서 맞춘 곡선에는 굵기가 곧게 변하지 않는 자리의 점을 돌려놓고, 그래도 줄지 않으면 획에 있던 점 가운데서 고른다.
 */
import { resolveStudioInkPressureSamples, studioInkPressureRadius } from "../brush/studio-ink-pressure-model";

import type { DrawEl } from "../studio-element-model";

/** 점마다 하나씩 적힌 값. */
const PER_POINT_KEYS = [
  "pressures", "tiltXs", "tiltYs", "twists", "speeds", "tangentialPressures",
  "altitudeAngles", "azimuthAngles", "contactWidths", "contactHeights", "sampleTimeOffsets",
] as const satisfies readonly (keyof DrawEl)[];
/** 반지름이 이 비율과 이 길이(px)보다 달라지면 굵기가 바뀐 것이 보인다. */
const RADIUS_TOLERANCE_RATIO = 0.1;
const MIN_RADIUS_TOLERANCE_PX = 0.15;
/** 한 번에 견주는 점의 수. 가장 나쁜 모양에서도 계산이 점의 수에 비례해 늘게 한다. */
const WINDOW = 1024;

type StrokeInk = Pick<DrawEl, "strokeWidth" | "pressures" | "pressureModel">;

function radiiOf({ strokeWidth, pressures, pressureModel }: StrokeInk, count: number): number[] {
  return resolveStudioInkPressureSamples(pressures, count, pressureModel).map((pressure) => studioInkPressureRadius(strokeWidth, pressure, pressureModel));
}

function radiusOff(from: number, to: number, share: number, own: number): number {
  return Math.abs(own - from - (to - from) * share) / Math.max(MIN_RADIUS_TOLERANCE_PX, own * RADIUS_TOLERANCE_RATIO);
}

/** `stops`를 모두 남기고, 그 사이마다 가장 크게 벗어난 자리를 더해 간다(Douglas–Peucker). `offAt`은 두 자리를 곧게 이었을 때 벗어난 정도이고 1이 한도다. */
function keepWhereOff(stops: readonly number[], offAt: (from: number, to: number, index: number) => number): number[] {
  const kept = new Set(stops);
  const spans: (readonly [number, number])[] = [];
  for (const [index, end] of stops.entries()) {
    for (let from = stops[index - 1] ?? end; from < end; from += WINDOW) {
      kept.add(from);
      spans.push([from, Math.min(end, from + WINDOW)]);
    }
  }
  for (let span = spans.pop(); span !== undefined; span = spans.pop()) {
    const [from, to] = span;
    let farthest = -1, worst = 1;
    for (let index = from + 1; index < to; index += 1) {
      const off = offAt(from, to, index);
      if (off > worst) { worst = off; farthest = index; }
    }
    if (farthest < 0) continue;
    kept.add(farthest);
    spans.push([from, farthest], [farthest, to]);
  }
  return [...kept].sort((left, right) => left - right);
}

/** 획에 있던 점 가운데 자리와 굵기를 지키는 데 필요한 점만 남긴다. 뺄 점이 없으면 null이다. */
export function pickStudioFreehandPoints(element: DrawEl, tolerancePx: number): DrawEl | null {
  const { points } = element, count = Math.floor(points.length / 2);
  if (count < 3) return null;
  const radii = radiiOf(element, count);
  const kept = keepWhereOff([0, count - 1], (from, to, index) => {
    const x = points[from * 2]!, y = points[from * 2 + 1]!, dx = points[to * 2]! - x, dy = points[to * 2 + 1]! - y, square = dx * dx + dy * dy;
    const px = points[index * 2]! - x, py = points[index * 2 + 1]! - y;
    const share = square > 0 ? Math.min(1, Math.max(0, (px * dx + py * dy) / square)) : 0;
    return Math.max(Math.hypot(px - dx * share, py - dy * share) / tolerancePx, radiusOff(radii[from]!, radii[to]!, share, radii[index]!));
  });
  if (kept.length >= count) return null;
  const picked: DrawEl = { ...element, points: kept.flatMap((index) => [points[index * 2]!, points[index * 2 + 1]!]) };
  for (const key of PER_POINT_KEYS) {
    const values = element[key];
    if (values) picked[key] = kept.filter((index) => index < values.length).map((index) => values[index]!);
  }
  return picked;
}

/**
 * 맞춘 곡선의 점 사이에서 굵기가 곧게 변하지 않으면 그 자리에도 점을 둔다. 선의 모양은 그대로다.
 * `sourceShares`와 `shares`는 원래 획과 맞춘 곡선의 점이 저마다 처음부터 얼마나 온 자리인지(0~1)다.
 */
export function keepStudioStrokeWidth(ink: StrokeInk, sourceShares: readonly number[], points: readonly number[], shares: readonly number[]): number[] {
  if (ink.pressures === undefined) return [...points];
  const radii = radiiOf(ink, sourceShares.length);
  let after = 0;
  const radiusAt = (share: number): number => {
    while (after < sourceShares.length - 1 && sourceShares[after]! < share) after += 1;
    const before = Math.max(0, after - 1), span = sourceShares[after]! - sourceShares[before]!;
    return radii[before]! + (radii[after]! - radii[before]!) * (span > 0 ? Math.min(1, (share - sourceShares[before]!) / span) : 1);
  };
  // 두 선의 점을 온 거리의 순서로 한 줄에 놓고, 맞춘 곡선의 점은 모두 남긴다.
  const marks = [...shares.map((share, knot) => ({ share, knot, radius: radiusAt(share) })), ...sourceShares.map((share, index) => ({ share, knot: -1, radius: radii[index]! }))]
    .sort((left, right) => left.share - right.share);
  const knots = marks.flatMap(({ knot }, index) => (knot < 0 ? [] : [index]));
  const kept = keepWhereOff(knots, (from, to, index) => {
    const a = marks[from]!, b = marks[to]!, own = marks[index]!, span = b.share - a.share;
    return span > 0 ? radiusOff(a.radius, b.radius, (own.share - a.share) / span, own.radius) : 0;
  });
  let knot = 0;
  return kept.flatMap((index) => {
    const mark = marks[index]!;
    if (mark.knot >= 0) { knot = mark.knot; return [points[knot * 2]!, points[knot * 2 + 1]!]; }
    const next = Math.min(knot + 1, shares.length - 1), span = shares[next]! - shares[knot]!, share = span > 0 ? (mark.share - shares[knot]!) / span : 0;
    return [points[knot * 2]! + (points[next * 2]! - points[knot * 2]!) * share, points[knot * 2 + 1]! + (points[next * 2 + 1]! - points[knot * 2 + 1]!) * share];
  });
}
