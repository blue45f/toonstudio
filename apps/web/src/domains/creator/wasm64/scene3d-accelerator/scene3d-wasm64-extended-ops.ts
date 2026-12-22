/**
 * `studio-wasm64-scene3d-kernels` 확장 커널 타입 안전 TS 브리지 (`scene3d-wasm64-extended-ops`).
 *
 * - 정본 LT 5종 + WebGPU RGBA 리드백 정규화
 * - OpenSKP 메시 토폴로지 분석 및 인덱스 프리미티브 병합
 * - Hybrid DCC 8브러시 스컬프트 + CSR 인접 구축
 * - 배치 Two-Bone IK 및 반각 Slerp 트위스트·4분절 시선 분배
 * - 커널 미로딩·미지원·입력 불일치 시 예외 없이 `null`을 반환(Fail-Closed).
 */

import {
  getReadyScene3dWasmKernel,
  SCENE3D_LT_FUSED_EXPORT_NAME,
  SCENE3D_LT_FUSED_FLAG,
  SCENE3D_LT_FUSED_PARAMS_LEN,
  type Scene3dRgbaBytes,
  type Scene3dVec3,
  type Scene3dWasmBackend,
  type Scene3dWasmKernel,
  type Scene3dWasmRawAccess,
} from "./scene3d-wasm64-loader";
import {
  createScene3dPersistentArena,
  type Scene3dArenaSlot,
  type Scene3dPersistentArena,
} from "./scene3d-wasm64-persistent-arena";

export const SCENE3D_KERNELS_EXPECTED_EXT_CAPABILITIES = 0x1f;
export const SCENE3D_EXT_CAP = Object.freeze({
  Simd128Accel: 1 << 0,
  LtCanonicalStages: 1 << 1,
  SkpTopologyMerge: 1 << 2,
  HybridSculpt8Brush: 1 << 3,
  PoseIkGaze: 1 << 4,
} as const);

export const SCENE3D_HYBRID_SCULPT_BRUSH = Object.freeze({
  Grab: 0, Smooth: 1, Inflate: 2, Clay: 3, Crease: 4, Flatten: 5, Scrape: 6, SnakeHook: 7,
} as const);
export type Scene3dHybridSculptBrushCode =
  (typeof SCENE3D_HYBRID_SCULPT_BRUSH)[keyof typeof SCENE3D_HYBRID_SCULPT_BRUSH];

export const SCENE3D_IK_LIMB_IN_STRIDE = 16 as const;
export const SCENE3D_IK_LIMB_OUT_STRIDE = 18 as const;
export const SCENE3D_IK_FLAG_CLAMP_FLOOR = 1 << 0;
export const SCENE3D_IK_FLAG_SOFT_EXTENSION = 1 << 1;
export const SCENE3D_IK_STATUS_REACHABLE = 1 << 0;
export const SCENE3D_IK_STATUS_FLOOR_CLAMPED = 1 << 1;
export const SCENE3D_IK_STATUS_SOFT_CLAMPED = 1 << 2;

export const SCENE3D_TWIST_IN_STRIDE = 5 as const;
export const SCENE3D_TWIST_OUT_STRIDE = 4 as const;
export const SCENE3D_GAZE_IN_STRIDE = 6 as const;
export const SCENE3D_GAZE_OUT_STRIDE = 27 as const;

export type Scene3dQuat4 = readonly [number, number, number, number];

