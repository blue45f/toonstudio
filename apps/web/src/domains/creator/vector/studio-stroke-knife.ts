export interface StudioCutSegment {
  readonly x1: number;
  readonly y1: number;
  readonly x2: number;
  readonly y2: number;
}

function cross(ax: number, ay: number, bx: number, by: number): number {
  return ax * by - ay * bx;
}

function segmentHit(
  ax: number,
  ay: number,
  bx: number,
  by: number,
  cut: StudioCutSegment,
): number | null {
  const rx = bx - ax;
  const ry = by - ay;
  const sx = cut.x2 - cut.x1;
  const sy = cut.y2 - cut.y1;
  const denom = cross(rx, ry, sx, sy);
  if (Math.abs(denom) < 1e-9) return null;
  const qx = cut.x1 - ax;
  const qy = cut.y1 - ay;
  const t = cross(qx, qy, sx, sy) / denom;
  const u = cross(qx, qy, rx, ry) / denom;
  if (t <= 0.001 || t >= 0.999 || u < 0 || u > 1) return null;
  return t;
}

/** 자르는 선이 꺾은선을 처음 가로지르는 위치. 0은 시작, 1은 끝이다. */
export function polylineCutParameter(points: readonly number[], cut: StudioCutSegment): number | null {
  const count = Math.floor(points.length / 2);
  if (count < 2) return null;
  const lengths: number[] = [0];
  for (let index = 0; index < count - 1; index += 1) {
    const ax = points[index * 2] ?? 0;
    const ay = points[index * 2 + 1] ?? 0;
    const bx = points[(index + 1) * 2] ?? 0;
    const by = points[(index + 1) * 2 + 1] ?? 0;
    lengths.push(lengths[index]! + Math.hypot(bx - ax, by - ay));
  }
  const total = lengths[count - 1] ?? 0;
  if (total <= 1e-6) return null;
  for (let index = 0; index < count - 1; index += 1) {
    const ax = points[index * 2] ?? 0;
    const ay = points[index * 2 + 1] ?? 0;
    const bx = points[(index + 1) * 2] ?? 0;
    const by = points[(index + 1) * 2 + 1] ?? 0;
    const hit = segmentHit(ax, ay, bx, by, cut);
    if (hit == null) continue;
    const distance = (lengths[index] ?? 0) + hit * Math.hypot(bx - ax, by - ay);
    const parameter = distance / total;
    if (parameter > 0.005 && parameter < 0.995) return parameter;
  }
  return null;
}
