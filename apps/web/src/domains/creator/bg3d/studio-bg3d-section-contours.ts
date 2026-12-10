import { ShapeUtils, Vector2 } from "three";

export type SectionPoint = readonly [number, number];
export interface SectionSegment { readonly a: SectionPoint; readonly b: SectionPoint; readonly coplanarSide?: -1 | 1 }
export class StudioBg3dSectionGeometryError extends Error {
  constructor(message: string) { super(message); this.name = "StudioBg3dSectionGeometryError"; }
}
export const STUDIO_BG3D_SECTION_TRIANGLE_LIMIT = 100_000;
export const STUDIO_BG3D_SECTION_SEGMENT_LIMIT = 12_000;
const CHECK_LIMIT = 1_000_000;
const cross = (a: SectionPoint, b: SectionPoint, c: SectionPoint) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
const distance = (a: SectionPoint, b: SectionPoint) => Math.hypot(a[0] - b[0], a[1] - b[1]);
export function sectionSignedArea(loop: readonly SectionPoint[]): number {
  let area = 0;
  for (let i = 0; i < loop.length; i += 1) {
    const a = loop[i], b = loop[(i + 1) % loop.length]; area += a[0] * b[1] - b[0] * a[1];
  }
  return area / 2;
}
export function sectionPointInside(point: SectionPoint, loop: readonly SectionPoint[]): boolean {
  let inside = false;
  for (let i = 0, j = loop.length - 1; i < loop.length; j = i++) {
    const a = loop[i], b = loop[j];
    if ((a[1] > point[1]) !== (b[1] > point[1]) && point[0] < (b[0] - a[0]) * (point[1] - a[1]) / (b[1] - a[1]) + a[0]) inside = !inside;
  }
  return inside;
}

/** 열린 선, 분기, 중복 면을 폐곡선으로 추측하지 않는다. 정점의 차수는 정확히 2여야 한다. */
export function createStudioBg3dSectionLoops(segments: readonly SectionSegment[], epsilon: number): SectionPoint[][] {
  if (segments.length > STUDIO_BG3D_SECTION_SEGMENT_LIMIT) throw new StudioBg3dSectionGeometryError("단면 교차선이 12,000개를 넘어 채움을 만들지 않았어요.");
  const points: SectionPoint[] = [], cells = new Map<string, number[]>();
  let comparisons = 0;
  function pointId(point: SectionPoint): number {
    if (!point.every(Number.isFinite)) throw new StudioBg3dSectionGeometryError("단면에 유효하지 않은 좌표가 있어요.");
    const x = Math.floor(point[0] / epsilon), y = Math.floor(point[1] / epsilon);
    let found: number | undefined;
    for (let dx = -1; dx <= 1; dx += 1) for (let dy = -1; dy <= 1; dy += 1) {
      for (const id of cells.get(`${x + dx},${y + dy}`) ?? []) {
        if (++comparisons > CHECK_LIMIT) throw new StudioBg3dSectionGeometryError("단면의 중복 좌표가 너무 많아 채움을 중단했어요.");
        if (distance(points[id], point) <= epsilon) {
          if (found !== undefined && found !== id) throw new StudioBg3dSectionGeometryError("단면의 가까운 교차선을 구분할 수 없어요.");
          found = id;
        }
      }
    }
    if (found !== undefined) return found;
    const id = points.push(point) - 1, key = `${x},${y}`;
    const cell = cells.get(key); if (cell) cell.push(id); else cells.set(key, [id]);
    return id;
  }
  const edges = new Map<string, { a: number; b: number; regular: number; positive: number; negative: number }>();
  for (const segment of segments) {
    if (distance(segment.a, segment.b) <= epsilon) continue;
    const a = pointId(segment.a), b = pointId(segment.b); if (a === b) continue;
    const key = a < b ? `${a}:${b}` : `${b}:${a}`;
    const edge = edges.get(key) ?? { a, b, regular: 0, positive: 0, negative: 0 };
    if (segment.coplanarSide === 1) edge.positive += 1;
    else if (segment.coplanarSide === -1) edge.negative += 1;
    else edge.regular += 1;
    if (edge.regular > 1 || edge.positive > 1 || edge.negative > 1 || (edge.regular && (edge.positive || edge.negative))) throw new StudioBg3dSectionGeometryError("중복되거나 비다양체인 단면은 채우지 않아요.");
    edges.set(key, edge);
  }
  const adjacent = new Map<number, number[]>();
  for (const edge of edges.values()) {
    if (!edge.regular && !(edge.positive && edge.negative)) continue;
    for (const [a, b] of [[edge.a, edge.b], [edge.b, edge.a]]) {
      const list = adjacent.get(a); if (list) list.push(b); else adjacent.set(a, [b]);
    }
  }
  if ([...adjacent.values()].some((neighbors) => neighbors.length !== 2)) throw new StudioBg3dSectionGeometryError("단면이 닫히지 않았거나 교차선이 갈라져 채움을 만들지 않았어요.");
  const visited = new Set<number>(), loops: SectionPoint[][] = [];
  for (const start of adjacent.keys()) {
    if (visited.has(start)) continue;
    const loop: SectionPoint[] = []; let current = start, previous = -1;
    do {
      if (visited.has(current)) throw new StudioBg3dSectionGeometryError("단면의 폐곡선 연결이 올바르지 않아요.");
      visited.add(current); loop.push(points[current]);
      const neighbors = adjacent.get(current);
      if (!neighbors) throw new StudioBg3dSectionGeometryError("단면 연결을 확인하지 못했어요.");
      const next = neighbors[0] === previous ? neighbors[1] : neighbors[0]; previous = current; current = next;
    } while (current !== start);
    if (loop.length < 3 || Math.abs(sectionSignedArea(loop)) <= epsilon * epsilon) throw new StudioBg3dSectionGeometryError("단면의 넓이가 너무 작거나 서로 겹쳐 있어요.");
    loops.push(loop);
  }
  return loops;
}

