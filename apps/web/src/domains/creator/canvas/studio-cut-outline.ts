/**
 * 컷 둘의 둘레를 하나로 잇는다.
 *
 * 떨어진 컷은 그대로 더하면 두 덩어리로 남으므로, 마주 보는 변 사이의 간격을 메우며 두 둘레를 그 변에서 잇는다. 한 컷을 나눈 것이면
 * 옆변이 간격을 건너 이어지므로 나누기 전의 모양으로 돌아온다. 그 밖의 모양은 바꾸지 않는다.
 * 겹친 컷만 다각형 계산으로 더한다. 그 계산은 거의 겹치는 변을 만나면 실패할 수 있어 나란한 컷에는 쓰지 않는다.
 */
import { isStudioFramePolygonPoints } from "@toonstudio/contracts/studio-authoring-geometry";

import { hasPolygonSelfIntersection } from "../comic/studio-frame-polygon-author";
import {
  dedupeRing, normalizeMultiPolygon, ringSignedArea, roundRing, type loadPolygonClipping, type StudioPathRing,
} from "../vector/studio-polygon-union";
import { simplifyPolylineRdp } from "../vector/studio-vector-ink-curve-math";
import { frameAbsolutePolygon, frameShapeFromPolygon, PANEL_SPLIT_MIN_SIDE_PX, type FrameLikeShape, type FrameShape } from "./panel-split";

export type StudioPolygonClipping = Awaited<ReturnType<typeof loadPolygonClipping>>;

/** 합치지 못하는 까닭: 마주 보는 변이 없음, 가운데가 빔, 둘레가 저장 한도를 넘거나 계산되지 않음. */
export type StudioCutOutlineBlock = "apart" | "hole" | "too-complex";

export type StudioCutOutlineJoin = {
  readonly ok: true;
  readonly shape: FrameShape;
  /** 메운 간격(px). 붙어 있거나 겹쳐 있었으면 0이다. */
  readonly gap: number;
  /** 두 컷 사이에서 새로 컷이 된 자리. */
  readonly filled: StudioPathRing | null;
};

type Spot = [number, number];

/** 이만큼까지 어긋난 변은 나란히 놓은 것으로 본다. */
const ALIGNED = 1;
/** 반올림해 저장하면서 생기는 어긋남. */
const ROUNDING = 0.02;
/** 마주 보는 두 변이 벌어질 수 있는 각(45도)의 코사인. */
const FACING = Math.SQRT1_2;
/** 손그림처럼 그린 변이 흔들리는 폭. 이 안에서 꺾인 자리는 모서리가 아니다. */
const WOBBLE = 6;

const minus = (a: Spot, b: Spot): Spot => [a[0] - b[0], a[1] - b[1]];
const dot = (a: Spot, b: Spot): number => a[0] * b[0] + a[1] * b[1];
const mix = (a: Spot, b: Spot, t: number): Spot => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
const unit = (v: Spot): Spot => { const length = Math.hypot(v[0], v[1]) || 1; return [v[0] / length, v[1] / length]; };
const at = (ring: StudioPathRing, index: number): Spot => ring[((index % ring.length) + ring.length) % ring.length]!;
const hasArea = (ring: StudioPathRing, least: number): boolean => ring.length >= 3 && Math.abs(ringSignedArea(ring)) >= least;

/** 두 점을 지나는 줄에서 점까지의 거리. */
function offLine(point: Spot, a: Spot, b: Spot): number {
  const [dx, dy] = minus(b, a), [px, py] = minus(point, a), length = Math.hypot(dx, dy);
  return length < 1e-9 ? Math.hypot(px, py) : Math.abs(dx * py - dy * px) / length;
}

/** 곧은 변 위에 남은 꼭짓점을 버린다. 둥근 모서리의 점들이 한꺼번에 사라지지 않게 남긴 점과 견준다. */
function dropStraightSpots(ring: StudioPathRing): StudioPathRing {
  const kept: StudioPathRing = [];
  ring.forEach((spot, index) => {
    if (offLine(spot, kept.at(-1) ?? at(ring, -1), at(ring, index + 1)) > ROUNDING) kept.push(spot);
  });
  return kept;
}

