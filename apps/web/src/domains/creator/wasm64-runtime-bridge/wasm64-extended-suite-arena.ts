/**
 * `studio-wasm64-extended-suite.wasm` 저수준 C-ABI 시그니처 검증 및
 * 0-누수 `wasm_alloc` / `try...finally wasm_free` 아레나 관리자.
 */

import { createWasmLinearMemoryViewCache } from "./wasm64-tile-scratch-pool";
import type { WasmDirtyRect } from "./wasm64-hotpath-types";
import type {
  FoleyFilterModeName,
  HalftonePatternCode,
  HalftonePatternName,
  LiquifyModeCode,
  LiquifyModeName,
  PsdColorModeName,
  RgbaColorInput,
  StageDepthRangeName,
  WasmExtendedArenaStats,
} from "./wasm64-extended-suite-types";

export interface RawExtendedSuiteExports {
  readonly memory: WebAssembly.Memory;
  readonly wasm_drawing_core_abi_version: () => number;
  readonly wasm_hotpath_capabilities: () => number;
  readonly wasm_extended_3d_capabilities: () => number;
  readonly wasm_atelier_stage_3d_capabilities: () => number;
  readonly wasm_extended_capabilities: () => number;
  readonly wasm_drawing_tools_pro_capabilities: () => number;
  readonly wasm_production_wave5_capabilities: () => number;
  readonly wasm_natural_media_qa_capabilities: () => number;
  readonly wasm_alloc: (byteLen: number) => number;
  readonly wasm_free: (ptr: number, byteLen: number) => void;
  readonly wasm_flood_fill_rgba: (
    rgbaPtr: number,
    boundaryMaskPtr: number,
    width: number,
    height: number,
    seedX: number,
    seedY: number,
    fillRgbaPacked: number,
    tolerance: number,
    gapClosingRadius: number,
    outDirtyRectPtr: number,
  ) => number;
  readonly wasm_magic_wand_mask: (
    rgbaPtr: number,
    boundaryMaskPtr: number,
    outMaskPtr: number,
    width: number,
    height: number,
    seedX: number,
    seedY: number,
    tolerance: number,
    gapClosingRadius: number,
    antiAlias: number,
    outDirtyRectPtr: number,
  ) => number;
  readonly wasm_extract_marching_ants_segments: (
    maskPtr: number,
    width: number,
    height: number,
    threshold: number,
    outSegmentsPtr: number,
    maxSegments: number,
  ) => number;
  readonly wasm_rgba_to_oklch_batch: (
    rgbaPtr: number,
    outOklchPtr: number,
    pixelCount: number,
  ) => number;
  readonly wasm_oklch_to_rgba_batch: (
    oklchPtr: number,
    outRgbaPtr: number,
    pixelCount: number,
  ) => number;
  readonly wasm_rgba_to_cmyk_batch: (
    rgbaPtr: number,
    outCmykPtr: number,
    pixelCount: number,
    gcrFactor: number,
  ) => number;
  readonly wasm_render_halftone_screentone: (
    srcRgbaPtr: number,
    outRgbaPtr: number,
    width: number,
    height: number,
    pattern: number,
    inkRgbaPacked: number,
    paperRgbaPacked: number,
    paramsPtr: number,
  ) => number;
  readonly wasm_liquify_displace_rgba: (
    srcRgbaPtr: number,
    dstRgbaPtr: number,
    width: number,
    height: number,
    mode: number,
    paramsPtr: number,
    outDirtyRectPtr: number,
  ) => number;
  readonly wasm_warp_mesh_rigid_mls: (
    verticesXyPtr: number,
    vertexCount: number,
    pinsPtr: number,
    pinCount: number,
    alpha: number,
    outVerticesXyPtr: number,
  ) => number;
  readonly wasm_vectorize_stroke_cubic: (
    pointsXypPtr: number,
    pointCount: number,
    rdpEpsilon: number,
    bezierErrorTolerance: number,
    outSegmentsPtr: number,
    maxSegments: number,
    outStatsPtr: number,
  ) => number;
  readonly wasm_parse_psd_header: (
    bytesPtr: number,
    byteLen: number,
    outMetaU64Ptr: number,
  ) => number;
  readonly wasm_encode_morton_2d_u32: (x: number, y: number) => number;
  readonly wasm_encode_morton_3d_u32: (x: number, y: number, z: number) => number;
  readonly wasm_skin_vrm_mesh_4bone_soa: (
    inPosXyzPtr: number,
    inNormXyzPtr: number,
    jointsPtr: number,
    weightsPtr: number,
    boneMatricesPtr: number,
    outPosXyzPtr: number,
    outNormXyzPtr: number,
    vertexCount: number,
    boneCount: number,
  ) => number;
  readonly wasm_extract_lt_lineart_from_gbuffer: (
    normalXyzPtr: number,
    depthPtr: number,
    outAlphaPtr: number,
    width: number,
    height: number,
    paramsPtr: number,
  ) => number;
  readonly wasm_cull_stage_frustum_hiz: (
    viewProjPtr: number,
    cameraAndLodPtr: number,
    aabbsPtr: number,
    objectCount: number,
    outVisibleIndicesPtr: number,
    outVisibleLodsPtr: number,
    outStatsPtr: number,
  ) => number;
  readonly wasm_resolve_stage_sphere_overlaps: (
    spheresPtr: number,
    sphereCount: number,
    cellSize: number,
    iterations: number,
    relaxation: number,
  ) => number;
  readonly wasm_evaluate_stage_acoustics_and_lighting: (
    listenerPtr: number,
    sourcesPtr: number,
    lightsPtr: number,
    samplesPtr: number,
    sourceCount: number,
    lightCount: number,
    sampleCount: number,
    outAudioPtr: number,
    outLightingPtr: number,
  ) => number;
  readonly wasm_solve_crowd_avatars_batch_3d: (
    avatarCount: number,
    crowdSpheresPtr: number,
    crowdStepParamsPtr: number,
    twoBoneParamsPtr: number,
    twoBoneOutPtr: number,
    spineJointsXyzPtr: number,
    spineJointCount: number,
    spineTargetsXyzPtr: number,
    spineMaxIterations: number,
    spineParamsPtr: number,
    flags: number,
    outSummaryPtr: number,
  ) => number;
  readonly wasm_step_verlet_spring_chains_soa: (
    posXyzPtr: number,
    prevXyzPtr: number,
    invMassPtr: number,
    restLenPtr: number,
    collidersPtr: number,
    particleCount: number,
    colliderCount: number,
    iterations: number,
    paramsPtr: number,
  ) => number;
  readonly wasm_solve_finger_fabrik_chain: (
    jointsXyzPtr: number,
    boneLengthsPtr: number,
    targetXyzPtr: number,
    maxIterations: number,
    paramsPtr: number,
  ) => number;
  readonly wasm_render_foley_biquad_block: (
    monoInPtr: number,
    outLeftPtr: number,
    outRightPtr: number,
    statePtr: number,
    frameCount: number,
    filterMode: number,
    paramsPtr: number,
  ) => number;
  readonly wasm_smudge_stroke_rgba: (
    rgbaPtr: number,
    width: number,
    height: number,
    pointsXyPtr: number,
    pointCount: number,
    fingerRgbaPacked: number,
    paramsPtr: number,
  ) => number;
  readonly wasm_dodge_burn_stroke_rgba: (
    rgbaPtr: number,
    width: number,
    height: number,
    pointsXyPtr: number,
    pointCount: number,
    mode: number,
    tonalRange: number,
    protectTones: number,
    paramsPtr: number,
  ) => number;
  readonly wasm_heal_clone_dabs_rgba: (
    srcRgbaPtr: number,
    srcWidth: number,
    srcHeight: number,
    dstRgbaPtr: number,
    dstWidth: number,
    dstHeight: number,
    dabsPtr: number,
    dabCount: number,
    radiusPx: number,
    hardness: number,
    opacity: number,
    flags: number,
  ) => number;
  readonly wasm_liquify_field_rgba: (
    srcRgbaPtr: number,
    dstRgbaPtr: number,
    bufWidth: number,
    bufHeight: number,
    dxPtr: number,
    dyPtr: number,
    specI32Ptr: number,
  ) => number;
  readonly wasm_scan_flood_region_mask: (
    rgbaPtr: number,
    outMaskPtr: number,
    width: number,
    height: number,
    startX: number,
    startY: number,
    tolerance: number,
  ) => number;
  readonly wasm_apply_raster_adjustment_rgba: (
    rgbaPtr: number,
    width: number,
    height: number,
    kind: number,
    paramsPtr: number,
  ) => number;
  readonly wasm_apply_cube_lut_3d_rgba: (
    rgbaPtr: number,
    width: number,
    height: number,
    lutPtr: number,
    lutSize: number,
    bgrOrder: number,
  ) => number;
  readonly wasm_stabilize_stroke_samples: (
    samplesXytF64Ptr: number,
    sampleCount: number,
    mode: number,
    strength: number,
    outXyF64Ptr: number,
  ) => number;
  readonly wasm_delaunay_triangulate_2d: (
    pointsXyF64Ptr: number,
    pointCount: number,
    outTrianglesU32Ptr: number,
    maxTriangles: number,
  ) => number;
  readonly wasm_virtual_space_sim_capabilities: () => number;
  readonly wasm_step_office2d_physics_soa: (
    bodiesPtr: number,
    bodyCount: number,
    wallsPtr: number,
    wallCount: number,
    paramsPtr: number,
    paramsLen: number,
    collidedWallFlagsPtr: number,
    collidedWallFlagsLen: number,
    pushedPropFlagsPtr: number,
    pushedPropFlagsLen: number,
    outStatsPtr: number,
    outStatsLen: number,
  ) => number;
  readonly wasm_eval_spatial_audio_occlusion_2d: (
    peersInPtr: number,
    peerCount: number,
    wallsPtr: number,
    wallCount: number,
    paramsPtr: number,
    paramsLen: number,
    outAudioPtr: number,
    outAudioLen: number,
  ) => number;
  readonly wasm_step_virtual_space_npc_steering: (
    npcsPtr: number,
    npcCount: number,
    obstaclesPtr: number,
    obstacleCount: number,
    paramsPtr: number,
    paramsLen: number,
  ) => number;
  readonly wasm_solve_multi_actor_stage_aabb_3d: (
    actorsPtr: number,
    actorCount: number,
    propsPtr: number,
    propCount: number,
    snapGround: number,
    maxIterations: number,
    outStatsPtr: number,
    outStatsLen: number,
  ) => number;
  readonly wasm_solve_two_bone_ik_3d: (
    paramsPtr: number,
    flags: number,
    outResultPtr: number,
  ) => number;
  readonly wasm_solve_ccd_spine_ik_3d: (
    jointsXyzPtr: number,
    jointCount: number,
    targetXyzPtr: number,
    maxIterations: number,
    flags: number,
    paramsPtr: number,
  ) => number;
  readonly wasm_alloc_slab: (byteLen: number, align?: number) => number;
  readonly wasm_reset_slab_arena: () => number;
  readonly wasm_slab_arena_used_bytes: () => number;
  readonly wasm_batch_bone_transform_obb_3d: (
    transformsPtr: number,
    halfExtentsPtr: number,
    count: number,
    snapGround: number,
    outMatsPtr: number,
    outOverlapFlagsPtr: number,
  ) => number;
  readonly wasm_interpolate_stroke_path_2d: (
    ctrlXyPtr: number,
    pointCount: number,
    subdivPerSeg: number,
    outXyPtr: number,
    outLen: number,
  ) => number;
  readonly wasm_spatial_hash_hit_test_2d: (
    pointsXyPtr: number,
    pointCount: number,
    qx: number,
    qy: number,
    radius: number,
    cellSize: number,
    outIndicesPtr: number,
    maxOut: number,
  ) => number;
}

