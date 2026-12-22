/**
 * Hybrid DCC sculpt / voxel-lite kernel (SCP-001–005, 008 subset).
 *
 * ## 한계
 * - 프로덕션 multires / dynamesh / face-set GPU 스컬프 코어(`studio-sculpt-*`)가 아니다.
 * - inflate/clay/crease의 방향만 기존 정점 법선 코어를 재사용한다. brush 계수·mask 의미는 유지한다.
 * - 변경 dab의 UV 삼각 remap·triangle 정본 전환은 현행 그대로이며 polygon 위상을 보존하지 않는다.
 * - voxel remesh는 격자 스냅 근사(상세 손실 있음).
 */

import {
  createStudioEditableMeshFromPolygons,
  studioEditableMeshToTriangleSoup,
  validateStudioEditableMeshSerializableAuthority,
  type StudioEditableMesh,
  type StudioMeshVec3,
} from "../studio-editable-half-edge-mesh";
import { remapStudioMeshUvTriangleSoup } from "../mesh-uv/studio-mesh-uv-triangle-remap";
import {
  recomputeSculptNormals,
  recomputeSculptNormalsFast,
  type SculptMesh,
} from "../studio-sculpt-mesh";
import { planStudioMeshSurface } from "../mesh-surface/studio-mesh-surface-plan";
import { projectStudioMeshSurfaceForRender, type StudioMeshSurfaceRenderProjection } from "../mesh-surface/studio-mesh-surface-render";
import {
  SCENE3D_HYBRID_SCULPT_BRUSH,
  tryWasmBuildSculptCsrAdjacency,
  tryWasmHybridSculptDeform,
  type Scene3dHybridSculptBrushCode,
} from "../wasm64/scene3d-accelerator/scene3d-wasm64-extended-ops";
import {
  getReadyScene3dWasmKernel,
  preloadScene3dWasmKernel,
  SCENE3D_SYMMETRY_AXIS,
  type Scene3dWasmKernel,
} from "../wasm64/scene3d-accelerator/scene3d-wasm64-loader";
import {
  createScene3dPersistentArena,
  type Scene3dArenaSlot,
  type Scene3dPersistentArena,
  type Scene3dPersistentArenaStats,
} from "../wasm64/scene3d-accelerator/scene3d-wasm64-persistent-arena";

export const STUDIO_SCULPT_KERNEL_REVISION = 2 as const;

export type StudioSculptBrushKind =
  | "grab"
  | "smooth"
  | "inflate"
  | "clay"
  | "crease"
  | "flatten"
  | "scrape"
  | "snakeHook";

export interface StudioSculptSymmetry {
  readonly x?: boolean;
  readonly y?: boolean;
  readonly z?: boolean;
}

export interface StudioSculptStroke {
  readonly kind: StudioSculptBrushKind;
  readonly center: StudioMeshVec3;
  readonly radius: number;
  readonly strength: number;
  readonly direction?: StudioMeshVec3;
  readonly symmetry?: StudioSculptSymmetry;
}

export type StudioSculptResult =
  | { readonly ok: true; readonly mesh: StudioEditableMesh }
  | { readonly ok: false; readonly detail: string };

export interface StudioSculptSmoothAdjacency {
  readonly offsets: Uint32Array;
  readonly neighbors: Uint32Array;
  readonly backend: "wasm64" | "wasm32" | "ts-fallback";
}

export interface StudioHybridSculptArenaStrokeResult {
  readonly ok: true;
  readonly affectedVertices: number;
}

export interface StudioHybridSculptArenaSession {
  readonly backend: "wasm64-arena" | "wasm32-arena" | "ts-fallback";
  readonly vertexCount: number;
  readonly triangleCount: number;
  readonly applyStroke: (
    stroke: StudioSculptStroke,
  ) => StudioHybridSculptArenaStrokeResult | { readonly ok: false; readonly detail: string };
  readonly recomputeNormals: () => Float32Array;
  readonly readPositionsView: () => Float32Array;
  readonly commitToEditableMesh: () => StudioSculptResult;
  readonly getArenaStats: () => Scene3dPersistentArenaStats | null;
  readonly dispose: () => void;
}

export type StudioHybridSculptArenaSessionResult =
  | { readonly ok: true; readonly session: StudioHybridSculptArenaSession }
  | { readonly ok: false; readonly detail: string };

