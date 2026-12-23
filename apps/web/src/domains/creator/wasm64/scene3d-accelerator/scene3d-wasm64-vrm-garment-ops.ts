/**
 * `studio-wasm64-scene3d-kernels` VRM 의상 버텍스 컨폼 · 피부 관통 밀어내기 · 언더메시 트리밍 브리지.
 *
 * - 외부 런타임 의존성 0개이며 미로딩·해제·입력 불일치 시 예외 없이 `null`을 반환한다(Fail-Closed).
 * - 모든 선형 메모리 할당을 입력 복사보다 선행하고 호출 뒤 `memory.buffer`를 재조회해 `memory.grow`에도 안전하다.
 */

import {
  getReadyScene3dWasmKernel,
  SCENE3D_VRM_GARMENT_CONFORM_EXPORT_NAME,
  SCENE3D_VRM_GARMENT_PUSHOUT_EXPORT_NAME,
  SCENE3D_VRM_UNDERMESH_TRIM_EXPORT_NAME,
  type Scene3dRawWasmFn,
  type Scene3dWasmKernel,
  type Scene3dWasmRawAccess,
} from "./scene3d-wasm64-loader";

const SLAB_LIMIT_BYTES = 32 * 1024 * 1024;
const MAX_GARMENT_VERTEX_COUNT = Math.floor(0x4000_0000 / 12);

export interface WasmVrmBodyZoneFitProfile {
  readonly heightScale: number;
  readonly shoulderWidthScale: number;
  readonly chestDepthScale: number;
  readonly waistWidthScale: number;
  readonly hipWidthScale: number;
}

export interface WasmVrmGarmentPushoutOptions {
  readonly minClearanceMm: number;
  readonly pushoutIterations: number;
  readonly collisionSearchRadiusM: number;
}

export interface WasmVrmGarmentPushoutResult {
  readonly positions: Float32Array;
  readonly initialPenetrationCount: number;
  readonly remainingPenetrationCount: number;
  readonly maxPushoutMm: number;
}

type WasmPtr = number | bigint;

interface ScratchScope {
  readonly raw: Scene3dWasmRawAccess;
  readonly nullPtr: WasmPtr;
  readonly alloc: (bytes: number, align?: number) => WasmPtr;
  readonly callI32: (...args: WasmPtr[]) => number;
}

function resolveVrmGarmentExport(raw: Scene3dWasmRawAccess, fnName: string): Scene3dRawWasmFn | null {
  if (fnName === SCENE3D_VRM_GARMENT_CONFORM_EXPORT_NAME && raw.conformVrmGarmentToBody) {
    return raw.conformVrmGarmentToBody;
  }
  if (fnName === SCENE3D_VRM_GARMENT_PUSHOUT_EXPORT_NAME && raw.resolveVrmGarmentSkinPushout) {
    return raw.resolveVrmGarmentSkinPushout;
  }
  if (fnName === SCENE3D_VRM_UNDERMESH_TRIM_EXPORT_NAME && raw.buildVrmUndermeshTrimMask) {
    return raw.buildVrmUndermeshTrimMask;
  }
  const fn = raw.exports[fnName];
  return typeof fn === "function" ? (fn as Scene3dRawWasmFn) : null;
}

function withScratch<T>(
  fnName: string,
  kernelOverride: Scene3dWasmKernel | null | undefined,
  body: (s: ScratchScope) => T | null,
): T | null {
  const kernel = kernelOverride ?? getReadyScene3dWasmKernel();
  if (!kernel) return null;
  const raw = kernel.getRawAccess();
  if (raw.isDisposed()) return null;
  const fn = resolveVrmGarmentExport(raw, fnName);
  if (!fn) return null;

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
      callI32: (...args) => Number(fn(...args)),
    });
  } catch {
    return null;
  } finally {
    if (slabUsed) raw.resetSlab();
    for (const item of heapFallback) raw.free(item.ptr, item.bytes, item.align);
  }
}

