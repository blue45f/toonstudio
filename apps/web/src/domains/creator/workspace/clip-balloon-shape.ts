/**
 * `.clip`에서 서로 닿은 말풍선들을 이어 Studio 말풍선 하나의 모양을 만든다.
 *
 * CSP에서는 꼬리도 말풍선이고, 손으로 그린 꼬리나 이어 붙인 풍선은 꼬리 표시 없이 겹쳐 둔 말풍선이다. 안쪽을 따로 칠하고 서로의 안쪽에 든 테두리를
 * 감추므로(`clip-balloon-convert.ts`), 보이는 테두리를 끝끼리 이으면 모두 합친 둘레가 된다. Studio 말풍선은 둘레 하나를 한 가지 굵기로 긋고 안쪽을
 * 한 가지 색으로 칠하므로, 그렇게 그려도 원본과 같아 보이는 것만 바꾼다.
 */
import { clipMainBalloons } from "../../../../../../packages/studio-format-gateway/src/chunked-sqlite-vector-paint";
import type { ClipVectorObject } from "../../../../../../packages/studio-format-gateway/src/chunked-sqlite-vector-types";
import type { ClipBalloonArt } from "./clip-balloon-convert";
import { CLIP_PAGE_TOLERANCE, simplifyClipInk, type ClipInk } from "./clip-ink";

export interface ClipBalloonShape {
  /** 합친 둘레(페이지 px, x와 y가 번갈아 온다). 첫 점을 끝에서 되풀이하지 않는다. */
  readonly points: readonly number[];
  readonly fill: string;
  readonly stroke: string;
  /** 테두리의 굵기(페이지 px). 테두리가 없으면 0이다. */
  readonly strokeWidth: number;
  /** 원본의 굵기가 눈에 띄게 달라져 평균에 맞췄는지. */
  readonly isLeveled: boolean;
  /** 합친 말풍선과 꼬리가 목록에서 몇 번째인지. */
  readonly members: readonly number[];
}

export const CLIP_TRANSPARENT = "transparent";

/** 한 목록에서 살펴보는 말풍선의 최대 수와, 서로 닿는지 견주는 변의 짝의 최대 수. 넘는 목록은 말풍선으로 바꾸지 않는다. */
const MAX_BALLOONS = 500;
const MAX_EDGE_PAIRS = 50_000_000;
/** 둘레의 꼭짓점 수의 한도. 실시간 동기화가 받는 요소의 크기 안에 들게 한다. */
const MAX_POINTS = 400;
/** 꼭짓점을 줄이려고 둘레에서 벗어나도 되는 거리의 한도(페이지 px). */
const MAX_TOLERANCE = 0.5;
/** 이어진 것으로 보는 두 끝의 거리(페이지 px). */
const JOIN_GAP = 0.05;
/** 굵기가 평균에서 벗어난 정도(평균의 배수). 넘으면 붓 느낌이 나는 선이라 한 굵기로 그을 수 없다. */
const MAX_WIDTH_SPREAD = 0.25;
/** 이보다 크면 한 굵기로 맞춘 것을 알린다. */
const LEVEL_WIDTH_SPREAD = 0.1;
/** 이보다 진한 테두리는 다 채운 것으로 본다. */
const SOLID_DENSITY = 0.85;

const meets = (a: ClipInk, atA: number, b: ClipInk, atB: number): boolean =>
  Math.hypot(a.x.at(atA)! - b.x.at(atB)!, a.y.at(atA)! - b.y.at(atB)!) <= JOIN_GAP;

const reversed = ({ x, y, radius }: ClipInk): ClipInk => ({ x: x.toReversed(), y: y.toReversed(), radius: radius.toReversed() });

/** 선들을 끝끼리 이어 닫힌 둘레 하나로 만든다. 끝 점은 첫 점과 자리가 같다. 이어지지 않는 선이 있거나 닫히지 않으면 null이다. */
function joinOutline([first, ...others]: readonly ClipInk[]): ClipInk | null {
  if (first === undefined) return null;
  let joined = first;
  const rest = [...others];
  while (rest.length > 0) {
    const at = rest.findIndex((line) => meets(line, 0, joined, -1) || meets(line, -1, joined, -1));
    if (at < 0) return null;
    const [line] = rest.splice(at, 1) as [ClipInk];
    const next = meets(line, 0, joined, -1) ? line : reversed(line);
    joined = { x: [...joined.x, ...next.x.slice(1)], y: [...joined.y, ...next.y.slice(1)], radius: [...joined.radius, ...next.radius.slice(1)] };
  }
  return meets(joined, 0, joined, -1) ? joined : null;
}