const REQUIRED_EXTENDED_FUNCTIONS: readonly (keyof RawExtendedSuiteExports)[] = Object.freeze([
  "wasm_drawing_core_abi_version",
  "wasm_hotpath_capabilities",
  "wasm_extended_3d_capabilities",
  "wasm_atelier_stage_3d_capabilities",
  "wasm_extended_capabilities",
  "wasm_drawing_tools_pro_capabilities",
  "wasm_production_wave5_capabilities",
  "wasm_natural_media_qa_capabilities",
  "wasm_alloc",
  "wasm_free",
  "wasm_flood_fill_rgba",
  "wasm_magic_wand_mask",
  "wasm_extract_marching_ants_segments",
  "wasm_rgba_to_oklch_batch",
  "wasm_oklch_to_rgba_batch",
  "wasm_rgba_to_cmyk_batch",
  "wasm_render_halftone_screentone",
  "wasm_liquify_displace_rgba",
  "wasm_warp_mesh_rigid_mls",
  "wasm_vectorize_stroke_cubic",
  "wasm_parse_psd_header",
  "wasm_encode_morton_2d_u32",
  "wasm_encode_morton_3d_u32",
  "wasm_skin_vrm_mesh_4bone_soa",
  "wasm_extract_lt_lineart_from_gbuffer",
  "wasm_cull_stage_frustum_hiz",
  "wasm_resolve_stage_sphere_overlaps",
  "wasm_evaluate_stage_acoustics_and_lighting",
  "wasm_solve_crowd_avatars_batch_3d",
  "wasm_step_verlet_spring_chains_soa",
  "wasm_solve_finger_fabrik_chain",
  "wasm_render_foley_biquad_block",
  "wasm_smudge_stroke_rgba",
  "wasm_dodge_burn_stroke_rgba",
  "wasm_heal_clone_dabs_rgba",
  "wasm_liquify_field_rgba",
  "wasm_scan_flood_region_mask",
  "wasm_apply_raster_adjustment_rgba",
  "wasm_apply_cube_lut_3d_rgba",
  "wasm_stabilize_stroke_samples",
  "wasm_delaunay_triangulate_2d",
  "wasm_virtual_space_sim_capabilities",
  "wasm_step_office2d_physics_soa",
  "wasm_eval_spatial_audio_occlusion_2d",
  "wasm_step_virtual_space_npc_steering",
  "wasm_solve_multi_actor_stage_aabb_3d",
  "wasm_solve_two_bone_ik_3d",
  "wasm_solve_ccd_spine_ik_3d",
  "wasm_alloc_slab",
  "wasm_reset_slab_arena",
  "wasm_slab_arena_used_bytes",
  "wasm_batch_bone_transform_obb_3d",
  "wasm_interpolate_stroke_path_2d",
  "wasm_spatial_hash_hit_test_2d",
]);

