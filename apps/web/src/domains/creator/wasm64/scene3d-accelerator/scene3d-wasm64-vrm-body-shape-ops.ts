/**
 * `studio-wasm64-scene3d-kernels` VRM 체형·법선 Tier-A 3종 커널 TS 브리지:
 * - Export #58 `wasm_scene3d_vrm_skin_floor_project_f64` (VRM 살갗 바닥 최근접 삼각형 투영)
 * - Export #59 `wasm_scene3d_vrm_body_shape_morphs_f64` (VRM 체형 둘레 12키 모프·야코비안 법선)
 * - Export #60 `wasm_scene3d_vrm_welded_smooth_normals_f64` (VRM 휴머노이드 위치-용접 스무스 법선)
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

export const SCENE3D_VRM_SKIN_FLOOR_PROJECT_EXPORT_NAME =
  "wasm_scene3d_vrm_skin_floor_project_f64";
export const SCENE3D_VRM_BODY_SHAPE_MORPHS_EXPORT_NAME =
  "wasm_scene3d_vrm_body_shape_morphs_f64";
export const SCENE3D_VRM_WELDED_SMOOTH_NORMALS_EXPORT_NAME =
  "wasm_scene3d_vrm_welded_smooth_normals_f64";

const SLAB_LIMIT_BYTES = 32 * 1024 * 1024;
const LAYOUT_F64_LEN = 144;
const LAYOUT_META_LEN = 34;

const BODY_SHAPE_KEY_NAMES = [
  "neckThickness",
  "shoulderSlope",
  "chestWidth",
  "chestDepth",
  "waistWidth",
  "waistHeight",
  "hipWidth",
  "hipDepth",
  "thighThickness",
  "calfThickness",
  "upperArmThickness",
  "forearmThickness",
] as const;

const BODY_SHAPE_KEY_INDEX = new Map<string, number>(
  BODY_SHAPE_KEY_NAMES.map((name, index) => [name, index]),
);

const BODY_SHAPE_REGION_NAMES = [
  "hips",
  "spine",
  "chest",
  "upperChest",
  "neck",
  "leftShoulder",
  "rightShoulder",
  "leftUpperArm",
  "rightUpperArm",
  "leftLowerArm",
  "rightLowerArm",
  "leftUpperLeg",
  "rightUpperLeg",
  "leftLowerLeg",
  "rightLowerLeg",
] as const;

const BODY_SHAPE_REGION_INDEX = new Map<string, number>(
  BODY_SHAPE_REGION_NAMES.map((name, index) => [name, index]),
);

const CHAIN_BONE_NAMES = ["hips", "spine", "chest", "upperChest", "neck"] as const;
const CHAIN_BONE_INDEX = new Map<string, number>(
  CHAIN_BONE_NAMES.map((name, index) => [name, index]),
);

const SEGMENT_REGION_NAMES = [
  "neck",
  "leftUpperArm",
  "rightUpperArm",
  "leftLowerArm",
  "rightLowerArm",
  "leftUpperLeg",
  "rightUpperLeg",
  "leftLowerLeg",
  "rightLowerLeg",
] as const;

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

function writeFloat64Slice(dst: Float64Array, src: ArrayLike<number>, count: number): void {
  if (src instanceof Float64Array) {
    dst.set(src.length === count ? src : src.subarray(0, count));
    return;
  }
  for (let i = 0; i < count; i += 1) dst[i] = src[i]!;
}

/* ── Export #58: VRM 살갗 바닥 최근접 삼각형 투영 ────────────────────── */

