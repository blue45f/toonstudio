export interface StudioArcPoint {
  readonly x: number;
  readonly y: number;
}

const COLINEAR_EPSILON = 1e-6;

function ccwDelta(from: number, to: number): number {
  const turn = Math.PI * 2;
  let delta = to - from;
  while (delta < 0) delta += turn;
  while (delta >= turn) delta -= turn;
  return delta;
}

function circleThroughThreePoints(
  start: StudioArcPoint,
  through: StudioArcPoint,
  end: StudioArcPoint,
): { readonly x: number; readonly y: number; readonly radius: number } | null {
  const determinant = 2 * (
    start.x * (through.y - end.y)
    + through.x * (end.y - start.y)
    + end.x * (start.y - through.y)
  );
  if (Math.abs(determinant) < COLINEAR_EPSILON) return null;
  const startSq = start.x * start.x + start.y * start.y;
  const throughSq = through.x * through.x + through.y * through.y;
  const endSq = end.x * end.x + end.y * end.y;
  const x = (
    startSq * (through.y - end.y)
    + throughSq * (end.y - start.y)
    + endSq * (start.y - through.y)
  ) / determinant;
  const y = (
    startSq * (end.x - through.x)
    + throughSq * (start.x - end.x)
    + endSq * (through.x - start.x)
  ) / determinant;
  const radius = Math.hypot(start.x - x, start.y - y);
  if (!(radius > COLINEAR_EPSILON) || !Number.isFinite(x) || !Number.isFinite(y)) return null;
  return { x, y, radius };
}

/** 3차 곡선의 t=0.5. 두 조절점이 모두 호의 가운데를 움직인다. */
export function curveArcThroughPoint(
  start: StudioArcPoint,
  controlA: StudioArcPoint,
  controlB: StudioArcPoint,
  end: StudioArcPoint,
): StudioArcPoint {
  return {
    x: 0.125 * start.x + 0.375 * controlA.x + 0.375 * controlB.x + 0.125 * end.x,
    y: 0.125 * start.y + 0.375 * controlA.y + 0.375 * controlB.y + 0.125 * end.y,
  };
}

/** 세 점을 지나는 호를 따라 점을 고른다. 한 직선이면 null이다. */
export function sampleThreePointArc(
  start: StudioArcPoint,
  through: StudioArcPoint,
  end: StudioArcPoint,
  sampleCount = 48,
): StudioArcPoint[] | null {
  const circle = circleThroughThreePoints(start, through, end);
  if (!circle) return null;
  const count = Math.max(2, Math.floor(sampleCount));
  const startAngle = Math.atan2(start.y - circle.y, start.x - circle.x);
  const throughAngle = Math.atan2(through.y - circle.y, through.x - circle.x);
  const endAngle = Math.atan2(end.y - circle.y, end.x - circle.x);
  const endDelta = ccwDelta(startAngle, endAngle);
  const throughDelta = ccwDelta(startAngle, throughAngle);
  const span = throughDelta <= endDelta ? endDelta : endDelta - Math.PI * 2;
  return Array.from({ length: count + 1 }, (_, index) => {
    const angle = startAngle + (span * index) / count;
    return {
      x: circle.x + Math.cos(angle) * circle.radius,
      y: circle.y + Math.sin(angle) * circle.radius,
    };
  });
}

/** 세 점을 지나는 호 위로 점을 붙인다. 호 밖이면 더 가까운 끝점으로 보낸다. */
export function snapPointToThreePointArc(
  start: StudioArcPoint,
  through: StudioArcPoint,
  end: StudioArcPoint,
  target: StudioArcPoint,
): StudioArcPoint | null {
  const circle = circleThroughThreePoints(start, through, end);
  if (!circle) return null;
  const offsetX = target.x - circle.x;
  const offsetY = target.y - circle.y;
  const distance = Math.hypot(offsetX, offsetY);
  const projected = distance < COLINEAR_EPSILON
    ? start
    : {
        x: circle.x + (offsetX / distance) * circle.radius,
        y: circle.y + (offsetY / distance) * circle.radius,
      };
  const startAngle = Math.atan2(start.y - circle.y, start.x - circle.x);
  const throughAngle = Math.atan2(through.y - circle.y, through.x - circle.x);
  const endAngle = Math.atan2(end.y - circle.y, end.x - circle.x);
  const sampleAngle = Math.atan2(projected.y - circle.y, projected.x - circle.x);
  const endDelta = ccwDelta(startAngle, endAngle);
  const throughDelta = ccwDelta(startAngle, throughAngle);
  const sampleDelta = ccwDelta(startAngle, sampleAngle);
  const onArc = throughDelta <= endDelta
    ? sampleDelta <= endDelta
    : sampleDelta === 0 || sampleDelta >= endDelta;
  if (onArc) return projected;
  const startDistance = Math.hypot(projected.x - start.x, projected.y - start.y);
  const endDistance = Math.hypot(projected.x - end.x, projected.y - end.y);
  return startDistance <= endDistance ? { x: start.x, y: start.y } : { x: end.x, y: end.y };
}