export interface WasmLtDepthEdgeChannelsInput {
  readonly width: number;
  readonly height: number;
  readonly depth: Float32Array;
  readonly orthoOffset?: number | null;
  readonly includeCreases?: boolean;
  readonly includeSeparateChannels?: boolean;
}
export interface WasmLtDepthEdgeChannelsResult {
  readonly contour: Uint8ClampedArray;
  readonly crease: Uint8ClampedArray;
  readonly occluded: Uint8ClampedArray;
  readonly activeContourPixels: number;
}
export interface WasmLtNormalEdgesInput {
  readonly width: number;
  readonly height: number;
  readonly normalRgba: Scene3dRgbaBytes;
  readonly depth: Float32Array;
  readonly orthoOffset?: number | null;
  readonly creaseAngleDegrees: number;
}
export interface WasmLtStrokeInput {
  readonly response: Scene3dRgbaBytes;
  readonly width: number;
  readonly height: number;
  readonly widthPx: number;
  readonly variableWidths?: Float32Array | null;
  readonly diagonalMidpoints?: boolean;
}
export interface WasmWebGpuReadbackInput {
  readonly width: number;
  readonly height: number;
  readonly rgba: Scene3dRgbaBytes;
  readonly rowStrideBytes?: number;
  readonly flipY?: boolean;
  readonly zeroTransparentRgb?: boolean;
}
export interface WasmSkpPrimitiveGeometry {
  readonly positions: Float32Array | Float64Array;
  readonly normals: Float32Array;
  readonly uvs: Float32Array;
  readonly indices: Uint32Array;
}
export interface WasmSkpTopologyInput {
  readonly positions?: Float32Array | Float64Array;
  readonly indices?: Uint32Array;
  readonly primitives?: readonly Pick<WasmSkpPrimitiveGeometry, "positions" | "indices">[];
  readonly orientationTriangleBudget?: number;
}
export interface WasmSkpTopologyResult {
  readonly vertexCount: number;
  readonly triangleCount: number;
  readonly degenerateTriangles: number;
  readonly sharedEdges: number;
  readonly conflictingEdges: number;
  readonly nonManifoldEdges: number;
  readonly coplanarZFightingPairs: number;
  readonly orientationChecked: boolean;
  readonly hasNonFinite: boolean;
  readonly boundsMin: Scene3dVec3 | null;
  readonly boundsMax: Scene3dVec3 | null;
}
export interface WasmSkpMergeResult {
  readonly positions: Float32Array;
  readonly normals: Float32Array;
  readonly uvs: Float32Array;
  readonly indices: Uint32Array;
  readonly vertexCount: number;
  readonly indexCount: number;
}
export interface WasmHybridSculptInput {
  readonly positions: Float32Array;
  readonly indices?: Uint32Array | null;
  readonly normals?: Float32Array | null;
  readonly mask?: Float32Array | null;
  readonly csrOffsets?: Uint32Array | null;
  readonly csrNeighbors?: Uint32Array | null;
  readonly brushKind: Scene3dHybridSculptBrushCode;
  readonly symmetryMask?: number;
  readonly center: Scene3dVec3;
  readonly direction?: Scene3dVec3 | null;
  readonly radius: number;
  readonly strength: number;
}
export interface WasmSculptCsrResult {
  readonly offsets: Uint32Array;
  readonly neighbors: Uint32Array;
  readonly neighborCount: number;
}
export interface WasmTwoBoneIkLimbSpec {
  readonly root: Scene3dVec3;
  readonly pole: Scene3dVec3;
  readonly target: Scene3dVec3;
  readonly upperLen: number;
  readonly lowerLen: number;
  readonly poleRollMode?: 0 | 1 | 2;
  readonly floorY?: number;
  readonly footSoleOffset?: number;
  readonly clampFloor?: boolean;
  readonly softExtensionRatio?: number;
}
export interface WasmTwoBoneIkSolvedLimb {
  readonly mid: Scene3dVec3;
  readonly end: Scene3dVec3;
  readonly upperQuat: Scene3dQuat4;
  readonly lowerQuat: Scene3dQuat4;
  readonly bendAngleRad: number;
  readonly targetError: number;
  readonly clampedTargetY: number;
  readonly statusBits: number;
  readonly reachable: boolean;
  readonly floorClamped: boolean;
}
export interface WasmBatchTwoBoneIkResult {
  readonly rawOut: Float32Array;
  readonly limbs: readonly WasmTwoBoneIkSolvedLimb[];
  readonly solvedCount: number;
}
export interface WasmQuatTwistItem {
  readonly quat: Scene3dQuat4;
  readonly weight?: number;
}
export interface WasmGazeActorInput {
  readonly headWorld: Scene3dVec3;
  readonly targetWorld: Scene3dVec3;
}
export interface WasmGazeActorResult {
  readonly rawYawDeg: number;
  readonly rawPitchDeg: number;
  readonly inComfortCone: boolean;
  readonly boneAnglesDeg: {
    readonly spine: readonly [number, number];
    readonly neck: readonly [number, number];
    readonly head: readonly [number, number];
    readonly eyes: readonly [number, number];
  };
  readonly boneQuats: {
    readonly spine: Scene3dQuat4;
    readonly neck: Scene3dQuat4;
    readonly head: Scene3dQuat4;
    readonly eyes: Scene3dQuat4;
  };
}
export interface WasmDistributeTwistAndGazeInput {
  readonly twists?: readonly WasmQuatTwistItem[];
  readonly gazes?: readonly WasmGazeActorInput[];
}
export interface WasmDistributeTwistAndGazeResult {
  readonly twistQuats: readonly Scene3dQuat4[];
  readonly gazes: readonly WasmGazeActorResult[];
}
export interface WasmLtFusedLineResponsesInput {
  readonly width: number; readonly height: number;
  readonly fullWidth?: number; readonly fullHeight?: number;
  readonly rgba: Scene3dRgbaBytes; readonly luminance: Float32Array;
  readonly depth?: Float32Array | null; readonly normalRgba?: Scene3dRgbaBytes | null;
  readonly outlineWidths?: Float32Array | null; readonly masked: boolean;
  readonly widthPx: number; readonly strength: number; readonly accuracy: number;
  readonly scaleAwareAccuracy: boolean; readonly exteriorOutlineStrength: number;
  readonly depthEnabled: boolean; readonly depthStrength: number; readonly depthOutlineOnly: boolean;
  readonly smoothing: number; readonly textureLineEnabled: boolean; readonly textureLineStrength: number;
  readonly creaseAngleDegrees: number; readonly hiddenLineRemoval: boolean;
  readonly interiorSuppressionEnabled: boolean; readonly interiorSuppressionStrength: number;
  readonly widthReferenceHeight?: number | null;
  readonly depthProjection?: { readonly kind: "perspective" | "orthographic"; readonly nearMeters: number; readonly farMeters: number } | null;
  readonly distanceWidth?: { readonly nearPx: number; readonly farPx: number; readonly referenceMeters: number } | null;
  readonly outMain?: Uint8ClampedArray; readonly outTexture?: Uint8ClampedArray;
}
export interface WasmLtFusedLineResponsesResult {
  readonly main: Uint8ClampedArray; readonly texture: Uint8ClampedArray | null;
  readonly activeMainPixels: number; readonly backend: Scene3dWasmBackend;
}

type WasmPtr = number | bigint;
type RawWasmFn = (...args: WasmPtr[]) => WasmPtr | void;

const SLAB_LIMIT_BYTES = 32 * 1024 * 1024;

interface ExtScope {
  readonly raw: Scene3dWasmRawAccess;
  readonly nullPtr: WasmPtr;
  readonly alloc: (bytes: number, align?: number) => WasmPtr;
  readonly putU8: (src: Scene3dRgbaBytes) => WasmPtr;
  readonly putU32: (src: Uint32Array) => WasmPtr;
  readonly putF32: (src: Float32Array | readonly number[]) => WasmPtr;
  readonly readU8Clamped: (ptr: WasmPtr, len: number) => Uint8ClampedArray;
  readonly readU32: (ptr: WasmPtr, len: number) => Uint32Array;
  readonly readF32: (ptr: WasmPtr, len: number) => Float32Array;
  readonly readF32Into: (ptr: WasmPtr, dst: Float32Array) => void;
  readonly callI32: (fnName: string, ...args: WasmPtr[]) => number;
}

