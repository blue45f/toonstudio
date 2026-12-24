/**
 * 말풍선 하나의 본체와 꼬리를 한 윤곽(`customShapePoints`)으로 만드는 계산.
 * 지금 화면에 보이는 윤곽에서 시작하므로 작가가 다듬은 본체 점은 그대로 남고 꼬리만 바뀐다.
 */
import { ringSignedArea, unionStudioPolygons, type StudioPathRing } from "../vector/studio-polygon-union";

import { authorBalloonFromCurveControlPoints, buildMultiJointBalloonTail } from "./studio-balloon-pen-and-tails";
import {
  computeBubbleShapeGeometry, hasCustomBubbleShape, sampleBubblePathDataToPolygon, type BubbleShapeTheme,
} from "./studio-bubble-custom-shape";
import { bubbleSilhouetteLocalPolygon } from "./studio-bubble-merge";
import { normalizeExtraTails, thoughtBubbleBodyPath, thoughtTailDots, type BubbleTailDirection } from "./studio-bubble-path";

import type { BubbleEl } from "../studio-element-model";

export type BalloonOutlineTool = "spline" | "jointed" | "lightning";

export type BalloonOutlineFailure =
  /** 본체와 꼬리가 한 덩어리로 이어지지 않거나 사이에 빈 곳이 남는다. */
  | "split"
  /** 떨어진 방울은 한 윤곽에 담을 수 없다. */
  | "thought-dots"
  | "already-smooth"
  | "failed";

export type BalloonOutlineResult =
  | { readonly ok: true; readonly patch: Partial<BubbleEl> }
  | { readonly ok: false; readonly reason: BalloonOutlineFailure };

/** 꼬리가 나가는 쪽을 v로 놓은 자리표. 네 방향을 같은 식으로 다룬다. */
type Point = readonly [u: number, v: number];

interface TailFrame {
  /** 말풍선 상자에서 꼬리가 나가는 변의 v. */
  readonly level: number;
  readonly span: number;
  readonly toFrame: (point: Point) => Point;
  readonly toLocal: (point: Point) => Point;
}

interface TailPlacement {
  readonly direction: BubbleTailDirection;
  readonly ratio: number;
  readonly length: number;
  readonly base: number;
}

interface CutTail {
  /** 꼬리를 뗀 본체. 꼬리가 있던 자리는 두 뿌리를 곧게 이어 닫는다. */
  readonly body: Point[];
  readonly sides: Point[];
  /** 꼬리가 본체에서 나오는 두 점. */
  readonly roots: readonly [enter: Point, leave: Point];
  /** 새 꼬리를 심을 v. */
  readonly from: number;
  readonly tip: Point;
}

/** 꼬리를 심을 자리. `side`는 먼저 휘는 쪽이다. */
interface TailStance {
  readonly center: number;
  readonly base: number;
  readonly side: number;
}

const OUTSIDE = 0.5;
const MIN_TAIL_DEPTH = 4;
/** 폭에 대한 깊이. 둥근 본체의 아랫배는 폭이 좁아져도 이만큼 뾰족하지 않다. */
const MIN_TAIL_SHARPNESS = 0.25;
const MAX_TAIL_LENGTH = 240;
/** 이보다 뾰족하게 나온 끝(꼬리·가시)은 곡선으로 둥글리지 않는다. */
const SHARP_TURN = (125 * Math.PI) / 180;
const VISIBLE_TURN = (18 * Math.PI) / 180;
/** 꼬리와 본체가 만나는 자리는 이만큼 넘게 안으로 꺾인다. */
const ROOT_TURN = (20 * Math.PI) / 180;
const CURVE_TURN = (12 * Math.PI) / 180;
const CURVE_STEP = 9;
/** 저장하며 소수 둘째 자리로 다듬은 점도 같은 선 위에 있다고 본다. */
const SAME_LINE = 0.05;
/** 선이 스치며 생긴 이만한 조각은 눈에 띄지 않는다. */
const SPECK_AREA = 4;
/** 가시 사이처럼 꼬리 밑동 옆에 갇힌 작은 틈은 메운다. 짧은 변의 제곱에 대한 넓이 비율이다. */
const SMALL_GAP_RATIO = 0.03;
/** 별·하트·톱니처럼 모양 자체가 뜻인 종류. 곡선으로 바꿔도 그 모양에서 시작한다. */
const OWN_SILHOUETTE: ReadonlySet<string> = new Set(["shout", "angry", "heart", "scared"]);

const clamp = (value: number, min: number, max: number): number => Math.min(max, Math.max(min, value));

