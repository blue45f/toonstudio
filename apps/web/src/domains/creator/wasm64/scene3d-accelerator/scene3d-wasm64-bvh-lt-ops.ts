/**
 * `studio-wasm64-scene3d-kernels` BVH 빌드 · Lift3D 리샘플/마스크/사각형 격자 · 6패스 LT 합성 브리지.
 *
 * - `scene3d-wasm64-extended-ops.ts`와 분리된 독립 형제 모듈이다(SKP Worker 번들 그래프 비오염).
 * - 외부 런타임 의존성 0개이며 미로딩·미지원·입력 불일치 시 예외 없이 `null`을 반환한다(Fail-Closed).
 */

import {
  getReadyScene3dWasmKernel,
  type Scene3dRgbaBytes,
  type Scene3dWasmKernel,
  type Scene3dWasmRawAccess,
} from "./scene3d-wasm64-loader";

export const SCENE3D_LIFT3D_MASK_FLAG = Object.freeze({
  FloodBackground: 1 << 0,
  Despeckle: 1 << 1,
  KeepLargest: 1 << 2,
  BuildQuads: 1 << 3,
} as const);

export const SCENE3D_LIFT3D_COUNT_CARD_DEPTH_GAPS_EXPORT_NAME =
  "wasm_scene3d_lift3d_count_card_depth_gaps";
export const SCENE3D_LIFT3D_NORMALIZE_POSITIONS_EXPORT_NAME =
  "wasm_scene3d_lift3d_normalize_positions_f64";

const SLAB_LIMIT_BYTES = 32 * 1024 * 1024;
const MAX_FFI_BYTES = 0x3fff_ffff;
const FFI_ERR_OUT_OF_BOUNDS = -5;

export interface WasmPathtraceSahBvhResult {
  readonly nodeBounds: Float32Array;
  readonly nodeMeta: Uint32Array;
  readonly triIndex: Uint32Array;
  readonly nodeCount: number;
  readonly triangleCount: number;
  readonly maxDepth: number;
}

export interface WasmLift3dBoxGridResult {
  readonly width: number;
  readonly height: number;
  readonly color: Float64Array;
  readonly alpha: Float64Array;
  readonly luminance: Float64Array;
}

export interface WasmLift3dMaskRefineOptions {
  readonly floodBackground?: boolean;
  readonly despeckle?: boolean;
  readonly keepLargestPart?: boolean;
  readonly buildQuads?: boolean;
}

export interface WasmLift3dMaskRefineResult {
  readonly cells: Uint8Array;
  readonly bounds: { readonly minX: number; readonly minY: number; readonly maxX: number; readonly maxY: number } | null;
  readonly filled: number;
  readonly totalBeforeDrop: number;
  readonly droppedRatio: number;
  readonly quads: Uint8Array | null;
  readonly droppedPinches: number;
}

export interface WasmSixPassLtInput {
  readonly pixelCount: number;
  readonly flatColorRgba: Scene3dRgbaBytes;
  readonly shadowRgba: Scene3dRgbaBytes;
  readonly linearDepth: Float32Array;
  readonly near: number;
  readonly far: number;
  readonly fogNear: number;
  readonly fogFar: number;
  readonly tintRgbPacked: number;
}

export interface WasmLift3dCardDepthGapsResult {
  readonly crossings: number;
  readonly gaps: number;
  readonly maxGap: number;
}