function withExtFrame<T>(
  requiredCap: number,
  fnName: string,
  kernelOverride: Scene3dWasmKernel | null | undefined,
  body: (s: ExtScope) => T | null,
): T | null {
  const kernel = kernelOverride ?? getReadyScene3dWasmKernel();
  if (!kernel) return null;
  const raw = kernel.getRawAccess();
  if (raw.isDisposed() || (raw.extCapabilities & requiredCap) !== requiredCap) return null;
  if (typeof raw.exports[fnName] !== "function") return null;

  const memory = raw.memory;
  const heapFallback: Array<{ readonly ptr: WasmPtr; readonly bytes: number; readonly align: number }> = [];
  let slabUsed = false;

  const alloc = (bytesLen: number, align = 16): WasmPtr => {
    if (bytesLen <= 0) return raw.nullPtr;
    const effAlign = Math.max(16, align);
    if (bytesLen <= SLAB_LIMIT_BYTES) {
      const p = raw.allocSlab(bytesLen, effAlign);
      if (raw.toOffset(p) !== 0) { slabUsed = true; return p; }
    }
    const p = raw.alloc(bytesLen, effAlign);
    if (raw.toOffset(p) === 0) throw new Error(`scene3d WASM 할당 실패(${bytesLen} B)`);
    heapFallback.push({ ptr: p, bytes: bytesLen, align: effAlign });
    return p;
  };

  const scope: ExtScope = {
    raw, nullPtr: raw.nullPtr, alloc,
    putU8(src) {
      if (src.byteLength === 0) return raw.nullPtr;
      const p = alloc(src.byteLength);
      new Uint8Array(memory.buffer, raw.toOffset(p), src.byteLength).set(src);
      return p;
    },
    putU32(src) {
      if (src.length === 0) return raw.nullPtr;
      const p = alloc(src.byteLength);
      new Uint32Array(memory.buffer, raw.toOffset(p), src.length).set(src);
      return p;
    },
    putF32(src) {
      const arr = src instanceof Float32Array ? src : new Float32Array(src);
      if (arr.length === 0) return raw.nullPtr;
      const p = alloc(arr.byteLength);
      new Float32Array(memory.buffer, raw.toOffset(p), arr.length).set(arr);
      return p;
    },
    readU8Clamped: (p, n) => new Uint8ClampedArray(new Uint8Array(memory.buffer, raw.toOffset(p), n).slice()),
    readU32: (p, n) => new Uint32Array(memory.buffer, raw.toOffset(p), n).slice(),
    readF32: (p, n) => new Float32Array(memory.buffer, raw.toOffset(p), n).slice(),
    readF32Into: (p, dst) => { if (dst.length > 0) dst.set(new Float32Array(memory.buffer, raw.toOffset(p), dst.length)); },
    callI32: (name, ...args) => Number((raw.exports[name] as RawWasmFn)(...args)),
  };

  try { return body(scope); }
  catch { return null; }
  finally {
    if (slabUsed) raw.resetSlab();
    for (const item of heapFallback) raw.free(item.ptr, item.bytes, item.align);
  }
}

/** 1) 정본 LT 깊이 윤곽/굴곡/차폐 3채널 추출 (`studio-bg3d-lt-depth-edges.ts` 100% 바이트 동등). */
export function tryWasmExtractLtDepthEdgeChannels(
  input: WasmLtDepthEdgeChannelsInput,
  kernel?: Scene3dWasmKernel | null,
): WasmLtDepthEdgeChannelsResult | null {
  const px = input.width * input.height;
  if (!Number.isSafeInteger(px) || px <= 0 || input.depth.length !== px) return null;
  return withExtFrame(SCENE3D_EXT_CAP.LtCanonicalStages, "wasm_scene3d_extract_lt_depth_edge_channels", kernel, (s) => {
    const hasOrtho = typeof input.orthoOffset === "number" && Number.isFinite(input.orthoOffset);
    const includeCreases = input.includeCreases !== false;
    const separate = input.includeSeparateChannels !== false;
    const flags = (hasOrtho ? 1 : 0) | (includeCreases ? 2 : 0);
    const dPtr = s.putF32(input.depth);
    const cPtr = s.alloc(px), crPtr = separate ? s.alloc(px) : s.nullPtr, occPtr = separate ? s.alloc(px) : s.nullPtr;
    const rc = s.callI32(
      "wasm_scene3d_extract_lt_depth_edge_channels",
      input.width >>> 0, input.height >>> 0, dPtr, hasOrtho ? input.orthoOffset! : 0, flags, cPtr, crPtr, occPtr,
    );
    if (rc < 0) return null;
    return {
      contour: s.readU8Clamped(cPtr, px),
      crease: separate ? s.readU8Clamped(crPtr, px) : new Uint8ClampedArray(px),
      occluded: separate ? s.readU8Clamped(occPtr, px) : new Uint8ClampedArray(px),
      activeContourPixels: rc,
    };
  });
}

/** 2) 정본 LT 법선 크리즈 추출 (`studio-bg3d-lt-normal-edges.ts` 100% 바이트 동등). */
export function tryWasmExtractLtNormalEdges(
  input: WasmLtNormalEdgesInput,
  kernel?: Scene3dWasmKernel | null,
): Uint8ClampedArray | null {
  const px = input.width * input.height;
  if (!Number.isSafeInteger(px) || px <= 0 || input.depth.length !== px || input.normalRgba.length !== px * 4) return null;
  return withExtFrame(SCENE3D_EXT_CAP.LtCanonicalStages, "wasm_scene3d_extract_lt_normal_edges", kernel, (s) => {
    const hasOrtho = typeof input.orthoOffset === "number" && Number.isFinite(input.orthoOffset);
    const nPtr = s.putU8(input.normalRgba), dPtr = s.putF32(input.depth), outPtr = s.alloc(px);
    const rc = s.callI32(
      "wasm_scene3d_extract_lt_normal_edges",
      input.width >>> 0, input.height >>> 0, nPtr, dPtr,
      hasOrtho ? input.orthoOffset! : 0, hasOrtho ? 1 : 0, input.creaseAngleDegrees, outPtr,
    );
    return rc < 0 ? null : s.readU8Clamped(outPtr, px);
  });
}