/** 1) 4구간(어깨·가슴·허리·골반) 가우시안 체형 비율 의상 정점 컨폼 WASM 가속. */
export function tryWasmConformVrmGarmentToBody(
  garmentPositions: Float32Array,
  targetProfile: WasmVrmBodyZoneFitProfile,
  referenceHeightM = 1.7,
  kernelOverride?: Scene3dWasmKernel | null,
): Float32Array | null {
  if (garmentPositions.length % 3 !== 0) return null;
  if (
    !Number.isFinite(targetProfile.heightScale)
    || !Number.isFinite(targetProfile.shoulderWidthScale)
    || !Number.isFinite(targetProfile.chestDepthScale)
    || !Number.isFinite(targetProfile.waistWidthScale)
    || !Number.isFinite(targetProfile.hipWidthScale)
    || !Number.isFinite(referenceHeightM)
  ) {
    return null;
  }
  const vertexCount = garmentPositions.length / 3;
  if (vertexCount > MAX_GARMENT_VERTEX_COUNT) return null;

  return withScratch(SCENE3D_VRM_GARMENT_CONFORM_EXPORT_NAME, kernelOverride, (s) => {
    if (vertexCount === 0) return new Float32Array(0);
    const posLen = garmentPositions.length;
    const inPtr = s.alloc(posLen * 4, 16);
    const profPtr = s.alloc(6 * 8, 16);
    const outPtr = s.alloc(posLen * 4, 16);

    const buf = s.raw.memory.buffer;
    new Float32Array(buf, s.raw.toOffset(inPtr), posLen).set(garmentPositions);
    new Float64Array(buf, s.raw.toOffset(profPtr), 6).set([
      targetProfile.heightScale,
      targetProfile.shoulderWidthScale,
      targetProfile.chestDepthScale,
      targetProfile.waistWidthScale,
      targetProfile.hipWidthScale,
      referenceHeightM,
    ]);

    const rc = s.callI32(inPtr, vertexCount >>> 0, profPtr, outPtr);
    if (rc < 0) return null;
    return new Float32Array(s.raw.memory.buffer, s.raw.toOffset(outPtr), posLen).slice();
  });
}

/** 2) 3D 공간 해시 격자 + SIMD128 피부 관통 밀어내기(Pushout) WASM 가속. */
export function tryWasmResolveVrmGarmentSkinPushout(
  garmentPositions: Float32Array,
  bodyPositions: Float32Array,
  bodyNormals: Float32Array,
  options: WasmVrmGarmentPushoutOptions,
  kernelOverride?: Scene3dWasmKernel | null,
): WasmVrmGarmentPushoutResult | null {
  if (garmentPositions.length % 3 !== 0) return null;
  const garmentVertCount = garmentPositions.length / 3;
  const bodyVertCount = Math.floor(bodyPositions.length / 3);
  if (bodyNormals.length < bodyVertCount * 3) return null;
  if (
    !Number.isFinite(options.minClearanceMm)
    || !Number.isFinite(options.pushoutIterations)
    || !Number.isFinite(options.collisionSearchRadiusM)
  ) {
    return null;
  }
  if (garmentVertCount > MAX_GARMENT_VERTEX_COUNT || bodyVertCount > MAX_GARMENT_VERTEX_COUNT) {
    return null;
  }

  const gUsed = garmentVertCount * 3;
  const bUsed = bodyVertCount * 3;
  const iterations = Math.max(1, Math.min(6, Math.floor(options.pushoutIterations))) >>> 0;

  return withScratch(SCENE3D_VRM_GARMENT_PUSHOUT_EXPORT_NAME, kernelOverride, (s) => {
    if (bodyVertCount === 0 || garmentVertCount === 0) {
      return {
        positions: new Float32Array(garmentPositions),
        initialPenetrationCount: 0,
        remainingPenetrationCount: 0,
        maxPushoutMm: 0,
      };
    }

    const gInPtr = s.alloc(gUsed * 4, 16);
    const bPosPtr = s.alloc(bUsed * 4, 16);
    const bNrmPtr = s.alloc(bUsed * 4, 16);
    const gOutPtr = s.alloc(gUsed * 4, 16);
    const sumPtr = s.alloc(3 * 8, 16);

    const buf = s.raw.memory.buffer;
    new Float32Array(buf, s.raw.toOffset(gInPtr), gUsed).set(garmentPositions);
    new Float32Array(buf, s.raw.toOffset(bPosPtr), bUsed).set(bodyPositions.subarray(0, bUsed));
    new Float32Array(buf, s.raw.toOffset(bNrmPtr), bUsed).set(bodyNormals.subarray(0, bUsed));

    const rc = s.callI32(
      gInPtr,
      garmentVertCount >>> 0,
      bPosPtr,
      bNrmPtr,
      bodyVertCount >>> 0,
      options.minClearanceMm,
      iterations,
      options.collisionSearchRadiusM,
      gOutPtr,
      sumPtr,
    );
    if (rc < 0) return null;

    const outBuf = s.raw.memory.buffer;
    const summary = new Float64Array(outBuf, s.raw.toOffset(sumPtr), 3);
    return {
      positions: new Float32Array(outBuf, s.raw.toOffset(gOutPtr), gUsed).slice(),
      initialPenetrationCount: summary[0]!,
      remainingPenetrationCount: summary[1]!,
      maxPushoutMm: summary[2]!,
    };
  });
}

