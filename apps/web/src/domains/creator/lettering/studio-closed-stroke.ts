/** 닫힌 획을 알아본다. 말풍선 모양은 `studio-stroke-balloon.ts`가 만든다. */
import { closedShapeOutlinePoints } from "../vector/studio-closed-shape-outline";

import { authorBalloonFromFreehandStroke, type BalloonPoint2D } from "./studio-balloon-pen-and-tails";
import { BUBBLE_AUTO_SHRINK_MIN_FONT_DEFAULT, BUBBLE_LINE_HEIGHT_DEFAULTS } from "./studio-bubble-text-fit";

import type { DrawEl } from "../studio-element-model";

/** 대사 한 줄이 들어갈 최소 크기(px). */
const MIN_WIDTH = 48;
const MIN_HEIGHT = 36;
/** 뾰족한 선은 크게 그려도 안쪽이 좁을 수 있다. 가장 작게 줄인 글자 한 줄은 들어가야 한다. */
const MIN_ROOM = BUBBLE_AUTO_SHRINK_MIN_FONT_DEFAULT * BUBBLE_LINE_HEIGHT_DEFAULTS.classic;
/** 둘레의 이만큼 앞뒤에서 만나는 자리를 찾는다. 그보다 안쪽에서 만나면 고리가 아니라 꼬인 선이다. */
const MEETING_SHARE = 0.2;
const GAP_SHARE = 0.08;
const MAX_GAP = 48;
/** 잘라 내는 길이에 매기는 값. 삐져나온 끝은 잘라도, 시작점에 있던 뾰족한 끝은 자르지 않는다. */
const TRIM_COST = 0.8;
const HEADING_REACH = 8;
/** 둘레의 제곱에 대한 넓이. 원은 0.08이고, 겹쳐 그은 빗금이나 8자는 0에 가깝다. */
const MIN_ROUNDNESS = 0.015;
/** 다른 쪽에 비해 이보다 작은 고리는 손떨림으로 생긴 것이다. */
const TREMOR_SHARE = 0.05;

const distance = (a: BalloonPoint2D, b: BalloonPoint2D): number => Math.hypot(a.x - b.x, a.y - b.y);
const cross = (a: BalloonPoint2D, b: BalloonPoint2D): number => a.x * b.y - b.x * a.y;
const isLeftOf = (point: BalloonPoint2D, from: BalloonPoint2D, to: BalloonPoint2D): boolean =>
  (to.x - from.x) * (point.y - from.y) >= (to.y - from.y) * (point.x - from.x);

function toPath(points: readonly number[]): BalloonPoint2D[] {
  const path: BalloonPoint2D[] = [];
  for (let index = 0; index + 1 < points.length; index += 2) {
    const point = { x: points[index]!, y: points[index + 1]! };
    const last = path.at(-1);
    if (Number.isFinite(point.x) && Number.isFinite(point.y) && (!last || distance(last, point) > 0.01)) path.push(point);
  }
  return path;
}

function travelledLengths(path: readonly BalloonPoint2D[]): number[] {
  const lengths = [0];
  for (let index = 1; index < path.length; index += 1) lengths.push(lengths[index - 1]! + distance(path[index - 1]!, path[index]!));
  return lengths;
}