/** 컷의 둘레. 늘 같은 쪽으로 돌아 진행 방향의 왼쪽이 바깥이다. */
export function studioCutRing(cut: FrameLikeShape): StudioPathRing {
  const flat = frameAbsolutePolygon(cut);
  const ring = dropStraightSpots(dedupeRing(flat.flatMap((x, index) => (index % 2 === 0 ? [[x, flat[index + 1]!] as Spot] : []))));
  return ringSignedArea(ring) < 0 ? ring.reverse() : ring;
}

/** 흔들린 변을 한 변으로 보았을 때의 모서리들. 둘레가 도는 차례로 꼭짓점의 번호를 준다. */
function mainCorners(ring: StudioPathRing): readonly number[] {
  const spots = ring.map(([x, y], index) => ({ x, y, index }));
  const farthestFrom = ({ x, y }: { readonly x: number; readonly y: number }): number =>
    spots.reduce((best, spot) => (Math.hypot(spot.x - x, spot.y - y) > Math.hypot(spots[best]!.x - x, spots[best]!.y - y) ? spot.index : best), 0);
  // 가운데에서 가장 먼 점과, 거기서 가장 먼 점은 모서리다. 두 점 사이를 따로 편다.
  const start = farthestFrom({ x: spots.reduce((sum, { x }) => sum + x, 0) / spots.length, y: spots.reduce((sum, { y }) => sum + y, 0) / spots.length });
  const turned = [...spots.slice(start), ...spots.slice(0, start + 1)], half = (farthestFrom(spots[start]!) - start + spots.length) % spots.length;
  return [...simplifyPolylineRdp(turned.slice(0, half + 1), WOBBLE, true), ...simplifyPolylineRdp(turned.slice(half), WOBBLE, true).slice(1, -1)].map(({ index }) => index);
}

/** 컷의 한 변. 번호는 둘레가 도는 쪽으로 처음과 끝 꼭짓점의 번호이고, 흔들린 변이면 그 사이에 꼭짓점이 더 있다. */
interface CutSide {
  readonly ring: StudioPathRing;
  readonly from: number;
  readonly to: number;
  /** 앞 변이 시작하는 꼭짓점과 다음 변이 끝나는 꼭짓점. */
  readonly before: Spot;
  readonly after: Spot;
}

function sidesOf(ring: StudioPathRing, corners: readonly number[]): CutSide[] {
  const corner = (index: number): number => corners[(index + corners.length) % corners.length]!;
  return corners.map((from, index) => ({
    ring, from, to: corner(index + 1), before: at(ring, corner(index - 1)), after: at(ring, corner(index + 2)),
  }));
}

/** 마주 보는 두 변. */
interface FacingSides {
  readonly first: CutSide;
  readonly second: CutSide;
  /** 첫 컷의 변을 따라가는 방향과, 첫 컷에서 둘째 컷으로 가는 방향. */
  readonly along: Spot;
  readonly across: Spot;
  readonly length: number;
  readonly gap: number;
}

/** 변 위에서 `along` 방향의 자리가 `t`인 점. */
const sideSpot = (a: Spot, b: Spot, along: Spot, t: number): Spot => mix(a, b, (t - dot(a, along)) / (dot(b, along) - dot(a, along)));

/** 가장 가깝게 마주 보는 변부터, 같은 간격을 사이에 두고 한 줄에 놓인 변들. */
function findFacingSides(first: readonly CutSide[], second: readonly CutSide[]): readonly FacingSides[] {
  const found = first.flatMap((one) => second.flatMap((other): FacingSides[] => {
    const a = at(one.ring, one.from), b = at(one.ring, one.to), c = at(other.ring, other.from), d = at(other.ring, other.to);
    const forward = unit(minus(b, a)), back = unit(minus(d, c));
    if (dot(forward, back) > -FACING) return [];
    const along = unit(minus(forward, back)), across: Spot = [along[1], -along[0]];
    const from = Math.max(dot(a, along), dot(d, along)), to = Math.min(dot(b, along), dot(c, along));
    if (to - from < PANEL_SPLIT_MIN_SIDE_PX) return [];
    const gapAt = (t: number): number => dot(minus(sideSpot(c, d, along, t), sideSpot(a, b, along, t)), across);
    if (Math.min(gapAt(from), gapAt(to)) < -ALIGNED) return [];
    return [{ first: one, second: other, along, across, length: to - from, gap: Math.max(0, (gapAt(from) + gapAt(to)) / 2) }];
  })).toSorted((a, b) => a.gap - b.gap || b.length - a.length);
  const [nearest] = found;
  if (!nearest) return [];
  const lineOf = ({ first: { ring, from } }: FacingSides): number => dot(at(ring, from), nearest.across);
  return found.filter((sides) => dot(sides.across, nearest.across) > 0.999 && Math.abs(sides.gap - nearest.gap) <= ALIGNED && Math.abs(lineOf(sides) - lineOf(nearest)) <= ALIGNED);
}