/** VRM 살갗 바닥 최근접 삼각형 일괄 투영 WASM64/WASM32 SIMD128 브리지(0-ULP 동등). */
export function tryWasmVrmSkinFloorProject(
  bodyPos: Float64Array,
  bodyNrm: Float64Array,
  bodyDisp: Float64Array,
  bodyVertexCount: number,
  bodyIndices: Uint32Array,
  triCount: number,
  queryPts: ArrayLike<number>,
  queryMoves: ArrayLike<number>,
  queryCount: number,
  radius: number,
  kernelOverride?: Scene3dWasmKernel | null,
): Float64Array | null {
  if (
    !Number.isInteger(queryCount) || queryCount < 0
    || !Number.isInteger(triCount) || triCount < 0
    || !Number.isInteger(bodyVertexCount) || bodyVertexCount < 0
    || !Number.isFinite(radius)
  ) {
    return null;
  }
  if (queryCount === 0) return new Float64Array(0);
  if (triCount === 0 || radius <= 0) return new Float64Array(queryCount * 3);

  const bodyLen = bodyVertexCount * 3;
  const idxLen = triCount * 3;
  const qLen = queryCount * 3;
  if (
    bodyVertexCount <= 0
    || bodyPos.length < bodyLen
    || bodyNrm.length < bodyLen
    || bodyDisp.length < bodyLen
    || bodyIndices.length < idxLen
    || queryPts.length < qLen
    || queryMoves.length < qLen
  ) {
    return null;
  }

  return withScratch(SCENE3D_VRM_SKIN_FLOOR_PROJECT_EXPORT_NAME, kernelOverride, (s) => {
    const bPosPtr = s.alloc(bodyLen * 8, 16);
    const bNrmPtr = s.alloc(bodyLen * 8, 16);
    const bDispPtr = s.alloc(bodyLen * 8, 16);
    const bIdxPtr = s.alloc(idxLen * 4, 16);
    const qPtsPtr = s.alloc(qLen * 8, 16);
    const qMovPtr = s.alloc(qLen * 8, 16);
    const outPtr = s.alloc(qLen * 8, 16);

    const buf = s.raw.memory.buffer;
    writeFloat64Slice(new Float64Array(buf, s.raw.toOffset(bPosPtr), bodyLen), bodyPos, bodyLen);
    writeFloat64Slice(new Float64Array(buf, s.raw.toOffset(bNrmPtr), bodyLen), bodyNrm, bodyLen);
    writeFloat64Slice(new Float64Array(buf, s.raw.toOffset(bDispPtr), bodyLen), bodyDisp, bodyLen);
    new Uint32Array(buf, s.raw.toOffset(bIdxPtr), idxLen).set(
      bodyIndices.length === idxLen ? bodyIndices : bodyIndices.subarray(0, idxLen),
    );
    writeFloat64Slice(new Float64Array(buf, s.raw.toOffset(qPtsPtr), qLen), queryPts, qLen);
    writeFloat64Slice(new Float64Array(buf, s.raw.toOffset(qMovPtr), qLen), queryMoves, qLen);

    const rc = s.callI32(
      bPosPtr,
      bNrmPtr,
      bDispPtr,
      bodyVertexCount >>> 0,
      bIdxPtr,
      triCount >>> 0,
      qPtsPtr,
      qMovPtr,
      queryCount >>> 0,
      radius,
      outPtr,
    );
    if (rc < 0) return null;

    const outBuf = s.raw.memory.buffer;
    return new Float64Array(outBuf, s.raw.toOffset(outPtr), qLen).slice();
  });
}

/* ── Export #59: VRM 체형 둘레 12키 모프 델타 ──────────────────────────── */

export interface WasmVrmBodyShapeLayoutInput {
  readonly origin: readonly [number, number, number];
  readonly left: readonly [number, number, number];
  readonly up: readonly [number, number, number];
  readonly forward: readonly [number, number, number];
  readonly torsoLength: number;
  readonly neckRadius: number;
  readonly hipHalfSpan: number;
  readonly bodyRadius: number;
  readonly chain: Readonly<Partial<Record<string, readonly [number, number, number]>>>;
  readonly knots: Readonly<
    Partial<Record<string, readonly { readonly region: string; readonly height: number }[]>>
  >;
  readonly segments: Readonly<
    Partial<
      Record<
        string,
        {
          readonly a: readonly [number, number, number];
          readonly d: readonly [number, number, number];
          readonly length: number;
        }
      >
    >
  >;
  readonly shoulders: {
    readonly left: { readonly height: number; readonly reach: number };
    readonly right: { readonly height: number; readonly reach: number };
  };
}

