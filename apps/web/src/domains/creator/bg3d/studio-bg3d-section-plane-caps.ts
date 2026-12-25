/** 기존 순수 메시 API도 실제 장면과 같은 폐곡선·구멍 삼각화 검사를 사용한다. */
import type { Bg3dWallCutawayEvaluation } from "./studio-bg3d-wall-cutaway-runtime";
import { createStudioBg3dSectionPlane, STUDIO_BG3D_SECTION_WORLD_LIMIT } from "../contracts/studio-bg3d-section-planes";
import { clipStudioBg3dSectionPolygon, intersectStudioBg3dSectionSource, studioBg3dSectionBasis, studioBg3dSectionSourceEpsilon } from "./studio-bg3d-section-mesh";
import { createStudioBg3dSectionLoops, triangulateStudioBg3dSectionLoops, StudioBg3dSectionGeometryError, STUDIO_BG3D_SECTION_SEGMENT_LIMIT, STUDIO_BG3D_SECTION_TRIANGLE_LIMIT, type SectionPoint } from "./studio-bg3d-section-contours";
import {
  SECTION_FLAG_CLIP_KEPT,
  SECTION_FLAG_COMPUTE_EPSILON,
  SECTION_FLAG_INTERSECT,
  tryWasmSectionPlaneClipAndIntersect,
} from "../wasm64/scene3d-accelerator/scene3d-wasm64-guard-section-pbd-blur-ops";

