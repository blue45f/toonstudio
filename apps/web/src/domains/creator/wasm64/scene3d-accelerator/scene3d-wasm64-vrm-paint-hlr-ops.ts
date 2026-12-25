/**
 * `studio-wasm64-scene3d-kernels` Tier-A 3종 커널 TS 브리지:
 * - Export #55 `wasm_scene3d_vrm_transfer_skin_weights_f64` (VRM 체형 살갗 스킨 가중치 전이)
 * - Export #56 `wasm_scene3d_vrm_apply_texture_paint_ops_rgba` (VRM 텍스처 페인트 RGBA8 배치 + 클램프 dirty-rect 서브버퍼)
 * - Export #57 `wasm_scene3d_hlr_extract_visible_segments_f64` (3D 벡터 선화 2D CSR 그리드 HLR 은선 제거)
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

export const SCENE3D_VRM_TRANSFER_SKIN_WEIGHTS_EXPORT_NAME =
  "wasm_scene3d_vrm_transfer_skin_weights_f64";
export const SCENE3D_VRM_APPLY_TEXTURE_PAINT_OPS_EXPORT_NAME =
  "wasm_scene3d_vrm_apply_texture_paint_ops_rgba";
export const SCENE3D_HLR_EXTRACT_VISIBLE_SEGMENTS_EXPORT_NAME =
  "wasm_scene3d_hlr_extract_visible_segments_f64";

const SLAB_LIMIT_BYTES = 32 * 1024 * 1024;
const SKIN_TRANSFER_SLOTS = 8;
const PAINT_OP_F64_STRIDE = 8;
const HLR_CAM_PARAMS_LEN = 46;
const HLR_OUT_SEGMENT_STRIDE = 12;
const FFI_ERR_BUDGET_EXCEEDED = -6;
const HEX_COLOR_RE = /^#[0-9a-f]{6}$/iu;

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

/* ── Export #55: VRM 살갗 스킨 가중치 전이 ────────────────────────────── */

export interface WasmVrmSkinTransferReach {
  readonly full: number;
  readonly zero: number;
}

export interface WasmVrmSkinTransferResult {
  readonly joints: Uint16Array;
  readonly weights: Float32Array;
}