/** 손으로 그린 고리는 끝이 벌어지거나 시작점을 지나친다. 덜 잘라 내면서 가장 가까이 만나는 두 점 사이만 남긴다. */
function closeLoop(path: readonly BalloonPoint2D[], strokeWidth: number): BalloonPoint2D[] | null {
  if (path.length < 4) return null;
  const travelled = travelledLengths(path);
  const end = path.length - 1;
  const total = travelled[end]!;
  const headEnd = travelled.findIndex((length) => length > total * MEETING_SHARE);
  const tailStart = travelled.findIndex((length) => length >= total * (1 - MEETING_SHARE));
  const opening = distance(path[0]!, path[end]!);
  let best = { head: 0, tail: end, gap: opening, cost: opening };
  const search = (heads: readonly [number, number], tails: readonly [number, number], stride: number) => {
    for (let head = Math.max(0, heads[0]); head < Math.min(headEnd, heads[1]); head += stride) {
      for (let tail = Math.min(end, tails[1]); tail >= Math.max(tailStart, tails[0]); tail -= stride) {
        const gap = distance(path[head]!, path[tail]!);
        const cost = gap + (travelled[head]! + total - travelled[tail]!) * TRIM_COST;
        if (cost < best.cost) best = { head, tail, gap, cost };
      }
    }
  };
  // 점이 아주 많은 획도 고를 때마다 버벅이지 않게 듬성듬성 본 뒤 가장 가까운 곳만 촘촘히 본다.
  const stride = Math.max(1, Math.ceil(path.length / 900));
  search([0, headEnd], [tailStart, end], stride);
  if (stride > 1) search([best.head - stride, best.head + stride], [best.tail - stride, best.tail + stride], 1);
  if (best.gap > Math.min(MAX_GAP, Math.max(8, strokeWidth * 1.5, total * GAP_SHARE))) return null;
  return joinEnds(path.slice(best.head, best.tail + 1));
}

/** `walked`의 첫 점을 떠나는 방향. 손떨림에 흔들리지 않게 조금 떨어진 점까지 잰다. */
function headingAway(walked: readonly BalloonPoint2D[]): BalloonPoint2D {
  const from = walked[0]!;
  const to = walked.find((point) => distance(from, point) >= HEADING_REACH) ?? walked.at(-1)!;
  const length = distance(from, to) || 1;
  return { x: (to.x - from.x) / length, y: (to.y - from.y) / length };
}

/** 두 끝이 옆으로 어긋난 만큼을 앞뒤로 나눠 옮긴다. 그대로 이으면 이음매에 턱이 진다. */
function joinEnds(loop: readonly BalloonPoint2D[]): BalloonPoint2D[] {
  const start = loop[0]!;
  const heading = headingAway(loop);
  const toStart = (index: number) => (start.x - loop[index]!.x) * heading.x + (start.y - loop[index]!.y) * heading.y;
  const travelled = travelledLengths(loop);
  const last = loop.length - 1;
  // 시작점을 지나친 끝은 거꾸로 이어지지 않게 시작점 앞까지 물린다. 가장 가까이 만나는 자리라 한두 점만 물리면 된다.
  let end = last;
  while (toStart(end) < 0 && (last - end < 2 || travelled[last]! - travelled[end]! < HEADING_REACH)) end -= 1;
  if (toStart(end) < 0) end = last;
  const kept = loop.slice(0, end + 1);
  const back = headingAway([...kept].reverse());
  // 뾰족한 끝에서 시작해 끝난 선은 두 방향이 서로 다르다. 옮기면 그 끝이 뭉개지므로 곧게 잇기만 한다.
  const isCorner = heading.x * back.x + heading.y * back.y > -0.5;
  const along = toStart(end);
  const aside = isCorner ? { x: 0, y: 0 }
    : { x: start.x - loop[end]!.x - heading.x * along, y: start.y - loop[end]!.y - heading.y * along };
  const reach = Math.max(24, Math.hypot(aside.x, aside.y) * 6);
  // 이음매에서 절반씩 옮기고 멀어질수록 부드럽게 0이 된다.
  const share = (length: number): number => { const near = Math.max(0, 1 - length / reach); return (near * near * (3 - 2 * near)) / 2; };
  const joined = kept.map((point, index) => {
    const shift = share(travelled[end]! - travelled[index]!) - share(travelled[index]!);
    return { x: point.x + aside.x * shift, y: point.y + aside.y * shift };
  });
  return joined.length > 3 && distance(joined[0]!, joined.at(-1)!) < 0.01 ? joined.slice(0, -1) : joined;
}