const BRUSH_KIND_TO_WASM_CODE: Readonly<Record<StudioSculptBrushKind, Scene3dHybridSculptBrushCode>> = Object.freeze({
  grab: SCENE3D_HYBRID_SCULPT_BRUSH.Grab,
  smooth: SCENE3D_HYBRID_SCULPT_BRUSH.Smooth,
  inflate: SCENE3D_HYBRID_SCULPT_BRUSH.Inflate,
  clay: SCENE3D_HYBRID_SCULPT_BRUSH.Clay,
  crease: SCENE3D_HYBRID_SCULPT_BRUSH.Crease,
  flatten: SCENE3D_HYBRID_SCULPT_BRUSH.Flatten,
  scrape: SCENE3D_HYBRID_SCULPT_BRUSH.Scrape,
  snakeHook: SCENE3D_HYBRID_SCULPT_BRUSH.SnakeHook,
});

function symmetryToWasmMask(symmetry?: StudioSculptSymmetry): number {
  if (!symmetry) return SCENE3D_SYMMETRY_AXIS.None;
  return (
    (symmetry.x ? SCENE3D_SYMMETRY_AXIS.X : 0)
    | (symmetry.y ? SCENE3D_SYMMETRY_AXIS.Y : 0)
    | (symmetry.z ? SCENE3D_SYMMETRY_AXIS.Z : 0)
  );
}

function isF32Finite(value: number): boolean {
  return Number.isFinite(Math.fround(value));
}

function canUseWasmStrokeParams(stroke: StudioSculptStroke): boolean {
  const radF32 = Math.fround(stroke.radius);
  const strF32 = Math.fround(stroke.strength);
  if (!(radF32 > 0) || !Number.isFinite(radF32) || !Number.isFinite(strF32)) return false;
  if (stroke.strength !== 0 && strF32 === 0) return false;
  if (!isF32Finite(stroke.center.x) || !isF32Finite(stroke.center.y) || !isF32Finite(stroke.center.z)) {
    return false;
  }
  if (stroke.direction) {
    if (
      !isF32Finite(stroke.direction.x)
      || !isF32Finite(stroke.direction.y)
      || !isF32Finite(stroke.direction.z)
    ) {
      return false;
    }
  }
  return true;
}

function normalizeMaskForWasm(
  mask: Float32Array | null | undefined,
  vertexCount: number,
): Float32Array | null {
  if (!mask) return null;
  if (mask.length === vertexCount) return mask;
  const padded = new Float32Array(vertexCount);
  padded.fill(1);
  const copyLen = Math.min(mask.length, vertexCount);
  if (copyLen > 0) padded.set(mask.subarray(0, copyLen));
  return padded;
}

function falloff(dist: number, radius: number): number {
  if (dist >= radius) return 0;
  const t = 1 - dist / radius;
  return t * t * (3 - 2 * t);
}

function soupToMesh(positions: Float32Array, indices: Uint32Array): StudioEditableMesh {
  const verts: StudioMeshVec3[] = [];
  for (let i = 0; i < positions.length; i += 3) {
    verts.push({ x: positions[i]!, y: positions[i + 1]!, z: positions[i + 2]! });
  }
  const faces: number[][] = [];
  for (let i = 0; i < indices.length; i += 3) {
    faces.push([indices[i]!, indices[i + 1]!, indices[i + 2]!]);
  }
  return createStudioEditableMeshFromPolygons(verts, faces);
}

/** 각 row는 기존 triangle 순서와 triangle 안의 j 순서·중복 기여를 그대로 가진다. */
function smoothAdjacency(indices: Uint32Array, vertexCount: number) {
  const offsets = new Uint32Array(vertexCount + 1);
  let neighbors = new Uint32Array(0);
  let cursor = new Uint32Array(0);
  for (let pass = 0; pass < 2; pass += 1) {
    for (let t = 0; t < indices.length; t += 3) {
      const a = indices[t], b = indices[t + 1], c = indices[t + 2];
      if (a === undefined || b === undefined || c === undefined) throw new Error("Smooth 원본 삼각형의 코너가 누락됐어요.");
      const triangle = [a, b, c];
      for (const [corner, vertex] of triangle.entries()) {
        // 이전 includes(i)는 한 triangle을 한 번만 방문했다. 반복 target도 중복 방문하지 않는다.
        if (triangle.indexOf(vertex) !== corner) continue;
        for (const neighbor of triangle) {
          if (neighbor === vertex) continue;
          if (pass === 0) offsets[vertex + 1] = (offsets[vertex + 1] ?? 0) + 1;
          else {
            const write = cursor[vertex];
            if (write === undefined) throw new Error("Smooth 원본 정점의 이웃 범위를 찾지 못했어요.");
            neighbors[write] = neighbor;
            cursor[vertex] = write + 1;
          }
        }
      }
    }
    if (pass === 0) {
      for (let vertex = 0; vertex < vertexCount; vertex += 1) offsets[vertex + 1] = (offsets[vertex + 1] ?? 0) + (offsets[vertex] ?? 0);
      neighbors = new Uint32Array(offsets[vertexCount] ?? 0);
      cursor = offsets.slice(0, vertexCount);
    }
  }
  return { offsets, neighbors };
}