/** 3) 정본 LT 내부선 억제용 윤곽 근접도 확산 (`studio-bg3d-lt-line-suppression.ts` 100% 바이트 동등). */
export function tryWasmBuildLtOutlineProximity(
  evidence: Scene3dRgbaBytes,
  width: number,
  height: number,
  kernel?: Scene3dWasmKernel | null,
): Uint8ClampedArray | null {
  const px = width * height;
  if (!Number.isSafeInteger(px) || px <= 0 || evidence.length !== px) return null;
  return withExtFrame(SCENE3D_EXT_CAP.LtCanonicalStages, "wasm_scene3d_build_lt_outline_proximity", kernel, (s) => {
    const evPtr = s.putU8(evidence), outPtr = s.alloc(px);
    const rc = s.callI32("wasm_scene3d_build_lt_outline_proximity", evPtr, width >>> 0, height >>> 0, outPtr);
    return rc < 0 ? null : s.readU8Clamped(outPtr, px);
  });
}

/** 4) 정본 LT 연속/가변 선폭 스탬프 (`studio-bg3d-lt-line-stroke.ts` / `studio-bg3d-lt-variable-stroke.ts` 동등). */
export function tryWasmStrokeLtLineResponse(
  input: WasmLtStrokeInput,
  kernel?: Scene3dWasmKernel | null,
): Uint8ClampedArray | null {
  const px = input.width * input.height;
  if (!Number.isSafeInteger(px) || px <= 0 || input.response.length !== px) return null;
  if (input.variableWidths && input.variableWidths.length !== px) return null;
  return withExtFrame(SCENE3D_EXT_CAP.LtCanonicalStages, "wasm_scene3d_stroke_lt_line_response", kernel, (s) => {
    const rPtr = s.putU8(input.response);
    const vwPtr = input.variableWidths ? s.putF32(input.variableWidths) : s.nullPtr;
    const outPtr = s.alloc(px);
    const rc = s.callI32(
      "wasm_scene3d_stroke_lt_line_response",
      rPtr, input.width >>> 0, input.height >>> 0, input.widthPx, vwPtr,
      input.diagonalMidpoints === false ? 0 : 1, outPtr,
    );
    return rc < 0 ? null : s.readU8Clamped(outPtr, px);
  });
}

/** 5) WebGPU 256B 행 정렬 RGBA 리드백 정규화 (`studio-bg3d-readback-normalize.ts` 바이트 동등). */
export function tryWasmNormalizeWebGpuRgbaReadback(
  input: WasmWebGpuReadbackInput,
  kernel?: Scene3dWasmKernel | null,
): Uint8ClampedArray | null {
  const px = input.width * input.height;
  if (!Number.isSafeInteger(px) || px <= 0 || input.rgba.byteLength === 0) return null;
  return withExtFrame(SCENE3D_EXT_CAP.LtCanonicalStages, "wasm_scene3d_normalize_webgpu_rgba_readback", kernel, (s) => {
    const srcPtr = s.putU8(input.rgba), outPtr = s.alloc(px * 4);
    const flags = (input.flipY ? 1 : 0) | (input.zeroTransparentRgb ? 2 : 0);
    const rc = s.callI32(
      "wasm_scene3d_normalize_webgpu_rgba_readback",
      input.width >>> 0, input.height >>> 0, srcPtr, input.rgba.byteLength >>> 0,
      (input.rowStrideBytes ?? 0) >>> 0, flags, outPtr,
    );
    return rc < 0 ? null : s.readU8Clamped(outPtr, px * 4);
  });
}

/** 6) OpenSKP 메시 토폴로지·무결성 분석 (`studio-bg3d-skp-mesh-analysis.ts` 계약 일치). */
export function tryWasmAnalyzeSkpMeshTopology(
  input: WasmSkpTopologyInput,
  kernel?: Scene3dWasmKernel | null,
): WasmSkpTopologyResult | null {
  let positionsF32: Float32Array;
  let indicesU32: Uint32Array;
  if (input.primitives) {
    let totalV = 0, totalI = 0;
    for (const prim of input.primitives) {
      if (prim.positions.length % 3 !== 0 || prim.indices.length % 3 !== 0) return null;
      totalV += prim.positions.length / 3; totalI += prim.indices.length;
    }
    positionsF32 = new Float32Array(totalV * 3);
    indicesU32 = new Uint32Array(totalI);
    let vOff = 0, iOff = 0;
    for (const prim of input.primitives) {
      positionsF32.set(prim.positions, vOff * 3);
      for (let k = 0; k < prim.indices.length; k += 1) indicesU32[iOff + k] = prim.indices[k]! + vOff;
      vOff += prim.positions.length / 3; iOff += prim.indices.length;
    }
  } else if (input.positions && input.indices) {
    positionsF32 = input.positions instanceof Float32Array ? input.positions : new Float32Array(input.positions);
    indicesU32 = input.indices;
  } else {
    return null;
  }
  if (positionsF32.length % 3 !== 0 || indicesU32.length % 3 !== 0) return null;

  return withExtFrame(SCENE3D_EXT_CAP.SkpTopologyMerge, "wasm_scene3d_analyze_skp_mesh_topology", kernel, (s) => {
    const pPtr = s.putF32(positionsF32), iPtr = s.putU32(indicesU32);
    const cntPtr = s.alloc(9 * 4), bndPtr = s.alloc(6 * 4);
    const rc = s.callI32(
      "wasm_scene3d_analyze_skp_mesh_topology",
      pPtr, (positionsF32.length / 3) >>> 0, iPtr, indicesU32.length >>> 0,
      (input.orientationTriangleBudget ?? 0) >>> 0, cntPtr, bndPtr,
    );
    if (rc < 0) return null;
    const c = s.readU32(cntPtr, 9), b = s.readF32(bndPtr, 6);
    const hasVertices = (c[0] ?? 0) > 0 && (c[8] ?? 0) === 0;
    return {
      vertexCount: c[0] ?? 0, triangleCount: c[1] ?? 0, degenerateTriangles: c[2] ?? 0,
      sharedEdges: c[3] ?? 0, conflictingEdges: c[4] ?? 0, nonManifoldEdges: c[5] ?? 0,
      coplanarZFightingPairs: c[6] ?? 0, orientationChecked: (c[7] ?? 0) === 1, hasNonFinite: (c[8] ?? 0) === 1,
      boundsMin: hasVertices ? [b[0]!, b[1]!, b[2]!] : null,
      boundsMax: hasVertices ? [b[3]!, b[4]!, b[5]!] : null,
    };
  });
}