/** 두 컷이 나란한 너비 가운데 마주 보는 변이 차지하는 몫. */
function facingShare({ first, second, along, length }: FacingSides): number {
  const [a, b] = [first.ring, second.ring].map((ring) => ring.map((spot) => dot(spot, along))) as [number[], number[]];
  return length / Math.max(1, Math.min(Math.max(...a), Math.max(...b)) - Math.max(Math.min(...a), Math.min(...b)));
}

/** 두 컷이 마주 보는 변. 짧은 변만 마주 보면, 손그림처럼 흔들린 변을 한 변으로 보고 다시 찾는다. */
function facingSidesOf(first: StudioPathRing, second: StudioPathRing): readonly FacingSides[] {
  const exact = findFacingSides(sidesOf(first, first.map((_spot, index) => index)), sidesOf(second, second.map((_spot, index) => index)));
  const share = exact[0] ? facingShare(exact[0]) : 0;
  if (share >= 0.5) return exact;
  const rough = findFacingSides(sidesOf(first, mainCorners(first)), sidesOf(second, mainCorners(second)));
  return rough[0] && facingShare(rough[0]) > share ? rough : exact;
}

/** 마주 보는 변의 한쪽 끝. 끝점에서 `step` 방향으로 둘레를 따라가면 컷의 옆변이다. */
interface SideEnd {
  readonly ring: StudioPathRing;
  readonly end: number;
  readonly step: 1 | -1;
  /** 옆변의 다른 쪽 끝. */
  readonly beyond: Spot;
  readonly along: Spot;
  /** 끝점에서 컷 안쪽으로 가는 방향. */
  readonly inward: Spot;
  /** `along`을 따라 어느 쪽 끝인지. */
  readonly sign: 1 | -1;
}

/** 깊이 `limit`까지 둘레를 따라가며 가장 바깥으로 나간 자리. */
function widestWithin({ ring, end, step, along, inward, sign }: SideEnd, limit: number): number {
  const start = at(ring, end), depthOf = (spot: Spot): number => dot(minus(spot, start), inward);
  let widest = dot(start, along) * sign, before = start;
  for (let count = 1; count < ring.length; count += 1) {
    const spot = at(ring, end + count * step), depth = depthOf(spot);
    if (depth > limit) return Math.max(widest, dot(mix(before, spot, (limit - depthOf(before)) / (depth - depthOf(before))), along) * sign);
    widest = Math.max(widest, dot(spot, along) * sign);
    before = spot;
  }
  return widest;
}

/** 옆변이 놓인 자리. 모서리가 둥글거나 깎였으면 그 너머의 곧은 옆변이고, 옆변이 기울어 계속 벌어지면 변의 끝 그대로다. */
function sideLimit(side: SideEnd): number {
  const { ring, end, along, inward, sign } = side;
  const start = at(ring, end), extent = Math.max(...ring.map((spot) => dot(minus(spot, start), inward)));
  const corner = widestWithin(side, extent / 4);
  return widestWithin(side, extent / 2) - corner <= ALIGNED / 2 ? corner : dot(start, along) * sign;
}

/** 둘레 위의 한 자리와, 거기서 `step` 방향으로 처음 만나는 꼭짓점의 번호. */
interface RingSpot {
  readonly spot: Spot;
  readonly next: number;
}