function tailFrame(direction: BubbleTailDirection, width: number, height: number): TailFrame {
  switch (direction) {
    case "top":
      return { level: 0, span: width, toFrame: ([x, y]) => [x, -y], toLocal: ([u, v]) => [u, -v] };
    case "left":
      return { level: 0, span: height, toFrame: ([x, y]) => [y, -x], toLocal: ([u, v]) => [-v, u] };
    case "right":
      return { level: width, span: height, toFrame: ([x, y]) => [y, x], toLocal: ([u, v]) => [v, u] };
    default:
      return { level: height, span: width, toFrame: (point) => point, toLocal: (point) => point };
  }
}

/**
 * 꼬리가 있는 말풍선인지. 꼬리를 꺼 둔 말풍선에 꼬리를 붙이면 «꼬리 없음»은 그대로 두고 붙인 자리(`tailXRatio`)만 적는다.
 * 그래야 다음 단추가 그 꼬리를 갈아 끼우면서도, 기본 모양으로 되돌렸을 때 꺼 둔 꼬리가 나타나지 않는다.
 */
export const balloonHasTail = (bubble: BubbleEl): boolean => (bubble.tail ?? "left") !== "none"
  || (hasCustomBubbleShape(bubble.customShapePoints) && bubble.tailXRatio !== undefined);

/** 직접 만든 윤곽이 상자의 아래보다 위로 더 나와 있는지. */
function protrudesUpward({ customShapePoints: points, height }: BubbleEl): boolean {
  if (!hasCustomBubbleShape(points)) return false;
  const heights = points!.filter((_, index) => index % 2 === 1);
  return -Math.min(...heights) > Math.max(MIN_TAIL_DEPTH, Math.max(...heights) - height);
}

/** 화면에 보이는 꼬리의 자리. 꼬리를 그리지 않는 종류는 저장된 값의 자리다. */
function tailPlacement(bubble: BubbleEl, theme: BubbleShapeTheme): TailPlacement {
  const mirror = bubble.tail === "right" ? "right" : "left";
  const { tailSpec } = computeBubbleShapeGeometry({
    width: bubble.width, height: bubble.height, theme, tail: mirror, tailDirection: bubble.tailDirection,
    tailXRatio: bubble.tailXRatio, tailHeight: bubble.tailHeight, tailBase: bubble.tailBase,
  });
  const spec = tailSpec!;
  if (bubble.variant === "scared") {
    // 기본 모양은 저장된 방향과 상관없이 꼬리를 아래에 그린다. 위아래로 뒤집은 윤곽에서는 그 꼬리가 위에 있다.
    const direction = protrudesUpward(bubble) ? "top" : "bottom";
    const isLevel = spec.direction === "top" || spec.direction === "bottom";
    return { ...spec, ratio: isLevel ? spec.ratio : 0.35, direction };
  }
  if (bubble.variant === "thought") {
    const horizontal = spec.direction === "bottom" || spec.direction === "top";
    const [dot] = thoughtTailDots({
      width: bubble.width, height: bubble.height, direction: spec.direction, mirror, ratio: bubble.tailXRatio, length: bubble.tailHeight,
    });
    if (dot) return { ...spec, ratio: horizontal ? dot.x / bubble.width : dot.y / bubble.height };
  }
  return spec;
}

/** 화면에 보이는 윤곽. 다듬은 점이 있으면 그 점 그대로다. */
function visibleOutline(bubble: BubbleEl, theme: BubbleShapeTheme): Point[] {
  // 생각 말풍선은 호 두 개로 그린 타원이라 기본 표본 수로는 각이 보인다.
  const points = bubble.variant === "thought" && !hasCustomBubbleShape(bubble.customShapePoints)
    ? sampleBubblePathDataToPolygon(thoughtBubbleBodyPath(bubble.width, bubble.height), 16)
    : bubbleSilhouetteLocalPolygon(bubble, theme);
  return Array.from({ length: Math.floor(points.length / 2) }, (_, index): Point => [points[index * 2]!, points[index * 2 + 1]!]);
}

function atLevel([au, av]: Point, [bu, bv]: Point, level: number): Point {
  const share = Math.abs(bv - av) < 1e-9 ? 0 : clamp((level - av) / (bv - av), 0, 1);
  return [au + (bu - au) * share, level];
}