export function isExtendedSuiteExports(
  exportsObj: WebAssembly.Exports,
): exportsObj is WebAssembly.Exports & RawExtendedSuiteExports {
  if (!(exportsObj.memory instanceof WebAssembly.Memory)) return false;
  for (const name of REQUIRED_EXTENDED_FUNCTIONS) {
    if (typeof exportsObj[name] !== "function") return false;
  }
  return true;
}

export function packRgbaInput(color: RgbaColorInput): number {
  if (typeof color === "number") return color >>> 0;
  return (
    ((color[0] & 0xff) |
      ((color[1] & 0xff) << 8) |
      ((color[2] & 0xff) << 16) |
      ((color[3] & 0xff) << 24)) >>>
    0
  );
}

export function assertFfiOk(rc: number, fnName: string): number {
  if (rc < 0) {
    throw new Error(`${fnName} C-ABI 오류 코드: ${rc}`);
  }
  return rc;
}

export function resolveHalftonePattern(
  pattern: HalftonePatternName | HalftonePatternCode,
): HalftonePatternCode {
  if (typeof pattern === "number") return pattern;
  switch (pattern) {
    case "dot":
      return 0;
    case "line":
      return 1;
    case "crosshatch":
      return 2;
    case "diamond":
      return 3;
  }
}

