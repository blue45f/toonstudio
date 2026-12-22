/**
 * 3D 배경(BG3D) WebGPU Compute Hi-Z/절두체 컬링 + Rust WASM64 3D SAH Flat-BVH
 * 및 20바이트 `DrawIndexedIndirect` 오케스트레이터.
 *
 * - ADR-0018 준수: 작업 시작 전에 단일 백엔드(`"webgpu-compute" | "wasm64-bvh" | "ts-reference"`)를
 *   고정하며, 선택한 GPU/WASM 경로 실패 뒤 다른 엔진으로 은밀히 자동 폴백하지 않는다.
 * - CPU/WebGL2 세션에서는 `getReadyScene3dWasmKernel()`의 `cullFrustumCutawayAndPackIndirect`와
 *   `buildFlatBvh3d` / `raycastFlatBvh3d`를 재사용 TypedArray 슬랩으로 Zero-GC 실행한다.
 */

import {
  CULL_INSTANCE_STRIDE_BYTES, CULL_UNIFORM_BYTES, DRAW_INDEXED_INDIRECT_BYTES,
  HI_Z_CULL_WORKGROUP_SIZE, HI_Z_INDIRECT_BUFFER_USAGE, MAX_LOD_TIERS,
  WGSL_HI_Z_FRUSTUM_CULL as RAW_WGSL_HI_Z_FRUSTUM_CULL, extractFrustumPlanesGribbHartmann,
  type HiZPyramidData, type LodLevelRange,
} from "../wasm64/procedural-pbr-frustum-culler/webgpu-frustum-hi-z-culler";
import type { GiGpuBufferLike, GiGpuDeviceLike, Vec3Tuple } from "../wasm64/procedural-pbr-frustum-culler/webgpu-gi-bvh-types-wgsl";
import {
  SCENE3D_ARCH_ROLE, getReadyScene3dWasmKernel,
  type Scene3dBvhRaycastResult, type Scene3dFlatBvh, type Scene3dWasmKernel,
} from "../wasm64/scene3d-accelerator/scene3d-wasm64-loader";
import {
  createStudioWebGpuDispatchBufferScope, resolveStudioWebGpuComputePipeline, writeAlignedWebGpuBuffer,
} from "../scene-3d/core-runtime/studio-webgpu-compute-device-pool";
import type { ArchitecturalComponentRole } from "../scene-3d/studio-3d-scene-auto-culling";
import { extractStudioBg3dSkpVisibilityObjects, type StudioBg3dSkpInstancedScene } from "./studio-bg3d-skp-instanced-scene";
import {
  dispatchStudioBg3dPrefixSumCompactionWebGpu, runStudioBg3dPrefixSumCompactionCpu,
  type StudioBg3dPrefixSumCompactionCpuResult, type StudioBg3dPrefixSumCompactionWebGpuResult,
  type StudioBg3dPrefixSumDeviceLike, type StudioBg3dPrefixSumDrawTemplate,
} from "./studio-bg3d-webgpu-prefix-sum-compaction";

export {
  STUDIO_BG3D_PREFIX_SUM_BLOCK_ELEMENTS, STUDIO_BG3D_PREFIX_SUM_COMPACT_ENTRY_POINT,
  STUDIO_BG3D_PREFIX_SUM_SCAN_ENTRY_POINT, STUDIO_BG3D_PREFIX_SUM_WORKGROUP_SIZE,
  WGSL_STUDIO_BG3D_PREFIX_SUM_COMPACTION, dispatchStudioBg3dPrefixSumCompactionWebGpu,
  runStudioBg3dPrefixSumCompactionCpu, validateStudioBg3dPrefixSumCompactionWgsl,
  type StudioBg3dPrefixSumCompactionCpuResult, type StudioBg3dPrefixSumCompactionWebGpuResult,
  type StudioBg3dPrefixSumCompactionWgslValidation, type StudioBg3dPrefixSumDeviceLike,
  type StudioBg3dPrefixSumDrawTemplate,
} from "./studio-bg3d-webgpu-prefix-sum-compaction";

export {
  CULL_INSTANCE_STRIDE_BYTES, CULL_UNIFORM_BYTES, DRAW_INDEXED_INDIRECT_BYTES,
  HI_Z_CULL_WORKGROUP_SIZE, HI_Z_INDIRECT_BUFFER_USAGE, MAX_LOD_TIERS,
  buildHiZPyramid, createLookAtMatrix, createPerspectiveMatrixWebGpu,
  extractFrustumPlanesGribbHartmann, multiplyMat4, validateHiZFrustumCullWgsl,
  type HiZCullWgslValidation, type HiZPyramidData, type LodLevelRange,
} from "../wasm64/procedural-pbr-frustum-culler/webgpu-frustum-hi-z-culler";
/** WGSL 1.0 예약어(`meta`) 충돌을 제거해 Chromium Tint / Metal-3에서 오류 없이 컴파일되는 Hi-Z 컬링 셰이더. */
export const WGSL_HI_Z_FRUSTUM_CULL: string = RAW_WGSL_HI_Z_FRUSTUM_CULL.replace(/\bmeta\b/gu, "mip_info");

export type StudioBg3dVisibilityBackend = "webgpu-compute" | "wasm64-bvh" | "ts-reference";
export type StudioBg3dVisibilityRole = ArchitecturalComponentRole | "generic";
export const STUDIO_BG3D_VISIBILITY_CODE = Object.freeze({ Culled: 0, Opaque: 1, CutawayTranslucent: 2 } as const);
export const STUDIO_BG3D_DEFAULT_LOD_DISTANCES_M: readonly [number, number, number] = Object.freeze([12, 32, 75]);

