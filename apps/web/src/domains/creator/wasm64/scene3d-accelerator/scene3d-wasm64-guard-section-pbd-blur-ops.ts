/**
 * `studio-wasm64-scene3d-kernels` 신규 Tier-A 3종 커널 TS 브리지:
 * - Export #61 `wasm_scene3d_vrm_guard_garment_capsule_clipping_f32` (VRM 의상-신체 캡슐 관통 탐지 · 2mm Push-Out)
 * - Export #62 `wasm_scene3d_section_plane_clip_and_intersect_f64` (3D 배경 단면 평면 AABB 엡실론 · 교차선 · 클리핑)
 * - Export #63 `wasm_scene3d_selective_gaussian_bilateral_rgba` (선화 보존 선택적 가우시안 양방향 RGBA 필터)
 *
 * 모든 선형 메모리 할당을 입력 복사보다 선행하고 호출 뒤 `raw.memory.buffer`를 재조회해
 * `memory.grow` detach에 안전하며, 미로딩·해제·오류 시 `null`을 반환해 JS 정본으로 안전 폴백한다.
 */

import {
  getReadyScene3dWasmKernel,
  type Scene3dRawWasmFn,
  type Scene3dWasmKernel,
  type Scene3dWasmRawAccess,
} from "./scene3d-wasm64-loader";

export const SCENE3D_VRM_GUARD_GARMENT_CAPSULE_CLIPPING_EXPORT_NAME =
  "wasm_scene3d_vrm_guard_garment_capsule_clipping_f32";
export const SCENE3D_SECTION_PLANE_CLIP_AND_INTERSECT_EXPORT_NAME =
  "wasm_scene3d_section_plane_clip_and_intersect_f64";
export const SCENE3D_SELECTIVE_GAUSSIAN_BLUR_EXPORT_NAME =
  "wasm_scene3d_selective_gaussian_bilateral_rgba";

export const SECTION_FLAG_COMPUTE_EPSILON = 1 << 0;
export const SECTION_FLAG_INTERSECT = 1 << 1;
export const SECTION_FLAG_CLIP_KEPT = 1 << 2;

const SLAB_LIMIT_BYTES = 32 * 1024 * 1024;
const FFI_ERR_INVALID_PARAMETER = -3;
const FFI_ERR_BUDGET_EXCEEDED = -6;
const VRM_GUARD_CAPSULE_F64_STRIDE = 7;
const VRM_GUARD_CAP_METRIC_STRIDE = 2;
const VRM_GUARD_SUMMARY_U32_LEN = 3;
const SECTION_PLANE_F64_LEN = 12;
const SECTION_STATS_U32_LEN = 2;
const SELECTIVE_BLUR_MAX_RADIUS = 10;
const SELECTIVE_BLUR_META_U32_LEN = 5;

type WasmPtr = number | bigint;

interface ScratchScope {
  readonly raw: Scene3dWasmRawAccess;
  readonly nullPtr: WasmPtr;
  readonly alloc: (bytes: number, align?: number) => WasmPtr;
  readonly callI32: (...args: WasmPtr[]) => number;
}

function withScratch<T>(
  exportName: string,
  kernelOverride: Scene3dWasmKernel | null | undefined,
  body: (s: ScratchScope) => T | null,
): T | null {
  const kernel = kernelOverride ?? getReadyScene3dWasmKernel();
  if (!kernel) return null;
  const raw = kernel.getRawAccess();
  if (raw.isDisposed()) return null;
  const fn = raw.exports[exportName];
  if (typeof fn !== "function") return null;
  const rawFn = fn as Scene3dRawWasmFn;

  const heapFallback: Array<{ readonly ptr: WasmPtr; readonly bytes: number; readonly align: number }> = [];
  let slabUsed = false;
  const alloc = (bytesLen: number, align = 16): WasmPtr => {
    if (bytesLen <= 0) return raw.nullPtr;
    const effAlign = Math.max(16, align);
    if (bytesLen <= SLAB_LIMIT_BYTES) {
      const p = raw.allocSlab(bytesLen, effAlign);
      if (raw.toOffset(p) !== 0) {
        slabUsed = true;
        return p;
      }
    }
    const p = raw.alloc(bytesLen, effAlign);
    if (raw.toOffset(p) === 0) throw new Error(`scene3d WASM 할당 실패(${bytesLen} B)`);
    heapFallback.push({ ptr: p, bytes: bytesLen, align: effAlign });
    return p;
  };

  try {
    return body({
      raw,
      nullPtr: raw.nullPtr,
      alloc,
      callI32: (...args) => Number(rawFn(...args)),
    });
  } catch {
    return null;
  } finally {
    if (slabUsed) raw.resetSlab();
    for (const item of heapFallback) raw.free(item.ptr, item.bytes, item.align);
  }
}