function touches(a: SectionPoint, b: SectionPoint, c: SectionPoint, d: SectionPoint, epsilon: number): boolean {
  const tolerance = epsilon * Math.max(distance(a, b), distance(c, d), epsilon);
  const abC = cross(a, b, c), abD = cross(a, b, d), cdA = cross(c, d, a), cdB = cross(c, d, b);
  if (((abC > tolerance && abD < -tolerance) || (abC < -tolerance && abD > tolerance))
    && ((cdA > tolerance && cdB < -tolerance) || (cdA < -tolerance && cdB > tolerance))) return true;
  const on = (p: SectionPoint, q: SectionPoint, r: SectionPoint, value: number) => Math.abs(value) <= tolerance
    && r[0] >= Math.min(p[0], q[0]) - epsilon && r[0] <= Math.max(p[0], q[0]) + epsilon
    && r[1] >= Math.min(p[1], q[1]) - epsilon && r[1] <= Math.max(p[1], q[1]) + epsilon;
  return on(a, b, c, abC) || on(a, b, d, abD) || on(c, d, a, cdA) || on(c, d, b, cdB);
}
function validateDisjointLoops(loops: readonly (readonly SectionPoint[])[], epsilon: number): void {
  const edges = loops.flatMap((loop, li) => loop.map((a, i) => {
    const b = loop[(i + 1) % loop.length];
    return { a, b, li, i, length: loop.length, minX: Math.min(a[0], b[0]), maxX: Math.max(a[0], b[0]), minY: Math.min(a[1], b[1]), maxY: Math.max(a[1], b[1]) };
  })).sort((a, b) => a.minX - b.minX);
  let checks = 0;
  for (let i = 0; i < edges.length; i += 1) {
    const a = edges[i];
    for (let j = i + 1; j < edges.length && edges[j].minX <= a.maxX + epsilon; j += 1) {
      if (++checks > CHECK_LIMIT) throw new StudioBg3dSectionGeometryError("단면 교차 검사가 복잡해 채움을 중단했어요.");
      const b = edges[j];
      if (a.maxY + epsilon < b.minY || b.maxY + epsilon < a.minY) continue;
      if (a.li === b.li && (Math.abs(a.i - b.i) === 1 || Math.abs(a.i - b.i) === a.length - 1)) {
        const shared = distance(a.b, b.a) <= epsilon ? a.b : a.a;
        const p = shared === a.b ? a.a : a.b, q = distance(shared, b.a) <= epsilon ? b.b : b.a;
        if (Math.abs(cross(p, shared, q)) <= epsilon * Math.max(distance(p, shared), distance(shared, q))
          && (p[0] - shared[0]) * (q[0] - shared[0]) + (p[1] - shared[1]) * (q[1] - shared[1]) > 0) throw new StudioBg3dSectionGeometryError("단면 경계가 되돌아 겹쳐 있어요.");
        continue;
      }
      if (touches(a.a, a.b, b.a, b.b, epsilon)) throw new StudioBg3dSectionGeometryError("단면 경계가 교차하거나 맞닿아 채움을 만들지 않았어요.");
    }
  }
}