export interface StudioBg3dVisibilityObject {
  readonly id: string; readonly instanceId?: number;
  readonly boundsMin: Vec3Tuple; readonly boundsMax: Vec3Tuple;
  readonly normal?: Vec3Tuple; readonly archRole?: StudioBg3dVisibilityRole;
  readonly materialGroupId?: number; readonly indexCount?: number;
  readonly instanceCount?: number; readonly firstIndex?: number;
  readonly baseVertex?: number; readonly firstInstance?: number;
}
export interface StudioBg3dVisibilityEntry {
  readonly isVisible: boolean; readonly opacity: number; readonly lodTier: number; readonly cutaway: boolean;
}
export interface StudioBg3dVisibilityCullOptions {
  readonly viewProjectionMatrix: Float32Array;
  readonly cameraPosition: Vec3Tuple; readonly targetPosition: Vec3Tuple;
  readonly lodDistancesMeters?: readonly [number, number, number];
  readonly lodLevels?: readonly LodLevelRange[];
  readonly cutawayOpacity?: number; readonly autoCutaway?: boolean;
  readonly ndcDepthZeroToOne?: boolean; readonly hiZPyramid?: HiZPyramidData | null;
  readonly hiZDepthBias?: number; readonly requestedBackend?: StudioBg3dVisibilityBackend | "auto";
  readonly device?: GiGpuDeviceLike | StudioBg3dPrefixSumDeviceLike<GiGpuBufferLike> | null;
  readonly kernel?: Scene3dWasmKernel | null; readonly useDevicePool?: boolean;
  readonly usePrefixSumCompaction?: boolean; readonly readbackCompacted?: boolean; readonly label?: string;
}
export interface StudioBg3dVisibilityCullResult {
  readonly backend: StudioBg3dVisibilityBackend; readonly wasmAddressBits: 64 | 32 | null;
  readonly status: "ok" | "unavailable" | "failed"; readonly failureReasonKo: string | null;
  readonly totalObjects: number; readonly visibleDrawCount: number; readonly cutawayCount: number;
  readonly groupCount: number; readonly workgroupCountX: number;
  readonly visibility: Uint8Array; readonly opacity: Float32Array; readonly lodTiers: Uint8Array;
  readonly indirectDraws: Uint32Array; readonly groupSpans: Uint32Array;
  readonly gpuIndirectBuffer: GiGpuBufferLike | null; readonly gpuCompactedIdsBuffer: GiGpuBufferLike | null;
  readonly warmPipelineHit: boolean; readonly pooledBuffersReused: number;
  readonly visibilityById: ReadonlyMap<string, StudioBg3dVisibilityEntry>;
}

export interface StudioBg3dSceneBvhHandle {
  readonly backend: "wasm64-bvh" | "ts-reference";
  readonly wasmAddressBits: 64 | 32 | null;
  readonly bvh: Scene3dFlatBvh;
  readonly objectIds: readonly string[];
  readonly primAabbs: Float32Array;
}

export interface StudioBg3dSceneBvhHit { readonly objectIndex: number; readonly objectId: string; }

export interface StudioBg3dSceneBvhRaycastResult {
  readonly backend: "wasm64-bvh" | "ts-reference";
  readonly wasmAddressBits: 64 | 32 | null;
  readonly hitCount: number;
  readonly nodeCount: number;
  readonly hitIndices: Uint32Array;
  readonly hits: readonly StudioBg3dSceneBvhHit[];
}

export type StudioBg3dSyncCullOptions = Omit<StudioBg3dVisibilityCullOptions, "device" | "requestedBackend"> & {
  readonly requestedBackend?: "wasm64-bvh" | "ts-reference" | "auto";
};

export interface StudioBg3dVisibilityCullerLike {
  cullSync(objects: readonly StudioBg3dVisibilityObject[], options: StudioBg3dSyncCullOptions): StudioBg3dVisibilityCullResult;
  cullAsync(objects: readonly StudioBg3dVisibilityObject[], options: StudioBg3dVisibilityCullOptions): Promise<StudioBg3dVisibilityCullResult>;
}

const ARCH_ROLE_TO_CODE: Readonly<Record<StudioBg3dVisibilityRole, number>> = Object.freeze({
  generic: SCENE3D_ARCH_ROLE.Generic, ceiling: SCENE3D_ARCH_ROLE.Ceiling,
  "wall-front": SCENE3D_ARCH_ROLE.WallFront, "wall-left": SCENE3D_ARCH_ROLE.WallLeft,
  "wall-right": SCENE3D_ARCH_ROLE.WallRight, "wall-back": SCENE3D_ARCH_ROLE.WallBack,
  floor: SCENE3D_ARCH_ROLE.Floor, "door-dynamic": SCENE3D_ARCH_ROLE.DoorDynamic,
  "window-dynamic": SCENE3D_ARCH_ROLE.WindowDynamic, pillar: SCENE3D_ARCH_ROLE.Pillar,
});

const BVH_LEAF_BIT = 0x8000_0000;
const BVH_SAH_BINS = 8;
const BVH_LEAF_MAX_PRIMS = 4;
const BVH_MAX_STACK = 64;
type Box6 = [number, number, number, number, number, number];
const emptyBox6 = (): Box6 => [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity];

export function mapArchitecturalRoleToCode(role?: StudioBg3dVisibilityRole): number {
  return role ? (ARCH_ROLE_TO_CODE[role] ?? SCENE3D_ARCH_ROLE.Generic) : SCENE3D_ARCH_ROLE.Generic;
}

function clamp01(value: number): number {
  return !Number.isFinite(value) ? 0 : value < 0 ? 0 : value > 1 ? 1 : value;
}

const ZERO_CULL_STATS_32B = new Uint32Array(8);

function hasComputeDevice(
  device: GiGpuDeviceLike | StudioBg3dPrefixSumDeviceLike<GiGpuBufferLike> | null | undefined,
): device is GiGpuDeviceLike {
  return Boolean(device && (typeof device.createComputePipelineAsync === "function" || typeof device.createComputePipeline === "function"));
}

function asPrefixSumDevice(device: GiGpuDeviceLike | StudioBg3dPrefixSumDeviceLike<GiGpuBufferLike>): StudioBg3dPrefixSumDeviceLike<GiGpuBufferLike> {
  return device as unknown as StudioBg3dPrefixSumDeviceLike<GiGpuBufferLike>;
}

/** 작업 시작 전 단일 실행 백엔드를 결정한다(ADR-0018 사전 협상 원칙). */
export function resolveStudioBg3dVisibilityBackend(options: {
  readonly requestedBackend?: StudioBg3dVisibilityBackend | "auto";
  readonly device?: GiGpuDeviceLike | StudioBg3dPrefixSumDeviceLike<GiGpuBufferLike> | null;
  readonly kernel?: Scene3dWasmKernel | null;
}): StudioBg3dVisibilityBackend {
  const requested = options.requestedBackend ?? "auto";
  if (requested !== "auto") return requested;
  if (hasComputeDevice(options.device)) return "webgpu-compute";
  return (options.kernel ?? getReadyScene3dWasmKernel()) ? "wasm64-bvh" : "ts-reference";
}

function emptyFailureResult(
  backend: StudioBg3dVisibilityBackend,
  status: "unavailable" | "failed",
  failureReasonKo: string,
  totalObjects: number,
  wasmAddressBits: 64 | 32 | null = null,
): StudioBg3dVisibilityCullResult {
  return {
    backend, wasmAddressBits, status, failureReasonKo, totalObjects,
    visibleDrawCount: 0, cutawayCount: 0, groupCount: 0, workgroupCountX: 0,
    visibility: new Uint8Array(0), opacity: new Float32Array(0), lodTiers: new Uint8Array(0),
    indirectDraws: new Uint32Array(0), groupSpans: new Uint32Array(0),
    gpuIndirectBuffer: null, gpuCompactedIdsBuffer: null, warmPipelineHit: false, pooledBuffersReused: 0, visibilityById: new Map(),
  };
}