export function resolveLiquifyMode(mode: LiquifyModeName | LiquifyModeCode): LiquifyModeCode {
  if (typeof mode === "number") return mode;
  switch (mode) {
    case "push":
      return 0;
    case "bloat":
      return 1;
    case "pinch":
      return 2;
    case "twirl-cw":
      return 3;
    case "twirl-ccw":
      return 4;
  }
}

export function resolveDepthRangeCode(range?: StageDepthRangeName | 0 | 1): 0 | 1 {
  return range === 1 || range === "zero-to-one" ? 1 : 0;
}

export function resolveFoleyModeCode(mode?: FoleyFilterModeName | 0 | 1): 0 | 1 {
  return mode === 1 || mode === "bandpass" ? 1 : 0;
}

export function resolvePsdColorModeName(code: number): PsdColorModeName {
  switch (code) {
    case 0:
      return "bitmap";
    case 1:
      return "grayscale";
    case 2:
      return "indexed";
    case 3:
      return "rgb";
    case 4:
      return "cmyk";
    case 7:
      return "multichannel";
    case 8:
      return "duotone";
    case 9:
      return "lab";
    default:
      return "unknown";
  }
}

export interface ScopedWasmArena {
  readonly allocBytes: (byteLen: number) => number;
  readonly copyU8: (src: Uint8Array | Uint8ClampedArray) => number;
  readonly zeroU8: (len: number) => number;
  readonly copyU16: (src: Uint16Array) => number;
  readonly copyI32: (src: Int32Array | readonly number[]) => number;
  readonly zeroU32: (count: number) => number;
  readonly zeroU64: (count: number) => number;
  readonly copyF32: (src: Float32Array | readonly number[]) => number;
  readonly zeroF32: (count: number) => number;
  readonly copyF64: (src: Float64Array | readonly number[]) => number;
  readonly zeroF64: (count: number) => number;
  readonly readU8: (ptr: number, len: number) => Uint8Array;
  readonly readU32: (ptr: number, count: number) => Uint32Array;
  readonly readU64: (ptr: number, count: number) => BigUint64Array;
  readonly readF32: (ptr: number, count: number) => Float32Array;
  readonly readF64: (ptr: number, count: number) => Float64Array;
  readonly readDirtyRect: (ptr: number) => WasmDirtyRect;
}