/** 3) 3D 공간 해시 격자 + SIMD128 자동 언더메시 트리밍 마스크(`0`/`1`) 생성 WASM 가속. */
export function tryWasmBuildVrmUndermeshTrimMask(
  bodyPositions: Float32Array,
  bodyNormals: Float32Array,
  garmentPositions: Float32Array,
  coverRadiusM = 0.045,
  kernelOverride?: Scene3dWasmKernel | null,
): Uint8Array | null {
  const bodyVertCount = Math.floor(bodyPositions.length / 3);
  const garmentVertCount = Math.floor(garmentPositions.length / 3);
  if (bodyNormals.length < bodyVertCount * 3 || !Number.isFinite(coverRadiusM)) return null;
  if (bodyVertCount > MAX_GARMENT_VERTEX_COUNT || garmentVertCount > MAX_GARMENT_VERTEX_COUNT) {
    return null;
  }

  const bUsed = bodyVertCount * 3;
  const gUsed = garmentVertCount * 3;

  return withScratch(SCENE3D_VRM_UNDERMESH_TRIM_EXPORT_NAME, kernelOverride, (s) => {
    if (bodyVertCount === 0) return new Uint8Array(0);
    if (garmentVertCount === 0) return new Uint8Array(bodyVertCount);

    const bPosPtr = s.alloc(bUsed * 4, 16);
    const bNrmPtr = s.alloc(bUsed * 4, 16);
    const gPosPtr = s.alloc(gUsed * 4, 16);
    const outFlagsPtr = s.alloc(bodyVertCount, 16);

    const buf = s.raw.memory.buffer;
    new Float32Array(buf, s.raw.toOffset(bPosPtr), bUsed).set(bodyPositions.subarray(0, bUsed));
    new Float32Array(buf, s.raw.toOffset(bNrmPtr), bUsed).set(bodyNormals.subarray(0, bUsed));
    new Float32Array(buf, s.raw.toOffset(gPosPtr), gUsed).set(garmentPositions.subarray(0, gUsed));

    const rc = s.callI32(
      bPosPtr,
      bNrmPtr,
      bodyVertCount >>> 0,
      gPosPtr,
      garmentVertCount >>> 0,
      coverRadiusM,
      outFlagsPtr,
    );
    if (rc < 0) return null;

    return new Uint8Array(s.raw.memory.buffer, s.raw.toOffset(outFlagsPtr), bodyVertCount).slice();
  });
}