function isObjectCutawayByCamera(obj: StudioBg3dVisibilityObject, cam: Vec3Tuple, tar: Vec3Tuple, autoCutaway: boolean): boolean {
  if (!autoCutaway) return false;
  const cx = (obj.boundsMin[0] + obj.boundsMax[0]) * 0.5;
  const cy = (obj.boundsMin[1] + obj.boundsMax[1]) * 0.5;
  const cz = (obj.boundsMin[2] + obj.boundsMax[2]) * 0.5;
  if (obj.archRole === "ceiling") return cam[1] > cy && tar[1] <= cy;
  if (obj.archRole === "wall-front" || obj.archRole === "wall-left" || obj.archRole === "wall-right") {
    const viewDx = tar[0] - cam[0], viewDz = tar[2] - cam[2];
    const n = obj.normal;
    return (cx - cam[0]) * viewDx + (cz - cam[2]) * viewDz > 0 && (n ? n[0] : 0) * viewDx + (n ? n[2] : 0) * viewDz > 0;
  }
  return false;
}

function buildVisibilityMap(
  objects: readonly StudioBg3dVisibilityObject[],
  visibility: Uint8Array,
  opacity: Float32Array,
  lodTiers: Uint8Array,
  options: Pick<StudioBg3dVisibilityCullOptions, "cameraPosition" | "targetPosition" | "autoCutaway">,
): Map<string, StudioBg3dVisibilityEntry> {
  const map = new Map<string, StudioBg3dVisibilityEntry>();
  const autoCutaway = options.autoCutaway !== false;
  for (let i = 0; i < objects.length; i += 1) {
    const obj = objects[i]!;
    const code = visibility[i] ?? 0;
    const cutaway = code === STUDIO_BG3D_VISIBILITY_CODE.CutawayTranslucent
      || (code === STUDIO_BG3D_VISIBILITY_CODE.Culled && isObjectCutawayByCamera(obj, options.cameraPosition, options.targetPosition, autoCutaway));
    map.set(obj.id, { isVisible: code !== 0, opacity: opacity[i] ?? 0, lodTier: lodTiers[i] ?? 0, cutaway });
  }
  return map;
}

function isAabbInsideFrustum(
  planes: Float32Array, minX: number, minY: number, minZ: number, maxX: number, maxY: number, maxZ: number,
): boolean {
  for (let p = 0; p < 6; p += 1) {
    const a = planes[p * 4]!, b = planes[p * 4 + 1]!, c = planes[p * 4 + 2]!, d = planes[p * 4 + 3]!;
    if (a * (a >= 0 ? maxX : minX) + b * (b >= 0 ? maxY : minY) + c * (c >= 0 ? maxZ : minZ) + d < 0) return false;
  }
  return true;
}

function cullCutawayAndPackTsReference(
  objects: readonly StudioBg3dVisibilityObject[],
  bn: Float32Array,
  rg: Uint32Array,
  dt: Uint32Array,
  options: StudioBg3dVisibilityCullOptions,
): StudioBg3dVisibilityCullResult {
  const count = objects.length;
  const planes = extractFrustumPlanesGribbHartmann(options.viewProjectionMatrix, options.ndcDepthZeroToOne ?? false).packedF32;
  const [camX, camY, camZ] = options.cameraPosition;
  const [tarX, tarY, tarZ] = options.targetPosition;
  const viewDx = tarX - camX, viewDz = tarZ - camZ;
  const lodDist = options.lodDistancesMeters ?? STUDIO_BG3D_DEFAULT_LOD_DISTANCES_M;
  const [lod0Sq, lod1Sq, lod2Sq] = [lodDist[0] ** 2, lodDist[1] ** 2, lodDist[2] ** 2];
  const autoCutaway = options.autoCutaway !== false;
  const cutawayAlpha = clamp01(options.cutawayOpacity ?? 0);

  const visibility = new Uint8Array(count);
  const opacity = new Float32Array(count);
  const lodTiers = new Uint8Array(count);
  const visibleEntries: Array<{ readonly groupId: number; readonly lod: number; readonly idx: number }> = [];
  let cutawayCount = 0;

  for (let i = 0; i < count; i += 1) {
    const b = i * 9;
    const [minX, minY, minZ, maxX, maxY, maxZ] = [bn[b]!, bn[b + 1]!, bn[b + 2]!, bn[b + 3]!, bn[b + 4]!, bn[b + 5]!];
    const [nx, nz] = [bn[b + 6]!, bn[b + 8]!];
    const role = rg[i * 2]!, groupId = rg[i * 2 + 1]!;
    const [cx, cy, cz] = [(minX + maxX) * 0.5, (minY + maxY) * 0.5, (minZ + maxZ) * 0.5];
    const [dx, dy, dz] = [cx - camX, cy - camY, cz - camZ];
    const distSq = dx * dx + dy * dy + dz * dz;
    const lod = distSq <= lod0Sq ? 0 : distSq <= lod1Sq ? 1 : distSq <= lod2Sq ? 2 : 3;
    lodTiers[i] = lod;

    if (!isAabbInsideFrustum(planes, minX, minY, minZ, maxX, maxY, maxZ)) { visibility[i] = 0; opacity[i] = 0; continue; }

    let isCutaway = false;
    if (autoCutaway) {
      if (role === SCENE3D_ARCH_ROLE.Ceiling) isCutaway = camY > cy && tarY <= cy;
      else if (role === SCENE3D_ARCH_ROLE.WallFront || role === SCENE3D_ARCH_ROLE.WallLeft || role === SCENE3D_ARCH_ROLE.WallRight) {
        isCutaway = dx * viewDx + dz * viewDz > 0 && nx * viewDx + nz * viewDz > 0;
      }
    }
    if (isCutaway) {
      cutawayCount += 1;
      opacity[i] = cutawayAlpha;
      if (cutawayAlpha <= 1e-4) { visibility[i] = 0; continue; }
      visibility[i] = STUDIO_BG3D_VISIBILITY_CODE.CutawayTranslucent;
    } else {
      visibility[i] = STUDIO_BG3D_VISIBILITY_CODE.Opaque;
      opacity[i] = 1;
    }
    visibleEntries.push({ groupId, lod, idx: i });
  }

  visibleEntries.sort((a, b) => a.groupId - b.groupId || a.lod - b.lod || a.idx - b.idx);
  const indirectDraws = new Uint32Array(visibleEntries.length * 5);
  const spansList: number[] = [];
  let prevGroup: number | null = null;
  let groupStart = 0;
  for (let d = 0; d < visibleEntries.length; d += 1) {
    const entry = visibleEntries[d]!;
    const src = entry.idx * 5, dst = d * 5;
    indirectDraws[dst] = dt[src]!; indirectDraws[dst + 1] = Math.max(1, dt[src + 1]!);
    indirectDraws[dst + 2] = dt[src + 2]!; indirectDraws[dst + 3] = dt[src + 3]!; indirectDraws[dst + 4] = dt[src + 4]!;
    if (prevGroup === null) { prevGroup = entry.groupId; groupStart = d; }
    else if (prevGroup !== entry.groupId) {
      spansList.push(prevGroup, groupStart, d - groupStart);
      prevGroup = entry.groupId; groupStart = d;
    }
  }
  if (prevGroup !== null) spansList.push(prevGroup, groupStart, visibleEntries.length - groupStart);

  return {
    backend: "ts-reference", wasmAddressBits: null, status: "ok", failureReasonKo: null,
    totalObjects: count, visibleDrawCount: visibleEntries.length, cutawayCount,
    groupCount: spansList.length / 3, workgroupCountX: 0,
    visibility, opacity, lodTiers, indirectDraws, groupSpans: new Uint32Array(spansList),
    gpuIndirectBuffer: null, gpuCompactedIdsBuffer: null, warmPipelineHit: false, pooledBuffersReused: 0,
    visibilityById: buildVisibilityMap(objects, visibility, opacity, lodTiers, options),
  };
}