/** 7) 다중 OpenSKP 인덱스 프리미티브 단일 패스 병합 (`studio-bg3d-skp-mesh-merge.ts` 계약 일치). */
export function tryWasmMergeSkpIndexedPrimitives(
  primitives: readonly WasmSkpPrimitiveGeometry[],
  kernel?: Scene3dWasmKernel | null,
): WasmSkpMergeResult | null {
  const primCount = primitives.length;
  if (primCount === 0) {
    return {
      positions: new Float32Array(0), normals: new Float32Array(0),
      uvs: new Float32Array(0), indices: new Uint32Array(0), vertexCount: 0, indexCount: 0,
    };
  }
  const vCounts = new Uint32Array(primCount), iCounts = new Uint32Array(primCount);
  let totalV = 0, totalI = 0;
  for (let i = 0; i < primCount; i += 1) {
    const p = primitives[i]!;
    if (p.positions.length % 3 !== 0 || p.normals.length !== p.positions.length) return null;
    const vc = p.positions.length / 3;
    if (p.uvs.length !== vc * 2 || p.indices.length % 3 !== 0) return null;
    vCounts[i] = vc; iCounts[i] = p.indices.length; totalV += vc; totalI += p.indices.length;
  }

  return withExtFrame(SCENE3D_EXT_CAP.SkpTopologyMerge, "wasm_scene3d_merge_skp_indexed_primitives", kernel, (s) => {
    const mem = s.raw.memory;
    const vcPtr = s.putU32(vCounts), icPtr = s.putU32(iCounts);
    const inPosPtr = s.alloc(Math.max(16, totalV * 12)), inNrmPtr = s.alloc(Math.max(16, totalV * 12));
    const inUvPtr = s.alloc(Math.max(16, totalV * 8)), inIdxPtr = s.alloc(Math.max(16, totalI * 4));
    const outPosPtr = s.alloc(Math.max(16, totalV * 12)), outNrmPtr = s.alloc(Math.max(16, totalV * 12));
    const outUvPtr = s.alloc(Math.max(16, totalV * 8)), outIdxPtr = s.alloc(Math.max(16, totalI * 4));
    const metaPtr = s.alloc(16);

    const dstP = new Float32Array(mem.buffer, s.raw.toOffset(inPosPtr), totalV * 3);
    const dstN = new Float32Array(mem.buffer, s.raw.toOffset(inNrmPtr), totalV * 3);
    const dstU = new Float32Array(mem.buffer, s.raw.toOffset(inUvPtr), totalV * 2);
    const dstI = new Uint32Array(mem.buffer, s.raw.toOffset(inIdxPtr), totalI);
    let vOff = 0, iOff = 0;
    for (const p of primitives) {
      dstP.set(p.positions, vOff * 3); dstN.set(p.normals, vOff * 3);
      dstU.set(p.uvs, vOff * 2); dstI.set(p.indices, iOff);
      vOff += p.positions.length / 3; iOff += p.indices.length;
    }

    const rc = s.callI32(
      "wasm_scene3d_merge_skp_indexed_primitives",
      vcPtr, icPtr, primCount >>> 0, inPosPtr, inNrmPtr, inUvPtr, totalV >>> 0,
      inIdxPtr, totalI >>> 0, outPosPtr, outNrmPtr, outUvPtr, outIdxPtr, metaPtr,
    );
    if (rc < 0) return null;
    const meta = s.readU32(metaPtr, 2);
    const mergedV = meta[0] ?? 0, mergedI = meta[1] ?? 0;
    return {
      positions: s.readF32(outPosPtr, mergedV * 3), normals: s.readF32(outNrmPtr, mergedV * 3),
      uvs: s.readF32(outUvPtr, mergedV * 2), indices: s.readU32(outIdxPtr, mergedI),
      vertexCount: mergedV, indexCount: mergedI,
    };
  });
}

/** 8) Hybrid DCC 8브러시 스컬프트 제자리 변형 (`studio-hybrid-sculpt-kernel.ts` 일치). */
export function tryWasmHybridSculptDeform(
  input: WasmHybridSculptInput,
  kernel?: Scene3dWasmKernel | null,
): number | null {
  if (input.positions.length % 3 !== 0) return null;
  const vCnt = input.positions.length / 3;
  return withExtFrame(SCENE3D_EXT_CAP.HybridSculpt8Brush, "wasm_scene3d_hybrid_sculpt_deform_f32", kernel, (s) => {
    const pPtr = s.putF32(input.positions);
    const idxPtr = input.indices ? s.putU32(input.indices) : s.nullPtr;
    const nrmPtr = input.normals ? s.putF32(input.normals) : s.nullPtr;
    const mskPtr = input.mask ? s.putF32(input.mask) : s.nullPtr;
    const offPtr = input.csrOffsets ? s.putU32(input.csrOffsets) : s.nullPtr;
    const nbrPtr = input.csrNeighbors ? s.putU32(input.csrNeighbors) : s.nullPtr;
    const dir = input.direction ?? [0, 1, 0];
    const paramPtr = s.putF32([...input.center, ...dir, input.radius, input.strength]);
    const rc = s.callI32(
      "wasm_scene3d_hybrid_sculpt_deform_f32",
      pPtr, vCnt >>> 0, idxPtr, (input.indices?.length ?? 0) >>> 0, nrmPtr, mskPtr,
      offPtr, nbrPtr, (input.csrNeighbors?.length ?? 0) >>> 0,
      input.brushKind >>> 0, (input.symmetryMask ?? 0) >>> 0, input.direction ? 1 : 0, paramPtr,
    );
    if (rc < 0) return null;
    s.readF32Into(pPtr, input.positions);
    return rc;
  });
}