/** `line`보다 바깥으로 나간 덩어리 가운데 `at`을 품었거나 가장 가까운 것. */
function lumpBeyond(turned: readonly Point[], line: number, at: number): { readonly from: number; readonly to: number; readonly away: number } | null {
  let nearest: { readonly from: number; readonly to: number; readonly away: number } | null = null;
  for (let index = 1; index < turned.length; index += 1) {
    if (turned[index]![1] <= line) continue;
    const from = index;
    while (turned[index + 1]![1] > line) index += 1;
    const [enter, leave] = [atLevel(turned[from - 1]!, turned[from]!, line)[0], atLevel(turned[index]!, turned[index + 1]!, line)[0]];
    const away = Math.max(0, Math.min(enter, leave) - at, at - Math.max(enter, leave));
    if (!nearest || away < nearest.away) nearest = { from, to: index, away };
  }
  return nearest;
}

/** 점마다 꺾인 각. 양수면 바깥으로 나온 모서리, 음수면 안으로 파인 모서리다. */
function turnsOf(ring: readonly Point[]): number[] {
  const winding = Math.sign(ringSignedArea(ring.map(([u, v]): [number, number] => [u, v])));
  return ring.map((point, index) => {
    const [before, after] = [ring[(index + ring.length - 1) % ring.length]!, ring[(index + 1) % ring.length]!];
    const turn = Math.atan2(after[1] - point[1], after[0] - point[0]) - Math.atan2(point[1] - before[1], point[0] - before[0]);
    return Math.atan2(Math.sin(turn), Math.cos(turn)) * winding;
  });
}

/**
 * `at` 자리에서 상자 밖으로 뻗은 꼬리를 떼어 낸다. 본체도 상자 밖으로 나온 윤곽에서는 덩어리가 넓게 잡히므로
 * 꼬리만 남는 높이까지 바깥으로 훑는다. 그래서 옆의 가시나 볼록한 본체는 꼬리로 보지 않는다.
 */
function cutTail(ring: readonly Point[], level: number, at: number, maxWidth: number, reach: number): CutTail | null {
  // 가장 안쪽 점에서 돌기 시작하면 어느 높이에서 잘라도 꼬리가 두 토막으로 나뉘지 않는다.
  const start = ring.reduce((inmost, [, v], index) => (v < ring[inmost]![1] ? index : inmost), 0);
  if (!(ring[start]![1] <= level + OUTSIDE)) return null;
  const rotated = [...ring.slice(start), ...ring.slice(0, start)];
  const turned = [...rotated, ring[start]!];
  const neckAt = (line: number, near: number) => {
    const lump = lumpBeyond(turned, line, near);
    if (!lump) return null;
    // 상자의 변에서 갈라지는 보통 꼬리는 변에 맞춰 잘라야 본체가 곧게 닫힌다.
    const edge = line === level + OUTSIDE ? level : line;
    const neck = [atLevel(turned[lump.from - 1]!, turned[lump.from]!, edge), atLevel(turned[lump.to]!, turned[lump.to + 1]!, edge)] as const;
    return { ...lump, edge, neck, width: Math.abs(neck[0][0] - neck[1][0]) };
  };
  const lines = [...new Set(ring.map(([, v]) => v))].sort((left, right) => left - right);
  let cut: ReturnType<typeof neckAt> = null;
  for (const line of [level + OUTSIDE, ...lines.filter((v) => v > level + OUTSIDE)]) {
    cut = neckAt(line, at);
    if (!cut || cut.away > reach) return null;
    if (cut.width <= maxWidth) break;
  }
  if (!cut || cut.width > maxWidth) return null;
  const tip = turned.slice(cut.from, cut.to + 1).reduce((far, point) => (point[1] > far[1] ? point : far));
  if (cut.width < 2 || tip[1] - cut.edge < Math.max(MIN_TAIL_DEPTH, cut.width * MIN_TAIL_SHARPNESS)) return null;
  // 하트처럼 본체가 상자에 닿지 않으면 꼬리가 상자 안쪽에서 시작한다. 목이 넓어지기 전까지 안으로 옮겨야 뿌리가 남지 않는다.
  for (const line of lines.filter((v) => v < cut!.edge).reverse()) {
    const deeper = neckAt(line, tip[0]);
    if (!deeper || deeper.from > cut.from || deeper.to < cut.to || deeper.width > maxWidth) break;
    cut = deeper;
  }
  // 비탈에서 나온 꼬리는 한쪽 옆선이 더 깊이 내려간다. 본체와 만나는 오목한 모서리까지 따라간다.
  const turns = turnsOf(rotated);
  const follow = (first: number, step: 1 | -1, neck: Point): number | null => {
    for (let index = first; index > 0 && index < rotated.length; index += step) {
      const [u, v] = rotated[index]!;
      if (v > turned[index - step]![1] || Math.abs(u - neck[0]) > maxWidth / 2) return null;
      if (turns[index]! < -ROOT_TURN) return index;
    }
    return null;
  };
  const [enter, leave] = [follow(cut.from - 1, -1, cut.neck[0]), follow(cut.to + 1, 1, cut.neck[1])];
  const [first, last] = [enter === null ? cut.from : enter + 1, leave === null ? cut.to : leave - 1];
  const roots = [enter === null ? cut.neck[0] : rotated[enter]!, leave === null ? cut.neck[1] : rotated[leave]!] as const;
  const body = withoutRepeats([...rotated.slice(0, first), ...roots, ...rotated.slice(last + 1)]);
  return { body, sides: rotated.slice(first, last + 1), roots, from: crossings(body, (roots[0][0] + roots[1][0]) / 2)[0] ?? cut.edge, tip };
}