export interface WasmLift3dVec3Like {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

export interface WasmLift3dNormalizedPositionsResult {
  readonly positions: Float64Array;
  readonly bounds: {
    readonly min: WasmLift3dVec3Like;
    readonly max: WasmLift3dVec3Like;
  };
}

export type WasmSixPassLtResult =
  | {
    readonly ok: true;
    readonly color: Uint8ClampedArray;
    readonly shadow: Uint8ClampedArray;
    readonly depth: Uint8ClampedArray;
  }
  | {
    readonly ok: false;
    readonly reason: "invalid-depth";
  };

type WasmPtr = number | bigint;
type RawWasmFn = (...args: WasmPtr[]) => WasmPtr | void;

interface ScratchScope {
  readonly raw: Scene3dWasmRawAccess;
  readonly nullPtr: WasmPtr;
  readonly alloc: (bytes: number, align?: number) => WasmPtr;
  readonly callI32: (...args: WasmPtr[]) => number;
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
  const fn = raw.exports[fnName];
  if (typeof fn !== "function") return null;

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
      callI32: (...args) => Number((fn as RawWasmFn)(...args)),
    });
  } catch {
    return null;
  } finally {
    if (slabUsed) raw.resetSlab();
    for (const item of heapFallback) raw.free(item.ptr, item.bytes, item.align);
  }
}

/** 1) 결정적 12-bin Binned-SAH BVH 빌드 (`studio-pathtrace-bvh.ts` 바이트 동등). */
export function tryWasmBuildPathtraceSahBvh(
  positions: Float32Array,
  indices: Uint32Array,
  kernelOverride?: Scene3dWasmKernel | null,
): WasmPathtraceSahBvhResult | null {
  const triangleCount = Math.floor(indices.length / 3);
  const vertexCount = Math.floor(positions.length / 3);
  if (!Number.isSafeInteger(triangleCount) || triangleCount <= 0 || vertexCount <= 0) return null;
  const idxUsed = triangleCount * 3;
  const posUsed = vertexCount * 3;
  const maxNodes = triangleCount * 2;
  if (maxNodes * 6 > 0x7fff_ffff) return null;

  return withScratch("wasm_scene3d_build_pathtrace_sah_bvh", kernelOverride, (s) => {
    // 모든 할당을 선행해 memory.grow 시 TypedArray 뷰 무효화를 방지한다.
    const posPtr = s.alloc(posUsed * 4);
    const idxPtr = s.alloc(idxUsed * 4);
    const nbPtr = s.alloc(maxNodes * 6 * 4);
    const nmPtr = s.alloc(maxNodes * 2 * 4);
    const tiPtr = s.alloc(triangleCount * 4);
    const sumPtr = s.alloc(16);

    const buf = s.raw.memory.buffer;
    new Float32Array(buf, s.raw.toOffset(posPtr), posUsed).set(positions.subarray(0, posUsed));
    new Uint32Array(buf, s.raw.toOffset(idxPtr), idxUsed).set(indices.subarray(0, idxUsed));

    const rc = s.callI32(
      posPtr,
      vertexCount >>> 0,
      idxPtr,
      idxUsed >>> 0,
      nbPtr,
      nmPtr,
      tiPtr,
      sumPtr,
    );
    if (rc <= 0) return null;

    const outBuf = s.raw.memory.buffer;
    const summary = new Uint32Array(outBuf, s.raw.toOffset(sumPtr), 2);
    const nodeCount = summary[0]!;
    const maxDepth = summary[1]!;
    if (nodeCount === 0 || nodeCount > maxNodes) return null;
    return {
      nodeBounds: new Float32Array(outBuf, s.raw.toOffset(nbPtr), nodeCount * 6).slice(),
      nodeMeta: new Uint32Array(outBuf, s.raw.toOffset(nmPtr), nodeCount * 2).slice(),
      triIndex: new Uint32Array(outBuf, s.raw.toOffset(tiPtr), triangleCount).slice(),
      nodeCount,
      triangleCount,
      maxDepth,
    };
  });
}