function halfSurfaceArea(b: Box6): number {
  const ex = Math.max(0, b[3] - b[0]), ey = Math.max(0, b[4] - b[1]), ez = Math.max(0, b[5] - b[2]);
  return ex * ey + ey * ez + ez * ex;
}

function mergeBox(dst: Box6, src: Box6): void {
  for (let a = 0; a < 3; a += 1) { dst[a] = Math.min(dst[a]!, src[a]!); dst[a + 3] = Math.max(dst[a + 3]!, src[a + 3]!); }
}

function growBoxFromSlice(box: Box6, src: Float32Array, off: number): void {
  for (let a = 0; a < 3; a += 1) {
    if (src[off + a]! < box[a]!) box[a] = src[off + a]!;
    if (src[off + 3 + a]! > box[a + 3]!) box[a + 3] = src[off + 3 + a]!;
  }
}

function buildFlatBvh3dTsReference(primAabbs: Float32Array): Scene3dFlatBvh {
  const primCount = Math.floor(primAabbs.length / 6);
  if (primCount === 0) {
    return { nodesBounds: new Float32Array(0), nodesMeta: new Uint32Array(0), primIndices: new Uint32Array(0), nodeCount: 0, primCount: 0 };
  }
  const maxNodes = primCount * 2 - 1;
  const nodesBounds = new Float32Array(maxNodes * 6);
  const nodesMeta = new Uint32Array(maxNodes * 2);
  const primIndices = new Uint32Array(primCount);
  const centroids = new Float32Array(primCount * 3);
  for (let i = 0; i < primCount; i += 1) {
    primIndices[i] = i;
    const o = i * 6;
    centroids[i * 3] = (primAabbs[o]! + primAabbs[o + 3]!) * 0.5;
    centroids[i * 3 + 1] = (primAabbs[o + 1]! + primAabbs[o + 4]!) * 0.5;
    centroids[i * 3 + 2] = (primAabbs[o + 2]! + primAabbs[o + 5]!) * 0.5;
  }

  let nodeCount = 1;
  const stack: Array<readonly [number, number, number]> = [[0, 0, primCount]];
  while (stack.length > 0) {
    const [nodeIdx, start, end] = stack.pop()!;
    const count = end - start;
    const nBox = emptyBox6(), cBox = emptyBox6();
    for (let i = start; i < end; i += 1) {
      const p = primIndices[i]!;
      growBoxFromSlice(nBox, primAabbs, p * 6);
      for (let a = 0; a < 3; a += 1) {
        const cv = centroids[p * 3 + a]!;
        if (cv < cBox[a]!) cBox[a] = cv;
        if (cv > cBox[a + 3]!) cBox[a + 3] = cv;
      }
    }
    nodesBounds.set(nBox, nodeIdx * 6);
    const mo = nodeIdx * 2;
    if (count <= BVH_LEAF_MAX_PRIMS || nodeCount + 2 > maxNodes) {
      nodesMeta[mo] = start >>> 0;
      nodesMeta[mo + 1] = (BVH_LEAF_BIT | count) >>> 0;
      continue;
    }

    const parentArea = Math.max(1e-12, halfSurfaceArea(nBox));
    let bestCost = Infinity, bestAxis = 0, bestSplit = 0;
    for (let axis = 0; axis < 3; axis += 1) {
      const extent = cBox[axis + 3]! - cBox[axis]!;
      if (extent <= 1e-6 || !Number.isFinite(extent)) continue;
      const binCounts = new Uint32Array(BVH_SAH_BINS);
      const binBoxes = Array.from({ length: BVH_SAH_BINS }, emptyBox6);
      const scale = BVH_SAH_BINS / extent;
      for (let i = start; i < end; i += 1) {
        const p = primIndices[i]!;
        const bIdx = Math.max(0, Math.min(BVH_SAH_BINS - 1, Math.floor((centroids[p * 3 + axis]! - cBox[axis]!) * scale)));
        binCounts[bIdx] = (binCounts[bIdx] ?? 0) + 1;
        growBoxFromSlice(binBoxes[bIdx]!, primAabbs, p * 6);
      }
      const leftArea = new Float32Array(BVH_SAH_BINS - 1);
      const leftCnt = new Uint32Array(BVH_SAH_BINS - 1);
      const accL = emptyBox6(), accR = emptyBox6();
      let lSum = 0, rSum = 0;
      for (let i = 0; i < BVH_SAH_BINS - 1; i += 1) {
        if (binCounts[i]! > 0) { mergeBox(accL, binBoxes[i]!); lSum += binCounts[i]!; }
        leftArea[i] = halfSurfaceArea(accL); leftCnt[i] = lSum;
      }
      for (let i = BVH_SAH_BINS - 2; i >= 0; i -= 1) {
        const rb = i + 1;
        if (binCounts[rb]! > 0) { mergeBox(accR, binBoxes[rb]!); rSum += binCounts[rb]!; }
        if (leftCnt[i]! > 0 && rSum > 0) {
          const cost = 0.5 + (leftArea[i]! * leftCnt[i]! + halfSurfaceArea(accR) * rSum) / parentArea;
          if (cost < bestCost) { bestCost = cost; bestAxis = axis; bestSplit = cBox[axis]! + extent * ((i + 1) / BVH_SAH_BINS); }
        }
      }
    }

    let mid = start + (count >> 1);
    if (Number.isFinite(bestCost)) {
      let i = start, j = end;
      while (i < j) {
        if (centroids[primIndices[i]! * 3 + bestAxis]! < bestSplit) i += 1;
        else { j -= 1; const tmp = primIndices[i]!; primIndices[i] = primIndices[j]!; primIndices[j] = tmp; }
      }
      if (i > start && i < end) mid = i;
    }
    const leftIdx = nodeCount, rightIdx = nodeCount + 1;
    nodeCount += 2;
    nodesMeta[mo] = leftIdx >>> 0;
    nodesMeta[mo + 1] = rightIdx >>> 0;
    stack.push([rightIdx, mid, end], [leftIdx, start, mid]);
  }
  return { nodesBounds: nodesBounds.slice(0, nodeCount * 6), nodesMeta: nodesMeta.slice(0, nodeCount * 2), primIndices, nodeCount, primCount };
}