function distanceToRing([u, v]: Point, ring: readonly Point[]): number {
  return Math.min(...ring.map(([au, av], index) => {
    const [bu, bv] = ring[(index + 1) % ring.length]!;
    const [du, dv] = [bu - au, bv - av];
    const share = clamp(((u - au) * du + (v - av) * dv) / (du * du + dv * dv || 1), 0, 1);
    return Math.hypot(u - au - du * share, v - av - dv * share);
  }));
}

const isNear = ([u, v]: Point, points: readonly Point[], reach = SAME_LINE): boolean =>
  points.some(([pu, pv]) => Math.hypot(u - pu, v - pv) < reach);

/**
 * 이 서랍이 붙인 꼬리면 같은 식으로 다시 그려 그 점만 걷어 낸다. 휜 옆선은 높이마다 폭이 달라 목을 재서는 뿌리를 알 수 없다.
 * `own`은 이 종류의 꼬리 없는 본체다. 다듬은 적이 없으면 꼬리에 가려졌던 가시나 골까지 되살린다.
 */
function recallTail(ring: readonly Point[], tip: Point, { center, base, side }: TailStance, own: readonly Point[]): CutTail | null {
  const at = ring.indexOf(tip);
  for (const kind of ["speech", "lightning"] as const) {
    for (const step of [1, -1]) {
      const drawFrom = (from: number) => bentTail(kind, [center, from], tip, base, side);
      /** 꼬리 끝에서 `steps`번째 옆점. 그린 윤곽과 다시 그린 꼬리에서 차례로 찾는다. */
      const drawnPoint = (steps: number) => ring[(at + step * steps + ring.length * steps) % ring.length]!;
      const madePoint = (sides: readonly Point[], steps: number) => sides[sides.findIndex((point) => isNear(point, [tip])) - steps];
      // 뿌리가 깊을수록 옆점도 안쪽에 있다. 그 점이 맞을 때까지 뿌리의 높이를 좁힌다.
      const rootFor = (steps: number): number => {
        let [deep, shallow] = [tip[1] - MAX_TAIL_LENGTH * 2, tip[1] - 1];
        for (let round = 0; round < 32; round += 1) {
          const middle = (deep + shallow) / 2;
          const made = madePoint(drawFrom(middle), steps);
          if (made && made[1] < drawnPoint(steps)[1]) deep = middle;
          else shallow = middle;
        }
        return (deep + shallow) / 2;
      };
      // 끝에 가까운 점은 뿌리가 조금 달라도 거의 그대로다. 대강 맞춘 뒤 뿌리에 가장 가까운 점으로 다시 맞춘다.
      const rough = drawFrom(rootFor(1));
      let steps = 1;
      for (let made = madePoint(rough, 2); made && isNear(made, [drawnPoint(steps + 1)], 1); made = madePoint(rough, steps + 1)) steps += 1;
      const from = rootFor(steps);
      const sides = drawFrom(from);
      // 뿌리 쪽 점은 본체에 가려지기도 한다. 끝과 옆점 둘이 꼭 맞으면 우연이 아니다.
      if (sides.filter((point) => isNear(point, ring)).length < 3) continue;
      const first = sides[0]![0] >= sides.at(-1)![0] ? base / 2 : -base / 2;
      const roots = [[center + first, from], [center - first, from]] as const;
      const body = withoutRepeats(ring.filter((point) => !isNear(point, [...sides, ...roots])));
      // 겹치려고 본체 안으로 늘린 밑동은 가시 사이 골에서 드러나기도 한다. 작가가 다듬은 점이 아니다.
      const isUnder = ([u, v]: Point) => Math.abs(u - center) < base / 2 + SAME_LINE && v < from + SAME_LINE;
      const isOwn = body.every((point) => isUnder(point) || distanceToRing(point, own) < SAME_LINE);
      return { body: isOwn ? [...own] : body, sides, roots, from, tip };
    }
  }
  return null;
}