/** 짝수 깊이는 채움, 홀수 깊이는 구멍이다. 각 구멍을 독립 다각형으로 메우지 않는다. */
export function triangulateStudioBg3dSectionLoops(loops: readonly (readonly SectionPoint[])[], epsilon: number): { points: SectionPoint[]; indices: number[]; area: number } {
  validateDisjointLoops(loops, epsilon);
  const areas = loops.map((loop) => Math.abs(sectionSignedArea(loop)));
  let checks = 0;
  const parents = loops.map((loop, i) => {
    let parent = -1;
    for (let j = 0; j < loops.length; j += 1) {
      if (j === i || areas[j] <= areas[i] || (parent !== -1 && areas[j] >= areas[parent])) continue;
      checks += loops[j].length;
      if (checks > CHECK_LIMIT) throw new StudioBg3dSectionGeometryError("단면 구멍의 중첩이 너무 복잡해 채움을 중단했어요.");
      if (sectionPointInside(loop[0], loops[j])) parent = j;
    }
    return parent;
  });
  const depths = parents.map((parent) => { let depth = 0; for (let p = parent; p !== -1; p = parents[p]) depth += 1; return depth; });
  const points: SectionPoint[] = [], indices: number[] = []; let area = 0;
  for (let i = 0; i < loops.length; i += 1) {
    if (depths[i] % 2) continue;
    const holeIds = parents.map((p, j) => p === i ? j : -1).filter((j) => j !== -1);
    const outer = loops[i].map((p) => new Vector2(...p)), holes = holeIds.map((j) => loops[j].map((p) => new Vector2(...p)));
    const triangles = ShapeUtils.triangulateShape(outer, holes), flattened = [outer, ...holes].flat();
    const expected = areas[i] - holeIds.reduce((sum, j) => sum + areas[j], 0); let measured = 0;
    const base = points.length; points.push(...flattened.map((p): SectionPoint => [p.x, p.y]));
    for (const triangle of triangles) {
      if (triangle.length !== 3 || triangle.some((index) => !Number.isInteger(index) || index < 0 || index >= flattened.length)) throw new StudioBg3dSectionGeometryError("단면 채움의 삼각화를 확인하지 못했어요.");
      const [a, b, c] = triangle, signed = cross(points[base + a], points[base + b], points[base + c]);
      measured += Math.abs(signed) / 2;
      // 평면 기저는 +normal이므로 외부를 향하는 -normal 방향으로 뒤집는다.
      indices.push(base + a, base + (signed > 0 ? c : b), base + (signed > 0 ? b : c));
    }
    if (expected <= epsilon * epsilon || Math.abs(expected - measured) > Math.max(epsilon * epsilon * 16, expected * 1e-7)) throw new StudioBg3dSectionGeometryError("단면 채움 면적이 구멍과 일치하지 않아 표시하지 않았어요.");
    area += expected;
  }
  return { points, indices, area };
}