function rayAabbHitT(bounds: Float32Array, nodeIdx: number, origin: Vec3Tuple, dir: Vec3Tuple, tMin: number, tMax: number): number | null {
  const o = nodeIdx * 6;
  let tmin = tMin, tmax = tMax;
  for (let a = 0; a < 3; a += 1) {
    const bmin = bounds[o + a]!, bmax = bounds[o + 3 + a]!, d = dir[a]!;
    if (Math.abs(d) <= 1e-12) { if (origin[a]! < bmin || origin[a]! > bmax) return null; }
    else {
      const invD = 1 / d;
      let t0 = (bmin - origin[a]!) * invD, t1 = (bmax - origin[a]!) * invD;
      if (t0 > t1) { const tmp = t0; t0 = t1; t1 = tmp; }
      if (t0 > tmin) tmin = t0;
      if (t1 < tmax) tmax = t1;
      if (tmax < tmin) return null;
    }
  }
  return tmin;
}

function raycastFlatBvh3dTsReference(bvh: Scene3dFlatBvh, rayOrigin: Vec3Tuple, rayDir: Vec3Tuple, tMin: number, tMax: number, maxHits: number): Scene3dBvhRaycastResult {
  if (bvh.nodeCount === 0 || maxHits <= 0 || rayAabbHitT(bvh.nodesBounds, 0, rayOrigin, rayDir, tMin, tMax) === null) {
    return { hitPrims: new Uint32Array(0), hitCount: 0, nodeCount: bvh.nodeCount };
  }
  const stack = new Uint32Array(BVH_MAX_STACK);
  let sp = 1, hitCount = 0;
  const out = new Uint32Array(maxHits);
  while (sp > 0) {
    const nodeIdx = stack[--sp]!;
    const firstOrLeft = bvh.nodesMeta[nodeIdx * 2]!, countOrRight = bvh.nodesMeta[nodeIdx * 2 + 1]!;
    if ((countOrRight & BVH_LEAF_BIT) !== 0) {
      const end = Math.min(bvh.primIndices.length, firstOrLeft + (countOrRight & ~BVH_LEAF_BIT));
      for (let i = firstOrLeft; i < end && hitCount < maxHits; i += 1) out[hitCount++] = bvh.primIndices[i]!;
    } else {
      const tl = firstOrLeft < bvh.nodeCount ? rayAabbHitT(bvh.nodesBounds, firstOrLeft, rayOrigin, rayDir, tMin, tMax) : null;
      const tr = countOrRight < bvh.nodeCount ? rayAabbHitT(bvh.nodesBounds, countOrRight, rayOrigin, rayDir, tMin, tMax) : null;
      if (tl !== null && tr !== null && sp + 2 <= BVH_MAX_STACK) {
        if (tl <= tr) { stack[sp++] = countOrRight; stack[sp++] = firstOrLeft; }
        else { stack[sp++] = firstOrLeft; stack[sp++] = countOrRight; }
      } else if (tl !== null && sp < BVH_MAX_STACK) stack[sp++] = firstOrLeft;
      else if (tr !== null && sp < BVH_MAX_STACK) stack[sp++] = countOrRight;
    }
  }
  return { hitPrims: out.slice(0, hitCount), hitCount, nodeCount: bvh.nodeCount };
}

function buildDefaultLodLevels(d: readonly [number, number, number]): readonly LodLevelRange[] {
  return [
    { lodIndex: 0, indexCount: 36, firstIndex: 0, baseVertex: 0, maxDistanceMeters: d[0] },
    { lodIndex: 1, indexCount: 24, firstIndex: 0, baseVertex: 0, maxDistanceMeters: d[1] },
    { lodIndex: 2, indexCount: 12, firstIndex: 0, baseVertex: 0, maxDistanceMeters: d[2] },
    { lodIndex: 3, indexCount: 6, firstIndex: 0, baseVertex: 0, maxDistanceMeters: 1e6 },
  ];
}