/** 꼬리만 손보고 본체는 다듬지 않은 윤곽이면, 꼬리가 갈라져 나온 자리까지 이 종류의 본체를 되살린다. */
function cutToOwnBody(ring: readonly Point[], tip: Point, { center, base }: TailStance, own: readonly Point[]): CutTail | null {
  const start = ring.indexOf(tip);
  const rotated = [...ring.slice(start), ...ring.slice(0, start)];
  const isBody = rotated.map((point) => distanceToRing(point, own) < SAME_LINE);
  const [leave, enter] = [isBody.indexOf(true), isBody.lastIndexOf(true)];
  if (leave < 0) return null;
  const inward = own.reduce((sum, [, v]) => sum + v, 0) / own.length;
  // 꼬리 옆에 가시가 있으면 꼬리의 밑동이 가시 너머 골에서 다시 드러난다. 그 밖의 점은 작가가 다듬은 것이다.
  const bared = rotated.slice(leave, enter + 1).filter((_, index) => !isBody[leave + index]);
  if (!bared.every(([u, v]) => v > inward && Math.abs(u - center) < base * 0.75)) return null;
  const roots = [rotated[enter]!, rotated[leave]!] as const;
  const [left, right] = roots.map(([u]) => u).sort((a, b) => a - b) as [number, number];
  // 비탈에서는 두 뿌리의 높이가 달라 잰 폭이 심을 때의 폭과 다르다. 한쪽이라도 제자리면 옮긴 적이 없는 꼬리다.
  const isMoved = ![...roots, ...bared].some(([u]) => Math.abs(Math.abs(u - center) - base / 2) < SAME_LINE);
  const middle = isMoved ? (left + right) / 2 : center;
  const isCovered = ([u, v]: Point) => v > inward && Math.abs(u - middle) < Math.max(base, right - left);
  // 직접 그린 윤곽도 점 몇 개는 우연히 기본 모양 위에 있다. 꼬리에 가린 자리 말고는 기본 모양의 점이 모두 있어야 그 모양이다.
  if (!own.every((point) => isCovered(point) || isNear(point, ring))) return null;
  const from = crossings(own, middle)[0];
  if (from === undefined) return null;
  const half = (isMoved ? right - left : base) / 2;
  const turn = roots[0][0] <= roots[1][0] ? half : -half;
  return {
    body: [...own], sides: [...rotated.slice(enter + 1), ...rotated.slice(0, leave)],
    roots: [[middle - turn, from], [middle + turn, from]], from, tip,
  };
}

function withoutRepeats(ring: readonly Point[]): Point[] {
  return ring.filter(([u, v], index) => {
    const [pu, pv] = ring[(index + ring.length - 1) % ring.length]!;
    return Math.hypot(u - pu, v - pv) > 0.01;
  });
}

/** `at`을 지나는 선이 윤곽과 만나는 v. 바깥쪽부터 센다. */
function crossings(ring: readonly Point[], at: number): number[] {
  const values: number[] = [];
  ring.forEach(([au, av], index) => {
    const [bu, bv] = ring[(index + 1) % ring.length]!;
    if (au <= at !== bu <= at) values.push(av + ((at - au) / (bu - au)) * (bv - av));
  });
  return values.sort((a, b) => b - a);
}

/** 꼬리 밑동을 본체 안으로 얼마나 넣어야 두 도형이 겹치는지. 본체 반대쪽을 뚫지 않게 막는다. */
function embedDepth(body: readonly Point[], enter: number, leave: number, from: number): number {
  // 가시 사이 골처럼 밑동 안쪽만 깊이 파인 윤곽도 있어 폭 전체를 훑는다.
  const spans = Array.from({ length: 9 }, (_, index) => crossings(body, enter + ((leave - enter) * index) / 8)).filter((span) => span.length > 0);
  const edge = Math.min(from, ...spans.map((span) => span[0]!));
  const far = Math.max(...spans.map((span) => span.at(-1)!));
  return clamp(from - edge + 2, 2, Math.max(2, (from - far) * 0.8));
}

