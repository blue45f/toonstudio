import { Matrix3, Plane, Vector3 } from "three";
import type { StudioBg3dSectionPlane, StudioBg3dSectionVector } from "../contracts/studio-bg3d-section-planes";
import { STUDIO_BG3D_SECTION_WORLD_LIMIT } from "../contracts/studio-bg3d-section-planes";
import { createStudioBg3dSectionLoops, triangulateStudioBg3dSectionLoops, StudioBg3dSectionGeometryError,
  STUDIO_BG3D_SECTION_SEGMENT_LIMIT, STUDIO_BG3D_SECTION_TRIANGLE_LIMIT, type SectionPoint, type SectionSegment } from "./studio-bg3d-section-contours";
import {
  SECTION_FLAG_COMPUTE_EPSILON,
  SECTION_FLAG_INTERSECT,
  tryWasmSectionPlaneClipAndIntersect,
} from "../wasm64/scene3d-accelerator/scene3d-wasm64-guard-section-pbd-blur-ops";

/** 한 메시/인스턴스의 현재 포즈를 월드 좌표로 펼친 삼각형이다. 서로 다른 솔리드를 구멍으로 합치지 않는다. */
export interface StudioBg3dSectionSource { readonly triangles: Float64Array; readonly name: string }
export interface StudioBg3dSectionSurface {
  readonly plane: StudioBg3dSectionPlane;
  readonly positions: Float32Array;
  readonly normals: Float32Array;
  readonly area: number;
  readonly loops: number;
}
export interface StudioBg3dSectionBuild {
  readonly surfaces: readonly StudioBg3dSectionSurface[];
  readonly sourceTriangles: number;
  readonly segments: number;
  readonly skippedMeshes: number;
  readonly warnings: readonly string[];
}
type Vec = StudioBg3dSectionVector;
const dot = (a: Vec, b: Vec) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const sub = (a: Vec, b: Vec): Vec => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const lerp = (a: Vec, b: Vec, t: number): Vec => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];

export function studioBg3dSectionThreePlane(plane: StudioBg3dSectionPlane): Plane {
  return new Plane(new Vector3(...plane.normal), -dot(plane.origin, plane.normal));
}
export function studioBg3dSectionBasis(normal: Vec): { u: Vec; v: Vec } {
  const n = new Vector3(...normal), reference = Math.abs(n.y) < 0.9 ? new Vector3(0, 1, 0) : new Vector3(1, 0, 0);
  const u = reference.cross(n).normalize(), v = new Vector3().crossVectors(n, u).normalize();
  return { u: [u.x, u.y, u.z], v: [v.x, v.y, v.z] };
}
export function studioBg3dSectionPlaneMatrix(normal: Vec): Matrix3 {
  const { u, v } = studioBg3dSectionBasis(normal);
  return new Matrix3().set(u[0], v[0], normal[0], u[1], v[1], normal[1], u[2], v[2], normal[2]);
}
export function clipStudioBg3dSectionPolygon(polygon: readonly Vec[], plane: StudioBg3dSectionPlane): Vec[] {
  const result: Vec[] = [];
  for (let i = 0; i < polygon.length; i += 1) {
    const a = polygon[i], b = polygon[(i + 1) % polygon.length];
    const da = dot(sub(a, plane.origin), plane.normal), db = dot(sub(b, plane.origin), plane.normal);
    if (da >= 0) result.push(a);
    if ((da < 0) !== (db < 0)) result.push(lerp(a, b, da / (da - db)));
  }
  return result;
}