/** 메운 자리가 `limit`에서 끝나도록 이 컷의 둘레에서 이을 자리. */
function joinSpot({ ring, end, step, along, sign }: SideEnd, limit: number): RingSpot {
  const start = at(ring, end), place = (spot: Spot): number => dot(spot, along) * sign;
  if (Math.abs(place(start) - limit) <= ALIGNED) return { spot: start, next: end + step };
  // 변이 더 길면 변의 중간에서, 모서리가 둥글면 모서리를 지난 옆변에서 잇는다.
  if (place(start) > limit) {
    for (let count = 1, outer = start; count < ring.length; count += 1) {
      const spot = at(ring, end - count * step);
      if (place(spot) <= limit) return { spot: mix(outer, spot, (place(outer) - limit) / (place(outer) - place(spot))), next: end - (count - 1) * step };
      outer = spot;
    }
  }
  let before = start;
  for (let count = 1; count < ring.length; count += 1) {
    const spot = at(ring, end + count * step);
    if (place(spot) >= limit - 1e-6) return { spot: mix(before, spot, Math.min(1, (limit - place(before)) / (place(spot) - place(before)))), next: end + count * step };
    before = spot;
  }
  return { spot: start, next: end + step };
}

/** 번호 `from`부터 `to`까지, 둘레가 도는 쪽으로 지나는 꼭짓점들. */
const walk = (ring: StudioPathRing, from: number, to: number): StudioPathRing =>
  Array.from({ length: ((((to - from) % ring.length) + ring.length) % ring.length) + 1 }, (_, index) => at(ring, from + index));

/** 두 줄이 만나는 점. 거의 나란하면 null이다. */
function crossingOf(a: Spot, b: Spot, c: Spot, d: Spot): Spot | null {
  const u = unit(minus(b, a)), v = unit(minus(d, c)), turn = u[0] * v[1] - u[1] * v[0], [x, y] = minus(c, a);
  if (Math.abs(turn) < 0.01) return null;
  const reach = (x * v[1] - y * v[0]) / turn;
  return [a[0] + u[0] * reach, a[1] + u[1] * reach];
}

/** 간격의 한쪽 끝을 막는 방법. 두 둘레는 `first`와 `second`에서 끊고, 그 사이를 `between`의 점들로 잇는다. */
interface Closing {
  readonly first: RingSpot;
  readonly second: RingSpot;
  readonly between: StudioPathRing;
}

function closeGap(first: SideEnd, second: SideEnd, across: Spot, gap: number): Closing {
  const { along, sign } = first;
  const a = at(first.ring, first.end), b = at(second.ring, second.end);
  const p = first.beyond, q = second.beyond;
  const ends = { first: { spot: a, next: first.end + first.step }, second: { spot: b, next: second.end + second.step } };

  // 두 옆변이 한 줄이면 곧게 잇는다. 예전에 비스듬히 나눈 컷은 두 끝이 옆변에서 간격의 절반까지 어긋나 있어, 간격의 가운데로 본다.
  const whole = minus(q, p), middle = mix(a, b, 0.5), placeOf = (spot: Spot): number => dot(minus(spot, p), whole) / dot(whole, whole);
  const farthest = Math.max(offLine(a, p, q), offLine(b, p, q));
  // 둥근 모서리의 첫 점처럼 옆변이 줄과 다른 쪽을 향하면 한 줄이 아니다.
  const goesOn = Math.min(dot(unit(minus(a, p)), unit(whole)), dot(unit(minus(q, b)), unit(whole))) > 0.9;
  const isOneSide = !goesOn ? false : farthest <= ALIGNED ? placeOf(a) <= placeOf(b)
    : farthest <= gap / 2 + ALIGNED && offLine(middle, p, q) <= ALIGNED && placeOf(middle) >= 0 && placeOf(middle) <= 1
      && Math.abs(dot(minus(a, b), along)) <= ALIGNED;
  if (isOneSide) return { ...ends, between: [] };

  // 나눌 때 간격이 모서리를 삼켰으면, 두 옆변을 늘여 만나는 점이 그 모서리다.
  const corner = crossingOf(p, a, q, b);
  if (corner) {
    const depth = dot(minus(corner, a), across), chord = mix(a, b, Math.min(1, Math.max(0, depth / (dot(minus(b, a), across) || 1))));
    const isAhead = dot(minus(corner, a), minus(a, p)) >= 0 && dot(minus(corner, b), minus(b, q)) >= 0;
    if (isAhead && depth >= 0 && dot(minus(b, corner), across) >= 0 && dot(minus(corner, chord), along) * sign > 0) return { ...ends, between: [corner] };
  }

  const limit = Math.min(sideLimit(first), sideLimit(second));
  const onFirst = joinSpot(first, limit), onSecond = joinSpot(second, limit);
  return { first: onFirst, second: onSecond, between: [onFirst.spot, onSecond.spot] };
}