/* ── Export #61: VRM 의상-신체 캡슐 관통 탐지 · 2mm Push-Out ───────────── */

export interface WasmVrmGuardCapsuleInput {
  readonly id: string;
  readonly bone: string;
  readonly start: readonly [number, number, number];
  readonly end: readonly [number, number, number];
  readonly radius: number;
}

export interface WasmVrmGuardCapsuleHitStat {
  readonly capsuleId: string;
  readonly bone: string;
  readonly affectedVertexCount: number;
  readonly maxPenetrationM: number;
  readonly maxPushM: number;
}

export interface WasmVrmGuardGarmentResult {
  readonly positions: Float32Array;
  readonly penetratedVertexCount: number;
  readonly pushedVertexCount: number;
  readonly remainingPenetrationCount: number;
  readonly maxPenetrationDepthM: number;
  readonly capsuleStats: readonly WasmVrmGuardCapsuleHitStat[];
}

/** VRM 의상-신체 바운딩 캡슐 관통 탐지 · 2mm Push-Out WASM64/WASM32 SIMD128 브리지(0-ULP 동등). */
export function tryWasmVrmGuardGarmentCapsuleClipping(
  garmentPositions: Float32Array,
  bodyCapsules: readonly WasmVrmGuardCapsuleInput[],
  pushOutOffsetM: number,
  maxIterations: number,
  garmentNormals?: Float32Array,
  kernelOverride?: Scene3dWasmKernel | null,
): WasmVrmGuardGarmentResult | null {
  const vertexCount = Math.floor(garmentPositions.length / 3);
  const capCount = bodyCapsules.length;
  if (
    vertexCount <= 0
    || capCount <= 0
    || !Number.isFinite(pushOutOffsetM) || pushOutOffsetM < 0
    || !Number.isInteger(maxIterations) || maxIterations < 1 || maxIterations > 8
  ) {
    return null;
  }

  const seenIds = new Set<string>();
  for (let i = 0; i < capCount; i += 1) {
    const cap = bodyCapsules[i]!;
    if (!Number.isFinite(cap.radius) || cap.radius <= 0) continue;
    // 중복 캡슐 ID는 JS Map 병합 의미론 보존을 위해 폴백한다.
    if (seenIds.has(cap.id)) return null;
    seenIds.add(cap.id);
  }

  const posLen = vertexCount * 3;
  const nrmVerts = garmentNormals ? Math.min(vertexCount, Math.floor(garmentNormals.length / 3)) : 0;
  const nrmLen = nrmVerts * 3;

  return withScratch(SCENE3D_VRM_GUARD_GARMENT_CAPSULE_CLIPPING_EXPORT_NAME, kernelOverride, (s) => {
    const inPosPtr = s.alloc(posLen * 4, 16);
    const nrmPtr = nrmLen > 0 ? s.alloc(nrmLen * 4, 16) : s.nullPtr;
    const capPtr = s.alloc(capCount * VRM_GUARD_CAPSULE_F64_STRIDE * 8, 16);
    const outPosPtr = s.alloc(posLen * 4, 16);
    const outCntPtr = s.alloc(capCount * 4, 16);
    const outOrdPtr = s.alloc(capCount * 4, 16);
    const outMetPtr = s.alloc(capCount * VRM_GUARD_CAP_METRIC_STRIDE * 8, 16);
    const outSumPtr = s.alloc(VRM_GUARD_SUMMARY_U32_LEN * 4, 16);
    const outMaxPtr = s.alloc(8, 16);

    const buf = s.raw.memory.buffer;
    new Float32Array(buf, s.raw.toOffset(inPosPtr), posLen).set(
      garmentPositions.length === posLen ? garmentPositions : garmentPositions.subarray(0, posLen),
    );
    if (nrmLen > 0 && garmentNormals) {
      new Float32Array(buf, s.raw.toOffset(nrmPtr), nrmLen).set(
        garmentNormals.length === nrmLen ? garmentNormals : garmentNormals.subarray(0, nrmLen),
      );
    }
    const capsF64 = new Float64Array(buf, s.raw.toOffset(capPtr), capCount * VRM_GUARD_CAPSULE_F64_STRIDE);
    for (let i = 0; i < capCount; i += 1) {
      const c = bodyCapsules[i]!;
      const o = i * VRM_GUARD_CAPSULE_F64_STRIDE;
      capsF64[o] = c.start[0];
      capsF64[o + 1] = c.start[1];
      capsF64[o + 2] = c.start[2];
      capsF64[o + 3] = c.end[0];
      capsF64[o + 4] = c.end[1];
      capsF64[o + 5] = c.end[2];
      capsF64[o + 6] = c.radius;
    }

    const rc = s.callI32(
      inPosPtr,
      vertexCount >>> 0,
      nrmPtr,
      nrmVerts >>> 0,
      capPtr,
      capCount >>> 0,
      pushOutOffsetM,
      maxIterations >>> 0,
      outPosPtr,
      outCntPtr,
      outOrdPtr,
      outMetPtr,
      outSumPtr,
      outMaxPtr,
    );
    if (rc < 0) return null;

    const outBuf = s.raw.memory.buffer;
    const positions = new Float32Array(garmentPositions.length);
    positions.set(new Float32Array(outBuf, s.raw.toOffset(outPosPtr), posLen), 0);
    if (garmentPositions.length > posLen) {
      positions.set(garmentPositions.subarray(posLen), posLen);
    }
    const counts = new Uint32Array(outBuf, s.raw.toOffset(outCntPtr), capCount);
    const orders = new Uint32Array(outBuf, s.raw.toOffset(outOrdPtr), capCount);
    const metrics = new Float64Array(outBuf, s.raw.toOffset(outMetPtr), capCount * VRM_GUARD_CAP_METRIC_STRIDE);
    const summary = new Uint32Array(outBuf, s.raw.toOffset(outSumPtr), VRM_GUARD_SUMMARY_U32_LEN);
    const maxPenetrationDepthM = new Float64Array(outBuf, s.raw.toOffset(outMaxPtr), 1)[0]!;

    const hits: Array<{ order: number; stat: WasmVrmGuardCapsuleHitStat }> = [];
    for (let i = 0; i < capCount; i += 1) {
      const order = orders[i]!;
      if (order === 0) continue;
      const cap = bodyCapsules[i]!;
      const mOff = i * VRM_GUARD_CAP_METRIC_STRIDE;
      hits.push({
        order,
        stat: {
          capsuleId: cap.id,
          bone: cap.bone,
          affectedVertexCount: counts[i]!,
          maxPenetrationM: metrics[mOff]!,
          maxPushM: metrics[mOff + 1]!,
        },
      });
    }
    hits.sort((a, b) => a.order - b.order);

    return {
      positions,
      penetratedVertexCount: summary[0]!,
      pushedVertexCount: summary[1]!,
      remainingPenetrationCount: summary[2]!,
      maxPenetrationDepthM,
      capsuleStats: hits.map((entry) => entry.stat),
    };
  });
}