/** 9) 스컬프트 Smooth/라플라시안용 정점 인접 CSR 구축. */
export function tryWasmBuildSculptCsrAdjacency(
  indices: Uint32Array,
  vertexCount: number,
  options: { readonly dedupSorted?: boolean } = {},
  kernel?: Scene3dWasmKernel | null,
): WasmSculptCsrResult | null {
  if (indices.length % 3 !== 0 || !Number.isInteger(vertexCount) || vertexCount < 0) return null;
  return withExtFrame(SCENE3D_EXT_CAP.HybridSculpt8Brush, "wasm_scene3d_build_sculpt_csr_adjacency", kernel, (s) => {
    const maxNbr = Math.max(1, indices.length * 2);
    const iPtr = s.putU32(indices), offPtr = s.alloc((vertexCount + 1) * 4), nbrPtr = s.alloc(maxNbr * 4);
    const rc = s.callI32(
      "wasm_scene3d_build_sculpt_csr_adjacency",
      iPtr, indices.length >>> 0, vertexCount >>> 0, options.dedupSorted ? 1 : 0, offPtr, nbrPtr, maxNbr >>> 0,
    );
    return rc < 0 ? null : { offsets: s.readU32(offPtr, vertexCount + 1), neighbors: s.readU32(nbrPtr, rc), neighborCount: rc };
  });
}

/** 10) 배치 Two-Bone 해석적 IK 일괄 솔버 (폴 롤 모드 `0/1/2` + 발 접지 + 단위 사원수). */
export function tryWasmSolveBatchTwoBoneIk(
  limbs: readonly WasmTwoBoneIkLimbSpec[],
  kernel?: Scene3dWasmKernel | null,
): WasmBatchTwoBoneIkResult | null {
  const n = limbs.length;
  if (n === 0) return { rawOut: new Float32Array(0), limbs: [], solvedCount: 0 };
  const packed = new Float32Array(n * SCENE3D_IK_LIMB_IN_STRIDE);
  for (let i = 0; i < n; i += 1) {
    const l = limbs[i]!, o = i * SCENE3D_IK_LIMB_IN_STRIDE;
    packed[o] = l.root[0]; packed[o + 1] = l.root[1]; packed[o + 2] = l.root[2];
    packed[o + 3] = l.pole[0]; packed[o + 4] = l.pole[1]; packed[o + 5] = l.pole[2];
    packed[o + 6] = l.target[0]; packed[o + 7] = l.target[1]; packed[o + 8] = l.target[2];
    packed[o + 9] = l.upperLen; packed[o + 10] = l.lowerLen; packed[o + 11] = l.poleRollMode ?? 0;
    packed[o + 12] = l.floorY ?? 0; packed[o + 13] = l.footSoleOffset ?? 0;
    packed[o + 14] = (l.clampFloor ? SCENE3D_IK_FLAG_CLAMP_FLOOR : 0)
      | (l.softExtensionRatio !== undefined ? SCENE3D_IK_FLAG_SOFT_EXTENSION : 0);
    packed[o + 15] = l.softExtensionRatio ?? 0.999;
  }

  return withExtFrame(SCENE3D_EXT_CAP.PoseIkGaze, "wasm_scene3d_solve_batch_two_bone_ik_f32", kernel, (s) => {
    const inPtr = s.putF32(packed), outPtr = s.alloc(n * SCENE3D_IK_LIMB_OUT_STRIDE * 4);
    const rc = s.callI32("wasm_scene3d_solve_batch_two_bone_ik_f32", inPtr, n >>> 0, outPtr);
    if (rc < 0) return null;
    const rawOut = s.readF32(outPtr, n * SCENE3D_IK_LIMB_OUT_STRIDE);
    const solved: WasmTwoBoneIkSolvedLimb[] = [];
    for (let i = 0; i < n; i += 1) {
      const o = i * SCENE3D_IK_LIMB_OUT_STRIDE, statusBits = Math.trunc(rawOut[o + 17]!);
      solved.push({
        mid: [rawOut[o]!, rawOut[o + 1]!, rawOut[o + 2]!],
        end: [rawOut[o + 3]!, rawOut[o + 4]!, rawOut[o + 5]!],
        upperQuat: [rawOut[o + 6]!, rawOut[o + 7]!, rawOut[o + 8]!, rawOut[o + 9]!],
        lowerQuat: [rawOut[o + 10]!, rawOut[o + 11]!, rawOut[o + 12]!, rawOut[o + 13]!],
        bendAngleRad: rawOut[o + 14]!, targetError: rawOut[o + 15]!, clampedTargetY: rawOut[o + 16]!, statusBits,
        reachable: (statusBits & SCENE3D_IK_STATUS_REACHABLE) !== 0,
        floorClamped: (statusBits & SCENE3D_IK_STATUS_FLOOR_CLAMPED) !== 0,
      });
    }
    return { rawOut, limbs: solved, solvedCount: rc };
  });
}