async function dispatchWebGpuComputeCullStrict(
  device: GiGpuDeviceLike,
  objects: readonly StudioBg3dVisibilityObject[],
  options: StudioBg3dVisibilityCullOptions,
): Promise<StudioBg3dVisibilityCullResult> {
  const count = objects.length;
  const workgroupCountX = count === 0 ? 0 : Math.ceil(count / HI_Z_CULL_WORKGROUP_SIZE);
  const lodLevels = options.lodLevels?.length ? options.lodLevels : buildDefaultLodLevels(options.lodDistancesMeters ?? STUDIO_BG3D_DEFAULT_LOD_DISTANCES_M);
  const hiz = options.hiZPyramid ?? null;
  const frustum = extractFrustumPlanesGribbHartmann(options.viewProjectionMatrix, options.ndcDepthZeroToOne ?? true);

  const uniformBuf = new ArrayBuffer(CULL_UNIFORM_BYTES);
  const uF32 = new Float32Array(uniformBuf);
  uF32.set(frustum.packedF32, 0);
  uF32.set(options.viewProjectionMatrix.subarray(0, 16), 24);
  uF32.set([options.cameraPosition[0], options.cameraPosition[1], options.cameraPosition[2], clamp01(options.hiZDepthBias ?? 0.002)], 40);
  new Uint32Array(uniformBuf).set([hiz ? hiz.baseWidth : 1, hiz ? hiz.baseHeight : 1, hiz ? hiz.mipCount : 0, count >>> 0], 44);
  for (let t = 0; t < MAX_LOD_TIERS; t += 1) uF32[48 + t] = lodLevels[Math.min(t, lodLevels.length - 1)]?.maxDistanceMeters ?? 1e6;

  const instBuf = new ArrayBuffer(Math.max(1, count) * CULL_INSTANCE_STRIDE_BYTES);
  const iv = new DataView(instBuf);
  for (let i = 0; i < count; i += 1) {
    const o = objects[i]!;
    const base = i * CULL_INSTANCE_STRIDE_BYTES;
    const [cx, cy, cz] = [(o.boundsMin[0] + o.boundsMax[0]) * 0.5, (o.boundsMin[1] + o.boundsMax[1]) * 0.5, (o.boundsMin[2] + o.boundsMax[2]) * 0.5];
    iv.setFloat32(base, o.boundsMin[0], true); iv.setFloat32(base + 4, o.boundsMin[1], true); iv.setFloat32(base + 8, o.boundsMin[2], true); iv.setUint32(base + 12, (o.instanceId ?? i) >>> 0, true);
    iv.setFloat32(base + 16, o.boundsMax[0], true); iv.setFloat32(base + 20, o.boundsMax[1], true); iv.setFloat32(base + 24, o.boundsMax[2], true); iv.setUint32(base + 28, (o.materialGroupId ?? 0) >>> 0, true);
    iv.setFloat32(base + 32, cx, true); iv.setFloat32(base + 36, cy, true); iv.setFloat32(base + 40, cz, true);
    iv.setFloat32(base + 44, Math.hypot(o.boundsMax[0] - cx, o.boundsMax[1] - cy, o.boundsMax[2] - cz), true);
  }

  const indirectBuf = new ArrayBuffer(MAX_LOD_TIERS * DRAW_INDEXED_INDIRECT_BYTES);
  const indV = new DataView(indirectBuf);
  for (let t = 0; t < MAX_LOD_TIERS; t += 1) {
    const tier = lodLevels[Math.min(t, lodLevels.length - 1)];
    const off = t * DRAW_INDEXED_INDIRECT_BYTES;
    indV.setUint32(off, tier ? tier.indexCount >>> 0 : 0, true);
    indV.setUint32(off + 8, tier ? tier.firstIndex >>> 0 : 0, true);
    indV.setInt32(off + 12, tier ? Math.trunc(tier.baseVertex) : 0, true);
  }

  const label = options.label ?? "studio-bg3d-gpu-visibility-cull";
  const usePool = options.useDevicePool !== false;
  const U = HI_Z_INDIRECT_BUFFER_USAGE;
  const hizData = hiz ? hiz.data : new Float32Array([1]);
  const hizMeta = hiz ? hiz.mipMetaU32 : new Uint32Array([1, 1, 0, 0]);
  const visIdBytes = Math.max(4, count * 4);
  const scope = createStudioWebGpuDispatchBufferScope(device, usePool, label);

  try {
    const pipelineRes = await resolveStudioWebGpuComputePipeline(device, usePool, "studio-bg3d-hiz-frustum-cull", {
      wgsl: WGSL_HI_Z_FRUSTUM_CULL, entryPoint: "main" as const, label: `${label}-pipeline`,
    });
    const storageRw = usePool ? U.STORAGE | U.COPY_DST | U.COPY_SRC : U.STORAGE | U.COPY_DST;
    const gpuUniform = scope.temp(U.UNIFORM | U.COPY_DST, CULL_UNIFORM_BYTES, "uniforms");
    const gpuInst = scope.temp(storageRw, instBuf.byteLength, "instances");
    const gpuHiz = scope.temp(storageRw, hizData.byteLength, "hiz");
    const gpuHizMeta = scope.temp(storageRw, hizMeta.byteLength, "hiz-meta");
    const gpuIndirect = scope.persistentOutput(`${label}:indirect`, U.STORAGE | U.INDIRECT | U.COPY_DST | U.COPY_SRC, indirectBuf.byteLength, "indirect");
    const gpuVisIds = scope.temp(usePool ? storageRw : U.STORAGE | U.COPY_SRC, visIdBytes, "visible-ids");
    const gpuStats = scope.temp(usePool ? storageRw : U.STORAGE | U.COPY_DST | U.COPY_SRC, 32, "stats");

    writeAlignedWebGpuBuffer(device.queue, gpuUniform, uniformBuf);
    writeAlignedWebGpuBuffer(device.queue, gpuInst, instBuf);
    writeAlignedWebGpuBuffer(device.queue, gpuHiz, hizData);
    writeAlignedWebGpuBuffer(device.queue, gpuHizMeta, hizMeta);
    writeAlignedWebGpuBuffer(device.queue, gpuIndirect, indirectBuf);
    writeAlignedWebGpuBuffer(device.queue, gpuStats, ZERO_CULL_STATS_32B);

    const bindEntries: readonly (readonly [GiGpuBufferLike, number])[] = [
      [gpuUniform, CULL_UNIFORM_BYTES], [gpuInst, instBuf.byteLength], [gpuHiz, hizData.byteLength],
      [gpuHizMeta, hizMeta.byteLength], [gpuIndirect, indirectBuf.byteLength], [gpuVisIds, visIdBytes], [gpuStats, 32],
    ];
    const bindGroup = device.createBindGroup({
      label: `${label}-bind-group`, layout: pipelineRes.pipeline.getBindGroupLayout(0),
      entries: bindEntries.map(([buffer, size], binding) => ({ binding, resource: { buffer, offset: 0, size } })),
    });
    const encoder = device.createCommandEncoder({ label: `${label}-encoder` });
    const pass = encoder.beginComputePass({ label: `${label}-pass` });
    pass.setPipeline(pipelineRes.pipeline); pass.setBindGroup(0, bindGroup);
    if (workgroupCountX > 0) pass.dispatchWorkgroups(workgroupCountX, 1, 1);
    pass.end();
    device.queue.submit([encoder.finish({ label: `${label}-cmd` })]);

    let finalIndirect = gpuIndirect, gpuCompactedIdsBuffer: GiGpuBufferLike | null = null;
    let warmPipelineHit = pipelineRes.warmPipelineHit, pooledBuffersReused = scope.getReusedCount();
    let finalIndirectDraws: Uint32Array = new Uint32Array(indirectBuf);
    let visibleDrawCount: number = MAX_LOD_TIERS;

    if (options.usePrefixSumCompaction) {
      const flags = new Uint32Array(count), ids = new Uint32Array(count);
      for (let i = 0; i < count; i += 1) {
        const o = objects[i]!; ids[i] = (o.instanceId ?? i) >>> 0;
        flags[i] = isAabbInsideFrustum(frustum.packedF32, o.boundsMin[0], o.boundsMin[1], o.boundsMin[2], o.boundsMax[0], o.boundsMax[1], o.boundsMax[2]) ? 1 : 0;
      }
      const leadTier = lodLevels[0];
      const compactRes = await dispatchStudioBg3dPrefixSumCompactionWebGpu<GiGpuBufferLike>({
        device: asPrefixSumDevice(device), visibilityFlags: flags, instanceIds: ids,
        drawTemplate: { indexCount: leadTier?.indexCount ?? 36, firstIndex: leadTier?.firstIndex ?? 0, baseVertex: leadTier?.baseVertex ?? 0 },
        readback: options.readbackCompacted === true, useDevicePool: usePool, label: `${label}:prefix-sum`,
      });
      if (compactRes.status !== "dispatched") {
        scope.markFailed();
        return emptyFailureResult("webgpu-compute", compactRes.status, compactRes.messageKo, count);
      }
      finalIndirect = compactRes.gpuIndirectArgsBuffer; gpuCompactedIdsBuffer = compactRes.gpuCompactedIdsBuffer;
      warmPipelineHit = warmPipelineHit && compactRes.warmPipelineHit;
      pooledBuffersReused += compactRes.pooledBuffersReused;
      if (compactRes.indirectArgsU32) finalIndirectDraws = compactRes.indirectArgsU32;
      if (compactRes.visibleCount !== null) visibleDrawCount = compactRes.visibleCount;
    }

    return {
      backend: "webgpu-compute", wasmAddressBits: null, status: "ok", failureReasonKo: null,
      totalObjects: count, visibleDrawCount, cutawayCount: 0, groupCount: 1, workgroupCountX,
      visibility: new Uint8Array(0), opacity: new Float32Array(0), lodTiers: new Uint8Array(0),
      indirectDraws: finalIndirectDraws, groupSpans: new Uint32Array([0, 0, MAX_LOD_TIERS]),
      gpuIndirectBuffer: finalIndirect, gpuCompactedIdsBuffer, warmPipelineHit, pooledBuffersReused, visibilityById: new Map(),
    };
  } catch (error) {
    scope.markFailed();
    const detail = error instanceof Error ? error.message : String(error);
    return emptyFailureResult("webgpu-compute", "failed", `WebGPU Hi-Z/절두체 컬링 디스패치 실패(자동 폴백 금지): ${detail}`, count);
  } finally {
    scope.finish();
  }
}