export interface ExtendedSuiteArenaManager {
  readonly assertActive: () => void;
  readonly withArena: <T>(fn: (arena: ScopedWasmArena) => T) => T;
  readonly getStats: () => WasmExtendedArenaStats;
  readonly isDisposed: () => boolean;
  readonly dispose: () => void;
}

export function createExtendedSuiteArenaManager(
  e: RawExtendedSuiteExports,
): ExtendedSuiteArenaManager {
  let disposed = false;
  let activeAllocations = 0;
  let totalAllocations = 0;
  let totalFrees = 0;
  let liveAllocatedBytes = 0;
  let peakAllocatedBytes = 0;
  const viewCache = createWasmLinearMemoryViewCache(e.memory);

  const assertActive = (): void => {
    if (disposed) {
      throw new Error("확장 Wasm 스위트 런타임이 이미 해제됐어요");
    }
  };

  const withArena = <T>(fn: (arena: ScopedWasmArena) => T): T => {
    assertActive();
    const allocs: [number, number][] = [];

    const allocBytes = (byteLen: number): number => {
      if (byteLen <= 0) return 0;
      if (!Number.isSafeInteger(byteLen) || byteLen > 0x4000_0000) {
        throw new RangeError(`유효하지 않은 Wasm 선형 메모리 할당 크기예요 (${byteLen} B)`);
      }
      const rawPtr = e.wasm_alloc(byteLen);
      if (rawPtr === 0) {
        throw new Error(`Wasm 확장 스위트 선형 메모리 할당 실패 (${byteLen} B)`);
      }
      const ptr = Number.isInteger(rawPtr) && rawPtr < 0 ? rawPtr >>> 0 : rawPtr;
      allocs.push([ptr, byteLen]);
      activeAllocations += 1;
      totalAllocations += 1;
      liveAllocatedBytes += byteLen;
      if (liveAllocatedBytes > peakAllocatedBytes) {
        peakAllocatedBytes = liveAllocatedBytes;
      }
      return ptr;
    };

    const arena: ScopedWasmArena = {
      allocBytes,
      copyU8: (src) => {
        if (src.length === 0) return 0;
        const ptr = allocBytes(src.length);
        viewCache.getU8().set(src, ptr);
        return ptr;
      },
      zeroU8: (len) => {
        if (len <= 0) return 0;
        return allocBytes(len);
      },
      copyU16: (src) => {
        if (src.length === 0) return 0;
        const ptr = allocBytes(src.length * 2);
        new Uint16Array(e.memory.buffer, ptr, src.length).set(src);
        return ptr;
      },
      copyI32: (src) => {
        if (src.length === 0) return 0;
        const ptr = allocBytes(src.length * 4);
        new Int32Array(e.memory.buffer, ptr, src.length).set(src);
        return ptr;
      },
      zeroU32: (count) => {
        if (count <= 0) return 0;
        return allocBytes(count * 4);
      },
      zeroU64: (count) => {
        if (count <= 0) return 0;
        return allocBytes(count * 8);
      },
      copyF32: (src) => {
        if (src.length === 0) return 0;
        const ptr = allocBytes(src.length * 4);
        viewCache.getF32().set(src, ptr / 4);
        return ptr;
      },
      zeroF32: (count) => {
        if (count <= 0) return 0;
        return allocBytes(count * 4);
      },
      copyF64: (src) => {
        if (src.length === 0) return 0;
        const ptr = allocBytes(src.length * 8);
        new Float64Array(e.memory.buffer, ptr, src.length).set(src);
        return ptr;
      },
      zeroF64: (count) => {
        if (count <= 0) return 0;
        return allocBytes(count * 8);
      },
      readU8: (ptr, len) =>
        len <= 0 || ptr === 0 ? new Uint8Array(0) : viewCache.getU8().slice(ptr, ptr + len),
      readU32: (ptr, count) =>
        count <= 0 || ptr === 0
          ? new Uint32Array(0)
          : viewCache.getU32().slice(ptr / 4, ptr / 4 + count),
      readU64: (ptr, count) =>
        count <= 0 || ptr === 0
          ? new BigUint64Array(0)
          : new BigUint64Array(new BigUint64Array(e.memory.buffer, ptr, count)),
      readF32: (ptr, count) =>
        count <= 0 || ptr === 0
          ? new Float32Array(0)
          : viewCache.getF32().slice(ptr / 4, ptr / 4 + count),
      readF64: (ptr, count) =>
        count <= 0 || ptr === 0
          ? new Float64Array(0)
          : new Float64Array(new Float64Array(e.memory.buffer, ptr, count)),
      readDirtyRect: (ptr) => {
        const view = viewCache.getU32();
        const base = ptr / 4;
        return {
          x: view[base] ?? 0,
          y: view[base + 1] ?? 0,
          width: view[base + 2] ?? 0,
          height: view[base + 3] ?? 0,
        };
      },
    };

    let freeError: unknown = undefined;
    let out!: T;
    try {
      out = fn(arena);
      if (out !== null && (typeof out === "object" || typeof out === "function") && "then" in out) {
        throw new TypeError(
          "동기 withArena에 비동기(Promise) 콜백은 허용되지 않아요 (조기 해제로 인한 Use-After-Free 방지)",
        );
      }
    } finally {
      while (allocs.length > 0) {
        const entry = allocs.pop();
        if (!entry) continue;
        activeAllocations -= 1;
        totalFrees += 1;
        liveAllocatedBytes -= entry[1];
        try {
          e.wasm_free(entry[0], entry[1]);
        } catch (err) {
          if (freeError === undefined) freeError = err;
        }
      }
    }
    if (freeError !== undefined) {
      throw freeError;
    }
    return out;
  };

  return {
    assertActive,
    withArena,
    getStats: () => ({
      activeAllocations,
      totalAllocations,
      totalFrees,
      liveAllocatedBytes,
      peakAllocatedBytes,
    }),
    isDisposed: () => disposed,
    dispose: () => {
      disposed = true;
    },
  };
}