/** 11) 배치 반각 Slerp 트위스트 분배 및 4분절 시선(LookAt) 일괄 회전 계산. */
export function tryWasmDistributeQuatTwistAndGaze(
  input: WasmDistributeTwistAndGazeInput,
  kernel?: Scene3dWasmKernel | null,
): WasmDistributeTwistAndGazeResult | null {
  const tCount = input.twists?.length ?? 0, gCount = input.gazes?.length ?? 0;
  if (tCount === 0 && gCount === 0) return { twistQuats: [], gazes: [] };

  const twistBuf = tCount > 0 ? new Float32Array(tCount * SCENE3D_TWIST_IN_STRIDE) : null;
  if (twistBuf && input.twists) {
    for (let i = 0; i < tCount; i += 1) {
      const item = input.twists[i]!, o = i * SCENE3D_TWIST_IN_STRIDE;
      twistBuf[o] = item.quat[0]; twistBuf[o + 1] = item.quat[1];
      twistBuf[o + 2] = item.quat[2]; twistBuf[o + 3] = item.quat[3]; twistBuf[o + 4] = item.weight ?? 0.5;
    }
  }
  const gazeBuf = gCount > 0 ? new Float32Array(gCount * SCENE3D_GAZE_IN_STRIDE) : null;
  if (gazeBuf && input.gazes) {
    for (let i = 0; i < gCount; i += 1) {
      const g = input.gazes[i]!, o = i * SCENE3D_GAZE_IN_STRIDE;
      gazeBuf[o] = g.headWorld[0]; gazeBuf[o + 1] = g.headWorld[1]; gazeBuf[o + 2] = g.headWorld[2];
      gazeBuf[o + 3] = g.targetWorld[0]; gazeBuf[o + 4] = g.targetWorld[1]; gazeBuf[o + 5] = g.targetWorld[2];
    }
  }

  return withExtFrame(SCENE3D_EXT_CAP.PoseIkGaze, "wasm_scene3d_distribute_quat_twist_and_gaze_f32", kernel, (s) => {
    const tInPtr = twistBuf ? s.putF32(twistBuf) : s.nullPtr;
    const tOutPtr = tCount > 0 ? s.alloc(tCount * SCENE3D_TWIST_OUT_STRIDE * 4) : s.nullPtr;
    const gInPtr = gazeBuf ? s.putF32(gazeBuf) : s.nullPtr;
    const gOutPtr = gCount > 0 ? s.alloc(gCount * SCENE3D_GAZE_OUT_STRIDE * 4) : s.nullPtr;
    const rc = s.callI32(
      "wasm_scene3d_distribute_quat_twist_and_gaze_f32",
      tInPtr, tCount >>> 0, tOutPtr, gInPtr, gCount >>> 0, gOutPtr,
    );
    if (rc < 0) return null;

    const twistQuats: Scene3dQuat4[] = [];
    if (tCount > 0) {
      const rawT = s.readF32(tOutPtr, tCount * SCENE3D_TWIST_OUT_STRIDE);
      for (let i = 0; i < tCount; i += 1) {
        const o = i * SCENE3D_TWIST_OUT_STRIDE;
        twistQuats.push([rawT[o]!, rawT[o + 1]!, rawT[o + 2]!, rawT[o + 3]!]);
      }
    }
    const gazes: WasmGazeActorResult[] = [];
    if (gCount > 0) {
      const rawG = s.readF32(gOutPtr, gCount * SCENE3D_GAZE_OUT_STRIDE);
      for (let i = 0; i < gCount; i += 1) {
        const o = i * SCENE3D_GAZE_OUT_STRIDE;
        gazes.push({
          rawYawDeg: rawG[o]!, rawPitchDeg: rawG[o + 1]!, inComfortCone: (rawG[o + 2] ?? 0) >= 0.5,
          boneAnglesDeg: {
            spine: [rawG[o + 3]!, rawG[o + 4]!], neck: [rawG[o + 5]!, rawG[o + 6]!],
            head: [rawG[o + 7]!, rawG[o + 8]!], eyes: [rawG[o + 9]!, rawG[o + 10]!],
          },
          boneQuats: {
            spine: [rawG[o + 11]!, rawG[o + 12]!, rawG[o + 13]!, rawG[o + 14]!],
            neck: [rawG[o + 15]!, rawG[o + 16]!, rawG[o + 17]!, rawG[o + 18]!],
            head: [rawG[o + 19]!, rawG[o + 20]!, rawG[o + 21]!, rawG[o + 22]!],
            eyes: [rawG[o + 23]!, rawG[o + 24]!, rawG[o + 25]!, rawG[o + 26]!],
          },
        });
      }
    }
    return { twistQuats, gazes };
  });
}

interface FusedLtArenaCacheEntry {
  readonly arena: Scene3dPersistentArena;
  readonly rgba: Scene3dArenaSlot<Uint8Array>;
  readonly luminance: Scene3dArenaSlot<Float32Array>;
  readonly paramsBytes: Scene3dArenaSlot<Uint8Array>;
  readonly outMain: Scene3dArenaSlot<Uint8ClampedArray>;
  depth: Scene3dArenaSlot<Float32Array> | null;
  normalRgba: Scene3dArenaSlot<Uint8Array> | null;
  outlineWidths: Scene3dArenaSlot<Float32Array> | null;
  outTexture: Scene3dArenaSlot<Uint8ClampedArray> | null;
  paramsBuf: ArrayBufferLike | null;
  paramsF64: Float64Array | null;
}

const fusedLtArenaCache = new WeakMap<Scene3dWasmKernel, FusedLtArenaCacheEntry>();

function getOrCreateFusedLtArena(kernel: Scene3dWasmKernel, px: number): FusedLtArenaCacheEntry | null {
  const existing = fusedLtArenaCache.get(kernel);
  if (existing && !existing.arena.getStats().disposed) return existing;
  const arena = createScene3dPersistentArena(kernel);
  if (!arena) return null;
  const entry: FusedLtArenaCacheEntry = {
    arena, rgba: arena.allocU8("lt_fused_rgba", px * 4, 16),
    luminance: arena.allocF32("lt_fused_luma", px, 16),
    paramsBytes: arena.allocU8("lt_fused_params_f64", SCENE3D_LT_FUSED_PARAMS_LEN * 8, 16),
    outMain: arena.allocU8Clamped("lt_fused_out_main", px, 16),
    depth: null, normalRgba: null, outlineWidths: null, outTexture: null, paramsBuf: null, paramsF64: null,
  };
  fusedLtArenaCache.set(kernel, entry);
  kernel.getRawAccess().onDispose(() => { fusedLtArenaCache.delete(kernel); entry.arena.dispose(); });
  return entry;
}