export function intersectStudioBg3dSectionSource(source: StudioBg3dSectionSource, plane: StudioBg3dSectionPlane, epsilon: number, budget: { segments: number }): SectionSegment[] {
  const { u, v } = studioBg3dSectionBasis(plane.normal);
  const remaining = STUDIO_BG3D_SECTION_SEGMENT_LIMIT - budget.segments;
  if (remaining >= 0) {
    const wasm = tryWasmSectionPlaneClipAndIntersect(
      source.triangles,
      { origin: plane.origin, normal: plane.normal, u, v },
      STUDIO_BG3D_SECTION_WORLD_LIMIT,
      epsilon,
      SECTION_FLAG_INTERSECT,
      remaining,
    );
    if (wasm) {
      if (wasm.status === "segment-limit-error") {
        budget.segments = STUDIO_BG3D_SECTION_SEGMENT_LIMIT + 1;
        throw new StudioBg3dSectionGeometryError("장면 전체의 단면 교차선이 12,000개를 넘어 채움을 중단했어요.");
      }
      if (wasm.status === "ok") {
        budget.segments += wasm.segments.length;
        return wasm.segments;
      }
    }
  }
  const project = (p: Vec): SectionPoint => { const relative = sub(p, plane.origin); return [dot(relative, u), dot(relative, v)]; };
  const segments: SectionSegment[] = [], vertices = source.triangles;
  const read = (offset: number): Vec => [vertices[offset], vertices[offset + 1], vertices[offset + 2]];
  for (let i = 0; i < vertices.length; i += 9) {
    const triangle = [read(i), read(i + 3), read(i + 6)], distances = triangle.map((p) => dot(sub(p, plane.origin), plane.normal));
    const sides = distances.map((d) => Math.abs(d) <= epsilon ? 0 : Math.sign(d)), zeros = sides.flatMap((side, j) => side === 0 ? [j] : []);
    let segment: SectionSegment | null = null;
    if (zeros.length === 2) {
      const side = sides.find((s) => s !== 0);
      if (side === 1 || side === -1) segment = { a: project(triangle[zeros[0]]), b: project(triangle[zeros[1]]), coplanarSide: side };
    } else if (sides.includes(1) && sides.includes(-1)) {
      const hits: Vec[] = zeros.map((j) => triangle[j]);
      for (let j = 0; j < 3; j += 1) {
        const k = (j + 1) % 3;
        if (sides[j] * sides[k] < 0) hits.push(lerp(triangle[j], triangle[k], distances[j] / (distances[j] - distances[k])));
      }
      if (hits.length === 2) segment = { a: project(hits[0]), b: project(hits[1]) };
    }
    if (segment) {
      if (++budget.segments > STUDIO_BG3D_SECTION_SEGMENT_LIMIT) throw new StudioBg3dSectionGeometryError("장면 전체의 단면 교차선이 12,000개를 넘어 채움을 중단했어요.");
      segments.push(segment);
    }
  }
  return segments;
}
export function studioBg3dSectionSourceEpsilon(source: StudioBg3dSectionSource): number {
  const wasm = tryWasmSectionPlaneClipAndIntersect(
    source.triangles,
    null,
    STUDIO_BG3D_SECTION_WORLD_LIMIT,
    0,
    SECTION_FLAG_COMPUTE_EPSILON,
    0,
  );
  if (wasm) {
    if (wasm.status === "world-limit-error") {
      throw new StudioBg3dSectionGeometryError("메시의 월드 좌표가 유효하지 않거나 단면 계산 범위를 벗어났어요.");
    }
    if (wasm.status === "ok") return wasm.epsilon;
  }
  const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < source.triangles.length; i += 1) {
    const value = source.triangles[i];
    if (!Number.isFinite(value) || Math.abs(value) > STUDIO_BG3D_SECTION_WORLD_LIMIT) throw new StudioBg3dSectionGeometryError("메시의 월드 좌표가 유효하지 않거나 단면 계산 범위를 벗어났어요.");
    const axis = i % 3; min[axis] = Math.min(min[axis], value); max[axis] = Math.max(max[axis], value);
  }
  return Math.max(1e-7, Math.min(1e-4, Math.hypot(max[0] - min[0], max[1] - min[1], max[2] - min[2]) * 1e-8));
}