/** 두 뿌리에서 본체와 겹치도록 안쪽으로 늘린 꼬리. */
function plantTail(body: readonly Point[], sides: readonly Point[], [enter, leave]: CutTail["roots"]): Point[] {
  const [near, far] = [Math.min(enter[1], leave[1]), Math.max(enter[1], leave[1])];
  const inner = Math.min(near - 2, far - embedDepth(body, enter[0], leave[0], far));
  return [[enter[0], inner], enter, ...sides, leave, [leave[0], inner]];
}

function bentTail(kind: "speech" | "lightning", root: Point, tip: Point, base: number, side: number): Point[] {
  const [du, dv] = [tip[0] - root[0], tip[1] - root[1]];
  const sway = side * clamp(base * (kind === "speech" ? 0.34 : 0.6), 4, Math.hypot(du, dv) * (kind === "speech" ? 0.15 : 0.26));
  const joint = (share: number, offset: number) => ({ x: root[0] + du * share + offset, y: root[1] + dv * share });
  const { polygonVertices } = buildMultiJointBalloonTail({
    kind, root: { x: root[0], y: root[1] }, tip: { x: tip[0], y: tip[1] }, baseWidthPx: base,
    joints: kind === "speech" ? [joint(0.36, sway), joint(0.68, -sway)] : [joint(0.42, sway), joint(0.58, -sway)],
  });
  // 밑동 가까이에서 변 안쪽으로 되돌아온 점은 빼야 귀퉁이가 제자리에 남는다.
  return polygonVertices.slice(1, -1).flatMap(({ x, y }): Point[] => (y > root[1] + OUTSIDE ? [[x, y]] : []));
}

/** 찍어 둔 점을 모두 지나는 닫힌 곡선(구심 Catmull–Rom). 이미 매끄러우면 점을 늘리지 않는다. */
function curveThrough(ring: readonly Point[]): Point[] {
  const count = ring.length;
  const at = (index: number): Point => ring[(index + count) % count]!;
  const turns = turnsOf(ring);
  const mirrored = ([u, v]: Point, [mu, mv]: Point): Point => [2 * mu - u, 2 * mv - v];
  // 점마다 편집 손잡이가 붙으므로 점이 많은 윤곽은 덜 나눈다.
  const most = count > 24 ? 4 : 8;
  return ring.flatMap((from, index) => {
    const next = (index + 1) % count;
    const to = at(next);
    const sharpFrom = turns[index]! > SHARP_TURN;
    const sharpTo = turns[next]! > SHARP_TURN;
    const turn = Math.max(sharpFrom ? 0 : Math.abs(turns[index]!), sharpTo ? 0 : Math.abs(turns[next]!));
    if (turn < VISIBLE_TURN) return [from];
    const before = sharpFrom ? mirrored(to, from) : at(index - 1);
    const after = sharpTo ? mirrored(from, to) : at(index + 2);
    const steps = clamp(Math.ceil(Math.min(turn / CURVE_TURN, Math.hypot(to[0] - from[0], to[1] - from[1]) / CURVE_STEP)), 1, most);
    return Array.from({ length: steps }, (_, step) => step === 0 ? from : pointOnCurve(before, from, to, after, step / steps));
  });
}

function pointOnCurve(p0: Point, p1: Point, p2: Point, p3: Point, t: number): Point {
  const knot = (a: Point, b: Point) => Math.max(1e-3, Math.sqrt(Math.hypot(b[0] - a[0], b[1] - a[1])));
  const [d1, d2, d3] = [knot(p0, p1), knot(p1, p2), knot(p2, p3)];
  const [t2, t3] = [t * t, t * t * t];
  const axis = (index: 0 | 1): number => {
    const [a, b, c, d] = [p0[index], p1[index], p2[index], p3[index]];
    const m1 = d2 * ((b - a) / d1 - (c - a) / (d1 + d2) + (c - b) / d2);
    const m2 = d2 * ((c - b) / d2 - (d - b) / (d2 + d3) + (d - c) / d3);
    return (2 * t3 - 3 * t2 + 1) * b + (t3 - 2 * t2 + t) * m1 + (3 * t2 - 2 * t3) * c + (t3 - t2) * m2;
  };
  return [axis(0), axis(1)];
}

/** 말풍선 상자에 꼭 맞는 여섯 점 곡선 말풍선. */
function curveBalloon(width: number, height: number): Point[] {
  const curve = authorBalloonFromCurveControlPoints([
    { x: width * 0.13, y: 0 }, { x: width * 0.87, y: 0 }, { x: width, y: height / 2 },
    { x: width * 0.87, y: height }, { x: width * 0.13, y: height }, { x: 0, y: height / 2 },
  ])!;
  return curve.localVertices.map(({ x, y }): Point => [(x / curve.width) * width, (y / curve.height) * height]);
}