export type Vec2Tuple = readonly [number, number];
export type Vec3Tuple = readonly [number, number, number];
export type SectionCapStyle = "solid-fill" | "architectural-hatch" | "toon-ink-cut";
export interface Bg3dSectionPlane {
  readonly id: string; readonly labelKo: string; readonly enabled: boolean; readonly originWorldM: Vec3Tuple; readonly keepNormalWorld: Vec3Tuple;
  readonly capStyle: SectionCapStyle; readonly capColorToken: string; readonly hatchSpacingM: number; readonly hatchAngleDeg: number;
}
export interface SectionableSolidMesh { readonly positions: Float32Array; readonly indices: Uint16Array | Uint32Array }
export interface SectionCapHatchLine { readonly startWorld: Vec3Tuple; readonly endWorld: Vec3Tuple }
export interface ClippedSectionMeshResult {
  readonly planeId: string; readonly keptPositions: Float32Array; readonly keptIndices: Uint32Array; readonly keptTriangleCount: number;
  readonly capPositions: Float32Array; readonly capNormals: Float32Array; readonly capIndices: Uint32Array; readonly capTriangleCount: number;
  readonly capAreaM2: number; readonly capContourLoops: readonly (readonly Vec3Tuple[])[]; readonly hatchLines: readonly SectionCapHatchLine[];
  readonly warning?: string;
}
export interface CombinedCutawayAndSectionState {
  readonly activeSectionPlanes: readonly Bg3dSectionPlane[]; readonly shadowPreservingWallRoles: readonly string[];
  readonly effectiveRenderStrategy: "cutaway-plus-section-caps" | "section-caps-only" | "cutaway-only" | "none";
}
function hatchLines(loops: readonly (readonly SectionPoint[])[], spacing: number, angle: number): { a: SectionPoint; b: SectionPoint }[] {
  if (!Number.isFinite(spacing) || !Number.isFinite(angle) || spacing < 0.01) throw new StudioBg3dSectionGeometryError("단면 해칭 간격과 각도가 올바르지 않아요.");
  const c = Math.cos(angle * Math.PI / 180), s = Math.sin(angle * Math.PI / 180), points = loops.flat();
  let min = Infinity, max = -Infinity;
  for (const p of points) { const t = -p[0] * s + p[1] * c; min = Math.min(min, t); max = Math.max(max, t); }
  if ((max - min) / spacing > 4096) throw new StudioBg3dSectionGeometryError("단면 해칭이 너무 촘촘해요.");
  const output: { a: SectionPoint; b: SectionPoint }[] = []; let checks = 0;
  for (let t = min + spacing / 2; t < max; t += spacing) {
    const hits: number[] = [];
    for (const loop of loops) for (let i = 0; i < loop.length; i += 1) {
      if (++checks > 1_000_000) throw new StudioBg3dSectionGeometryError("단면 해칭 계산 범위를 넘었어요.");
      const a = loop[i], b = loop[(i + 1) % loop.length], da = -a[0] * s + a[1] * c - t, db = -b[0] * s + b[1] * c - t;
      if ((da < 0) !== (db < 0)) { const r = da / (da - db); hits.push((a[0] + (b[0] - a[0]) * r) * c + (a[1] + (b[1] - a[1]) * r) * s); }
    }
    hits.sort((a, b) => a - b);
    for (let i = 0; i + 1 < hits.length; i += 2) {
      if (output.length >= 4096) throw new StudioBg3dSectionGeometryError("단면 해칭 선이 너무 많아요.");
      output.push({ a: [hits[i] * c - t * s, hits[i] * s + t * c], b: [hits[i + 1] * c - t * s, hits[i + 1] * s + t * c] });
    }
  }
  return output;
}
export function clipMeshBySectionPlane(mesh: SectionableSolidMesh, spec: Bg3dSectionPlane): ClippedSectionMeshResult {
  if (mesh.indices.length % 3 || mesh.positions.length % 3 || mesh.indices.length / 3 > STUDIO_BG3D_SECTION_TRIANGLE_LIMIT) throw new StudioBg3dSectionGeometryError("단면 메시의 삼각형 수가 올바르지 않아요.");
  const plane = { ...createStudioBg3dSectionPlane(spec.id, spec.labelKo, spec.originWorldM, spec.keepNormalWorld), enabled: spec.enabled };
  const triangles = new Float64Array(mesh.indices.length * 3);
  for (let i = 0; i < mesh.indices.length; i += 1) {
    const index = mesh.indices[i]; if (index >= mesh.positions.length / 3) throw new StudioBg3dSectionGeometryError("단면 메시의 정점 인덱스가 올바르지 않아요.");
    triangles.set(mesh.positions.subarray(index * 3, index * 3 + 3), i * 3);
  }
  const { u, v } = studioBg3dSectionBasis(plane.normal);
  const source = { triangles, name: spec.labelKo };
  let keptPositions: Float32Array;
  let keptTriangleCount: number;
  let loops: SectionPoint[][] = [], cap = { points: [] as SectionPoint[], indices: [] as number[], area: 0 }, warning: string | undefined;
  const fusedWasm = plane.enabled
    ? tryWasmSectionPlaneClipAndIntersect(
      triangles,
      { origin: plane.origin, normal: plane.normal, u, v },
      STUDIO_BG3D_SECTION_WORLD_LIMIT,
      0,
      SECTION_FLAG_COMPUTE_EPSILON | SECTION_FLAG_INTERSECT | SECTION_FLAG_CLIP_KEPT,
      STUDIO_BG3D_SECTION_SEGMENT_LIMIT,
    )
    : null;
  if (fusedWasm) {
    if (fusedWasm.status === "world-limit-error") {
      throw new StudioBg3dSectionGeometryError("메시의 월드 좌표가 유효하지 않거나 단면 계산 범위를 벗어났어요.");
    }
    if (fusedWasm.status === "segment-limit-error") {
      throw new StudioBg3dSectionGeometryError("장면 전체의 단면 교차선이 12,000개를 넘어 채움을 중단했어요.");
    }
    keptPositions = fusedWasm.keptPositions;
    keptTriangleCount = fusedWasm.keptTriangleCount;
    try { loops = createStudioBg3dSectionLoops(fusedWasm.segments, fusedWasm.epsilon); cap = triangulateStudioBg3dSectionLoops(loops, fusedWasm.epsilon); }
    catch (cause) { if (!(cause instanceof StudioBg3dSectionGeometryError)) throw cause; loops = []; warning = cause.message; }
  } else {
    const epsilon = studioBg3dSectionSourceEpsilon(source), kept: number[] = [];
    for (let i = 0; i < triangles.length; i += 9) {
      const triangle = [0, 3, 6].map((j): Vec3Tuple => [triangles[i + j], triangles[i + j + 1], triangles[i + j + 2]]);
      const polygon = plane.enabled ? clipStudioBg3dSectionPolygon(triangle, plane) : triangle;
      for (let j = 1; j + 1 < polygon.length; j += 1) kept.push(...polygon[0], ...polygon[j], ...polygon[j + 1]);
    }
    keptPositions = new Float32Array(kept);
    keptTriangleCount = kept.length / 9;
    if (plane.enabled) {
      const segments = intersectStudioBg3dSectionSource(source, plane, epsilon, { segments: 0 });
      try { loops = createStudioBg3dSectionLoops(segments, epsilon); cap = triangulateStudioBg3dSectionLoops(loops, epsilon); }
      catch (cause) { if (!(cause instanceof StudioBg3dSectionGeometryError)) throw cause; loops = []; warning = cause.message; }
    }
  }
  const world = (p: SectionPoint): Vec3Tuple => [plane.origin[0] + u[0] * p[0] + v[0] * p[1], plane.origin[1] + u[1] * p[0] + v[1] * p[1], plane.origin[2] + u[2] * p[0] + v[2] * p[1]];
  return { planeId: spec.id, keptPositions, keptIndices: Uint32Array.from({ length: keptPositions.length / 3 }, (_, i) => i), keptTriangleCount,
    capPositions: new Float32Array(cap.points.flatMap((p) => [...world(p)])), capNormals: new Float32Array(cap.points.flatMap(() => plane.normal.map((n) => -n))),
    capIndices: new Uint32Array(cap.indices), capTriangleCount: cap.indices.length / 3, capAreaM2: cap.area, capContourLoops: loops.map((loop) => loop.map(world)),
    hatchLines: spec.enabled && spec.capStyle === "architectural-hatch" && loops.length ? hatchLines(loops, spec.hatchSpacingM, spec.hatchAngleDeg).map((line) => ({ startWorld: world(line.a), endWorld: world(line.b) })) : [],
    ...(warning ? { warning } : {}) };
}
export function coordinateSectionPlanesWithCutaway(planes: readonly Bg3dSectionPlane[], cutawayEvaluation: Bg3dWallCutawayEvaluation | null): CombinedCutawayAndSectionState {
  const activeSectionPlanes = planes.filter((plane) => plane.enabled), shadowPreservingWallRoles = cutawayEvaluation?.hiddenWalls ?? [];
  return { activeSectionPlanes, shadowPreservingWallRoles, effectiveRenderStrategy: activeSectionPlanes.length
    ? shadowPreservingWallRoles.length ? "cutaway-plus-section-caps" : "section-caps-only"
    : shadowPreservingWallRoles.length ? "cutaway-only" : "none" };
}