/* ── Export #62: 3D 배경 단면 평면 AABB 엡실론 · 교차선 · 클리핑 ───────── */

export interface WasmSectionPlaneInput {
  readonly origin: readonly [number, number, number];
  readonly normal: readonly [number, number, number];
  readonly u: readonly [number, number, number];
  readonly v: readonly [number, number, number];
}

export interface WasmSectionSegment {
  readonly a: [number, number];
  readonly b: [number, number];
  readonly coplanarSide?: 1 | -1;
}

export type WasmSectionPlaneOutcome =
  | {
    readonly status: "ok";
    readonly epsilon: number;
    readonly segments: WasmSectionSegment[];
    readonly keptPositions: Float32Array;
    readonly keptTriangleCount: number;
  }
  | { readonly status: "world-limit-error" }
  | { readonly status: "segment-limit-error" };

/** 3D 배경 단면 평면 AABB 엡실론 · 교차선 추출 · 반공간 클리핑 WASM64/WASM32 SIMD128 브리지(0-ULP 동등). */
export function tryWasmSectionPlaneClipAndIntersect(
  triangles: Float64Array,
  plane: WasmSectionPlaneInput | null,
  worldLimit: number,
  overrideEpsilon: number,
  flags: number,
  maxSegments: number,
  kernelOverride?: Scene3dWasmKernel | null,
): WasmSectionPlaneOutcome | null {
  if (
    triangles.length % 9 !== 0
    || !Number.isInteger(flags) || flags < 0 || flags > 7
    || !Number.isFinite(worldLimit) || worldLimit <= 0
    || !Number.isInteger(maxSegments) || maxSegments < 0
  ) {
    return null;
  }
  const doEps = (flags & SECTION_FLAG_COMPUTE_EPSILON) !== 0;
  const doInt = (flags & SECTION_FLAG_INTERSECT) !== 0;
  const doClip = (flags & SECTION_FLAG_CLIP_KEPT) !== 0;
  if (!doEps && (!Number.isFinite(overrideEpsilon) || overrideEpsilon < 0)) return null;

  let planeValues: number[] | null = null;
  if (doInt || doClip) {
    if (!plane) return null;
    planeValues = [
      plane.origin[0], plane.origin[1], plane.origin[2],
      plane.normal[0], plane.normal[1], plane.normal[2],
      plane.u[0], plane.u[1], plane.u[2],
      plane.v[0], plane.v[1], plane.v[2],
    ];
    for (let i = 0; i < SECTION_PLANE_F64_LEN; i += 1) {
      if (!Number.isFinite(planeValues[i]!)) return null;
    }
  }

  const triCount = triangles.length / 9;
  return withScratch(SCENE3D_SECTION_PLANE_CLIP_AND_INTERSECT_EXPORT_NAME, kernelOverride, (s) => {
    const triPtr = triCount > 0 ? s.alloc(triangles.length * 8, 16) : s.nullPtr;
    const plnPtr = planeValues ? s.alloc(SECTION_PLANE_F64_LEN * 8, 16) : s.nullPtr;
    const segPtr = doInt && maxSegments > 0 ? s.alloc(maxSegments * 4 * 8, 16) : s.nullPtr;
    const copPtr = doInt && maxSegments > 0 ? s.alloc(maxSegments, 16) : s.nullPtr;
    const keptPtr = doClip && triCount > 0 ? s.alloc(triCount * 18 * 4, 16) : s.nullPtr;
    const statsPtr = s.alloc(SECTION_STATS_U32_LEN * 4, 16);
    const epsPtr = s.alloc(8, 16);

    const buf = s.raw.memory.buffer;
    if (triCount > 0) {
      new Float64Array(buf, s.raw.toOffset(triPtr), triangles.length).set(triangles);
    }
    if (planeValues) {
      new Float64Array(buf, s.raw.toOffset(plnPtr), SECTION_PLANE_F64_LEN).set(planeValues);
    }

    const rc = s.callI32(
      triPtr,
      triCount >>> 0,
      plnPtr,
      worldLimit,
      overrideEpsilon,
      flags >>> 0,
      maxSegments >>> 0,
      segPtr,
      copPtr,
      keptPtr,
      statsPtr,
      epsPtr,
    );
    if (rc < 0) {
      if (rc === FFI_ERR_INVALID_PARAMETER && doEps) return { status: "world-limit-error" };
      if (rc === FFI_ERR_BUDGET_EXCEEDED && doInt) return { status: "segment-limit-error" };
      return null;
    }

    const outBuf = s.raw.memory.buffer;
    const stats = new Uint32Array(outBuf, s.raw.toOffset(statsPtr), SECTION_STATS_U32_LEN);
    const segCount = stats[0]!;
    const keptTriangleCount = stats[1]!;
    const epsilon = new Float64Array(outBuf, s.raw.toOffset(epsPtr), 1)[0]!;

    const segments: WasmSectionSegment[] = [];
    if (doInt && segCount > 0) {
      const segView = new Float64Array(outBuf, s.raw.toOffset(segPtr), segCount * 4);
      const copView = new Int8Array(outBuf, s.raw.toOffset(copPtr), segCount);
      for (let i = 0; i < segCount; i += 1) {
        const o = i * 4;
        const cop = copView[i]!;
        if (cop === 1 || cop === -1) {
          segments.push({ a: [segView[o]!, segView[o + 1]!], b: [segView[o + 2]!, segView[o + 3]!], coplanarSide: cop });
        } else {
          segments.push({ a: [segView[o]!, segView[o + 1]!], b: [segView[o + 2]!, segView[o + 3]!] });
        }
      }
    }

    const keptPositions = doClip && keptTriangleCount > 0
      ? new Float32Array(outBuf, s.raw.toOffset(keptPtr), keptTriangleCount * 9).slice()
      : new Float32Array(0);

    return { status: "ok", epsilon, segments, keptPositions, keptTriangleCount };
  });
}