export function buildStudioBg3dSectionSurfaces(sources: readonly StudioBg3dSectionSource[], planes: readonly StudioBg3dSectionPlane[]): StudioBg3dSectionBuild {
  const active = planes.filter((plane) => plane.enabled), fill = active.filter((plane) => plane.fill);
  const sourceTriangles = sources.reduce((sum, source) => sum + source.triangles.length / 9, 0);
  if (sourceTriangles > STUDIO_BG3D_SECTION_TRIANGLE_LIMIT || sources.some((source) => source.triangles.length % 9 !== 0)) throw new StudioBg3dSectionGeometryError("단면 채움은 장면 전체 100,000개 삼각형까지 계산해요.");
  const budget = { segments: 0 }, warnings = new Set<string>(), skipped = new Set<number>();
  const outputs = fill.map((plane) => ({ plane, positions: [] as number[], normals: [] as number[], area: 0, loops: 0 }));
  sources.forEach((source, sourceIndex) => {
    const epsilon = studioBg3dSectionSourceEpsilon(source);
    for (const output of outputs) {
      const plane = output.plane, segments = intersectStudioBg3dSectionSource(source, plane, epsilon, budget);
      if (!segments.length) continue;
      let cap: ReturnType<typeof triangulateStudioBg3dSectionLoops>, loops: SectionPoint[][];
      try { loops = createStudioBg3dSectionLoops(segments, epsilon); cap = triangulateStudioBg3dSectionLoops(loops, epsilon); }
      catch (cause) {
        if (!(cause instanceof StudioBg3dSectionGeometryError)) throw cause;
        skipped.add(sourceIndex); warnings.add(cause.message); continue;
      }
      const { u, v } = studioBg3dSectionBasis(plane.normal);
      const unproject = (p: SectionPoint): Vec => [plane.origin[0] + u[0] * p[0] + v[0] * p[1], plane.origin[1] + u[1] * p[0] + v[1] * p[1], plane.origin[2] + u[2] * p[0] + v[2] * p[1]];
      output.loops += loops.length;
      for (let i = 0; i < cap.indices.length; i += 3) {
        let polygon = cap.indices.slice(i, i + 3).map((index) => unproject(cap.points[index]));
        for (const other of active) if (other.id !== plane.id) polygon = clipStudioBg3dSectionPolygon(polygon, other);
        for (let j = 1; j + 1 < polygon.length; j += 1) {
          const a = polygon[0], b = polygon[j], c = polygon[j + 1], ab = sub(b, a), ac = sub(c, a);
          const area = Math.hypot(ab[1] * ac[2] - ab[2] * ac[1], ab[2] * ac[0] - ab[0] * ac[2], ab[0] * ac[1] - ab[1] * ac[0]) / 2;
          if (area <= epsilon * epsilon) continue;
          output.area += area;
          for (const vertex of [a, b, c]) {
            // Float32 변환 뒤 자기 평면에서 잘리지 않게 보존 쪽으로 최소 이동한다.
            const bias = Math.max(2e-6, Math.max(...vertex.map(Math.abs)) * 2e-7);
            output.positions.push(vertex[0] + plane.normal[0] * bias, vertex[1] + plane.normal[1] * bias, vertex[2] + plane.normal[2] * bias);
            output.normals.push(-plane.normal[0], -plane.normal[1], -plane.normal[2]);
          }
          if (outputs.reduce((sum, item) => sum + item.positions.length / 9, 0) > STUDIO_BG3D_SECTION_TRIANGLE_LIMIT) throw new StudioBg3dSectionGeometryError("생성된 단면이 100,000개 삼각형을 넘어 채움을 중단했어요.");
        }
      }
    }
  });
  return { surfaces: outputs.map((output) => ({ ...output, positions: new Float32Array(output.positions), normals: new Float32Array(output.normals) })), sourceTriangles,
    segments: budget.segments, skippedMeshes: skipped.size, warnings: [...warnings] };
}