/** 마주 보는 두 변에서 두 둘레를 끊어 하나로 잇는다. */
function stitch({ first, second, along, across, gap }: FacingSides) {
  const endOf = (side: CutSide, step: 1 | -1, sign: 1 | -1, inward: Spot): SideEnd =>
    ({ ring: side.ring, end: step === 1 ? side.to : side.from, step, beyond: step === 1 ? side.after : side.before, along, inward, sign });
  const back: Spot = [-across[0], -across[1]];
  const to = closeGap(endOf(first, 1, 1, back), endOf(second, -1, 1, across), across, gap);
  const from = closeGap(endOf(first, -1, -1, back), endOf(second, 1, -1, across), across, gap);
  const filled: StudioPathRing = [from.first.spot, to.first.spot, to.second.spot, from.second.spot];
  return {
    ring: [...walk(first.ring, to.first.next, from.first.next), ...from.between, ...walk(second.ring, from.second.next, to.second.next), ...to.between.toReversed()],
    filled,
  };
}

/** 손으로 맞춰 놓아 1px 안쪽으로 어긋난 네모는 네모로 둔다. */
function squareUp(ring: StudioPathRing): StudioPathRing {
  const xs = ring.map(([x]) => x), ys = ring.map(([, y]) => y);
  const [left, right, top, bottom] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  const corners: StudioPathRing = [[left, top], [right, top], [right, bottom], [left, bottom]];
  const isSquare = ring.length === 4 && corners.every(([x, y]) => ring.some((spot) => Math.abs(spot[0] - x) <= ALIGNED && Math.abs(spot[1] - y) <= ALIGNED));
  return isSquare ? corners : ring;
}

type Outcome = { readonly ring: StudioPathRing } | StudioCutOutlineBlock;

/** 다각형 계산으로 더한다. */
function addUp(rings: readonly StudioPathRing[], clipping: StudioPolygonClipping): Outcome {
  try {
    const [first, ...rest] = rings.map((ring) => [roundRing(ring)]);
    const [outline, ...others] = normalizeMultiPolygon(clipping.union(first!, ...rest)).filter(([ring]) => ring !== undefined && hasArea(ring, 1));
    const [ring, ...holes] = outline ?? [];
    if (!ring || others.length > 0) return "apart";
    return holes.some((hole) => hasArea(hole, 1)) ? "hole" : { ring };
  } catch {
    return "too-complex";
  }
}

export function joinStudioCutOutlines(
  first: FrameLikeShape, second: FrameLikeShape, clipping: StudioPolygonClipping,
): StudioCutOutlineJoin | { readonly ok: false; readonly reason: StudioCutOutlineBlock } {
  const [a, b] = [studioCutRing(first), studioCutRing(second)];
  const [sides, ...parallel] = facingSidesOf(a, b);
  // 같은 간격을 사이에 두고 떨어진 변이 또 있으면, 메운 자리들이 가운데를 에워싼다.
  if (parallel.length > 0) return { ok: false, reason: "hole" };
  const stitched = sides ? stitch(sides) : null;
  const isSimple = stitched !== null && !hasPolygonSelfIntersection(dropStraightSpots(stitched.ring).map(([x, y]) => ({ x, y })));
  const outcome = stitched && isSimple ? { ring: stitched.ring } : addUp(stitched ? [a, b, stitched.filled] : [a, b], clipping);
  if (typeof outcome === "string") return { ok: false, reason: outcome };
  const shape = frameShapeFromPolygon(squareUp(dropStraightSpots(dropStraightSpots(outcome.ring))).flat());
  if (shape.points && !isStudioFramePolygonPoints(shape.points)) return { ok: false, reason: "too-complex" };
  return { ok: true, shape, gap: sides?.gap ?? 0, filled: stitched?.filled ?? null };
}
