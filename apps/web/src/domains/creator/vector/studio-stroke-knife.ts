import {
  DEFAULT_SHAPE_PARAMS,
  effectiveCornerRadius,
  normalizeShapeParams,
  polygonPathNodeLayoutInBounds,
} from "../brush/studio-stroke-shapes";
import {
  POLYLINE_ERASE_FLAG_REFER_OTHER,
  POLYLINE_ERASE_FLAG_TARGET,
  tryWasmPolylineIntersectEraseSpansF32,
  tryWasmVectorSimplifyRdp,
  tryWasmVectorSmoothChaikin,
} from "../wasm64-runtime-bridge/studio-wasm64-hotpath-accelerators";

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
  // 공유 꼭짓점은 획 내부의 유효한 절단점이다. 획 양끝은 전체 호 길이로 제외한다.
  if (t < 0 || t > 1 || u < 0 || u > 1) return null;
  return t;
}

/** 자르는 선이 꺾은선을 가로지르는 위치들. 시작에서 끝으로 정렬한다. */
export function polylineCutParameters(points: readonly number[], cut: StudioCutSegment): number[] {
  const count = Math.floor(points.length / 2);
  if (count < 2) return [];
  const parameters: number[] = [];
  const lengths: number[] = [0];
  for (let index = 0; index < count - 1; index += 1) {
    const ax = points[index * 2] ?? 0;
    const ay = points[index * 2 + 1] ?? 0;
    const bx = points[(index + 1) * 2] ?? 0;
    const by = points[(index + 1) * 2 + 1] ?? 0;
    lengths.push(lengths[index]! + Math.hypot(bx - ax, by - ay));
  }
  const total = lengths[count - 1] ?? 0;
  if (total <= 1e-6) return [];
  if (count >= 32) {
    const ptsXy = new Float32Array((count + 2) * 2);
    for (let i = 0; i < count * 2; i += 1) ptsXy[i] = points[i] ?? 0;
    ptsXy[count * 2] = cut.x1;
    ptsXy[count * 2 + 1] = cut.y1;
    ptsXy[count * 2 + 2] = cut.x2;
    ptsXy[count * 2 + 3] = cut.y2;
    const meta = new Uint32Array([
      0, count, POLYLINE_ERASE_FLAG_TARGET | POLYLINE_ERASE_FLAG_REFER_OTHER, 0,
      count, 2, POLYLINE_ERASE_FLAG_REFER_OTHER, 0,
    ]);
    const eraser = new Float32Array([cut.x1, cut.y1]);
    const params6 = new Float32Array([0, 1e-6, 1e-3, 0, 0, 0]);
    const wasm = tryWasmPolylineIntersectEraseSpansF32(ptsXy, meta, 2, eraser, null, params6, 64, Math.max(64, count));
    if (wasm) {
      const wasmParams: number[] = [];
      for (let i = 0; i < wasm.intersectionCount; i += 1) {
        const o = i * 10;
        if (Math.round(wasm.intersections[o] ?? -1) === 0 && Math.round(wasm.intersections[o + 4] ?? -1) === 1) {
          // 세그먼트 끝점도 포함하고, 전체 획의 끝점과 중복만 아래에서 제외한다.
          const p = (wasm.intersections[o + 3] ?? 0) / total;
          if (p > 0.005 && p < 0.995) wasmParams.push(p);
        }
      }
      wasmParams.sort((l, r) => l - r);
      return wasmParams.filter((p, idx) => idx === 0 || p - wasmParams[idx - 1]! > 0.01);
    }
  }
  for (let index = 0; index < count - 1; index += 1) {
    const ax = points[index * 2] ?? 0;
    const ay = points[index * 2 + 1] ?? 0;
    const bx = points[(index + 1) * 2] ?? 0;
    const by = points[(index + 1) * 2 + 1] ?? 0;
    const hit = segmentHit(ax, ay, bx, by, cut);
    if (hit == null) continue;
    const distance = (lengths[index] ?? 0) + hit * Math.hypot(bx - ax, by - ay);
    const parameter = distance / total;
    if (parameter > 0.005 && parameter < 0.995) parameters.push(parameter);
  }
  parameters.sort((left, right) => left - right);
  return parameters.filter((parameter, index) => index === 0 || parameter - parameters[index - 1]! > 0.01);
}

/** 자르는 선이 꺾은선을 처음 가로지르는 위치. 없으면 null이다. */
export function polylineCutParameter(points: readonly number[], cut: StudioCutSegment): number | null {
  return polylineCutParameters(points, cut)[0] ?? null;
}

export interface ClosedShapeOutlineOptions {
  readonly polygonSides?: number;
  readonly starPoints?: number;
  readonly starInnerRatio?: number;
  readonly cornerRadius?: number;
}

function closeLoop(points: readonly number[]): number[] {
  if (points.length < 4) return [...points];
  return [...points, points[0] ?? 0, points[1] ?? 0];
}

