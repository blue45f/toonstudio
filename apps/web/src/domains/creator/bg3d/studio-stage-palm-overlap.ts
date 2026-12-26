import type { Vector3 } from "three";

export interface PalmSurface {
  /** 두 손이 공유하는 평면의 가로, 세로, 상대를 향하는 깊이(m) */
  readonly points: readonly Vector3[];
  readonly faces: readonly number[];
}

function triangles(surface: PalmSurface, side: 0 | 1) {
  const { points, faces } = surface;
  const result = [];
  for (let i = 0; i < faces.length; i += 3) {
    const a = points[faces[i]], b = points[faces[i + 1]], c = points[faces[i + 2]];
    result.push({
      a, b, c, side,
      left: Math.min(a.x, b.x, c.x), right: Math.max(a.x, b.x, c.x),
      top: Math.min(a.y, b.y, c.y), bottom: Math.max(a.y, b.y, c.y),
      det: (b.x - a.x) * (c.y - a.y) - (c.x - a.x) * (b.y - a.y),
    });
  }
  return result;
}

type Face = ReturnType<typeof triangles>[number];

function vertex(p: Vector3, { a, b, c, det }: Face) {
  if (Math.abs(det) < 1e-15) return -Infinity;
  const u = ((p.x - a.x) * (c.y - a.y) - (p.y - a.y) * (c.x - a.x)) / det;
  if (u < 0 || u > 1) return -Infinity;
  const v = ((b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x)) / det;
  if (v < 0 || u + v > 1) return -Infinity;
  return p.z + a.z + (b.z - a.z) * u + (c.z - a.z) * v;
}

function crossing(a: Vector3, b: Vector3, c: Vector3, d: Vector3) {
  const ux = b.x - a.x, uy = b.y - a.y, vx = d.x - c.x, vy = d.y - c.y;
  const det = ux * vy - vx * uy;
  if (Math.abs(det) < 1e-15) return -Infinity;
  const dx = c.x - a.x, dy = c.y - a.y;
  const u = (dx * vy - dy * vx) / det;
  if (u < 0 || u > 1) return -Infinity;
  const v = (dx * uy - dy * ux) / det;
  if (v < 0 || v > 1) return -Infinity;
  return a.z + (b.z - a.z) * u + c.z + (d.z - c.z) * v;
}

function edge(a: Vector3, b: Vector3, other: Face) {
  return Math.max(crossing(a, b, other.a, other.b), crossing(a, b, other.b, other.c), crossing(a, b, other.c, other.a));
}

/**
 * 두 삼각형이 겹친 다각형에서 깊이 합은 선형이므로 꼭짓점과 변의 교차점만 확인하면 된다.
 * 가로축에서 만나는 면만 비교해 손끝의 가느다란 가장자리까지 해상도와 무관하게 검출한다.
 */
export function palmSurfaceOverlap(a: PalmSurface, b: PalmSurface) {
  const faces = [...triangles(a, 0), ...triangles(b, 1)].sort((l, r) => l.left - r.left);
  const active: Face[][] = [[], []];
  let peak = -Infinity, heel = -Infinity, tips = -Infinity;
  let heelY = 0, tipsY = 0;
  for (const current of faces) {
    const others = active[1 - current.side];
    for (let i = others.length - 1; i >= 0; i--) {
      const other = others[i];
      if (other.right < current.left) {
        others[i] = others[others.length - 1];
        others.pop();
        continue;
      }
      if (other.bottom < current.top || current.bottom < other.top) continue;
      const contact = Math.max(
        vertex(current.a, other), vertex(current.b, other), vertex(current.c, other),
        vertex(other.a, current), vertex(other.b, current), vertex(other.c, current),
        edge(current.a, current.b, other), edge(current.b, current.c, other), edge(current.c, current.a, other));
      if (contact === -Infinity) continue;
      peak = Math.max(peak, contact);
      // 깊이 최댓값 자체는 정확한 교차점에서 구한다. 앞뒤 기울기만 두 면의 공통 높이로 추정한다.
      const height = (Math.max(current.top, other.top) + Math.min(current.bottom, other.bottom)) / 2;
      if (height < -0.015 && contact > heel) { heel = contact; heelY = height; }
      if (height > 0.035 && contact > tips) { tips = contact; tipsY = height; }
    }
    active[current.side].push(current);
  }
  // 양손을 같은 만큼 돌리면 접점의 깊이는 높이 차이의 두 배에 비례해 변한다.
  if (!Number.isFinite(heel - tips)) return { peak, tilt: 0, nextDepth: peak };
  const correction = (heel - tips) / (2 * (tipsY - heelY));
  const tilt = Math.min(0.08, Math.max(-0.08, correction));
  return { peak, tilt, nextDepth: Math.max(heel + 2 * tilt * heelY, tips + 2 * tilt * tipsY) };
}