/** `studio-sculpt-mesh.ts`에 WASM64 법선 가속기를 주입해 법선을 재계산한다(미예열·Float64 시 결정적 TS 폴백). */
export function recomputeStudioSculptNormalsWithWasm(
  mesh: Omit<SculptMesh, "normals"> & { readonly normals: Float32Array | Float64Array },
  kernelOverride?: Scene3dWasmKernel | null,
): boolean {
  const kernel = kernelOverride !== undefined ? kernelOverride : getReadyScene3dWasmKernel();
  if (!kernel && kernelOverride === undefined) void preloadScene3dWasmKernel();
  return recomputeSculptNormalsFast(
    mesh,
    kernel ? (positions, indices) => kernel.recomputeAreaWeightedNormals(positions, indices) : null,
  );
}

/** Smooth/라플라시안 정점 인접 CSR을 구축한다(예열 시 Rust WASM64 우선, 미예열 시 결정적 TS 폴백). */
export function buildStudioSculptSmoothAdjacency(
  indices: Uint32Array,
  vertexCount: number,
  options?: { readonly dedupSorted?: boolean; readonly kernel?: Scene3dWasmKernel | null },
): StudioSculptSmoothAdjacency {
  const dedupSorted = options?.dedupSorted ?? false;
  const kernel = options?.kernel !== undefined ? options.kernel : getReadyScene3dWasmKernel();
  if (kernel) {
    const wasmCsr = tryWasmBuildSculptCsrAdjacency(indices, vertexCount, { dedupSorted }, kernel);
    if (wasmCsr) {
      return {
        offsets: wasmCsr.offsets,
        neighbors: wasmCsr.neighbors,
        backend: kernel.backend,
      };
    }
  } else if (options?.kernel === undefined) {
    void preloadScene3dWasmKernel();
  }
  const raw = smoothAdjacency(indices, vertexCount);
  if (!dedupSorted) {
    return { offsets: raw.offsets, neighbors: raw.neighbors, backend: "ts-fallback" };
  }
  const offsets = new Uint32Array(vertexCount + 1);
  const deduped = new Uint32Array(raw.neighbors.length);
  let write = 0;
  for (let v = 0; v < vertexCount; v += 1) {
    offsets[v] = write;
    const slice = raw.neighbors.subarray(raw.offsets[v] ?? 0, raw.offsets[v + 1] ?? 0);
    slice.sort();
    let prev = -1;
    for (let s = 0; s < slice.length; s += 1) {
      const nbr = slice[s]!;
      if (nbr === v || nbr === prev) continue;
      deduped[write] = nbr;
      write += 1;
      prev = nbr;
    }
  }
  offsets[vertexCount] = write;
  return { offsets, neighbors: deduped.slice(0, write), backend: "ts-fallback" };
}

interface HybridSculptTsScratch {
  smoothNeighborhood?: { readonly offsets: Uint32Array; readonly neighbors: Uint32Array };
}

