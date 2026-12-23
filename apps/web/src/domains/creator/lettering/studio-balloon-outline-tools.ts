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
  /** 꼬리를 뗀 본체. 목이 있던 자리는 변과 나란히 곧게 닫힌다. */
  readonly body: Point[];
  readonly sides: Point[];
  readonly neck: readonly [enter: number, leave: number];
  /** 목이 있는 v. */
  readonly level: number;
  readonly tip: Point;
}

const OUTSIDE = 0.5;
const MIN_TAIL_DEPTH = 4;
/** 폭에 대한 깊이. 둥근 본체의 아랫배는 폭이 좁아져도 이만큼 뾰족하지 않다. */
const MIN_TAIL_SHARPNESS = 0.25;
const MAX_TAIL_LENGTH = 240;
/** 이보다 뾰족하게 나온 끝(꼬리·가시)은 곡선으로 둥글리지 않는다. */
const SHARP_TURN = (125 * Math.PI) / 180;
const VISIBLE_TURN = (18 * Math.PI) / 180;
const CURVE_TURN = (12 * Math.PI) / 180;
const CURVE_STEP = 9;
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

const hasTail = (bubble: BubbleEl): boolean => (bubble.tail ?? "left") !== "none";

/** 화면에 보이는 꼬리의 자리. 꼬리를 그리지 않는 종류는 저장된 값의 자리다. */
function tailPlacement(bubble: BubbleEl, theme: BubbleShapeTheme): TailPlacement {
  const mirror = bubble.tail === "right" ? "right" : "left";
  const { tailSpec } = computeBubbleShapeGeometry({
    width: bubble.width, height: bubble.height, theme, tail: mirror, tailDirection: bubble.tailDirection,
    tailXRatio: bubble.tailXRatio, tailHeight: bubble.tailHeight, tailBase: bubble.tailBase,
  });
  const spec = tailSpec!;
  if (bubble.variant === "scared" && spec.direction !== "bottom") {
    return { ...spec, ratio: spec.direction === "top" ? spec.ratio : 0.35, direction: "bottom" };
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

/**
 * `at` 자리에서 상자 밖으로 뻗은 꼬리를 떼어 낸다. 본체도 상자 밖으로 나온 윤곽에서는 덩어리가 넓게 잡히므로
 * 꼬리만 남는 높이까지 바깥으로 훑는다. 그래서 옆의 가시나 볼록한 본체는 꼬리로 보지 않는다.
 */
function cutTail(ring: readonly Point[], level: number, at: number, maxWidth: number, reach: number): CutTail | null {
  const start = ring.findIndex(([, v]) => v <= level + OUTSIDE);
  if (start < 0) return null;
  const turned = [...ring.slice(start), ...ring.slice(0, start), ring[start]!];
  const lines = [...new Set(ring.map(([, v]) => v).filter((v) => v > level + OUTSIDE))].sort((left, right) => left - right);
  for (const line of [level + OUTSIDE, ...lines]) {
    const lump = lumpBeyond(turned, line, at);
    if (!lump || lump.away > reach) return null;
    const { from, to } = lump;
    // 상자의 변에서 갈라지는 보통 꼬리는 변에 맞춰 잘라야 본체가 곧게 닫힌다.
    const edge = line === level + OUTSIDE ? level : line;
    const neck = [atLevel(turned[from - 1]!, turned[from]!, edge)[0], atLevel(turned[to]!, turned[to + 1]!, edge)[0]] as const;
    const width = Math.abs(neck[0] - neck[1]);
    if (width > maxWidth) continue;
    const sides = turned.slice(from, to + 1);
    const tip = sides.reduce((far, point) => (point[1] > far[1] ? point : far));
    if (width < 2 || tip[1] - edge < Math.max(MIN_TAIL_DEPTH, width * MIN_TAIL_SHARPNESS)) return null;
    return {
      body: withoutRepeats([...turned.slice(0, from), [neck[0], edge], [neck[1], edge], ...turned.slice(to + 1, -1)]),
      sides, neck, tip, level: edge,
    };
  }
  return null;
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

/** 밑동의 두 귀퉁이를 변과 나란히 놓고, 본체와 겹치도록 안쪽으로 늘린 꼬리. */
function plantTail(body: readonly Point[], sides: readonly Point[], [enter, leave]: CutTail["neck"], from: number): Point[] {
  const depth = embedDepth(body, enter, leave, from);
  return [[enter, from - depth], [enter, from], ...sides, [leave, from], [leave, from - depth]];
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
  // 양수면 바깥으로 나온 모서리, 음수면 안으로 파인 모서리다.
  const winding = Math.sign(ringSignedArea(ring.map(([u, v]): [number, number] => [u, v])));
  const turns = ring.map((point, index) => {
    const [before, after] = [at(index - 1), at(index + 1)];
    const turn = Math.atan2(after[1] - point[1], after[0] - point[0]) - Math.atan2(point[1] - before[1], point[0] - before[0]);
    return Math.atan2(Math.sin(turn), Math.cos(turn)) * winding;
  });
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

function curvedOutline(bubble: BubbleEl, theme: BubbleShapeTheme): readonly Point[][] | BalloonOutlineFailure {
  const edited = hasCustomBubbleShape(bubble.customShapePoints);
  if (!edited && bubble.variant === "thought" && hasTail(bubble)) return "thought-dots";
  const { width, height } = bubble;
  const placements = [...(hasTail(bubble) ? [tailPlacement(bubble, theme)] : []), ...normalizeExtraTails(bubble.extraTails)];
  let body = visibleOutline(bubble, theme);
  const tails = placements.flatMap((placement) => {
    const frame = tailFrame(placement.direction, width, height);
    const found = findTail(body.map(frame.toFrame), frame, placement);
    if (!found) return [];
    body = found.body.map(frame.toLocal);
    return [{ frame, found }];
  });
  const curved = edited || OWN_SILHOUETTE.has(bubble.variant) ? curveThrough(body) : curveBalloon(width, height);
  if (edited && curved.length === body.length) return "already-smooth";
  return [curved, ...tails.map(({ frame, found }) =>
    plantTail(curved.map(frame.toFrame), found.sides, found.neck, found.level).map(frame.toLocal))];
}

/** 밑동이 정해 둔 폭과 비슷한 것만 꼬리로 본다. 더 넓게 잡으면 본체의 아랫배까지 꼬리에 딸려 간다. */
function findTail(ring: readonly Point[], frame: TailFrame, placement: TailPlacement): CutTail | null {
  return cutTail(ring, frame.level, frame.span * placement.ratio, placement.base * 1.25 + 1, Math.max(placement.base, frame.span * 0.3));
}

function tailedOutline(bubble: BubbleEl, theme: BubbleShapeTheme, kind: "speech" | "lightning"): readonly Point[][] {
  const { width, height } = bubble;
  const placement = tailPlacement(bubble, theme);
  const frame = tailFrame(placement.direction, width, height);
  const shortSide = Math.min(width, height);
  const edited = hasCustomBubbleShape(bubble.customShapePoints);
  const outline = visibleOutline(bubble, theme).map(frame.toFrame);
  const old = hasTail(bubble) ? findTail(outline, frame, placement) : null;
  const body = old?.body ?? outline;
  const base = clamp(old ? Math.abs(old.neck[0] - old.neck[1]) : placement.base, 6, 120);
  const [low, high] = [Math.min(...body.map(([u]) => u)), Math.max(...body.map(([u]) => u))];
  const room = Math.max(0, (high - low - base) / 2 - 2);
  const center = old ? (old.neck[0] + old.neck[1]) / 2 : clamp(frame.span * placement.ratio, (low + high) / 2 - room, (low + high) / 2 + room);
  const from = old?.level ?? crossings(body, center)[0] ?? frame.level;
  // 다듬은 윤곽의 꼬리는 작가가 끌어 놓은 끝점을, 아니면 꼬리 길이 칸의 값을 따른다.
  const aim: Point = old && edited
    ? old.tip
    : [center, Math.max(from, frame.level) + clamp(Math.max(placement.length, bubble.tailHeight ?? 0), 0, MAX_TAIL_LENGTH)];
  // 꺾임이 보일 만큼은 길어야 한다.
  const stretch = Math.max(1, Math.max(base * 2.2, shortSide * 0.45) / Math.max(1, aim[1] - from));
  const tip: Point = [center + (aim[0] - center) * stretch, from + (aim[1] - from) * stretch];
  const side = Math.sign(bubble.tailBend ?? 0) || (bubble.tail === "right" ? 1 : -1);
  const sides = bentTail(kind, [center, from], tip, base, side);
  const first = sides[0]![0] >= sides.at(-1)![0] ? base / 2 : -base / 2;
  return [body, plantTail(body, sides, [center + first, center - first], from)].map((ring) => ring.map(frame.toLocal));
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
        // 꼬리를 새로 붙였다고 적어 두어야 다음에 누를 때 이 꼬리를 알아보고 갈아 끼운다.
        ...(tool === "spline" || hasTail(bubble) ? {} : { tail: "left" as const }),
        // 꼬리가 윤곽에 구워지면 자동 부착은 할 일이 없는데도 좌우 반전을 막고, 푸는 칸은 사라진다.
        ...(bubble.tailAnchorId === undefined ? {} : { tailAnchorId: undefined }),
        ...(bubble.tailAnchorPoint === undefined ? {} : { tailAnchorPoint: undefined }),
      },
    };
  } catch {
    return { ok: false, reason: "failed" };
  }
}

/** 방울 꼬리는 떨어진 동그라미라 윤곽 대신 말풍선 종류로 만든다. */
export function thoughtBalloonPatch(bubble: BubbleEl): Partial<BubbleEl> {
  return { variant: "thought", ...(hasTail(bubble) ? {} : { tail: "left" as const }) };
}

/** 직접 만든 윤곽이 되면 화면에서 사라지는 꾸밈(점선·그라데이션·종류만의 색)이 있는지. */
export function balloonOutlineDropsStyle(bubble: BubbleEl): boolean {
  return !hasCustomBubbleShape(bubble.customShapePoints) && (
    ["whisper", "system", "scared", "angry"].includes(bubble.variant)
    || bubble.gradient !== undefined
    || (bubble.strokeStyle !== undefined && bubble.strokeStyle.dash !== "solid")
  );
}