/** 2) Lift3D 알파 가중 박스 리샘플링 (`resampleStudioLift3dImage` 바이트 동등). */
export function tryWasmResampleLift3dBoxGrid(
  pixels: Scene3dRgbaBytes,
  srcWidth: number,
  srcHeight: number,
  dstWidth: number,
  dstHeight: number,
  kernelOverride?: Scene3dWasmKernel | null,
): WasmLift3dBoxGridResult | null {
  if (
    !Number.isSafeInteger(srcWidth) || !Number.isSafeInteger(srcHeight)
    || !Number.isSafeInteger(dstWidth) || !Number.isSafeInteger(dstHeight)
    || srcWidth < 1 || srcHeight < 1 || dstWidth < 1 || dstHeight < 1
  ) {
    return null;
  }
  const srcBytes = srcWidth * srcHeight * 4;
  const dstPx = dstWidth * dstHeight;
  if (pixels.length !== srcBytes || !Number.isSafeInteger(dstPx)) return null;

  return withScratch("wasm_scene3d_lift3d_resample_box_grid", kernelOverride, (s) => {
    const srcPtr = s.alloc(srcBytes);
    const colorPtr = s.alloc(dstPx * 3 * 8, 16);
    const alphaPtr = s.alloc(dstPx * 8, 16);
    const lumaPtr = s.alloc(dstPx * 8, 16);

    new Uint8Array(s.raw.memory.buffer, s.raw.toOffset(srcPtr), srcBytes).set(pixels);
    const rc = s.callI32(
      srcPtr,
      srcWidth >>> 0,
      srcHeight >>> 0,
      dstWidth >>> 0,
      dstHeight >>> 0,
      colorPtr,
      alphaPtr,
      lumaPtr,
    );
    if (rc < 0) return null;

    const outBuf = s.raw.memory.buffer;
    return {
      width: dstWidth,
      height: dstHeight,
      color: new Float64Array(outBuf, s.raw.toOffset(colorPtr), dstPx * 3).slice(),
      alpha: new Float64Array(outBuf, s.raw.toOffset(alphaPtr), dstPx).slice(),
      luminance: new Float64Array(outBuf, s.raw.toOffset(lumaPtr), dstPx).slice(),
    };
  });
}

/** 3) Lift3D 마스크 정제(플러드 필·despeckle·최대 성분)·바운즈·핀치 제거 사각형 격자. */
export function tryWasmRefineLift3dMaskAndQuads(
  cellsIn: Uint8Array,
  width: number,
  height: number,
  options: WasmLift3dMaskRefineOptions,
  kernelOverride?: Scene3dWasmKernel | null,
): WasmLift3dMaskRefineResult | null {
  if (!Number.isSafeInteger(width) || !Number.isSafeInteger(height) || width < 1 || height < 1) {
    return null;
  }
  const px = width * height;
  if (!Number.isSafeInteger(px) || cellsIn.length !== px) return null;
  const buildQuads = options.buildQuads === true;
  const quadLen = buildQuads ? Math.max(0, (width - 1) * (height - 1)) : 0;
  const F = SCENE3D_LIFT3D_MASK_FLAG;
  const flags = (options.floodBackground ? F.FloodBackground : 0)
    | (options.despeckle ? F.Despeckle : 0)
    | (options.keepLargestPart ? F.KeepLargest : 0)
    | (buildQuads ? F.BuildQuads : 0);

  return withScratch("wasm_scene3d_lift3d_refine_mask_and_quads", kernelOverride, (s) => {
    const inPtr = s.alloc(px);
    const outPtr = s.alloc(px);
    const boundsPtr = s.alloc(6 * 4);
    const quadsPtr = buildQuads && quadLen > 0 ? s.alloc(quadLen) : s.nullPtr;

    new Uint8Array(s.raw.memory.buffer, s.raw.toOffset(inPtr), px).set(cellsIn);
    const droppedPinches = s.callI32(
      inPtr,
      width >>> 0,
      height >>> 0,
      flags >>> 0,
      outPtr,
      boundsPtr,
      quadsPtr,
    );
    if (droppedPinches < 0) return null;

    const outBuf = s.raw.memory.buffer;
    const b = new Uint32Array(outBuf, s.raw.toOffset(boundsPtr), 6);
    const filled = b[4]!;
    const totalBeforeDrop = b[5]!;
    const droppedRatio = totalBeforeDrop === 0 || filled >= totalBeforeDrop
      ? 0
      : (totalBeforeDrop - filled) / totalBeforeDrop;
    return {
      cells: new Uint8Array(outBuf, s.raw.toOffset(outPtr), px).slice(),
      bounds: filled === 0 ? null : { minX: b[0]!, minY: b[1]!, maxX: b[2]!, maxY: b[3]! },
      filled,
      totalBeforeDrop,
      droppedRatio,
      quads: buildQuads
        ? (quadLen > 0
          ? new Uint8Array(outBuf, s.raw.toOffset(quadsPtr), quadLen).slice()
          : new Uint8Array(0))
        : null,
      droppedPinches,
    };
  });
}