function deformPositionsTs(
  positions: Float32Array,
  basePositions: Float32Array,
  indices: Uint32Array,
  stroke: StudioSculptStroke,
  mask: Float32Array | null | undefined,
  scratch?: HybridSculptTsScratch,
): { readonly ok: true; readonly affectedVertices: number } | { readonly ok: false; readonly detail: string } {
  const n = positions.length / 3;
  const cx = stroke.center.x;
  const cy = stroke.center.y;
  const cz = stroke.center.z;

  const usesVertexNormals = stroke.kind === "inflate" || stroke.kind === "clay" || stroke.kind === "crease";
  let vertexNormals: Float64Array | undefined;
  let nx = 0, ny = 1, nz = 0;
  if (usesVertexNormals) {
    // 큰 외적과 작은 독립 성분을 전역 좌표 축척 없이 보존한다.
    vertexNormals = new Float64Array(positions.length);
    // 위치는 private scratch이고 indices는 검증된 surface의 읽기 전용 입력이다.
    recomputeSculptNormals({
      positions, normals: vertexNormals, indices,
      vertexCount: n, triangleCount: indices.length / 3,
    });
  } else {
    // 다른 브러시의 기존 plane/grab fallback 의미는 유지한다.
    nx = 0; ny = 0; nz = 0;
    for (let t = 0; t < indices.length; t += 3) {
      const ia = indices[t]!;
      const ib = indices[t + 1]!;
      const ic = indices[t + 2]!;
      const ax = positions[ia * 3]!;
      const ay = positions[ia * 3 + 1]!;
      const az = positions[ia * 3 + 2]!;
      const bx = positions[ib * 3]! - ax;
      const by = positions[ib * 3 + 1]! - ay;
      const bz = positions[ib * 3 + 2]! - az;
      const cxn = positions[ic * 3]! - ax;
      const cyn = positions[ic * 3 + 1]! - ay;
      const czn = positions[ic * 3 + 2]! - az;
      nx += by * czn - bz * cyn;
      ny += bz * cxn - bx * czn;
      nz += bx * cyn - by * cxn;
    }
    const length = Math.hypot(nx, ny, nz);
    if (length > 1e-6) {
      nx /= length; ny /= length; nz /= length;
    } else {
      nx = 0; ny = 1; nz = 0;
    }
  }

  const dir = stroke.direction ?? { x: nx, y: ny, z: nz };
  const dl = Math.hypot(dir.x, dir.y, dir.z) || 1;
  let smoothNeighborhood = scratch?.smoothNeighborhood;

  let mirrorSigns: Array<readonly [1 | -1, 1 | -1, 1 | -1]> = [[1, 1, 1]];
  if (stroke.symmetry?.x && Math.abs(cx) > 1e-6) {
    mirrorSigns = mirrorSigns.flatMap(([sx, sy, sz]) => [[sx, sy, sz], [-sx as 1 | -1, sy, sz]]);
  }
  if (stroke.symmetry?.y && Math.abs(cy) > 1e-6) {
    mirrorSigns = mirrorSigns.flatMap(([sx, sy, sz]) => [[sx, sy, sz], [sx, -sy as 1 | -1, sz]]);
  }
  if (stroke.symmetry?.z && Math.abs(cz) > 1e-6) {
    mirrorSigns = mirrorSigns.flatMap(([sx, sy, sz]) => [[sx, sy, sz], [sx, sy, -sz as 1 | -1]]);
  }
  const sourcePositions = mirrorSigns.length > 1 ? basePositions : positions;
  let primarySpatialMap: Map<string, number> | undefined;
  if (usesVertexNormals && mirrorSigns.length > 1) {
    primarySpatialMap = new Map<string, number>();
    for (let k = 0; k < n; k += 1) {
      const qk = `${Math.round(sourcePositions[k * 3]! * 10_000)}|${Math.round(sourcePositions[k * 3 + 1]! * 10_000)}|${Math.round(sourcePositions[k * 3 + 2]! * 10_000)}`;
      if (!primarySpatialMap.has(qk)) primarySpatialMap.set(qk, k);
    }
  }

  let affectedVertices = 0;
  for (const [signX, signY, signZ] of mirrorSigns) {
    const dabCx = cx * signX;
    const dabCy = cy * signY;
    const dabCz = cz * signZ;
    const dabDirX = (dir.x * signX) / dl;
    const dabDirY = (dir.y * signY) / dl;
    const dabDirZ = (dir.z * signZ) / dl;
    const isMirroredDab = signX !== 1 || signY !== 1 || signZ !== 1;

    for (let i = 0; i < n; i += 1) {
      const m = mask ? (mask[i] ?? 1) : 1;
      if (m <= 0) continue;
      const sx = sourcePositions[i * 3]!;
      const sy = sourcePositions[i * 3 + 1]!;
      const sz = sourcePositions[i * 3 + 2]!;
      const dist = Math.hypot(sx - dabCx, sy - dabCy, sz - dabCz);
      const w = falloff(dist, stroke.radius) * stroke.strength * m;
      if (w === 0) continue;
      const x = positions[i * 3]!;
      const y = positions[i * 3 + 1]!;
      const z = positions[i * 3 + 2]!;
      if (stroke.kind === "grab" || stroke.kind === "snakeHook") {
        positions[i * 3] = x + dabDirX * w;
        positions[i * 3 + 1] = y + dabDirY * w;
        positions[i * 3 + 2] = z + dabDirZ * w;
        affectedVertices += 1;
      } else if (usesVertexNormals) {
        let normalX = vertexNormals?.[i * 3];
        let normalY = vertexNormals?.[i * 3 + 1];
        let normalZ = vertexNormals?.[i * 3 + 2];
        if (isMirroredDab && primarySpatialMap && vertexNormals) {
          const pk = `${Math.round(sx * signX * 10_000)}|${Math.round(sy * signY * 10_000)}|${Math.round(sz * signZ * 10_000)}`;
          const srcIdx = primarySpatialMap.get(pk);
          if (srcIdx !== undefined) {
            normalX = vertexNormals[srcIdx * 3]! * signX;
            normalY = vertexNormals[srcIdx * 3 + 1]! * signY;
            normalZ = vertexNormals[srcIdx * 3 + 2]! * signZ;
          }
        }
        if (normalX === undefined || normalY === undefined || normalZ === undefined) {
          return { ok: false, detail: "조형 정점 법선의 원본 대응을 확인할 수 없어요." };
        }
        const amount = stroke.kind === "clay" ? w * 0.5 : stroke.kind === "crease" ? -w * 0.5 : w;
        positions[i * 3] = x + normalX * amount;
        positions[i * 3 + 1] = y + normalY * amount;
        positions[i * 3 + 2] = z + normalZ * amount;
        affectedVertices += 1;
      } else if (stroke.kind === "flatten" || stroke.kind === "scrape") {
        // 가중 평균 평면 투영. scrape 는 방향 쪽으로 튀어나온 정점만 닦아내린다.
        // 평면 법선은 브러시 direction 을 따른다(닫힌 메시의 평균 법선은 0 으로 퇴화한다).
        const signed = (sx - dabCx) * dabDirX + (sy - dabCy) * dabDirY + (sz - dabCz) * dabDirZ;
        const above = signed > 0;
        if (stroke.kind === "flatten" || above) {
          const step = stroke.kind === "scrape" ? Math.max(0, signed) * w : signed * w;
          positions[i * 3] = x - dabDirX * step;
          positions[i * 3 + 1] = y - dabDirY * step;
          positions[i * 3 + 2] = z - dabDirZ * step;
          affectedVertices += 1;
        }
      } else if (stroke.kind === "smooth") {
        // 첫 실제 smooth 영향에서만 구성한다. 단일 브러시는 이전과 같이 in-place 좌표를 읽는다.
        if (!smoothNeighborhood) {
          smoothNeighborhood = smoothAdjacency(indices, n);
          if (scratch) scratch.smoothNeighborhood = smoothNeighborhood;
        }
        let ax = 0;
        let ay = 0;
        let az = 0;
        let count = 0;
        const start = smoothNeighborhood.offsets[i] ?? 0;
        const end = smoothNeighborhood.offsets[i + 1] ?? start;
        for (let adjacent = start; adjacent < end; adjacent += 1) {
          const j = smoothNeighborhood.neighbors[adjacent];
          if (j === undefined) throw new Error("Smooth 원본 이웃 정점이 누락됐어요.");
          ax += sourcePositions[j * 3]!;
          ay += sourcePositions[j * 3 + 1]!;
          az += sourcePositions[j * 3 + 2]!;
          count += 1;
        }
        if (count > 0) {
          ax /= count;
          ay /= count;
          az /= count;
          positions[i * 3] = x + (ax - sx) * w;
          positions[i * 3 + 1] = y + (ay - sy) * w;
          positions[i * 3 + 2] = z + (az - sz) * w;
          affectedVertices += 1;
        }
      }
    }
  }
  return { ok: true, affectedVertices };
}