/** 도형들을 한 윤곽으로 잇는다. 두 덩어리로 남거나 `gap`보다 넓은 구멍이 생기면 null이다. */
async function weld(rings: readonly (readonly Point[])[], gap: number): Promise<number[] | null> {
  const merged = await unionStudioPolygons(rings.map((ring): [StudioPathRing] => [ring.map(([x, y]): [number, number] => [x, y])]));
  const area = (ring: StudioPathRing): number => Math.abs(ringSignedArea(ring));
  const pieces = merged.filter(([outline]) => outline !== undefined && area(outline) > SPECK_AREA);
  const [outline, ...holes] = pieces.length === 1 ? pieces[0]! : [];
  if (!outline || holes.some((hole) => area(hole) > gap)) return null;
  // -0은 0과 다른 값으로 저장돼 바뀐 것처럼 보인다.
  return outline.flatMap(([x, y]) => [x + 0, y + 0]);
}

/** 밑동이 정해 둔 폭과 비슷한 것만 꼬리로 본다. 더 넓게 잡으면 본체의 아랫배까지 꼬리에 딸려 간다. */
function findTail(ring: readonly Point[], frame: TailFrame, placement: TailPlacement): CutTail | null {
  return cutTail(ring, frame.level, frame.span * placement.ratio, placement.base * 1.25 + 1, Math.max(placement.base, frame.span * 0.3));
}

/** 꼬리를 새로 심을 자리. 밑동이 본체 밖으로 나가지 않게 안으로 당긴다. */
function tailStance(bubble: BubbleEl, placement: TailPlacement, { span }: TailFrame, outline: readonly Point[]): TailStance {
  const [low, high] = [Math.min(...outline.map(([u]) => u)), Math.max(...outline.map(([u]) => u))];
  const base = clamp(placement.base, 6, 120);
  const room = Math.max(0, (high - low - base) / 2 - 2);
  return {
    base, center: clamp(span * placement.ratio, (low + high) / 2 - room, (low + high) / 2 + room),
    side: Math.sign(bubble.tailBend ?? 0) || (bubble.tail === "right" ? 1 : -1),
  };
}

/**
 * 주 꼬리를 뿌리까지 뗀다. 다듬은 윤곽에서는 이 서랍이 붙인 꼬리인지, 본체가 이 종류의 모양 그대로인지를 먼저 본다.
 * 종류마다 본체가 상자에 닿는 자리가 달라, 상자의 변에서만 자르면 옛 꼬리의 뿌리가 남는다.
 */
function uprootTail(bubble: BubbleEl, theme: BubbleShapeTheme, ring: readonly Point[], frame: TailFrame, placement: TailPlacement): CutTail | null {
  const found = balloonHasTail(bubble) ? findTail(ring, frame, placement) : null;
  if (!found || !hasCustomBubbleShape(bubble.customShapePoints)) return found;
  const own = visibleOutline({ ...bubble, customShapePoints: undefined, tail: "none" }, theme).map(frame.toFrame);
  const stance = tailStance(bubble, placement, frame, ring);
  return recallTail(ring, found.tip, stance, own) ?? cutToOwnBody(ring, found.tip, stance, own)
    // 좌우로 뒤집은 윤곽에서는 꼬리가 반대쪽으로 먼저 휜다.
    ?? recallTail(ring, found.tip, { ...stance, side: -stance.side }, own) ?? found;
}

function curvedOutline(bubble: BubbleEl, theme: BubbleShapeTheme): readonly Point[][] | BalloonOutlineFailure {
  const edited = hasCustomBubbleShape(bubble.customShapePoints);
  if (!edited && bubble.variant === "thought" && balloonHasTail(bubble)) return "thought-dots";
  const { width, height } = bubble;
  const main = tailPlacement(bubble, theme);
  let body = visibleOutline(bubble, theme);
  const tails = [main, ...normalizeExtraTails(bubble.extraTails)].flatMap((placement) => {
    const frame = tailFrame(placement.direction, width, height);
    const ring = body.map(frame.toFrame);
    const found = placement === main ? uprootTail(bubble, theme, ring, frame, main) : findTail(ring, frame, placement);
    if (!found) return [];
    body = found.body.map(frame.toLocal);
    return [{ frame, found }];
  });
  const curved = edited || OWN_SILHOUETTE.has(bubble.variant) ? curveThrough(body) : curveBalloon(width, height);
  if (edited && curved.length === body.length) return "already-smooth";
  return [curved, ...tails.map(({ frame, found }) =>
    plantTail(curved.map(frame.toFrame), found.sides, found.roots).map(frame.toLocal))];
}