/** VRM 체형 살갗 스킨 가중치 전이 WASM64/WASM32 SIMD128 가속 브리지(0-ULP 동등). */
export function tryWasmVrmTransferSkinWeights(
  bodyPositions: Float64Array,
  bodyJoints: ArrayLike<number>,
  bodyWeights: ArrayLike<number>,
  bodyCount: number,
  targetPoints: ArrayLike<number>,
  band: number,
  reach?: WasmVrmSkinTransferReach,
  kernelOverride?: Scene3dWasmKernel | null,
): WasmVrmSkinTransferResult | null {
  const total = Math.floor(targetPoints.length / 3);
  if (total === 0) {
    return { joints: new Uint16Array(0), weights: new Float32Array(0) };
  }
  if (bodyCount <= 0) {
    return {
      joints: new Uint16Array(total * SKIN_TRANSFER_SLOTS),
      weights: new Float32Array(total * SKIN_TRANSFER_SLOTS),
    };
  }
  if (
    bodyPositions.length < bodyCount * 3
    || bodyJoints.length < bodyCount * 4
    || bodyWeights.length < bodyCount * 4
  ) {
    return null;
  }
  if (reach !== undefined && (!Number.isFinite(reach.full) || !Number.isFinite(reach.zero))) {
    return null;
  }
  const width = band > 0 && Number.isFinite(band) ? band : 0;
  const bodySlotLen = bodyCount * 4;

  // JS ArrayLike 입력이 u16/f32 정확 표현 범위 밖이면 0-ULP 보장을 위해 JS로 폴백한다.
  let packedJoints: Uint16Array;
  if (bodyJoints instanceof Uint16Array) {
    packedJoints = bodyJoints.length === bodySlotLen ? bodyJoints : bodyJoints.subarray(0, bodySlotLen);
  } else {
    packedJoints = new Uint16Array(bodySlotLen);
    for (let i = 0; i < bodySlotLen; i += 1) {
      const v = bodyJoints[i]!;
      if (!Number.isInteger(v) || v < 0 || v > 65_535) return null;
      packedJoints[i] = v;
    }
  }

  let packedWeights: Float32Array;
  if (bodyWeights instanceof Float32Array) {
    packedWeights = bodyWeights.length === bodySlotLen ? bodyWeights : bodyWeights.subarray(0, bodySlotLen);
  } else {
    packedWeights = new Float32Array(bodySlotLen);
    for (let i = 0; i < bodySlotLen; i += 1) {
      const v = bodyWeights[i]!;
      if (!Number.isFinite(v) || Math.fround(v) !== v) return null;
      packedWeights[i] = v;
    }
  }

  return withScratch(SCENE3D_VRM_TRANSFER_SKIN_WEIGHTS_EXPORT_NAME, kernelOverride, (s) => {
    const bodyPosLen = bodyCount * 3;
    const targetPosLen = total * 3;
    const outSlotLen = total * SKIN_TRANSFER_SLOTS;

    const bPosPtr = s.alloc(bodyPosLen * 8, 16);
    const bJointsPtr = s.alloc(bodySlotLen * 2, 16);
    const bWeightsPtr = s.alloc(bodySlotLen * 4, 16);
    const tPtsPtr = s.alloc(targetPosLen * 8, 16);
    const outJointsPtr = s.alloc(outSlotLen * 2, 16);
    const outWeightsPtr = s.alloc(outSlotLen * 4, 16);

    const buf = s.raw.memory.buffer;
    new Float64Array(buf, s.raw.toOffset(bPosPtr), bodyPosLen).set(
      bodyPositions.length === bodyPosLen ? bodyPositions : bodyPositions.subarray(0, bodyPosLen),
    );
    new Uint16Array(buf, s.raw.toOffset(bJointsPtr), bodySlotLen).set(packedJoints);
    new Float32Array(buf, s.raw.toOffset(bWeightsPtr), bodySlotLen).set(packedWeights);
    const tView = new Float64Array(buf, s.raw.toOffset(tPtsPtr), targetPosLen);
    if (targetPoints instanceof Float64Array) {
      tView.set(targetPoints.length === targetPosLen ? targetPoints : targetPoints.subarray(0, targetPosLen));
    } else {
      for (let i = 0; i < targetPosLen; i += 1) tView[i] = targetPoints[i]!;
    }

    const rc = s.callI32(
      bPosPtr,
      bJointsPtr,
      bWeightsPtr,
      bodyCount >>> 0,
      tPtsPtr,
      total >>> 0,
      width,
      reach ? reach.full : 0,
      reach ? reach.zero : 0,
      reach ? 1 : 0,
      outJointsPtr,
      outWeightsPtr,
    );
    if (rc < 0) return null;

    const outBuf = s.raw.memory.buffer;
    return {
      joints: new Uint16Array(outBuf, s.raw.toOffset(outJointsPtr), outSlotLen).slice(),
      weights: new Float32Array(outBuf, s.raw.toOffset(outWeightsPtr), outSlotLen).slice(),
    };
  });
}

/* ── Export #56: VRM 텍스처 페인트 RGBA8 배치 ─────────────────────────── */

export type WasmVrmPaintBlendMode = "normal" | "multiply" | "screen" | "overlay" | "erase";
export type WasmVrmPaintWrapMode = "clamp" | "repeat" | "mirror";

export interface WasmVrmTexturePaintOpInput {
  readonly x: number;
  readonly y: number;
  readonly radius: number;
  readonly hardness: number;
  readonly color: string;
  readonly opacity: number;
  readonly blend: WasmVrmPaintBlendMode;
}

function encodeWrapMode(mode: WasmVrmPaintWrapMode): number {
  if (mode === "repeat") return 1;
  if (mode === "mirror") return 2;
  return 0;
}

function encodeBlendMode(mode: WasmVrmPaintBlendMode): number {
  switch (mode) {
    case "normal": return 0;
    case "multiply": return 1;
    case "screen": return 2;
    case "overlay": return 3;
    case "erase": return 4;
  }
}

