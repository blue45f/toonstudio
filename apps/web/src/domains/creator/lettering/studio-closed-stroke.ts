/** 닫힌 획을 알아보고 말풍선과 바꿔 끼운다. 말풍선 모양은 `studio-stroke-balloon.ts`가 만든다. */
import { isEffectivelyLocked, type LayerGroup } from "../layer/layers";
import { closedShapeOutlinePoints } from "../vector/studio-closed-shape-outline";

import { reconcileTextElementsAfterVectorSurgery } from "./studio-text-shape-flow";

import type { DrawEl, El } from "../studio-element-model";
import type { BalloonPoint2D } from "./studio-balloon-pen-and-tails";

export type StudioStrokeBalloon = Extract<El, { type: "bubble" }>;

/** 대사 한 줄이 들어갈 최소 크기(px). */
const MIN_WIDTH = 48;
const MIN_HEIGHT = 36;
/** 둘레의 이만큼 앞뒤에서 만나는 자리를 찾는다. 그보다 안쪽에서 만나면 고리가 아니라 꼬인 선이다. */
const MEETING_SHARE = 0.2;
const GAP_SHARE = 0.08;
const MAX_GAP = 48;
/** 잘라 내는 길이에 매기는 값. 삐져나온 끝은 잘라도, 시작점에 있던 뾰족한 끝은 자르지 않는다. */
const TRIM_COST = 0.8;
const HEADING_REACH = 8;
/** 둘레의 제곱에 대한 넓이. 원은 0.08이고, 겹쳐 그은 빗금이나 8자는 0에 가깝다. */
const MIN_ROUNDNESS = 0.015;

const distance = (a: BalloonPoint2D, b: BalloonPoint2D): number => Math.hypot(a.x - b.x, a.y - b.y);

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

/** 선이 `index`에 다다르는 방향. 손떨림에 흔들리지 않게 조금 떨어진 점부터 잰다. */
function headingAt(path: readonly BalloonPoint2D[], index: number): BalloonPoint2D {
  let from = index;
  while (from > 0 && distance(path[from]!, path[index]!) < HEADING_REACH) from -= 1;
  const length = distance(path[from]!, path[index]!) || 1;
  return { x: (path[index]!.x - path[from]!.x) / length, y: (path[index]!.y - path[from]!.y) / length };
}

/** 두 끝이 옆으로 어긋난 만큼을 앞뒤로 나눠 옮긴다. 그대로 이으면 이음매에 턱이 진다. */
function joinEnds(loop: readonly BalloonPoint2D[]): BalloonPoint2D[] {
  const start = loop[0]!;
  const toStart = (index: number, heading: BalloonPoint2D) =>
    (start.x - loop[index]!.x) * heading.x + (start.y - loop[index]!.y) * heading.y;
  // 시작점을 지나친 끝은 거꾸로 이어지지 않게 시작점 앞까지 물린다.
  let end = loop.length - 1;
  const earliest = Math.floor(end * (1 - MEETING_SHARE));
  while (end > earliest && toStart(end, headingAt(loop, end)) < 0) end -= 1;
  const heading = headingAt(loop, end);
  const along = toStart(end, heading);
  const aside = { x: start.x - loop[end]!.x - heading.x * along, y: start.y - loop[end]!.y - heading.y * along };
  const kept = loop.slice(0, end + 1);
  const travelled = travelledLengths(kept);
  const reach = Math.max(24, Math.hypot(aside.x, aside.y) * 6);
  // 이음매에서 절반씩 옮기고 멀어질수록 부드럽게 0이 된다.
  const share = (length: number): number => { const near = Math.max(0, 1 - length / reach); return (near * near * (3 - 2 * near)) / 2; };
  const joined = kept.map((point, index) => {
    const shift = share(travelled[end]! - travelled[index]!) - share(travelled[index]!);
    return { x: point.x + aside.x * shift, y: point.y + aside.y * shift };
  });
  return joined.length > 3 && distance(joined[0]!, joined.at(-1)!) < 0.01 ? joined.slice(0, -1) : joined;
}

/** 대사가 들어갈 안쪽이 없는 까닭. 넉넉하면 null이다. */
function lackOfRoom(path: readonly BalloonPoint2D[]): "small" | "tangled" | null {
  const [xs, ys] = [path.map(({ x }) => x), path.map(({ y }) => y)];
  if (Math.max(...xs) - Math.min(...xs) < MIN_WIDTH || Math.max(...ys) - Math.min(...ys) < MIN_HEIGHT) return "small";
  let [doubleArea, perimeter] = [0, 0];
  path.forEach((point, index) => {
    const next = path[(index + 1) % path.length]!;
    doubleArea += point.x * next.y - next.x * point.y;
    perimeter += distance(point, next);
  });
  return Math.abs(doubleArea) / 2 < perimeter ** 2 * MIN_ROUNDNESS ? "tangled" : null;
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

/** 획이 있던 차례에 말풍선을 넣은 요소 목록. 그사이 획이 바뀌었거나 잠겼으면 null이다. */
export function replaceStrokeWithBalloon(
  elements: readonly El[], groups: LayerGroup[], stroke: DrawEl, balloon: StudioStrokeBalloon,
): El[] | null {
  const current = elements.find((element) => element.id === stroke.id);
  if (!current || current !== stroke || isEffectivelyLocked(current, groups)) return null;
  const next = elements.map((element) => (element === current ? balloon : element));
  // 이 획 안에 흘리던 글은 보이던 줄 그대로 남긴다.
  return reconcileTextElementsAfterVectorSurgery(next, {
    changed: true, stale: false, removedIds: [stroke.id], beforeStrokes: [stroke], addedStrokes: [],
  });
}