/** 4) 웹툰 6패스 LT 밑색·그림자·공기원근 단일 패스 합성. */
export function tryWasmAssembleSixPassLtLayers(
  input: WasmSixPassLtInput,
  kernelOverride?: Scene3dWasmKernel | null,
): WasmSixPassLtResult | null {
  const px = input.pixelCount;
  if (!Number.isSafeInteger(px) || px < 0) return null;
  const rgbaLen = px * 4;
  if (
    input.flatColorRgba.length !== rgbaLen
    || input.shadowRgba.length !== rgbaLen
    || input.linearDepth.length !== px
  ) {
    return null;
  }
  if (px === 0) {
    return {
      ok: true,
      color: new Uint8ClampedArray(0),
      shadow: new Uint8ClampedArray(0),
      depth: new Uint8ClampedArray(0),
    };
  }

  return withScratch("wasm_scene3d_assemble_six_pass_lt_layers", kernelOverride, (s) => {
    const flatPtr = s.alloc(rgbaLen);
    const shPtr = s.alloc(rgbaLen);
    const depPtr = s.alloc(px * 4);
    const outCPtr = s.alloc(rgbaLen);
    const outSPtr = s.alloc(rgbaLen);
    const outDPtr = s.alloc(rgbaLen);

    const buf = s.raw.memory.buffer;
    new Uint8Array(buf, s.raw.toOffset(flatPtr), rgbaLen).set(input.flatColorRgba);
    new Uint8Array(buf, s.raw.toOffset(shPtr), rgbaLen).set(input.shadowRgba);
    new Float32Array(buf, s.raw.toOffset(depPtr), px).set(input.linearDepth);

    const rc = s.callI32(
      px >>> 0,
      flatPtr,
      shPtr,
      depPtr,
      input.near,
      input.far,
      input.fogNear,
      input.fogFar,
      input.tintRgbPacked >>> 0,
      outCPtr,
      outSPtr,
      outDPtr,
    );
    if (rc === FFI_ERR_OUT_OF_BOUNDS) {
      return { ok: false, reason: "invalid-depth" };
    }
    if (rc < 0) return null;

    const outBuf = s.raw.memory.buffer;
    return {
      ok: true,
      color: new Uint8ClampedArray(new Uint8Array(outBuf, s.raw.toOffset(outCPtr), rgbaLen).slice()),
      shadow: new Uint8ClampedArray(new Uint8Array(outBuf, s.raw.toOffset(outSPtr), rgbaLen).slice()),
      depth: new Uint8ClampedArray(new Uint8Array(outBuf, s.raw.toOffset(outDPtr), rgbaLen).slice()),
    };
  });
}

