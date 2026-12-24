/**
 * 한 점에서 뻗는 안내선을 만든다. 원근자의 소실점과 방사선 자의 중심이 함께 쓴다.
 *
 * 점이 캔버스 밖에 있으면 캔버스를 지나는 선만 만든다. 한 바퀴를 고르게 나눈 선은 점이 멀면 하나도 캔버스를 지나지 않는다. 거의 나란한 투시에서는
 * 소실점이 그만큼 멀다. 캔버스가 길면 선도 늘린다. 높이가 3만 px인 페이지에 가로로 아홉 개만 그으면 화면에는 대개 하나도 보이지 않는다.
 */
import { canvasCrossing, isDrawableCanvas, isInsideCanvas, leastGuideGap, type StudioGuideCanvas } from "./studio-guide-canvas";

import type { VanishingPoint } from "../studio-perspective-guide";

export interface StudioGuideRay {
  readonly x1: number;
  readonly y1: number;
  readonly x2: number;
  readonly y2: number;
}

/** 소실점 하나에서 뻗는 안내선. */
export interface PerspectiveFanRay extends StudioGuideRay {
  readonly vpId: string;
}

/** 캔버스 안의 소실점 하나에 긋는 선의 수. 반 바퀴를 고르게 나눈다(선은 양쪽으로 뻗는다). */
export const PERSPECTIVE_FAN_RAY_COUNT = 16;

/** 캔버스 밖의 점에서 긋는 선의 최소 수. */
const MIN_RAY_COUNT = 9;
/** 부르는 쪽이 정하는 각으로 긋는 선의 최대 수. */
const MAX_RAY_COUNT = 64;
/** 선이 캔버스를 벗어나는 자리에서 잰, 이웃한 선 사이의 최대 거리(px). */
const LINE_GAP = 200;
/** 가운데 선의 한쪽에 긋는 선의 한도. 가장 큰 페이지(4,000x3만 px)도 여기에 닿지 않는다. */
const MAX_RAYS_PER_SIDE = 120;
/** 캔버스에서 이만큼 안에 있는 점은 선을 점에서 시작한다(px). 더 멀면 캔버스의 가장자리에서 시작한다. */
const NEAR_POINT = 200;

/** 점을 지나 `angle` 쪽으로 가는 선에서 캔버스에 드는 부분. 점이 캔버스 안에 있으면 양쪽 끝까지 간다. */
function guideLineThrough(x: number, y: number, angle: number, canvas: StudioGuideCanvas): StudioGuideRay {
  const [directionX, directionY] = [Math.cos(angle), Math.sin(angle)];
  const [enter, leave] = canvasCrossing(x, y, directionX, directionY, canvas);
  return { x1: x + directionX * enter, y1: y + directionY * enter, x2: x + directionX * leave, y2: y + directionY * leave };
}

/** 점에서 `angle` 쪽으로 캔버스의 끝까지 가는 선. */
export function guideRayFrom(x: number, y: number, angle: number, canvas: StudioGuideCanvas): StudioGuideRay {
  return { ...guideLineThrough(x, y, angle, canvas), x1: x, y1: y };
}

/**
 * 캔버스 밖의 점에서 뻗어 캔버스를 지나는 선들. 가운데 선이 처음 온다. 점이 캔버스 안이나 가장자리에 있거나 캔버스가 비었으면 null이다.
 *
 * 선 사이의 각은 `step`(라디안)쯤이고, 캔버스를 벗어나는 자리에서 `LINE_GAP`보다 떨어지지 않게 더 좁힌다. 넓이가 커서 선이 너무 길어지는
 * 페이지에서만 더 띄운다. 점이 아무리 멀거나 캔버스가 작아도 아홉 개는 긋는다.
 */
export function guideRaysTowardCanvas(x: number, y: number, canvas: StudioGuideCanvas, step: number): readonly StudioGuideRay[] | null {
  const { width, height } = canvas;
  if (![x, y, step].every(Number.isFinite) || !isDrawableCanvas(canvas) || !(step > 0) || isInsideCanvas(x, y, canvas)) return null;
  const toward = Math.atan2(height / 2 - y, width / 2 - x);
  const turns = [0, width].flatMap((cornerX) => [0, height].map((cornerY) => {
    const turn = Math.atan2(cornerY - y, cornerX - x) - toward;
    return Math.atan2(Math.sin(turn), Math.cos(turn));
  }));
  const low = Math.min(...turns);
  const span = Math.max(...turns) - low;
  const middle = toward + low + span / 2;
  const widest = Math.min(Math.max(step, span / (MAX_RAY_COUNT - 1)), span / MIN_RAY_COUNT);
  const gap = Math.max(LINE_GAP, leastGuideGap(canvas));
  /** 가운데 선에서 한쪽(`side`)으로 벌려 가며 놓은 선들의 각. */
  const spread = (side: 1 | -1): number[] => {
    const angles: number[] = [];
    let turn = 0;
    while (angles.length < MAX_RAYS_PER_SIDE) {
      const angle = middle + side * turn;
      const [, leave] = canvasCrossing(x, y, Math.cos(angle), Math.sin(angle), canvas);
      turn += Math.min(widest, gap / leave);
      if (turn >= span / 2) break;
      angles.push(middle + side * turn);
    }
    return angles;
  };
  const isNear = Math.hypot(Math.max(-x, 0, x - width), Math.max(-y, 0, y - height)) <= NEAR_POINT;
  return [middle, ...spread(-1), ...spread(1)].map((angle) => (isNear ? guideRayFrom : guideLineThrough)(x, y, angle, canvas));
}

/** 소실점마다 캔버스를 지나는 안내선을 만든다. 소실점이 캔버스 안에 있으면 `rayCount`개가 소실점을 지나 캔버스의 끝에서 끝까지 간다. */
export function perspectiveFanRays(
  points: readonly VanishingPoint[],
  canvasWidth: number,
  canvasHeight: number,
  rayCount: number = PERSPECTIVE_FAN_RAY_COUNT,
): readonly PerspectiveFanRay[] {
  const canvas = { width: canvasWidth, height: canvasHeight };
  if (!isDrawableCanvas(canvas) || !Number.isSafeInteger(rayCount) || rayCount <= 0 || rayCount > MAX_RAY_COUNT) return [];
  const step = Math.PI / rayCount;
  return points.flatMap(({ id, x, y }): readonly PerspectiveFanRay[] => {
    if (!Number.isFinite(x) || !Number.isFinite(y)) return [];
    const rays = guideRaysTowardCanvas(x, y, canvas, step)
      ?? Array.from({ length: rayCount }, (_value, index) => guideLineThrough(x, y, index * step, canvas));
    return rays.map((ray) => ({ vpId: id, ...ray }));
  });
}