function copySubRectToWasm(
  src: Uint8ClampedArray,
  dst: Uint8Array,
  fullWidth: number,
  rectX: number,
  rectY: number,
  rectW: number,
  rectH: number,
): void {
  if (rectX === 0 && rectW === fullWidth) {
    const start = rectY * fullWidth * 4;
    dst.set(src.subarray(start, start + rectW * rectH * 4));
    return;
  }
  const rowBytes = rectW * 4;
  for (let row = 0; row < rectH; row += 1) {
    const srcOff = ((rectY + row) * fullWidth + rectX) * 4;
    dst.set(src.subarray(srcOff, srcOff + rowBytes), row * rowBytes);
  }
}

function copySubRectFromWasm(
  src: Uint8Array,
  dst: Uint8ClampedArray,
  fullWidth: number,
  rectX: number,
  rectY: number,
  rectW: number,
  rectH: number,
): void {
  if (rectX === 0 && rectW === fullWidth) {
    const start = rectY * fullWidth * 4;
    dst.set(src, start);
    return;
  }
  const rowBytes = rectW * 4;
  for (let row = 0; row < rectH; row += 1) {
    const dstOff = ((rectY + row) * fullWidth + rectX) * 4;
    dst.set(src.subarray(row * rowBytes, (row + 1) * rowBytes), dstOff);
  }
}

/**
 * VRM 텍스처 페인트 배치 WASM64/WASM32 가속 브리지.
 * 양축 `clamp`일 때는 union dirty-rect 서브버퍼만 전송해 대용량 텍스처 복사 비용을 제거한다.
 */