/** 선의 평균 굵기(페이지 px)와, 거기서 벗어난 거리의 평균(평균 굵기의 배수). 두 점 사이의 굵기는 곧게 변한다. */
function meanWidth({ x, y, radius }: ClipInk): { readonly width: number; readonly spread: number } {
  const sides = radius.slice(1).map((value, index) => ({ from: radius[index]! * 2, to: value * 2, length: Math.hypot(x[index + 1]! - x[index]!, y[index + 1]! - y[index]!) }));
  const total = sides.reduce((sum, { length }) => sum + length, 0);
  const width = sides.reduce((sum, { from, to, length }) => sum + ((from + to) / 2) * length, 0) / total;
  const strayed = sides.reduce((sum, side) => {
    const [from, to] = [side.from - width, side.to - width];
    return sum + side.length * (from * to >= 0 ? Math.abs(from + to) / 2 : (from ** 2 + to ** 2) / (2 * Math.abs(to - from)));
  }, 0);
  return { width, spread: strayed / total / width };
}

/** 처음과 끝이 같은 둘레를 꼭짓점 `MAX_POINTS`개 안으로 줄인다. 너무 많이 벗어나야 하면 null이다. */
function outlinePoints({ x, y }: Pick<ClipInk, "x" | "y">): readonly number[] | null {
  const path: ClipInk = { x, y, radius: x.map(() => 0) };
  for (let tolerance = CLIP_PAGE_TOLERANCE; tolerance <= MAX_TOLERANCE; tolerance *= 2) {
    const kept = simplifyClipInk(path, tolerance);
    const count = kept.x.length - 1;
    if (count > MAX_POINTS) continue;
    return count < 3 ? null : kept.x.slice(0, count).flatMap((value, index) => [Math.round(value * 100) / 100, Math.round(kept.y[index]! * 100) / 100]);
  }
  return null;
}

interface Bounds {
  readonly left: number;
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
}

/** 둘레를 감싸는 네모. */
export function clipRingBounds(ring: readonly number[]): Bounds {
  let [left, top, right, bottom] = [Infinity, Infinity, -Infinity, -Infinity];
  for (let at = 0; at < ring.length; at += 2) {
    left = Math.min(left, ring[at]!);
    right = Math.max(right, ring[at]!);
    top = Math.min(top, ring[at + 1]!);
    bottom = Math.max(bottom, ring[at + 1]!);
  }
  return { left, top, right, bottom };
}

/** 점이 둘레의 안쪽에 있는지(짝홀 규칙). */
function isInside(ring: readonly number[], x: number, y: number): boolean {
  let inside = false;
  for (let at = 0, before = ring.length - 2; at < ring.length; before = at, at += 2) {
    const [fromX, fromY, toX, toY] = [ring[before]!, ring[before + 1]!, ring[at]!, ring[at + 1]!];
    if (fromY > y !== toY > y && x < fromX + ((y - fromY) * (toX - fromX)) / (toY - fromY)) inside = !inside;
  }
  return inside;
}

/** 두 둘레의 변이 서로 가로지르는지. */
function isCrossing(a: readonly number[], b: readonly number[]): boolean {
  const side = (ax: number, ay: number, bx: number, by: number, x: number, y: number): number => Math.sign((bx - ax) * (y - ay) - (by - ay) * (x - ax));
  for (let i = 0, before = a.length - 2; i < a.length; before = i, i += 2) {
    const [ax, ay, bx, by] = [a[before]!, a[before + 1]!, a[i]!, a[i + 1]!];
    for (let j = 0, previous = b.length - 2; j < b.length; previous = j, j += 2) {
      const [cx, cy, dx, dy] = [b[previous]!, b[previous + 1]!, b[j]!, b[j + 1]!];
      if (side(ax, ay, bx, by, cx, cy) * side(ax, ay, bx, by, dx, dy) <= 0 && side(cx, cy, dx, dy, ax, ay) * side(cx, cy, dx, dy, bx, by) <= 0) return true;
    }
  }
  return false;
}