/** 12) 단일 호출 Zero-Copy 상주 아레나 융합 정본 LT 선 반응(주선 + 선택적 재질선). */
export function renderFusedLtLineResponsesWasm(
  input: WasmLtFusedLineResponsesInput,
  kernelOverride?: Scene3dWasmKernel | null,
): WasmLtFusedLineResponsesResult | null {
  const kernel = kernelOverride ?? getReadyScene3dWasmKernel();
  if (!kernel) return null;
  const raw = kernel.getRawAccess();
  const fn = raw.exports[SCENE3D_LT_FUSED_EXPORT_NAME];
  if (raw.isDisposed() || !raw.hasFusedLtLineResponses || typeof fn !== "function") return null;

  const { width, height } = input;
  const px = width * height;
  const wantTexture = input.textureLineEnabled && input.textureLineStrength > 0;
  if (!Number.isSafeInteger(width) || !Number.isSafeInteger(height) || width < 1 || height < 1 || !Number.isSafeInteger(px)
    || input.rgba.length !== px * 4 || input.luminance.length !== px
    || (input.depth && input.depth.length !== px) || (input.normalRgba && input.normalRgba.length !== px * 4)
    || (input.outlineWidths && input.outlineWidths.length !== px)
    || (input.outMain && input.outMain.length !== px)
    || (wantTexture && input.outTexture && input.outTexture.length !== px)) return null;

  try {
    const cache = getOrCreateFusedLtArena(kernel, px);
    if (!cache) return null;
    // 모든 상주 슬롯 리사이즈/지연 할당을 선행해 memory.buffer detach 안전성을 보장한다.
    cache.rgba.resize(px * 4); cache.luminance.resize(px); cache.outMain.resize(px);
    if (input.depth) cache.depth = cache.depth ? (cache.depth.resize(px), cache.depth) : cache.arena.allocF32("lt_fused_depth", px, 16);
    if (input.normalRgba) cache.normalRgba = cache.normalRgba ? (cache.normalRgba.resize(px * 4), cache.normalRgba) : cache.arena.allocU8("lt_fused_normal", px * 4, 16);
    if (input.outlineWidths) cache.outlineWidths = cache.outlineWidths ? (cache.outlineWidths.resize(px), cache.outlineWidths) : cache.arena.allocF32("lt_fused_ow", px, 16);
    if (wantTexture) cache.outTexture = cache.outTexture ? (cache.outTexture.resize(px), cache.outTexture) : cache.arena.allocU8Clamped("lt_fused_out_tex", px, 16);

    cache.rgba.getView().set(input.rgba);
    cache.luminance.getView().set(input.luminance);
    if (input.depth && cache.depth) cache.depth.getView().set(input.depth);
    if (input.normalRgba && cache.normalRgba) cache.normalRgba.getView().set(input.normalRgba);
    if (input.outlineWidths && cache.outlineWidths) cache.outlineWidths.getView().set(input.outlineWidths);

    const pBytes = cache.paramsBytes.getView();
    if (cache.paramsBuf !== pBytes.buffer || !cache.paramsF64) {
      cache.paramsBuf = pBytes.buffer;
      cache.paramsF64 = new Float64Array(pBytes.buffer, pBytes.byteOffset, SCENE3D_LT_FUSED_PARAMS_LEN);
    }
    const p = cache.paramsF64, proj = input.depthProjection ?? null, dist = input.distanceWidth ?? null;
    p[0] = input.widthPx; p[1] = input.strength; p[2] = input.accuracy; p[3] = input.exteriorOutlineStrength;
    p[4] = input.depthStrength; p[5] = input.smoothing; p[6] = input.textureLineStrength; p[7] = input.creaseAngleDegrees;
    p[8] = input.interiorSuppressionStrength; p[9] = input.widthReferenceHeight ?? 0;
    p[10] = proj?.nearMeters ?? 0; p[11] = proj?.farMeters ?? 0;
    p[12] = dist?.nearPx ?? 0; p[13] = dist?.farPx ?? 0; p[14] = dist?.referenceMeters ?? 0;

    const F = SCENE3D_LT_FUSED_FLAG;
    const flags = (input.masked ? F.Masked : 0) | (input.scaleAwareAccuracy ? F.ScaleAwareAccuracy : 0)
      | (input.depthEnabled ? F.DepthEnabled : 0) | (input.depthOutlineOnly ? F.DepthOutlineOnly : 0)
      | (input.hiddenLineRemoval ? F.HiddenLineRemoval : 0) | (input.interiorSuppressionEnabled ? F.InteriorSuppression : 0)
      | (input.textureLineEnabled ? F.TextureLineEnabled : 0) | (proj ? F.HasDepthProjection : 0)
      | (proj?.kind === "orthographic" ? F.OrthoProjection : 0) | (dist ? F.HasDistanceWidth : 0);

    const rc = Number((fn as RawWasmFn)(
      width >>> 0, height >>> 0, (input.fullWidth ?? width) >>> 0, (input.fullHeight ?? height) >>> 0,
      cache.rgba.ptr, cache.luminance.ptr,
      input.depth && cache.depth ? cache.depth.ptr : raw.nullPtr,
      input.normalRgba && cache.normalRgba ? cache.normalRgba.ptr : raw.nullPtr,
      input.outlineWidths && cache.outlineWidths ? cache.outlineWidths.ptr : raw.nullPtr,
      cache.paramsBytes.ptr, flags >>> 0, cache.outMain.ptr,
      wantTexture && cache.outTexture ? cache.outTexture.ptr : raw.nullPtr,
    ));
    if (rc < 0) return null;

    const mainView = cache.outMain.getView();
    const main = input.outMain ? (input.outMain.set(mainView), input.outMain) : mainView.slice();
    let texture: Uint8ClampedArray | null = null;
    if (wantTexture && cache.outTexture) {
      const texView = cache.outTexture.getView();
      texture = input.outTexture ? (input.outTexture.set(texView), input.outTexture) : texView.slice();
    }
    return { main, texture, activeMainPixels: rc, backend: kernel.backend };
  } catch { return null; }
}