export interface WasmVrmBodyShapeBindTransform {
  readonly forward: readonly number[];
  readonly translation: readonly [number, number, number];
  readonly inverse: readonly number[];
}

export interface WasmVrmBodyShapeMorphOutput<TKey extends string = string> {
  readonly key: TKey;
  readonly positions: Float32Array;
  readonly normals: Float32Array | null;
}

function packBodyShapeLayout(
  layout: WasmVrmBodyShapeLayoutInput,
  transform: WasmVrmBodyShapeBindTransform | null,
  outF64: Float64Array,
  outMeta: Uint8Array,
): boolean {
  outF64.fill(0);
  outMeta.fill(0);

  outF64[0] = layout.origin[0]; outF64[1] = layout.origin[1]; outF64[2] = layout.origin[2];
  outF64[3] = layout.left[0]; outF64[4] = layout.left[1]; outF64[5] = layout.left[2];
  outF64[6] = layout.up[0]; outF64[7] = layout.up[1]; outF64[8] = layout.up[2];
  outF64[9] = layout.forward[0]; outF64[10] = layout.forward[1]; outF64[11] = layout.forward[2];
  outF64[12] = layout.torsoLength;
  outF64[13] = layout.neckRadius;
  outF64[14] = layout.hipHalfSpan;
  outF64[15] = layout.bodyRadius;
  outF64[16] = layout.shoulders.left.height;
  outF64[17] = layout.shoulders.left.reach;
  outF64[18] = layout.shoulders.right.height;
  outF64[19] = layout.shoulders.right.reach;

  let chainMask = 0;
  for (let c = 0; c < CHAIN_BONE_NAMES.length; c += 1) {
    const bone = CHAIN_BONE_NAMES[c]!;
    const pt = layout.chain[bone];
    if (pt) {
      chainMask |= 1 << c;
      const b = 20 + c * 3;
      outF64[b] = pt[0]; outF64[b + 1] = pt[1]; outF64[b + 2] = pt[2];
    }
    const knots = layout.knots[bone];
    if (knots && knots.length > 0) {
      if (knots.length > 5) return false;
      outMeta[4 + c] = knots.length;
      for (let k = 0; k < knots.length; k += 1) {
        const knot = knots[k]!;
        const regIdx = CHAIN_BONE_INDEX.get(knot.region);
        if (regIdx === undefined) return false;
        outMeta[9 + c * 5 + k] = regIdx;
        outF64[35 + c * 5 + k] = knot.height;
      }
    }
  }

  let segMask = 0;
  for (let s = 0; s < SEGMENT_REGION_NAMES.length; s += 1) {
    const seg = layout.segments[SEGMENT_REGION_NAMES[s]!];
    if (!seg) continue;
    segMask |= 1 << s;
    const b = 60 + s * 7;
    outF64[b] = seg.a[0]; outF64[b + 1] = seg.a[1]; outF64[b + 2] = seg.a[2];
    outF64[b + 3] = seg.d[0]; outF64[b + 4] = seg.d[1]; outF64[b + 5] = seg.d[2];
    outF64[b + 6] = seg.length;
  }

  outMeta[0] = transform ? 1 : 0;
  outMeta[1] = chainMask;
  outMeta[2] = segMask & 0xff;
  outMeta[3] = (segMask >>> 8) & 0x01;

  if (transform) {
    if (transform.forward.length < 9 || transform.inverse.length < 9) return false;
    for (let i = 0; i < 9; i += 1) outF64[123 + i] = transform.forward[i]!;
    outF64[132] = transform.translation[0];
    outF64[133] = transform.translation[1];
    outF64[134] = transform.translation[2];
    for (let i = 0; i < 9; i += 1) outF64[135 + i] = transform.inverse[i]!;
  }
  return true;
}