function finalizeDeformedMesh(
  mesh: StudioEditableMesh,
  soup: StudioMeshSurfaceRenderProjection,
  positions: Float32Array,
): StudioSculptResult {
  // 실제 위치가 바뀌지 않았다면 원본 polygon·UV 보간·법선과 stable ID도 그대로 둔다.
  if (positions.every((value, index) => value === soup.positions[index])) return { ok: true, mesh };
  try {
    const triangles = soupToMesh(positions, soup.indices);
    const result = remapStudioMeshUvTriangleSoup(mesh, triangles, soup.indices);
    const planned = planStudioMeshSurface(result, undefined, { allowCreaseMetadata: true, topologyPolicy: "editable" });
    if (!planned.ok) return { ok: false, detail: `Sculpt 결과 표면을 표시할 수 없어요: ${planned.issue.detail}` };
    return { ok: true, mesh: result };
  } catch (error) {
    return { ok: false, detail: error instanceof Error ? error.message : "Sculpt UV 코너 대응을 확인할 수 없어요." };
  }
}

export function applyStudioSculptStroke(
  mesh: StudioEditableMesh,
  stroke: StudioSculptStroke,
  mask?: Float32Array | null,
): StudioSculptResult {
  if (!(stroke.radius > 0) || !Number.isFinite(stroke.strength)) {
    return { ok: false, detail: "invalid brush" };
  }
  if (mesh.uvLayer !== undefined) {
    const valid = validateStudioEditableMeshSerializableAuthority(mesh);
    if (!valid.ok) return { ok: false, detail: `UV 원본 메시를 확인할 수 없어요: ${valid.detail}` };
  }
  const surface = planStudioMeshSurface(mesh, undefined, { allowCreaseMetadata: true, topologyPolicy: "editable" });
  if (!surface.ok) return { ok: false, detail: `Sculpt 원본 표면을 확인할 수 없어요: ${surface.issue.detail}` };
  let soup: StudioMeshSurfaceRenderProjection;
  try { soup = projectStudioMeshSurfaceForRender(mesh, surface.value); }
  catch (error) { return { ok: false, detail: error instanceof Error ? error.message : "Sculpt 원본 표면을 표시할 수 없어요." }; }
  const positions = new Float32Array(soup.positions);
  const n = positions.length / 3;

  const kernel = getReadyScene3dWasmKernel();
  let deformedByWasm = false;
  if (kernel && n > 0 && canUseWasmStrokeParams(stroke)) {
    const wasmMask = normalizeMaskForWasm(mask, n);
    const hits = tryWasmHybridSculptDeform({
      positions,
      indices: soup.indices,
      mask: wasmMask,
      brushKind: BRUSH_KIND_TO_WASM_CODE[stroke.kind],
      symmetryMask: symmetryToWasmMask(stroke.symmetry),
      center: [stroke.center.x, stroke.center.y, stroke.center.z],
      direction: stroke.direction
        ? [stroke.direction.x, stroke.direction.y, stroke.direction.z]
        : null,
      radius: stroke.radius,
      strength: stroke.strength,
    }, kernel);
    if (hits !== null) deformedByWasm = true;
  } else if (!kernel) {
    void preloadScene3dWasmKernel();
  }

  if (!deformedByWasm) {
    const tsOutcome = deformPositionsTs(positions, soup.positions, soup.indices, stroke, mask);
    if (!tsOutcome.ok) return tsOutcome;
  }
  return finalizeDeformedMesh(mesh, soup, positions);
}