/** 재사용 TypedArray 슬랩으로 Zero-GC 절두체/Cutaway/Indirect 패킹과 3D SAH Flat-BVH를 실행한다. */
export class StudioBg3dGpuVisibilityCuller implements StudioBg3dVisibilityCullerLike {
  private capacity = 0;
  private boundsAndNormals = new Float32Array(0);
  private rolesAndGroups = new Uint32Array(0);
  private drawTemplates = new Uint32Array(0);
  private primAabbs = new Float32Array(0);

  private ensureCapacity(count: number): void {
    if (count <= this.capacity) return;
    const next = Math.max(64, count);
    this.capacity = next;
    this.boundsAndNormals = new Float32Array(next * 9);
    this.rolesAndGroups = new Uint32Array(next * 2);
    this.drawTemplates = new Uint32Array(next * 5);
    this.primAabbs = new Float32Array(next * 6);
  }

  private packObjects(objects: readonly StudioBg3dVisibilityObject[]) {
    const count = objects.length;
    this.ensureCapacity(count);
    for (let i = 0; i < count; i += 1) {
      const obj = objects[i]!;
      const b = i * 9, n = obj.normal;
      this.boundsAndNormals.set([...obj.boundsMin, ...obj.boundsMax, n ? n[0] : 0, n ? n[1] : 1, n ? n[2] : 0], b);
      this.rolesAndGroups[i * 2] = mapArchitecturalRoleToCode(obj.archRole);
      this.rolesAndGroups[i * 2 + 1] = (obj.materialGroupId ?? 0) >>> 0;
      const d = i * 5;
      this.drawTemplates[d] = (obj.indexCount ?? 36) >>> 0;
      this.drawTemplates[d + 1] = Math.max(1, obj.instanceCount ?? 1) >>> 0;
      this.drawTemplates[d + 2] = (obj.firstIndex ?? 0) >>> 0;
      this.drawTemplates[d + 3] = (obj.baseVertex ?? 0) >>> 0;
      this.drawTemplates[d + 4] = (obj.firstInstance ?? obj.instanceId ?? i) >>> 0;
    }
    return {
      boundsAndNormals: this.boundsAndNormals.subarray(0, count * 9),
      rolesAndGroups: this.rolesAndGroups.subarray(0, count * 2),
      drawTemplates: this.drawTemplates.subarray(0, count * 5),
    };
  }

  public getAllocatedCapacity(): number { return this.capacity; }

  public cullSync(objects: readonly StudioBg3dVisibilityObject[], options: StudioBg3dSyncCullOptions): StudioBg3dVisibilityCullResult {
    const kernel = options.kernel ?? getReadyScene3dWasmKernel();
    const backend = resolveStudioBg3dVisibilityBackend({ requestedBackend: options.requestedBackend ?? "auto", kernel });
    const packed = this.packObjects(objects);
    if (backend === "wasm64-bvh") {
      if (!kernel) {
        return emptyFailureResult("wasm64-bvh", "unavailable", "scene3d WASM 커널이 준비되지 않아 wasm64-bvh 컬링을 실행할 수 없습니다(자동 폴백 금지).", objects.length);
      }
      const res = kernel.cullFrustumCutawayAndPackIndirect({
        viewProj: options.viewProjectionMatrix, cameraPos: options.cameraPosition, targetPos: options.targetPosition,
        lodDistancesM: options.lodDistancesMeters ?? STUDIO_BG3D_DEFAULT_LOD_DISTANCES_M,
        cutawayOpacity: options.cutawayOpacity ?? 0, autoCutaway: options.autoCutaway !== false,
        ndcZeroToOne: options.ndcDepthZeroToOne ?? false,
        boundsAndNormals: packed.boundsAndNormals, rolesAndGroups: packed.rolesAndGroups, drawTemplates: packed.drawTemplates,
      });
      return {
        backend: "wasm64-bvh", wasmAddressBits: kernel.addressBits, status: "ok", failureReasonKo: null,
        totalObjects: objects.length, visibleDrawCount: res.visibleDrawCount, cutawayCount: res.cutawayCount,
        groupCount: res.groupCount, workgroupCountX: 0, visibility: res.visibility, opacity: res.opacity,
        lodTiers: res.lodTiers, indirectDraws: res.indirectDraws, groupSpans: res.groupSpans,
        gpuIndirectBuffer: null, gpuCompactedIdsBuffer: null, warmPipelineHit: false, pooledBuffersReused: 0,
        visibilityById: buildVisibilityMap(objects, res.visibility, res.opacity, res.lodTiers, options),
      };
    }
    return cullCutawayAndPackTsReference(objects, packed.boundsAndNormals, packed.rolesAndGroups, packed.drawTemplates, options);
  }

