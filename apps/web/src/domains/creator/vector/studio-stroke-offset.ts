export interface StrokeOffsetPoint {
  readonly x: number;
  readonly y: number;
}

function pointCount(points: readonly number[]): number {
  return Math.floor(points.length / 2);
}

function edgeNormal(x0: number, y0: number, x1: number, y1: number): StrokeOffsetPoint | null {
  const dx = x1 - x0;
  const dy = y1 - y0;
  const length = Math.hypot(dx, dy);
  if (length < 1e-6) return null;
  return { x: -dy / length, y: dx / length };
}

function averageNormal(left: StrokeOffsetPoint | null, right: StrokeOffsetPoint | null): StrokeOffsetPoint {
  const x = (left?.x ?? 0) + (right?.x ?? 0);
  const y = (left?.y ?? 0) + (right?.y ?? 0);
  const length = Math.hypot(x, y);
  if (length < 1e-6) return left ?? right ?? { x: 0, y: 0 };
  return { x: x / length, y: y / length };
}

function isClosed(points: readonly number[], count: number): boolean {
  if (count < 4) return false;
  const dx = (points[0] ?? 0) - (points[(count - 1) * 2] ?? 0);
  const dy = (points[1] ?? 0) - (points[(count - 1) * 2 + 1] ?? 0);
  return Math.hypot(dx, dy) < 0.5;
}

/** 획을 진행 방향의 왼쪽 법선으로 distance만큼 민다. 꼭짓점은 일정 거리만 이동한다. */
export function offsetStrokePoints(points: readonly number[], distance: number): number[] {
  const count = pointCount(points);
  if (count < 2 || !Number.isFinite(distance) || Math.abs(distance) < 1e-6) return [...points];
  const closed = isClosed(points, count);
  const unique = closed ? count - 1 : count;
  const normalAt = (index: number): StrokeOffsetPoint => {
    const prev = closed ? (index + unique - 1) % unique : index - 1;
    const next = closed ? (index + 1) % unique : index + 1;
    const incoming = index > 0 || closed
      ? edgeNormal(points[prev * 2] ?? 0, points[prev * 2 + 1] ?? 0, points[index * 2] ?? 0, points[index * 2 + 1] ?? 0)
      : null;
    const outgoing = index < unique - 1 || closed
      ? edgeNormal(points[index * 2] ?? 0, points[index * 2 + 1] ?? 0, points[next * 2] ?? 0, points[next * 2 + 1] ?? 0)
      : null;
    return averageNormal(incoming, outgoing);
  };
  const moved: number[] = [];
  for (let index = 0; index < unique; index += 1) {
    const normal = normalAt(index);
    moved.push((points[index * 2] ?? 0) + normal.x * distance, (points[index * 2 + 1] ?? 0) + normal.y * distance);
  }
  if (closed) moved.push(moved[0] ?? 0, moved[1] ?? 0);
  return moved;
}

/** 앵커에서 커서로 민 거리를, 앵커에 가장 가까운 구간의 법선 방향으로 잰다. */
export function strokeOffsetDistance(
  points: readonly number[],
  anchor: StrokeOffsetPoint,
  cursor: StrokeOffsetPoint,
): number {
  const count = pointCount(points);
  let best = Number.POSITIVE_INFINITY;
  let normal: StrokeOffsetPoint | null = null;
  for (let index = 0; index < count - 1; index += 1) {
    const x0 = points[index * 2] ?? 0;
    const y0 = points[index * 2 + 1] ?? 0;
    const x1 = points[(index + 1) * 2] ?? 0;
    const y1 = points[(index + 1) * 2 + 1] ?? 0;
    const dx = x1 - x0;
    const dy = y1 - y0;
    const lengthSq = dx * dx + dy * dy;
    if (lengthSq < 1e-8) continue;
    const t = Math.max(0, Math.min(1, ((anchor.x - x0) * dx + (anchor.y - y0) * dy) / lengthSq));
    const px = x0 + dx * t;
    const py = y0 + dy * t;
    const dist = Math.hypot(anchor.x - px, anchor.y - py);
    if (dist < best) {
      best = dist;
      normal = edgeNormal(x0, y0, x1, y1);
    }
  }
  if (!normal) return 0;
  return (cursor.x - anchor.x) * normal.x + (cursor.y - anchor.y) * normal.y;
}