function shapeBounds(points: readonly number[]): { minX: number; minY: number; maxX: number; maxY: number } | null {
  const count = Math.floor(points.length / 2);
  if (count < 2) return null;
  let minX = Number.POSITIVE_INFINITY;
  let minY = Number.POSITIVE_INFINITY;
  let maxX = Number.NEGATIVE_INFINITY;
  let maxY = Number.NEGATIVE_INFINITY;
  for (let index = 0; index < count; index += 1) {
    const x = points[index * 2] ?? 0;
    const y = points[index * 2 + 1] ?? 0;
    minX = Math.min(minX, x);
    minY = Math.min(minY, y);
    maxX = Math.max(maxX, x);
    maxY = Math.max(maxY, y);
  }
  if (!(maxX > minX) || !(maxY > minY)) return null;
  return { minX, minY, maxX, maxY };
}

function appendQuarterArc(
  outline: number[],
  centerX: number,
  centerY: number,
  radius: number,
  startAngle: number,
  endAngle: number,
) {
  const steps = Math.max(4, Math.min(12, Math.ceil(radius / 2)));
  for (let step = 1; step < steps; step += 1) {
    const angle = startAngle + ((endAngle - startAngle) * step) / steps;
    outline.push(centerX + radius * Math.cos(angle), centerY + radius * Math.sin(angle));
  }
}

function roundedRectOutline(
  bounds: { minX: number; minY: number; maxX: number; maxY: number },
  cornerRadius: number,
): number[] {
  const { minX, minY, maxX, maxY } = bounds;
  const width = maxX - minX;
  const height = maxY - minY;
  const radius = effectiveCornerRadius(width, height, cornerRadius);
  if (radius < 0.5) return [minX, minY, maxX, minY, maxX, maxY, minX, maxY, minX, minY];
  const outline = [minX + radius, minY, maxX - radius, minY];
  appendQuarterArc(outline, maxX - radius, minY + radius, radius, -Math.PI / 2, 0);
  outline.push(maxX, minY + radius, maxX, maxY - radius);
  appendQuarterArc(outline, maxX - radius, maxY - radius, radius, 0, Math.PI / 2);
  outline.push(maxX - radius, maxY, minX + radius, maxY);
  appendQuarterArc(outline, minX + radius, maxY - radius, radius, Math.PI / 2, Math.PI);
  outline.push(minX, maxY - radius, minX, minY + radius);
  appendQuarterArc(outline, minX + radius, minY + radius, radius, Math.PI, Math.PI * 1.5);
  return closeLoop(outline);
}

function polygonOutline(bounds: { minX: number; minY: number; maxX: number; maxY: number }, sides: number): number[] {
  const width = bounds.maxX - bounds.minX;
  const height = bounds.maxY - bounds.minY;
  const layout = polygonPathNodeLayoutInBounds(bounds.minX, bounds.minY, width, height, sides);
  const world: number[] = [];
  for (let index = 0; index < layout.points.length; index += 2) {
    world.push((layout.points[index] ?? 0) + layout.x, (layout.points[index + 1] ?? 0) + layout.y);
  }
  return closeLoop(world);
}

function starOutline(
  bounds: { minX: number; minY: number; maxX: number; maxY: number },
  points: number,
  innerRatio: number,
): number[] {
  const centerX = (bounds.minX + bounds.maxX) / 2;
  const centerY = (bounds.minY + bounds.maxY) / 2;
  const outer = Math.max(0.1, Math.min(bounds.maxX - bounds.minX, bounds.maxY - bounds.minY) / 2);
  const inner = Math.max(0.1, outer * innerRatio);
  const count = Math.max(3, Math.round(points));
  const outline: number[] = [];
  for (let index = 0; index < count * 2; index += 1) {
    const radius = index % 2 === 0 ? outer : inner;
    const angle = -Math.PI / 2 + (index * Math.PI) / count;
    outline.push(centerX + radius * Math.cos(angle), centerY + radius * Math.sin(angle));
  }
  return closeLoop(outline);
}

/** 도형의 두 꼭짓점을 화면에 보이는 닫힌 테두리 점으로 펼친다. */
export function closedShapeOutlinePoints(
  kind: string | undefined,
  points: readonly number[],
  options: ClosedShapeOutlineOptions = {},
): number[] | null {
  const bounds = shapeBounds(points);
  if (!bounds) return null;
  if (kind === "rect") {
    return roundedRectOutline(bounds, normalizeShapeParams(options).cornerRadius);
  }
  if (kind === "ellipse") {
    const centerX = (bounds.minX + bounds.maxX) / 2;
    const centerY = (bounds.minY + bounds.maxY) / 2;
    const radiusX = (bounds.maxX - bounds.minX) / 2;
    const radiusY = (bounds.maxY - bounds.minY) / 2;
    const steps = 24;
    const outline: number[] = [];
    for (let step = 0; step <= steps; step += 1) {
      const angle = (step / steps) * Math.PI * 2;
      outline.push(centerX + radiusX * Math.cos(angle), centerY + radiusY * Math.sin(angle));
    }
    return outline;
  }
  if (kind === "triangle") return polygonOutline(bounds, 3);
  if (kind === "polygon") return polygonOutline(bounds, options.polygonSides ?? DEFAULT_SHAPE_PARAMS.polygonSides);
  if (kind === "star") {
    return starOutline(
      bounds,
      options.starPoints ?? DEFAULT_SHAPE_PARAMS.starPoints,
      options.starInnerRatio ?? DEFAULT_SHAPE_PARAMS.starInnerRatio,
    );
  }
  return null;
}