  public async cullAsync(objects: readonly StudioBg3dVisibilityObject[], options: StudioBg3dVisibilityCullOptions): Promise<StudioBg3dVisibilityCullResult> {
    const kernel = options.kernel ?? getReadyScene3dWasmKernel();
    const backend = resolveStudioBg3dVisibilityBackend({ requestedBackend: options.requestedBackend ?? "auto", device: options.device, kernel });
    if (backend === "webgpu-compute") {
      if (!hasComputeDevice(options.device)) {
        return emptyFailureResult("webgpu-compute", "unavailable", "WebGPU 컴퓨트 디바이스가 없어 webgpu-compute 컬링을 실행할 수 없습니다(자동 폴백 금지).", objects.length);
      }
      return dispatchWebGpuComputeCullStrict(options.device, objects, options);
    }
    return this.cullSync(objects, { ...options, requestedBackend: backend, kernel });
  }

  public buildSceneBvh(
    objects: readonly StudioBg3dVisibilityObject[],
    options: { readonly requestedBackend?: "wasm64-bvh" | "ts-reference" | "auto"; readonly kernel?: Scene3dWasmKernel | null } = {},
  ): StudioBg3dSceneBvhHandle {
    const count = objects.length;
    this.ensureCapacity(count);
    for (let i = 0; i < count; i += 1) {
      this.primAabbs.set([...objects[i]!.boundsMin, ...objects[i]!.boundsMax], i * 6);
    }
    const aabbs = this.primAabbs.slice(0, count * 6);
    const objectIds = objects.map((obj) => obj.id);
    const kernel = options.kernel ?? getReadyScene3dWasmKernel();
    const wantWasm = options.requestedBackend === "wasm64-bvh" || ((options.requestedBackend ?? "auto") === "auto" && kernel !== null);
    if (wantWasm) {
      if (!kernel) throw new Error("scene3d WASM 커널이 준비되지 않아 wasm64-bvh SAH BVH를 구축할 수 없습니다.");
      return { backend: "wasm64-bvh", wasmAddressBits: kernel.addressBits, bvh: kernel.buildFlatBvh3d(aabbs), objectIds, primAabbs: aabbs };
    }
    return { backend: "ts-reference", wasmAddressBits: null, bvh: buildFlatBvh3dTsReference(aabbs), objectIds, primAabbs: aabbs };
  }

  public raycastSceneBvh(
    handle: StudioBg3dSceneBvhHandle,
    rayOrigin: Vec3Tuple,
    rayDir: Vec3Tuple,
    options: { readonly tMin?: number; readonly tMax?: number; readonly maxHits?: number; readonly kernel?: Scene3dWasmKernel | null } = {},
  ): StudioBg3dSceneBvhRaycastResult {
    const tMin = options.tMin ?? 0, tMax = options.tMax ?? 1e5, maxHits = options.maxHits ?? Math.max(1, handle.objectIds.length);
    const kernel = options.kernel ?? getReadyScene3dWasmKernel();
    const toHits = (res: Scene3dBvhRaycastResult): StudioBg3dSceneBvhHit[] => {
      const out: StudioBg3dSceneBvhHit[] = [];
      for (let i = 0; i < res.hitCount; i += 1) {
        const idx = res.hitPrims[i]!;
        const id = handle.objectIds[idx];
        if (id !== undefined) out.push({ objectIndex: idx, objectId: id });
      }
      return out;
    };
    if (handle.backend === "wasm64-bvh") {
      if (!kernel) throw new Error("wasm64-bvh 핸들 레이캐스트에 필요한 scene3d WASM 커널이 해제되었습니다.");
      const res = kernel.raycastFlatBvh3d(handle.bvh, rayOrigin, rayDir, tMin, tMax, maxHits);
      return { backend: "wasm64-bvh", wasmAddressBits: kernel.addressBits, hitCount: res.hitCount, nodeCount: res.nodeCount, hitIndices: res.hitPrims, hits: toHits(res) };
    }
    const res = raycastFlatBvh3dTsReference(handle.bvh, rayOrigin, rayDir, tMin, tMax, maxHits);
    return { backend: "ts-reference", wasmAddressBits: null, hitCount: res.hitCount, nodeCount: res.nodeCount, hitIndices: res.hitPrims, hits: toHits(res) };
  }

  public cullSkpInstancedSceneSync(scene: StudioBg3dSkpInstancedScene, options: StudioBg3dSyncCullOptions): StudioBg3dVisibilityCullResult {
    return this.cullSync(extractStudioBg3dSkpVisibilityObjects(scene), options);
  }

  public cullSkpInstancedSceneAsync(scene: StudioBg3dSkpInstancedScene, options: StudioBg3dVisibilityCullOptions): Promise<StudioBg3dVisibilityCullResult> {
    return this.cullAsync(extractStudioBg3dSkpVisibilityObjects(scene), options);
  }

  public compactVisibleStreamCpu(visibilityFlags: Uint8Array | Uint32Array, instanceIds: Uint32Array, drawTemplate: StudioBg3dPrefixSumDrawTemplate): StudioBg3dPrefixSumCompactionCpuResult {
    return runStudioBg3dPrefixSumCompactionCpu({ visibilityFlags, instanceIds, drawTemplate });
  }

  public compactVisibleStreamWebGpu(
    device: GiGpuDeviceLike | StudioBg3dPrefixSumDeviceLike<GiGpuBufferLike> | null | undefined,
    visibilityFlags: Uint8Array | Uint32Array, instanceIds: Uint32Array, drawTemplate: StudioBg3dPrefixSumDrawTemplate,
    options: { readonly readback?: boolean; readonly useDevicePool?: boolean; readonly label?: string } = {},
  ): Promise<StudioBg3dPrefixSumCompactionWebGpuResult<GiGpuBufferLike>> {
    return dispatchStudioBg3dPrefixSumCompactionWebGpu<GiGpuBufferLike>({
      device: device ? asPrefixSumDevice(device) : null, visibilityFlags, instanceIds, drawTemplate,
      readback: options.readback, useDevicePool: options.useDevicePool, label: options.label,
    });
  }
}

export const createStudioBg3dGpuVisibilityCuller = (): StudioBg3dGpuVisibilityCuller => new StudioBg3dGpuVisibilityCuller();
export const cullStudioBg3dVisibilitySync = (objects: readonly StudioBg3dVisibilityObject[], options: StudioBg3dSyncCullOptions): StudioBg3dVisibilityCullResult =>
  new StudioBg3dGpuVisibilityCuller().cullSync(objects, options);
export const cullStudioBg3dVisibilityAsync = (objects: readonly StudioBg3dVisibilityObject[], options: StudioBg3dVisibilityCullOptions): Promise<StudioBg3dVisibilityCullResult> =>
  new StudioBg3dGpuVisibilityCuller().cullAsync(objects, options);