/* ── Export #63: 선화 보존 선택적 가우시안 양방향 RGBA 필터 ─────────────── */

export interface WasmSelectiveGaussianBlurResult {
  readonly output: Uint8ClampedArray;
  readonly changedPixelCount: number;
  readonly changedBounds: {
    readonly x: number;
    readonly y: number;
    readonly width: number;
    readonly height: number;
  } | null;
}

/** 선화 보존 선택적 가우시안 양방향 RGBA 필터 WASM64/WASM32 SIMD128 브리지(0-ULP 동등). */
export function tryWasmSelectiveGaussianBilateralRgba(
  srcRgba: Uint8ClampedArray,
  width: number,
  height: number,
  radius: number,
  spatialLut: Float32Array,
  rangeLut: Float32Array,
  kernelOverride?: Scene3dWasmKernel | null,
): WasmSelectiveGaussianBlurResult | null {
  if (
    !Number.isInteger(width) || width <= 0
    || !Number.isInteger(height) || height <= 0
    || !Number.isInteger(radius) || radius < 1 || radius > SELECTIVE_BLUR_MAX_RADIUS
  ) {
    return null;
  }
  const pixels = width * height;
  const bytes = pixels * 4;
  const diameter = radius * 2 + 1;
  if (
    srcRgba.length !== bytes
    || spatialLut.length !== diameter * diameter
    || rangeLut.length !== 256
  ) {
    return null;
  }

  return withScratch(SCENE3D_SELECTIVE_GAUSSIAN_BLUR_EXPORT_NAME, kernelOverride, (s) => {
    const srcPtr = s.alloc(bytes, 16);
    const sLutPtr = s.alloc(spatialLut.length * 4, 16);
    const rLutPtr = s.alloc(256 * 4, 16);
    const outPtr = s.alloc(bytes, 16);
    const metaPtr = s.alloc(SELECTIVE_BLUR_META_U32_LEN * 4, 16);

    const buf = s.raw.memory.buffer;
    new Uint8Array(buf, s.raw.toOffset(srcPtr), bytes).set(srcRgba);
    new Float32Array(buf, s.raw.toOffset(sLutPtr), spatialLut.length).set(spatialLut);
    new Float32Array(buf, s.raw.toOffset(rLutPtr), 256).set(rangeLut);

    const rc = s.callI32(
      srcPtr,
      width >>> 0,
      height >>> 0,
      radius >>> 0,
      sLutPtr,
      rLutPtr,
      outPtr,
      metaPtr,
    );
    if (rc < 0) return null;

    const outBuf = s.raw.memory.buffer;
    const output = new Uint8ClampedArray(bytes);
    output.set(new Uint8Array(outBuf, s.raw.toOffset(outPtr), bytes));
    const meta = new Uint32Array(outBuf, s.raw.toOffset(metaPtr), SELECTIVE_BLUR_META_U32_LEN);
    const changedPixelCount = meta[0]!;
    const changedBounds = changedPixelCount === 0
      ? null
      : {
        x: meta[1]!,
        y: meta[2]!,
        width: meta[3]! - meta[1]! + 1,
        height: meta[4]! - meta[2]! + 1,
      };
    return { output, changedPixelCount, changedBounds };
  });
}