/** 5) Lift3D 시차 카드 깊이 틈 집계 (`countStudioLift3dCardDepthGaps` 동등). */
export function tryWasmCountLift3dCardDepthGaps(
  cards: readonly Uint8Array[],
  width: number,
  height: number,
  kernelOverride?: Scene3dWasmKernel | null,
): WasmLift3dCardDepthGapsResult | null {
  if (!Number.isSafeInteger(width) || !Number.isSafeInteger(height) || width < 1 || height < 1) {
    return null;
  }
  const faceCount = width * height;
  const cardCount = cards.length;
  if (!Number.isSafeInteger(faceCount) || faceCount > 0x7fff_ffff || cardCount > 0x7fff_ffff) {
    return null;
  }
  const totalBytes = cardCount * faceCount;
  if (!Number.isSafeInteger(totalBytes) || totalBytes > MAX_FFI_BYTES) return null;
  for (let i = 0; i < cardCount; i += 1) {
    if (cards[i]!.length !== faceCount) return null;
  }

  return withScratch(SCENE3D_LIFT3D_COUNT_CARD_DEPTH_GAPS_EXPORT_NAME, kernelOverride, (s) => {
    const cardsPtr = totalBytes > 0 ? s.alloc(totalBytes, 16) : s.nullPtr;
    const summaryPtr = s.alloc(3 * 4, 16);

    if (totalBytes > 0) {
      const dst = new Uint8Array(s.raw.memory.buffer, s.raw.toOffset(cardsPtr), totalBytes);
      for (let i = 0; i < cardCount; i += 1) {
        dst.set(cards[i]!, i * faceCount);
      }
    }

    const rc = s.callI32(cardsPtr, cardCount >>> 0, width >>> 0, height >>> 0, summaryPtr);
    if (rc < 0) return null;

    const summary = new Uint32Array(s.raw.memory.buffer, s.raw.toOffset(summaryPtr), 3);
    return {
      crossings: summary[0]!,
      gaps: summary[1]!,
      maxGap: summary[2]!,
    };
  });
}

/** 6) Lift3D 인터리브 `f64` 정점 정규화·접지 (`normalizeStudioLift3dPositions` 0-ULP 동등). */
export function tryWasmNormalizeLift3dPositions(
  positions: Float64Array | readonly WasmLift3dVec3Like[],
  targetHeight: number,
  kernelOverride?: Scene3dWasmKernel | null,
): WasmLift3dNormalizedPositionsResult | null {
  if (!Number.isFinite(targetHeight) || targetHeight <= 0) return null;
  const isFlat = positions instanceof Float64Array;
  if (isFlat && (positions.length === 0 || positions.length % 3 !== 0)) return null;
  const vertexCount = isFlat ? positions.length / 3 : positions.length;
  if (!Number.isSafeInteger(vertexCount) || vertexCount < 1 || vertexCount > 0x7fff_ffff) {
    return null;
  }
  const coordLen = vertexCount * 3;
  const coordBytes = coordLen * 8;
  if (!Number.isSafeInteger(coordBytes) || coordBytes > MAX_FFI_BYTES) return null;

  return withScratch(SCENE3D_LIFT3D_NORMALIZE_POSITIONS_EXPORT_NAME, kernelOverride, (s) => {
    // 모든 할당을 선행해 memory.grow 시 TypedArray 뷰 무효화를 방지한다.
    const inPtr = s.alloc(coordBytes, 16);
    const outPtr = s.alloc(coordBytes, 16);
    const boundsPtr = s.alloc(6 * 8, 16);

    const inView = new Float64Array(s.raw.memory.buffer, s.raw.toOffset(inPtr), coordLen);
    if (isFlat) {
      inView.set(positions);
    } else {
      for (let i = 0; i < vertexCount; i += 1) {
        const p = positions[i]!;
        const o = i * 3;
        inView[o] = p.x;
        inView[o + 1] = p.y;
        inView[o + 2] = p.z;
      }
    }

    const rc = s.callI32(inPtr, vertexCount >>> 0, targetHeight, outPtr, boundsPtr);
    if (rc !== vertexCount) return null;

    const outBuf = s.raw.memory.buffer;
    const outPositions = new Float64Array(outBuf, s.raw.toOffset(outPtr), coordLen).slice();
    const b = new Float64Array(outBuf, s.raw.toOffset(boundsPtr), 6);
    return {
      positions: outPositions,
      bounds: {
        min: { x: b[0]!, y: b[1]!, z: b[2]! },
        max: { x: b[3]!, y: b[4]!, z: b[5]! },
      },
    };
  });
}