/** 선이 스스로를 가로질러 고리 둘로 나뉘는지. `swept`는 첫 점부터 각 점까지 훑은 넓이의 두 배다. */
function splitsIntoLoops(ring: readonly BalloonPoint2D[], swept: readonly number[]): boolean {
  const count = ring.length;
  return ring.some((a, first) => {
    const b = ring[(first + 1) % count]!;
    return ring.some((c, second) => {
      // 이웃한 변은 맞닿아 있을 뿐이다.
      if (second < first + 2 || (first === 0 && second === count - 1)) return false;
      const d = ring[(second + 1) % count]!;
      if (isLeftOf(c, a, b) === isLeftOf(d, a, b) || isLeftOf(a, c, d) === isLeftOf(b, c, d)) return false;
      const loop = swept[second]! - swept[first + 1]! + cross(c, b);
      const areas = [Math.abs(loop), Math.abs(swept[count]! - loop)];
      return Math.min(...areas) > Math.max(...areas) * TREMOR_SHARE;
    });
  });
}

/** 대사가 들어갈 안쪽이 없는 까닭. 넉넉하면 null이다. */
function lackOfRoom(path: readonly BalloonPoint2D[]): "small" | "tangled" | null {
  const [xs, ys] = [path.map(({ x }) => x), path.map(({ y }) => y)];
  if (Math.max(...xs) - Math.min(...xs) < MIN_WIDTH || Math.max(...ys) - Math.min(...ys) < MIN_HEIGHT) return "small";
  // 점이 아주 많은 획도 고를 때마다 버벅이지 않게 꺾이는 점만 남겨 본다.
  const drawn = authorBalloonFromFreehandStroke(path, { simplifyEpsilonPx: 2, chaikinIterations: 0, paddingPx: 0 });
  if (!drawn) return "small";
  const ring = drawn.localVertices;
  let perimeter = 0;
  const swept = [0];
  ring.forEach((point, index) => {
    const next = ring[(index + 1) % ring.length]!;
    swept.push(swept[index]! + cross(point, next));
    perimeter += distance(point, next);
  });
  // 뾰족하게 터지는 말풍선도 넓이에 비해 둘레가 길다. 선이 정말 엇갈렸을 때만 엉켰다고 한다.
  if (Math.abs(swept.at(-1)!) / 2 < perimeter ** 2 * MIN_ROUNDNESS && splitsIntoLoops(ring, swept)) return "tangled";
  return Math.min(drawn.interiorTextBox.width, drawn.interiorTextBox.height) < MIN_ROOM ? "small" : null;
}

/** 말풍선으로 바꿀 수 없는 까닭. */
export type StrokeBalloonObstacle =
  /** 지우개나 직선처럼 애초에 테두리가 될 수 없는 것. 화면에서 말풍선 이야기를 꺼내지 않는다. */
  | "never"
  | "symmetry"
  | "open"
  | "small"
  /** 안쪽이 거의 없다. 겹쳐 그은 빗금이나 8자가 그렇다. */
  | "tangled";

export type StrokeBalloonReading =
  /** 말풍선 테두리로 쓸 닫힌 선(원고 좌표). */
  | { readonly outline: readonly BalloonPoint2D[]; readonly obstacle: null }
  | { readonly outline: null; readonly obstacle: StrokeBalloonObstacle };

/** 획이 말풍선 테두리가 될 만한 닫힌 선인지 본다. */
export function readStrokeForBalloon(stroke: DrawEl): StrokeBalloonReading {
  const refuse = (obstacle: StrokeBalloonObstacle): StrokeBalloonReading => ({ outline: null, obstacle });
  const freehand = stroke.kind === undefined || stroke.kind === "freehand";
  const shape = freehand ? null : closedShapeOutlinePoints(stroke.kind, stroke.points, stroke.shapeParams);
  if (stroke.mode === "eraser" || (!freehand && !shape)) return refuse("never");
  // 대칭으로 그린 획은 저장된 점이 반쪽이라 바꾸면 나머지가 사라진다.
  if (stroke.symmetry && stroke.symmetry.type !== "none") return refuse("symmetry");
  const outline = closeLoop(toPath(shape ?? stroke.points), stroke.strokeWidth);
  if (!outline) return refuse("open");
  const obstacle = lackOfRoom(outline);
  return obstacle ? refuse(obstacle) : { outline, obstacle: null };
}
