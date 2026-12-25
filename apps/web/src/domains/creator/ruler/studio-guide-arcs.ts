/**
 * 중심이 같은 원이나 타원에서 페이지 안에 드는 부분만 꺾은선으로 만든다.
 *
 * 중심이 페이지 밖에 있거나 페이지가 길면 반지름이 수만 px에 이른다. 높이가 3만 px인 페이지를 덮는 원 156개를 통째로 점선으로 그으면 한 번에 17ms에서
 * 85ms가 든다.
 */
import {
  clamp,
  squashCircleToEllipse,
  stretchEllipseToCircle,
  type StudioConcentricEllipse,
  type StudioGuidePoint,
} from "../workspace/advanced-ruler-guide-snap";
import { isInsideCanvas, type StudioGuideCanvas } from "./studio-guide-canvas";

export interface StudioGuideArc {
  /** x와 y가 번갈아 온다. */
  readonly points: number[];
  /** 끊기지 않은 한 바퀴인지. */
  readonly closed: boolean;
}

/** 중심이 같은 타원들. 원이면 비율이 1이다. */
export interface StudioConcentricShape extends StudioConcentricEllipse {
  readonly center: StudioGuidePoint;
}

const FULL_TURN = Math.PI * 2;
/** 꺾은선이 곡선에서 벗어나는 최대 거리(px). 여덟 배로 확대해도 꺾인 곳이 보이지 않는다. */
const FLATNESS = 0.02;

/** 원점에서 두 점을 잇는 선분까지의 거리. */
function distanceToSegment(from: StudioGuidePoint, to: StudioGuidePoint): number {
  const [alongX, alongY] = [to.x - from.x, to.y - from.y];
  const part = clamp(-(from.x * alongX + from.y * alongY) / (alongX * alongX + alongY * alongY), 0, 1);
  return Math.hypot(from.x + alongX * part, from.y + alongY * part);
}

/** 페이지를 지나는 타원들의 긴 반지름의 범위. 중심이 페이지 안에 있으면 0부터다. */
export function concentricRadiusRange(shape: StudioConcentricShape, canvas: StudioGuideCanvas): readonly [least: number, most: number] {
  const { center } = shape;
  const { width, height } = canvas;
  const corners = [{ x: 0, y: 0 }, { x: width, y: 0 }, { x: width, y: height }, { x: 0, y: height }]
    .map(({ x, y }) => stretchEllipseToCircle(shape, { x: x - center.x, y: y - center.y }));
  const most = Math.max(...corners.map(({ x, y }) => Math.hypot(x, y)));
  if (isInsideCanvas(center.x, center.y, canvas)) return [0, most];
  return [Math.min(...corners.map((corner, index) => distanceToSegment(corner, corners[(index + 1) % corners.length]))), most];
}

/** `center + along * cos + across * sin`이 0과 `end`를 지나는 각들. */
function borderTurns(center: number, along: number, across: number, end: number): number[] {
  const reach = Math.hypot(along, across);
  const peak = Math.atan2(across, along);
  return [0, end].flatMap((border) => {
    const cosine = (border - center) / reach;
    if (!(Math.abs(cosine) < 1)) return [];
    const turn = Math.acos(cosine);
    return [peak - turn, peak + turn];
  });
}

/** 긴 반지름이 `radius`인 타원에서 페이지 안에 드는 부분들. */
export function ellipseArcsInCanvas(shape: StudioConcentricShape, radius: number, canvas: StudioGuideCanvas): readonly StudioGuideArc[] {
  const { center } = shape;
  const pointAt = (turn: number): StudioGuidePoint => {
    const { x, y } = squashCircleToEllipse(shape, { x: radius * Math.cos(turn), y: radius * Math.sin(turn) });
    return { x: center.x + x, y: center.y + y };
  };
  const isInside = (turn: number): boolean => {
    const { x, y } = pointAt(turn);
    return isInsideCanvas(x, y, canvas);
  };
  const trace = (from: number, to: number, closed: boolean): StudioGuideArc => {
    const count = Math.max(1, Math.ceil((to - from) / Math.sqrt((8 * FLATNESS) / radius)));
    const points = Array.from({ length: closed ? count : count + 1 }, (_value, index) => pointAt(from + ((to - from) * index) / count));
    return { points: points.flatMap(({ x, y }) => [x, y]), closed };
  };
  const along = squashCircleToEllipse(shape, { x: radius, y: 0 });
  const across = squashCircleToEllipse(shape, { x: 0, y: radius });
  const turns = [...borderTurns(center.x, along.x, across.x, canvas.width), ...borderTurns(center.y, along.y, across.y, canvas.height)]
    .map((turn) => ((turn % FULL_TURN) + FULL_TURN) % FULL_TURN)
    .sort((a, b) => a - b);
  if (turns.length === 0) return isInside(0) ? [trace(0, FULL_TURN, true)] : [];
  return turns.flatMap((from, index) => {
    const to = index + 1 < turns.length ? turns[index + 1] : turns[0] + FULL_TURN;
    return to > from && isInside((from + to) / 2) ? [trace(from, to, false)] : [];
  });
}