function tailedOutline(bubble: BubbleEl, theme: BubbleShapeTheme, kind: "speech" | "lightning"): readonly Point[][] {
  const { width, height } = bubble;
  const placement = tailPlacement(bubble, theme);
  const frame = tailFrame(placement.direction, width, height);
  const shortSide = Math.min(width, height);
  const edited = hasCustomBubbleShape(bubble.customShapePoints);
  const outline = visibleOutline(bubble, theme).map(frame.toFrame);
  const stance = tailStance(bubble, placement, frame, outline);
  const old = uprootTail(bubble, theme, outline, frame, placement);
  const body = old?.body ?? outline;
  const base = old ? clamp(Math.abs(old.roots[0][0] - old.roots[1][0]), 6, 120) : stance.base;
  const center = old ? (old.roots[0][0] + old.roots[1][0]) / 2 : stance.center;
  const from = old?.from ?? crossings(body, center)[0] ?? frame.level;
  // 다듬은 윤곽의 꼬리는 작가가 끌어 놓은 끝점을, 아니면 꼬리 길이 칸의 값을 따른다.
  const aim: Point = old && edited
    ? old.tip
    : [center, Math.max(from, frame.level) + clamp(Math.max(placement.length, bubble.tailHeight ?? 0), 0, MAX_TAIL_LENGTH)];
  // 꺾임이 보일 만큼은 길어야 한다. 이미 꺾인 꼬리를 갈아 끼울 때는 뿌리를 다시 재면서 조금 짧게 나와도 끝을 옮기지 않는다.
  const least = Math.max(base * 2.2, shortSide * 0.45) * (old && edited ? 0.85 : 1);
  const stretch = Math.max(1, least / Math.max(1, aim[1] - from));
  const tip: Point = [center + (aim[0] - center) * stretch, from + (aim[1] - from) * stretch];
  const sides = bentTail(kind, [center, from], tip, base, stance.side);
  const first = sides[0]![0] >= sides.at(-1)![0] ? base / 2 : -base / 2;
  return [body, plantTail(body, sides, [[center + first, from], [center - first, from]])].map((ring) => ring.map(frame.toLocal));
}

/** 단추 하나의 결과. 한 윤곽이 되지 않으면 바꾸지 않고 까닭을 돌려준다. */
export async function planBalloonOutline(bubble: BubbleEl, theme: BubbleShapeTheme, tool: BalloonOutlineTool): Promise<BalloonOutlineResult> {
  try {
    const rings = tool === "spline" ? curvedOutline(bubble, theme) : tailedOutline(bubble, theme, tool === "jointed" ? "speech" : "lightning");
    if (typeof rings === "string") return { ok: false, reason: rings };
    const customShapePoints = await weld(rings, Math.min(bubble.width, bubble.height) ** 2 * SMALL_GAP_RATIO);
    if (!customShapePoints) return { ok: false, reason: "split" };
    return {
      ok: true,
      patch: {
        customShapePoints,
        // 자리를 정하지 않은 말풍선은 종류마다 꼬리가 나오는 자리가 다르다. 방금 붙인 자리를 그대로 적는다.
        ...(tool === "spline" || bubble.tail !== "none" || bubble.tailXRatio !== undefined ? {}
          : { tailXRatio: Math.round(tailPlacement(bubble, theme).ratio * 1e4) / 1e4 }),
      },
    };
  } catch {
    return { ok: false, reason: "failed" };
  }
}

/** 방울 꼬리는 떨어진 동그라미라 윤곽 대신 말풍선 종류로 만든다. */
export function thoughtBalloonPatch(bubble: BubbleEl): Partial<BubbleEl> {
  return { variant: "thought", ...(balloonHasTail(bubble) ? {} : { tail: "left" as const }) };
}

/** 직접 만든 윤곽이 되면 화면에서 사라지는 꾸밈(점선·그라데이션·종류만의 색)이 있는지. */
export function balloonOutlineDropsStyle(bubble: BubbleEl): boolean {
  return !hasCustomBubbleShape(bubble.customShapePoints) && (
    ["whisper", "system", "scared", "angry"].includes(bubble.variant)
    || bubble.gradient !== undefined
    || (bubble.strokeStyle !== undefined && bubble.strokeStyle.dash !== "solid")
  );
}
