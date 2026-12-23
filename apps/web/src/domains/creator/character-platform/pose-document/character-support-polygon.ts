import type { CharacterVector3 } from "../pose/character-pose";

export type CharacterPoint2 = readonly [number, number];

export interface CharacterMassSegment {
  readonly id: string;
  readonly position: CharacterVector3;
  readonly mass: number;
}

function cross(origin: CharacterPoint2, a: CharacterPoint2, b: CharacterPoint2): number {
  return (a[0] - origin[0]) * (b[1] - origin[1]) - (a[1] - origin[1]) * (b[0] - origin[0]);
}

export function buildCharacterSupportPolygon(
  points: readonly CharacterPoint2[],
): readonly CharacterPoint2[] {
  const unique = [...new Map(points.map((point) => [`${point[0]},${point[1]}`, point] as const)).values()]
    .sort((left, right) => left[0] - right[0] || left[1] - right[1]);
  if (unique.length <= 2) return Object.freeze(unique.map((point) => Object.freeze([...point] as CharacterPoint2)));
  const lower: CharacterPoint2[] = [];
  for (const point of unique) {
    while (lower.length >= 2 && cross(lower.at(-2)!, lower.at(-1)!, point) <= 0) lower.pop();
    lower.push(point);
  }
  const upper: CharacterPoint2[] = [];
  for (const point of [...unique].reverse()) {
    while (upper.length >= 2 && cross(upper.at(-2)!, upper.at(-1)!, point) <= 0) upper.pop();
    upper.push(point);
  }
  lower.pop();
  upper.pop();
  return Object.freeze([...lower, ...upper].map((point) => Object.freeze([...point] as CharacterPoint2)));
}

export function characterCenterOfMass(
  segments: readonly CharacterMassSegment[],
): CharacterVector3 {
  let totalMass = 0;
  const sum = [0, 0, 0];
  for (const segment of segments) {
    if (!Number.isFinite(segment.mass) || segment.mass <= 0) continue;
    totalMass += segment.mass;
    sum[0] += segment.position[0] * segment.mass;
    sum[1] += segment.position[1] * segment.mass;
    sum[2] += segment.position[2] * segment.mass;
  }
  if (totalMass <= 0) throw new Error("무게중심 계산에는 양수 질량 세그먼트가 필요해요.");
  return Object.freeze([sum[0] / totalMass, sum[1] / totalMass, sum[2] / totalMass]);
}

function closestOnSegment(point: CharacterPoint2, start: CharacterPoint2, end: CharacterPoint2): CharacterPoint2 {
  const dx = end[0] - start[0];
  const dy = end[1] - start[1];
  const denominator = dx * dx + dy * dy;
  const amount = denominator <= 1e-12
    ? 0
    : Math.max(0, Math.min(1, ((point[0] - start[0]) * dx + (point[1] - start[1]) * dy) / denominator));
  return [start[0] + dx * amount, start[1] + dy * amount];
}

function distanceBetween(a: CharacterPoint2, b: CharacterPoint2): number {
  return Math.hypot(a[0] - b[0], a[1] - b[1]);
}

/** 지지 범위의 테두리에서 가장 가까운 자리. 바닥에 닿은 곳이 없으면 null. */
export function closestCharacterSupportPoint(
  point: CharacterPoint2,
  polygon: readonly CharacterPoint2[],
): CharacterPoint2 | null {
  return polygon.reduce<CharacterPoint2 | null>((closest, start, index) => {
    const candidate = closestOnSegment(point, start, polygon[(index + 1) % polygon.length]!);
    return closest && distanceBetween(point, closest) <= distanceBetween(point, candidate) ? closest : candidate;
  }, null);
}

export function isPointInsideCharacterSupportPolygon(
  point: CharacterPoint2,
  polygon: readonly CharacterPoint2[],
): boolean {
  if (polygon.length < 3) return false;
  let inside = false;
  for (let index = 0, previous = polygon.length - 1; index < polygon.length; previous = index++) {
    const a = polygon[index]!;
    const b = polygon[previous]!;
    const intersects = ((a[1] > point[1]) !== (b[1] > point[1]))
      && point[0] < ((b[0] - a[0]) * (point[1] - a[1])) / (b[1] - a[1]) + a[0];
    if (intersects) inside = !inside;
  }
  return inside;
}

export function characterSupportMargin(
  point: CharacterPoint2,
  polygon: readonly CharacterPoint2[],
): number {
  const closest = closestCharacterSupportPoint(point, polygon);
  if (!closest) return Number.NEGATIVE_INFINITY;
  const distance = distanceBetween(point, closest);
  return isPointInsideCharacterSupportPolygon(point, polygon) ? distance : -distance;
}