/** 두 도형이 조금이라도 겹치거나 닿는지. */
const isTouching = (a: readonly number[], b: readonly number[]): boolean =>
  isInside(a, b[0]!, b[1]!) || isInside(b, a[0]!, a[1]!) || isCrossing(a, b);

/** 꼬리와 주 말풍선, 서로 닿은 말풍선끼리 묶는다. 묶음마다 객체가 목록에서 몇 번째인지를 차례로 담는다. 견줄 것이 너무 많으면 비어 있다. */
function balloonGroups(objects: readonly ClipVectorObject[], rings: readonly (readonly number[])[]): readonly (readonly number[])[] {
  const boxes = rings.map(clipRingBounds);
  let pairs = 0;
  const groupOf = objects.map((_object, index) => index);
  const join = (a: number, b: number): void => {
    const [kept, merged] = [groupOf[a]!, groupOf[b]!];
    for (const [index, group] of groupOf.entries()) if (group === merged) groupOf[index] = kept;
  };
  for (const [index, main] of clipMainBalloons(objects).entries()) join(objects.indexOf(main), index);
  for (const [index, box] of boxes.entries()) {
    for (const [other, near] of boxes.slice(0, index).entries()) {
      if (groupOf[other] === groupOf[index] || box.right < near.left || near.right < box.left || box.bottom < near.top || near.bottom < box.top) continue;
      pairs += (rings[index]!.length * rings[other]!.length) / 4;
      if (pairs > MAX_EDGE_PAIRS) return [];
      if (isTouching(rings[index]!, rings[other]!)) join(other, index);
    }
  }
  return [...new Set(groupOf)].map((group) => groupOf.flatMap((value, index) => (value === group ? [index] : [])));
}

/** 한 묶음의 모양. 한 둘레로 그릴 수 없으면 null이다. */
function groupShape(members: readonly number[], objects: readonly ClipVectorObject[], { fills, outlines }: ClipBalloonArt): ClipBalloonShape | null {
  if (members.some((index) => objects[index]!.kind !== "balloon" || !objects[index]!.closed)) return null;
  const painted = members.flatMap((index) => fills[index] ?? []);
  const fill = painted[0]?.color ?? CLIP_TRANSPARENT;
  // 일부만 칠하거나 비쳐 보이면 한 도형으로 칠할 수 없다.
  if ((painted.length > 0 && painted.length < members.length) || painted.some(({ color, opacity }) => color !== fill || opacity < 1)) return null;
  const lines = members.flatMap((index) => outlines[index]!);
  if (lines.length === 0) {
    // 테두리가 없으면 합친 둘레를 알 수 없으므로, 하나뿐일 때만 안쪽의 둘레를 쓴다.
    const [ring] = members.length === 1 ? painted : [];
    const closed = [...(ring?.points ?? []), ...(ring?.points.slice(0, 2) ?? [])];
    const points = outlinePoints({ x: closed.filter((_value, at) => at % 2 === 0), y: closed.filter((_value, at) => at % 2 === 1) });
    return points === null ? null : { points, fill, stroke: CLIP_TRANSPARENT, strokeWidth: 0, isLeveled: false, members };
  }
  const [{ color }] = lines as [(typeof lines)[number]];
  if (lines.some((line) => line.color !== color || line.density < SOLID_DENSITY)) return null;
  const outline = joinOutline(lines.map(({ ink }) => ink));
  if (outline === null) return null;
  const { width, spread } = meanWidth(outline);
  const points = spread <= MAX_WIDTH_SPREAD ? outlinePoints(outline) : null;
  return points === null ? null : { points, fill, stroke: color, strokeWidth: Math.round(width * 100) / 100, isLeveled: spread > LEVEL_WIDTH_SPREAD, members };
}

/** 목록의 말풍선 가운데 Studio 말풍선 하나로 그려도 되는 것의 모양. 서로 다른 모양은 닿지 않는다. */
export function clipBalloonShapes(objects: readonly ClipVectorObject[], art: ClipBalloonArt): readonly ClipBalloonShape[] {
  if (objects.length > MAX_BALLOONS) return [];
  const rings = objects.map((_object, index) => art.fills[index]?.points ?? art.outlines[index]!.flatMap(({ ink }) => ink.x.flatMap((x, at) => [x, ink.y[at]!])));
  return balloonGroups(objects, rings).flatMap((members) => groupShape(members, objects, art) ?? []);
}