/** VRM 체형 둘레 12키 모프·야코비안 법선 WASM64/WASM32 SIMD128 브리지(0-ULP 동등). */
export function tryWasmVrmBodyShapeMorphs<TKey extends string>(
  positions: ArrayLike<number>,
  normals: ArrayLike<number> | null,
  vertexCount: number,
  skinIndices: ArrayLike<number>,
  skinWeights: ArrayLike<number>,
  stride: number,
  jointRegions: readonly (string | null)[],
  layout: WasmVrmBodyShapeLayoutInput,
  transform: WasmVrmBodyShapeBindTransform | null,
  wantedKeys: readonly TKey[],
  kernelOverride?: Scene3dWasmKernel | null,
): readonly WasmVrmBodyShapeMorphOutput<TKey>[] | null {
  const wantedCount = wantedKeys.length;
  if (wantedCount < 1 || wantedCount > 12 || stride < 1 || vertexCount <= 0) return null;

  const posLen = vertexCount * 3;
  const skinLen = vertexCount * stride;
  if (
    positions.length < posLen
    || skinIndices.length < skinLen
    || skinWeights.length < skinLen
    || (normals !== null && normals.length < posLen)
  ) {
    return null;
  }

  const keyCodes = new Uint8Array(wantedCount);
  for (let i = 0; i < wantedCount; i += 1) {
    const code = BODY_SHAPE_KEY_INDEX.get(wantedKeys[i]!);
    if (code === undefined) return null;
    keyCodes[i] = code;
  }

  const jointCount = jointRegions.length;
  const packedJoints = new Uint8Array(jointCount);
  for (let i = 0; i < jointCount; i += 1) {
    const bone = jointRegions[i];
    packedJoints[i] = bone ? (BODY_SHAPE_REGION_INDEX.get(bone) ?? 255) : 255;
  }

  const packedLayoutF64 = new Float64Array(LAYOUT_F64_LEN);
  const packedLayoutMeta = new Uint8Array(LAYOUT_META_LEN);
  if (!packBodyShapeLayout(layout, transform, packedLayoutF64, packedLayoutMeta)) return null;

  return withScratch(SCENE3D_VRM_BODY_SHAPE_MORPHS_EXPORT_NAME, kernelOverride, (s) => {
    const outTotal = posLen * wantedCount;
    const posPtr = s.alloc(posLen * 8, 16);
    const nrmPtr = normals !== null ? s.alloc(posLen * 8, 16) : s.nullPtr;
    const sIdxPtr = s.alloc(skinLen * 4, 16);
    const sWPtr = s.alloc(skinLen * 8, 16);
    const jRegPtr = s.alloc(jointCount, 16);
    const lF64Ptr = s.alloc(LAYOUT_F64_LEN * 8, 16);
    const lMetaPtr = s.alloc(LAYOUT_META_LEN, 16);
    const wKeysPtr = s.alloc(wantedCount, 16);
    const outPosPtr = s.alloc(outTotal * 4, 16);
    const outNrmPtr = normals !== null ? s.alloc(outTotal * 4, 16) : s.nullPtr;
    const outTouchPtr = s.alloc(wantedCount, 16);

    const buf = s.raw.memory.buffer;
    writeFloat64Slice(new Float64Array(buf, s.raw.toOffset(posPtr), posLen), positions, posLen);
    if (normals !== null) {
      writeFloat64Slice(new Float64Array(buf, s.raw.toOffset(nrmPtr), posLen), normals, posLen);
    }

    const sIdxView = new Uint32Array(buf, s.raw.toOffset(sIdxPtr), skinLen);
    if (
      skinIndices instanceof Uint32Array
      || skinIndices instanceof Uint16Array
      || skinIndices instanceof Uint8Array
    ) {
      sIdxView.set(skinIndices.length === skinLen ? skinIndices : skinIndices.subarray(0, skinLen));
    } else {
      for (let i = 0; i < skinLen; i += 1) {
        const v = skinIndices[i]!;
        sIdxView[i] = Number.isInteger(v) && v >= 0 && v < jointCount ? v : jointCount;
      }
    }

    writeFloat64Slice(new Float64Array(buf, s.raw.toOffset(sWPtr), skinLen), skinWeights, skinLen);
    if (jointCount > 0) {
      new Uint8Array(buf, s.raw.toOffset(jRegPtr), jointCount).set(packedJoints);
    }
    new Float64Array(buf, s.raw.toOffset(lF64Ptr), LAYOUT_F64_LEN).set(packedLayoutF64);
    new Uint8Array(buf, s.raw.toOffset(lMetaPtr), LAYOUT_META_LEN).set(packedLayoutMeta);
    new Uint8Array(buf, s.raw.toOffset(wKeysPtr), wantedCount).set(keyCodes);

    const rc = s.callI32(
      posPtr,
      nrmPtr,
      vertexCount >>> 0,
      sIdxPtr,
      sWPtr,
      stride >>> 0,
      jRegPtr,
      jointCount >>> 0,
      lF64Ptr,
      lMetaPtr,
      wKeysPtr,
      wantedCount >>> 0,
      outPosPtr,
      outNrmPtr,
      outTouchPtr,
    );
    if (rc < 0) return null;

    const outBuf = s.raw.memory.buffer;
    const touched = new Uint8Array(outBuf, s.raw.toOffset(outTouchPtr), wantedCount);
    const outPosAll = new Float32Array(outBuf, s.raw.toOffset(outPosPtr), outTotal);
    const outNrmAll = normals !== null ? new Float32Array(outBuf, s.raw.toOffset(outNrmPtr), outTotal) : null;

    const results: WasmVrmBodyShapeMorphOutput<TKey>[] = [];
    for (let k = 0; k < wantedCount; k += 1) {
      if (touched[k] === 0) continue;
      const start = k * posLen;
      const end = start + posLen;
      results.push({
        key: wantedKeys[k]!,
        positions: outPosAll.slice(start, end),
        normals: outNrmAll ? outNrmAll.slice(start, end) : null,
      });
    }
    return results;
  });
}