/** 닫힌 테두리를 자른 첫 조각과 마지막 조각을 한 획으로 잇는다. */
export function joinClosedCutPieces<T extends { points: number[]; pressures?: number[] }>(pieces: readonly T[]): T[] {
  if (pieces.length < 3) return [...pieces];
  const first = pieces[0]!;
  const last = pieces[pieces.length - 1]!;
  return [
    {
      ...first,
      points: [...last.points, ...first.points.slice(2)],
      pressures: last.pressures && first.pressures
        ? [...last.pressures, ...first.pressures.slice(1)]
        : undefined,
    },
    ...pieces.slice(1, -1),
  ];
}

/** 절단 후 벡터 폴리라인을 Douglas-Peucker(RDP)로 단순화한다(WASM64/32 우선, 미예열 시 JS 폴백). */
export function simplifyKnifeCutPolyline(points: readonly number[], epsilon = 0.75): number[] {
  const count = Math.floor(points.length / 2);
  if (count <= 2 || !Number.isFinite(epsilon) || epsilon <= 0) return [...points];
  const f32 = new Float32Array(count * 2);
  for (let i = 0; i < count * 2; i += 1) f32[i] = points[i] ?? 0;
  const wasm = tryWasmVectorSimplifyRdp(f32, epsilon);
  if (wasm && wasm.length >= 4) return Array.from(wasm);
  const keep = new Uint8Array(count);
  keep[0] = 1;
  keep[count - 1] = 1;
  const stack: Array<[number, number]> = [[0, count - 1]];
  while (stack.length > 0) {
    const [a, b] = stack.pop()!;
    const ax = points[a * 2] ?? 0, ay = points[a * 2 + 1] ?? 0;
    const bx = points[b * 2] ?? 0, by = points[b * 2 + 1] ?? 0;
    const dx = bx - ax, dy = by - ay, len = Math.hypot(dx, dy);
    let maxDist = -1, maxIdx = -1;
    for (let i = a + 1; i < b; i += 1) {
      const px = points[i * 2] ?? 0, py = points[i * 2 + 1] ?? 0;
      const dist = len > 1e-9 ? Math.abs(dy * px - dx * py + bx * ay - by * ax) / len : Math.hypot(px - ax, py - ay);
      if (dist > maxDist) { maxDist = dist; maxIdx = i; }
    }
    if (maxDist > epsilon && maxIdx > a && maxIdx < b) {
      keep[maxIdx] = 1;
      stack.push([a, maxIdx], [maxIdx, b]);
    }
  }
  const out: number[] = [];
  for (let i = 0; i < count; i += 1) if (keep[i]) out.push(points[i * 2] ?? 0, points[i * 2 + 1] ?? 0);
  return out;
}

/** 절단 후 벡터 폴리라인을 Chaikin 코너 커팅으로 부드럽게 보간한다(WASM64/32 우선, 미예열 시 JS 폴백). */
export function smoothKnifeCutPolyline(
  points: readonly number[],
  iterations = 1,
  closed = false,
  ratio = 0.25,
): number[] {
  const count = Math.floor(points.length / 2);
  const iters = Math.max(0, Math.min(4, Math.floor(iterations)));
  if (count < 2 || iters === 0) return [...points];
  const r = Math.max(0.05, Math.min(0.45, Number.isFinite(ratio) ? ratio : 0.25));
  const f32 = new Float32Array(count * 2);
  for (let i = 0; i < count * 2; i += 1) f32[i] = points[i] ?? 0;
  const wasm = tryWasmVectorSmoothChaikin(f32, iters, closed, r);
  if (wasm && wasm.length >= 4) return Array.from(wasm);
  let cur = points.slice(0, count * 2);
  for (let step = 0; step < iters; step += 1) {
    const n = cur.length >>> 1;
    const next: number[] = [];
    if (!closed) next.push(cur[0]!, cur[1]!);
    const segs = closed ? n : n - 1;
    for (let i = 0; i < segs; i += 1) {
      const i1 = (i + 1) % n;
      const x0 = cur[i * 2]!, y0 = cur[i * 2 + 1]!, x1 = cur[i1 * 2]!, y1 = cur[i1 * 2 + 1]!;
      next.push(x0 + (x1 - x0) * r, y0 + (y1 - y0) * r, x0 + (x1 - x0) * (1 - r), y0 + (y1 - y0) * (1 - r));
    }
    if (!closed) next.push(cur[(n - 1) * 2]!, cur[(n - 1) * 2 + 1]!);
    cur = next;
  }
  return cur;
}