/**
 * 반복 조형 스트로크용 Zero-Copy WASM64 상주 아레나 세션.
 *
 * - 시작 시 정점·인덱스·마스크·CSR 슬롯을 WASM 선형 메모리에 1회 상주시켜
 *   연속 dab마다 힙 복사·GC 할당 없이 제자리 변형(`runHybridSculptInPlace`)을 실행한다.
 * - WASM 미예열 시 결정적 TS 버퍼 세션으로 자동 폴백한다.
 */
export function createStudioHybridSculptArenaSession(
  mesh: StudioEditableMesh,
  options?: { readonly mask?: Float32Array | null; readonly kernel?: Scene3dWasmKernel | null },
): StudioHybridSculptArenaSessionResult {
  if (mesh.uvLayer !== undefined) {
    const valid = validateStudioEditableMeshSerializableAuthority(mesh);
    if (!valid.ok) return { ok: false, detail: `UV 원본 메시를 확인할 수 없어요: ${valid.detail}` };
  }
  const surface = planStudioMeshSurface(mesh, undefined, { allowCreaseMetadata: true, topologyPolicy: "editable" });
  if (!surface.ok) return { ok: false, detail: `Sculpt 원본 표면을 확인할 수 없어요: ${surface.issue.detail}` };
  let soup: StudioMeshSurfaceRenderProjection;
  try { soup = projectStudioMeshSurfaceForRender(mesh, surface.value); }
  catch (error) { return { ok: false, detail: error instanceof Error ? error.message : "Sculpt 원본 표면을 표시할 수 없어요." }; }

  const vertexCount = soup.positions.length / 3;
  const triangleCount = soup.indices.length / 3;
  const normalizedMask = normalizeMaskForWasm(options?.mask, vertexCount);
  const kernel = options?.kernel !== undefined ? options.kernel : getReadyScene3dWasmKernel();
  if (!kernel && options?.kernel === undefined) void preloadScene3dWasmKernel();
  const arena: Scene3dPersistentArena | null = kernel ? createScene3dPersistentArena(kernel) : null;

  if (arena) {
    const posSlot = arena.allocF32("hybrid_sculpt_positions", soup.positions.length);
    const idxSlot = arena.allocU32("hybrid_sculpt_indices", soup.indices.length);
    const nrmSlot = arena.allocF32("hybrid_sculpt_normals", soup.positions.length);
    posSlot.getView().set(soup.positions);
    idxSlot.getView().set(soup.indices);
    let maskSlot: Scene3dArenaSlot<Float32Array> | null = null;
    if (normalizedMask) {
      maskSlot = arena.allocF32("hybrid_sculpt_mask", vertexCount);
      maskSlot.getView().set(normalizedMask);
    }
    let csrOffSlot: Scene3dArenaSlot<Uint32Array> | null = null;
    let csrNbrSlot: Scene3dArenaSlot<Uint32Array> | null = null;
    let disposed = false;

    const ensureCsrSlots = (): void => {
      if (csrOffSlot && csrNbrSlot) return;
      const csr = buildStudioSculptSmoothAdjacency(soup.indices, vertexCount, {
        dedupSorted: false,
        kernel: arena.kernel,
      });
      csrOffSlot = arena.allocU32("hybrid_sculpt_csr_offsets", csr.offsets.length);
      csrNbrSlot = arena.allocU32("hybrid_sculpt_csr_neighbors", csr.neighbors.length);
      csrOffSlot.getView().set(csr.offsets);
      csrNbrSlot.getView().set(csr.neighbors);
    };

    return {
      ok: true,
      session: {
        backend: arena.memory64Active ? "wasm64-arena" : "wasm32-arena",
        vertexCount,
        triangleCount,
        applyStroke(stroke) {
          if (disposed) return { ok: false, detail: "해제된 조형 아레나 세션이에요." };
          if (!(stroke.radius > 0) || !Number.isFinite(stroke.strength)) {
            return { ok: false, detail: "invalid brush" };
          }
          if (!canUseWasmStrokeParams(stroke)) {
            const working = posSlot.getView().slice();
            const baseSnap = working.slice();
            const tsRes = deformPositionsTs(working, baseSnap, soup.indices, stroke, normalizedMask);
            if (!tsRes.ok) return tsRes;
            posSlot.getView().set(working);
            return tsRes;
          }
          if (stroke.kind === "smooth") ensureCsrSlots();
          try {
            const affectedVertices = arena.runHybridSculptInPlace({
              positions: posSlot,
              indices: idxSlot,
              mask: maskSlot,
              csrOffsets: stroke.kind === "smooth" ? csrOffSlot : null,
              csrNeighbors: stroke.kind === "smooth" ? csrNbrSlot : null,
              vertexCount,
              brushKind: BRUSH_KIND_TO_WASM_CODE[stroke.kind],
              symmetryMask: symmetryToWasmMask(stroke.symmetry),
              center: [stroke.center.x, stroke.center.y, stroke.center.z],
              direction: stroke.direction
                ? [stroke.direction.x, stroke.direction.y, stroke.direction.z]
                : null,
              radius: stroke.radius,
              strength: stroke.strength,
            });
            return { ok: true, affectedVertices };
          } catch (error) {
            return { ok: false, detail: error instanceof Error ? error.message : "조형 아레나 실행에 실패했어요." };
          }
        },
        recomputeNormals() {
          if (disposed) return new Float32Array(0);
          arena.runRecomputeNormalsInPlace(posSlot, idxSlot, nrmSlot, vertexCount, soup.indices.length);
          return nrmSlot.getView();
        },
        readPositionsView: () => (disposed ? new Float32Array(0) : posSlot.getView()),
        commitToEditableMesh() {
          if (disposed) return { ok: false, detail: "해제된 조형 아레나 세션이에요." };
          return finalizeDeformedMesh(mesh, soup, posSlot.getView().slice());
        },
        getArenaStats: () => arena.getStats(),
        dispose() {
          if (disposed) return;
          disposed = true;
          arena.dispose();
        },
      },
    };
  }

  const fallbackPositions = new Float32Array(soup.positions);
  const fallbackNormals = new Float32Array(soup.positions.length);
  const scratch: HybridSculptTsScratch = {};
  let disposed = false;

  return {
    ok: true,
    session: {
      backend: "ts-fallback",
      vertexCount,
      triangleCount,
      applyStroke(stroke) {
        if (disposed) return { ok: false, detail: "해제된 조형 세션이에요." };
        if (!(stroke.radius > 0) || !Number.isFinite(stroke.strength)) {
          return { ok: false, detail: "invalid brush" };
        }
        const snap = stroke.symmetry && (stroke.symmetry.x || stroke.symmetry.y || stroke.symmetry.z)
          ? fallbackPositions.slice()
          : fallbackPositions;
        return deformPositionsTs(fallbackPositions, snap, soup.indices, stroke, normalizedMask, scratch);
      },
      recomputeNormals() {
        recomputeStudioSculptNormalsWithWasm({
          positions: fallbackPositions,
          normals: fallbackNormals,
          indices: soup.indices,
          vertexCount,
          triangleCount,
        }, null);
        return fallbackNormals;
      },
      readPositionsView: () => fallbackPositions,
      commitToEditableMesh() {
        if (disposed) return { ok: false, detail: "해제된 조형 세션이에요." };
        return finalizeDeformedMesh(mesh, soup, fallbackPositions);
      },
      getArenaStats: () => null,
      dispose() { disposed = true; },
    },
  };
}