/* ── Export #60: VRM 휴머노이드 용접 스무스 법선 ──────────────────────── */

/** VRM 휴머노이드 위치-용접 면적 가중 스무스 법선 WASM64/WASM32 SIMD128 브리지(0-ULP 동등). */
export function tryWasmVrmWeldedSmoothNormals(
  positions: ArrayLike<number>,
  indices: ArrayLike<number>,
  quantizeScale = 100_000,
  minLength = 1e-12,
  kernelOverride?: Scene3dWasmKernel | null,
): number[] | null {
  if (positions.length % 3 !== 0) return null;
  const vertexCount = positions.length / 3;
  if (vertexCount === 0) return [];
  const indexCount = Math.floor(indices.length / 3) * 3;
  const posLen = vertexCount * 3;

  return withScratch(SCENE3D_VRM_WELDED_SMOOTH_NORMALS_EXPORT_NAME, kernelOverride, (s) => {
    const posPtr = s.alloc(posLen * 8, 16);
    const idxPtr = indexCount > 0 ? s.alloc(indexCount * 4, 16) : s.nullPtr;
    const outPtr = s.alloc(posLen * 8, 16);

    const buf = s.raw.memory.buffer;
    writeFloat64Slice(new Float64Array(buf, s.raw.toOffset(posPtr), posLen), positions, posLen);
    if (indexCount > 0) {
      const idxView = new Uint32Array(buf, s.raw.toOffset(idxPtr), indexCount);
      if (indices instanceof Uint32Array) {
        idxView.set(indices.length === indexCount ? indices : indices.subarray(0, indexCount));
      } else {
        for (let i = 0; i < indexCount; i += 1) {
          const v = indices[i]!;
          if (!Number.isInteger(v) || v < 0 || v >= vertexCount) return null;
          idxView[i] = v;
        }
      }
    }

    const rc = s.callI32(
      posPtr,
      vertexCount >>> 0,
      idxPtr,
      indexCount >>> 0,
      quantizeScale,
      minLength,
      outPtr,
    );
    if (rc < 0) return null;

    const outBuf = s.raw.memory.buffer;
    const view = new Float64Array(outBuf, s.raw.toOffset(outPtr), posLen);
    const result = new Array<number>(posLen);
    for (let i = 0; i < posLen; i += 1) result[i] = view[i]!;
    return result;
  });
}