export function tryWasmVrmApplyTexturePaintOps(
  target: Uint8ClampedArray,
  width: number,
  height: number,
  ops: readonly WasmVrmTexturePaintOpInput[],
  wrapU: WasmVrmPaintWrapMode,
  wrapV: WasmVrmPaintWrapMode,
  originalPixels: Uint8ClampedArray | null,
  kernelOverride?: Scene3dWasmKernel | null,
): number | null {
  if (
    !Number.isSafeInteger(width) || !Number.isSafeInteger(height)
    || width < 1 || height < 1 || target.length !== width * height * 4
  ) {
    return null;
  }
  if (ops.length === 0) return 0;

  // 유효 op 필터링 + 패킹(JS 정본과 동일하게 무효 op 건너뜀, 비유한 hardness는 JS 폴백)
  const f64List: number[] = [];
  const blendList: number[] = [];
  let hasErase = false;
  let dirtyMinX = width;
  let dirtyMaxX = -1;
  let dirtyMinY = height;
  let dirtyMaxY = -1;
  const bothClamp = wrapU === "clamp" && wrapV === "clamp";

  for (let i = 0; i < ops.length; i += 1) {
    const op = ops[i]!;
    if (!Number.isFinite(op.x) || !Number.isFinite(op.y) || !Number.isFinite(op.radius) || !(op.radius > 0)) {
      continue;
    }
    if (!Number.isFinite(op.opacity) || !Number.isFinite(op.hardness)) return null;
    const opacity = Math.min(1, Math.max(0, op.opacity));
    if (opacity <= 0) continue;

    let sr = 0;
    let sg = 0;
    let sb = 0;
    if (op.blend !== "erase") {
      if (typeof op.color !== "string" || !HEX_COLOR_RE.test(op.color)) continue;
      const hex = Number.parseInt(op.color.slice(1), 16);
      sr = ((hex >> 16) & 0xff) / 255;
      sg = ((hex >> 8) & 0xff) / 255;
      sb = (hex & 0xff) / 255;
    } else {
      hasErase = true;
    }

    if (bothClamp) {
      const minX = Math.max(0, Math.floor(op.x - op.radius - 0.5));
      const maxX = Math.min(width - 1, Math.ceil(op.x + op.radius + 0.5));
      const minY = Math.max(0, Math.floor(op.y - op.radius - 0.5));
      const maxY = Math.min(height - 1, Math.ceil(op.y + op.radius + 0.5));
      if (maxX < minX || maxY < minY) continue;
      if (minX < dirtyMinX) dirtyMinX = minX;
      if (maxX > dirtyMaxX) dirtyMaxX = maxX;
      if (minY < dirtyMinY) dirtyMinY = minY;
      if (maxY > dirtyMaxY) dirtyMaxY = maxY;
    }

    f64List.push(op.x, op.y, op.radius, op.hardness, opacity, sr, sg, sb);
    blendList.push(encodeBlendMode(op.blend));
  }

  const validCount = blendList.length;
  if (validCount === 0) return 0;

  const rectX = bothClamp ? dirtyMinX : 0;
  const rectY = bothClamp ? dirtyMinY : 0;
  const rectW = bothClamp ? dirtyMaxX - dirtyMinX + 1 : width;
  const rectH = bothClamp ? dirtyMaxY - dirtyMinY + 1 : height;
  if (rectW <= 0 || rectH <= 0) return 0;

  if (bothClamp && (rectX !== 0 || rectY !== 0)) {
    for (let i = 0; i < validCount; i += 1) {
      f64List[i * PAINT_OP_F64_STRIDE] = f64List[i * PAINT_OP_F64_STRIDE]! - rectX;
      f64List[i * PAINT_OP_F64_STRIDE + 1] = f64List[i * PAINT_OP_F64_STRIDE + 1]! - rectY;
    }
  }

  const useOriginal = hasErase && originalPixels !== null && originalPixels.length === target.length;
  const subBytes = rectW * rectH * 4;
  const wU = encodeWrapMode(wrapU);
  const wV = encodeWrapMode(wrapV);

  return withScratch(SCENE3D_VRM_APPLY_TEXTURE_PAINT_OPS_EXPORT_NAME, kernelOverride, (s) => {
    const tgtPtr = s.alloc(subBytes, 16);
    const origPtr = useOriginal ? s.alloc(subBytes, 16) : s.nullPtr;
    const opsF64Ptr = s.alloc(validCount * PAINT_OP_F64_STRIDE * 8, 16);
    const opsBlendPtr = s.alloc(validCount, 16);

    const buf = s.raw.memory.buffer;
    copySubRectToWasm(target, new Uint8Array(buf, s.raw.toOffset(tgtPtr), subBytes), width, rectX, rectY, rectW, rectH);
    if (useOriginal && originalPixels) {
      copySubRectToWasm(
        originalPixels,
        new Uint8Array(buf, s.raw.toOffset(origPtr), subBytes),
        width, rectX, rectY, rectW, rectH,
      );
    }
    new Float64Array(buf, s.raw.toOffset(opsF64Ptr), f64List.length).set(f64List);
    new Uint8Array(buf, s.raw.toOffset(opsBlendPtr), validCount).set(blendList);

    const rc = s.callI32(
      tgtPtr,
      origPtr,
      rectW >>> 0,
      rectH >>> 0,
      wU >>> 0,
      wV >>> 0,
      opsF64Ptr,
      opsBlendPtr,
      validCount >>> 0,
    );
    if (rc < 0) return null;

    copySubRectFromWasm(
      new Uint8Array(s.raw.memory.buffer, s.raw.toOffset(tgtPtr), subBytes),
      target,
      width, rectX, rectY, rectW, rectH,
    );
    return rc;
  });
}

/* ── Export #57: 3D 벡터 선화 HLR 은선 제거 ───────────────────────────── */

export interface WasmHlrWorldTriangle {
  readonly id: number;
  readonly v0x: number; readonly v0y: number; readonly v0z: number;
  readonly v1x: number; readonly v1y: number; readonly v1z: number;
  readonly v2x: number; readonly v2y: number; readonly v2z: number;
  readonly screenMinX: number; readonly screenMaxX: number;
  readonly screenMinY: number; readonly screenMaxY: number;
  readonly canOcclude: boolean;
}

export interface WasmHlrFeatureEdge<TKind extends string = string> {
  readonly kind: TKind;
  readonly ax: number; readonly ay: number; readonly az: number;
  readonly bx: number; readonly by: number; readonly bz: number;
  readonly avgNx: number; readonly avgNy: number; readonly avgNz: number;
  readonly dihedralAngleDeg: number;
  readonly ownerTriIds: readonly number[];
}

export interface WasmHlrCameraInput {
  readonly viewMatrix: Float32Array | readonly number[];
  readonly viewportWidth: number;
  readonly viewportHeight: number;
}

export interface WasmHlrCameraBasis {
  readonly position: readonly [number, number, number];
  readonly forward: readonly [number, number, number];
  readonly isOrthographic: boolean;
}

