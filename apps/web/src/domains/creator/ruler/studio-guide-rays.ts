/**
 * 한 점에서 뻗는 안내선을 만든다. 원근자의 소실점과 방사선 자의 중심이 함께 쓴다.
 *
 * 점이 캔버스 밖에 있으면 캔버스를 지나는 선만 만든다. 한 바퀴를 고르게 나눈 선은 점이 멀면 하나도 캔버스를 지나지 않는다. 거의 나란한 투시에서는
 * 소실점이 그만큼 멀다.
 */
import type { VanishingPoint } from "../studio-perspective-guide";

export interface StudioGuideRay {
  readonly x1: number;
  readonly y1: number;
  readonly x2: number;
  readonly y2: number;
}

export interface StudioGuideCanvas {
  readonly width: number;
  readonly height: number;
}

/** 소실점 하나에서 뻗는 안내선. */
export interface PerspectiveFanRay extends StudioGuideRay {
  readonly vpId: string;
}

/** 캔버스 안의 소실점 하나에 긋는 선의 수. 반 바퀴를 고르게 나눈다(선은 양쪽으로 뻗는다). */
export const PERSPECTIVE_FAN_RAY_COUNT = 16;

/** 캔버스 밖의 점에서 가운데 선의 한쪽에 긋는 선의 최소 수. */
const MIN_RAYS_PER_SIDE = 4;
const MAX_RAY_COUNT = 64;

/** `from`에서 `direction`으로 갈 때 `low`와 `high` 사이에 있는 거리의 범위. 나란히 가면(0) 양쪽이 무한대라 늘 사이에 있다. */
function crossing(from: number, direction: number, low: number, high: number): readonly [start: number, end: number] {
  if (direction === 0) return from >= low && from <= high ? [-Infinity, Infinity] : [Infinity, -Infinity];
  const first = (low - from) / direction;
  const second = (high - from) / direction;
  return [Math.min(first, second), Math.max(first, second)];
}

/**
 * 캔버스 밖의 점에서 뻗어 캔버스를 지나는 선들. 가운데 선이 처음 온다. 점이 캔버스 안이나 가장자리에 있거나 캔버스가 비었으면 null이다.
 *
 * 선 사이의 각은 `step`(라디안)쯤이고, 아무리 먼 점이라도 아홉 개는 긋는다. 선은 캔버스를 긴 변만큼 넓힌 사각형 안에서만 긋는다. 점선은 길이만큼
 * 조각이 생겨서, 100만 px까지 그으면 열여섯 개를 한 번 그리는 데 0.3초가 든다. 점이 그 사각형 안에 있으면 점에서 시작한다.
 */
export function guideRaysTowardCanvas(x: number, y: number, { width, height }: StudioGuideCanvas, step: number): readonly StudioGuideRay[] | null {
  if (![width, height, x, y, step].every(Number.isFinite) || !(width > 0 && height > 0 && step > 0) || (x >= 0 && x <= width && y >= 0 && y <= height)) return null;
  const toward = Math.atan2(height / 2 - y, width / 2 - x);
  const turns = [0, width].flatMap((cornerX) => [0, height].map((cornerY) => {
    const turn = Math.atan2(cornerY - y, cornerX - x) - toward;
    return Math.atan2(Math.sin(turn), Math.cos(turn));
  }));
  const low = Math.min(...turns);
  const span = Math.max(...turns) - low;
  const perSide = Math.min(Math.floor((MAX_RAY_COUNT - 1) / 2), Math.max(MIN_RAYS_PER_SIDE, Math.round(span / step / 2)));
  const count = perSide * 2 + 1;
  const reach = Math.max(width, height);
  return Array.from({ length: count }, (_value, index): StudioGuideRay => {
    // 가운데에서 바깥으로 번갈아 벌린다.
    const offset = Math.ceil(index / 2) * (index % 2 === 0 ? 1 : -1);
    const angle = toward + low + span / 2 + (offset * span) / count;
    const directionX = Math.cos(angle);
    const directionY = Math.sin(angle);
    const [startX, endX] = crossing(x, directionX, -reach, width + reach);
    const [startY, endY] = crossing(y, directionY, -reach, height + reach);
    const start = Math.max(0, startX, startY);
    const end = Math.min(endX, endY);
    return { x1: x + directionX * start, y1: y + directionY * start, x2: x + directionX * end, y2: y + directionY * end };
  });
}

/**
 * 소실점마다 캔버스를 지나는 안내선을 만든다. 소실점이 캔버스 안에 있으면 `rayCount`개가 소실점을 가운데에 두고 양쪽으로 캔버스를 넉넉히
 * 덮는다(네 모서리까지의 가장 먼 거리에 긴 변의 25%를 더한 길이).
 */
export function perspectiveFanRays(
  points: readonly VanishingPoint[],
  canvasWidth: number,
  canvasHeight: number,
  rayCount: number = PERSPECTIVE_FAN_RAY_COUNT,
): readonly PerspectiveFanRay[] {
  if (![canvasWidth, canvasHeight].every(Number.isFinite) || !(canvasWidth > 0 && canvasHeight > 0) || !Number.isSafeInteger(rayCount) || rayCount <= 0 || rayCount > MAX_RAY_COUNT) return [];
  const step = Math.PI / rayCount;
  return points.flatMap(({ id, x, y }): readonly PerspectiveFanRay[] => {
    if (!Number.isFinite(x) || !Number.isFinite(y)) return [];
    const outside = guideRaysTowardCanvas(x, y, { width: canvasWidth, height: canvasHeight }, step);
    if (outside !== null) return outside.map((ray) => ({ vpId: id, ...ray }));
    const farthest = Math.hypot(Math.max(x, canvasWidth - x), Math.max(y, canvasHeight - y));
    const length = farthest + Math.max(canvasWidth, canvasHeight) * 0.25;
    return Array.from({ length: rayCount }, (_value, index) => {
      const reachX = length * Math.cos(index * step);
      const reachY = length * Math.sin(index * step);
      return { vpId: id, x1: x - reachX, y1: y - reachY, x2: x + reachX, y2: y + reachY };
    });
  });
}