export function createStudioSculptMask(
  vertexCount: number,
  fill = 1,
): Float32Array {
  const m = new Float32Array(vertexCount);
  m.fill(Math.max(0, Math.min(1, fill)));
  return m;
}

export function invertStudioSculptMask(mask: Float32Array): Float32Array {
  const out = new Float32Array(mask.length);
  for (let i = 0; i < mask.length; i += 1) out[i] = 1 - (mask[i] ?? 0);
  return out;
}

/** SCP-005 lite: voxel remesh by grid snap + unique points (detail loss). */
export function voxelRemeshStudioMesh(
  mesh: StudioEditableMesh,
  cellSize: number,
): StudioSculptResult {
  if (!(cellSize > 0)) return { ok: false, detail: "invalid cell" };
  const soup = studioEditableMeshToTriangleSoup(mesh);
  const key = (x: number, y: number, z: number) =>
    `${Math.round(x / cellSize)}|${Math.round(y / cellSize)}|${Math.round(z / cellSize)}`;
  const map = new Map<string, number>();
  const positions: number[] = [];
  const remap = (i: number) => {
    const x = soup.positions[i * 3]!;
    const y = soup.positions[i * 3 + 1]!;
    const z = soup.positions[i * 3 + 2]!;
    const k = key(x, y, z);
    let n = map.get(k);
    if (n !== undefined) return n;
    n = positions.length / 3;
    map.set(k, n);
    positions.push(
      Math.round(x / cellSize) * cellSize,
      Math.round(y / cellSize) * cellSize,
      Math.round(z / cellSize) * cellSize,
    );
    return n;
  };
  const indices: number[] = [];
  for (let t = 0; t < soup.indices.length; t += 3) {
    const a = remap(soup.indices[t]!);
    const b = remap(soup.indices[t + 1]!);
    const c = remap(soup.indices[t + 2]!);
    if (a !== b && b !== c && a !== c) indices.push(a, b, c);
  }
  if (indices.length === 0) return { ok: false, detail: "remesh empty" };
  return {
    ok: true,
    mesh: soupToMesh(new Float32Array(positions), new Uint32Array(indices)),
  };
}

/** SCP-008 lite: vertex color paint (RGB 0–1 stored as separate array). */
export function polypaintStudioMesh(
  vertexCount: number,
  colors: Float32Array | null,
  centerIndex: number,
  radiusIndices: number,
  rgb: readonly [number, number, number],
): Float32Array {
  const out = colors ? new Float32Array(colors) : new Float32Array(vertexCount * 3);
  if (!colors) {
    for (let i = 0; i < vertexCount; i += 1) {
      out[i * 3] = 0.7;
      out[i * 3 + 1] = 0.7;
      out[i * 3 + 2] = 0.7;
    }
  }
  const r = Math.max(0, Math.trunc(radiusIndices));
  for (let i = Math.max(0, centerIndex - r); i <= Math.min(vertexCount - 1, centerIndex + r); i += 1) {
    out[i * 3] = rgb[0];
    out[i * 3 + 1] = rgb[1];
    out[i * 3 + 2] = rgb[2];
  }
  return out;
}