export interface WasmHlrVisibilityOptions {
  readonly hiddenLineRemoval: boolean;
  readonly visibilitySampleStepPx: number;
  readonly depthBias: number;
  readonly minSegmentLengthPx: number;
}

export interface WasmHlrVisibleSegment<TKind extends string = string> {
  readonly kind: TKind;
  readonly ax: number; readonly ay: number; readonly az: number;
  readonly bx: number; readonly by: number; readonly bz: number;
  readonly sax: number; readonly say: number; readonly saDepth: number;
  readonly sbx: number; readonly sby: number; readonly sbDepth: number;
  readonly avgNx: number; readonly avgNy: number; readonly avgNz: number;
  readonly dihedralAngleDeg: number;
}

/** 3D 벡터 선화 2D `32×32` CSR 그리드 + `f32x4` SIMD128 HLR 은선 제거 WASM 브리지. */
export function tryWasmHlrExtractVisibleSegments<TKind extends string>(
  edges: readonly WasmHlrFeatureEdge<TKind>[],
  triangles: readonly WasmHlrWorldTriangle[],
  camera: WasmHlrCameraInput,
  camBasis: WasmHlrCameraBasis,
  viewProj: Float64Array,
  ndcDepthRange: "neg-one-to-one" | "zero-to-one",
  opts: WasmHlrVisibilityOptions,
  kernelOverride?: Scene3dWasmKernel | null,
): { readonly segments: readonly WasmHlrVisibleSegment<TKind>[]; readonly occludedCount: number } | null {
  const edgeCount = edges.length;
  if (edgeCount === 0) return { segments: [], occludedCount: 0 };
  if (viewProj.length < 16 || camera.viewMatrix.length < 16) return null;

  const triCount = triangles.length;
  for (let i = 0; i < triCount; i += 1) {
    if (triangles[i]!.id !== i) return null;
  }

  let ownerCount = 0;
  for (let i = 0; i < edgeCount; i += 1) ownerCount += edges[i]!.ownerTriIds.length;

  const runWithCap = (maxSegments: number): { readonly segments: readonly WasmHlrVisibleSegment<TKind>[]; readonly occludedCount: number } | "retry" | null =>
    withScratch(SCENE3D_HLR_EXTRACT_VISIBLE_SEGMENTS_EXPORT_NAME, kernelOverride, (s) => {
      const tvPtr = s.alloc(triCount * 9 * 8, 16);
      const taPtr = s.alloc(triCount * 4 * 8, 16);
      const toPtr = s.alloc(triCount, 16);
      const edPtr = s.alloc(edgeCount * 6 * 8, 16);
      const eoPtr = s.alloc(ownerCount * 4, 16);
      const eoffPtr = s.alloc((edgeCount + 1) * 4, 16);
      const camPtr = s.alloc(HLR_CAM_PARAMS_LEN * 8, 16);
      const outSegPtr = s.alloc(maxSegments * HLR_OUT_SEGMENT_STRIDE * 8, 16);
      const outIdxPtr = s.alloc(maxSegments * 4, 16);
      const outStatsPtr = s.alloc(8, 16);

      const buf = s.raw.memory.buffer;
      if (triCount > 0) {
        const tv = new Float64Array(buf, s.raw.toOffset(tvPtr), triCount * 9);
        const ta = new Float64Array(buf, s.raw.toOffset(taPtr), triCount * 4);
        const to = new Uint8Array(buf, s.raw.toOffset(toPtr), triCount);
        for (let i = 0; i < triCount; i += 1) {
          const t = triangles[i]!;
          const vb = i * 9;
          tv[vb] = t.v0x; tv[vb + 1] = t.v0y; tv[vb + 2] = t.v0z;
          tv[vb + 3] = t.v1x; tv[vb + 4] = t.v1y; tv[vb + 5] = t.v1z;
          tv[vb + 6] = t.v2x; tv[vb + 7] = t.v2y; tv[vb + 8] = t.v2z;
          const ab = i * 4;
          ta[ab] = t.screenMinX; ta[ab + 1] = t.screenMaxX;
          ta[ab + 2] = t.screenMinY; ta[ab + 3] = t.screenMaxY;
          to[i] = t.canOcclude ? 1 : 0;
        }
      }

      const ed = new Float64Array(buf, s.raw.toOffset(edPtr), edgeCount * 6);
      const eo = ownerCount > 0 ? new Uint32Array(buf, s.raw.toOffset(eoPtr), ownerCount) : null;
      const eoff = new Uint32Array(buf, s.raw.toOffset(eoffPtr), edgeCount + 1);
      let cursor = 0;
      for (let i = 0; i < edgeCount; i += 1) {
        const e = edges[i]!;
        const eb = i * 6;
        ed[eb] = e.ax; ed[eb + 1] = e.ay; ed[eb + 2] = e.az;
        ed[eb + 3] = e.bx; ed[eb + 4] = e.by; ed[eb + 5] = e.bz;
        eoff[i] = cursor;
        for (let j = 0; j < e.ownerTriIds.length; j += 1) {
          eo![cursor] = e.ownerTriIds[j]! >>> 0;
          cursor += 1;
        }
      }
      eoff[edgeCount] = cursor;

      const cam = new Float64Array(buf, s.raw.toOffset(camPtr), HLR_CAM_PARAMS_LEN);
      for (let i = 0; i < 16; i += 1) cam[i] = viewProj[i] ?? 0;
      for (let i = 0; i < 16; i += 1) cam[16 + i] = camera.viewMatrix[i] ?? 0;
      cam[32] = camBasis.position[0]; cam[33] = camBasis.position[1]; cam[34] = camBasis.position[2];
      cam[35] = camBasis.forward[0]; cam[36] = camBasis.forward[1]; cam[37] = camBasis.forward[2];
      cam[38] = camBasis.isOrthographic ? 1 : 0;
      cam[39] = ndcDepthRange === "zero-to-one" ? 1 : 0;
      cam[40] = camera.viewportWidth;
      cam[41] = camera.viewportHeight;
      cam[42] = opts.hiddenLineRemoval ? 1 : 0;
      cam[43] = opts.visibilitySampleStepPx;
      cam[44] = opts.depthBias;
      cam[45] = opts.minSegmentLengthPx;

      const rc = s.callI32(
        tvPtr, taPtr, toPtr, triCount >>> 0,
        edPtr, eoPtr, eoffPtr, edgeCount >>> 0,
        camPtr, outSegPtr, outIdxPtr, maxSegments >>> 0, outStatsPtr,
      );
      if (rc === FFI_ERR_BUDGET_EXCEEDED) return "retry";
      if (rc < 0) return null;

      const outBuf = s.raw.memory.buffer;
      const stats = new Uint32Array(outBuf, s.raw.toOffset(outStatsPtr), 2);
      const emitted = stats[0]!;
      const occludedCount = stats[1]!;
      const segData = new Float64Array(outBuf, s.raw.toOffset(outSegPtr), emitted * HLR_OUT_SEGMENT_STRIDE);
      const idxData = new Uint32Array(outBuf, s.raw.toOffset(outIdxPtr), emitted);
      const segments: WasmHlrVisibleSegment<TKind>[] = new Array(emitted);
      for (let i = 0; i < emitted; i += 1) {
        const edge = edges[idxData[i]!]!;
        const b = i * HLR_OUT_SEGMENT_STRIDE;
        segments[i] = {
          kind: edge.kind,
          ax: segData[b]!, ay: segData[b + 1]!, az: segData[b + 2]!,
          bx: segData[b + 3]!, by: segData[b + 4]!, bz: segData[b + 5]!,
          sax: segData[b + 6]!, say: segData[b + 7]!, saDepth: segData[b + 8]!,
          sbx: segData[b + 9]!, sby: segData[b + 10]!, sbDepth: segData[b + 11]!,
          avgNx: edge.avgNx, avgNy: edge.avgNy, avgNz: edge.avgNz,
          dihedralAngleDeg: edge.dihedralAngleDeg,
        };
      }
      return { segments, occludedCount };
    });

  const initialCap = Math.max(64, edgeCount * 4);
  const first = runWithCap(initialCap);
  if (first !== "retry") return first;
  const maxCap = Math.max(initialCap + 1, edgeCount * 33);
  const second = runWithCap(maxCap);
  return second === "retry" ? null : second;
}
