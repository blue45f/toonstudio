/**
 * `studio-wasm64-scene3d-kernels` Zero-Copy 선형 메모리 상주 아레나 (`createScene3dPersistentArena`).
 *
 * - `wasm_alloc`으로 장수명 선형 메모리 슬롯을 확보하고 `memory.buffer`가 성장(detach)할 때만
 *   TypedArray 뷰를 1회 재바인딩해 반복 스컬프트·절두체 컬링·SpringBone·모프·IK 루프에서
 *   프레임당 `.slice()` 복사 및 GC 할당을 0건으로 줄인다.
 * - `dispose()` 시 모든 상주 슬롯을 `wasm_free`로 정리한다.
 */

import {
  getReadyScene3dWasmKernel,
  SCENE3D_CULL_FLAG,
  type Scene3dSculptModeCode,
  type Scene3dVec3,
  type Scene3dWasmKernel,
  type Scene3dWasmRawAccess,
} from "./scene3d-wasm64-loader";

export type Scene3dArenaElementKind = "u8" | "u8c" | "u32" | "f32" | "u64";

export interface Scene3dArenaSlot<TView extends ArrayBufferView> {
  readonly name: string;
  readonly kind: Scene3dArenaElementKind;
  readonly ptr: number | bigint;
  readonly byteOffset: number;
  readonly byteLength: number;
  readonly length: number;
  readonly capacityBytes: number;
  readonly alignment: number;
  readonly isReleased: () => boolean;
  /** `memory.buffer` 변경 시에만 재바인딩하는 Zero-Copy 라이브 뷰. */
  readonly getView: () => TView;
  /** 기존 내용을 보존하며 길이를 조정한다(용량 이내 축소는 무할당). */
  readonly resize: (nextLength: number) => TView;
  readonly zero: () => void;
  readonly release: () => void;
}

export interface Scene3dPersistentArenaStats {
  readonly slotCount: number;
  readonly allocatedBytes: number;
  readonly rebindCount: number;
  readonly memoryByteLength: number;
  readonly memory64Active: boolean;
  readonly disposed: boolean;
}

export interface Scene3dArenaSculptCall {
  readonly positions: Scene3dArenaSlot<Float32Array>;
  readonly normals?: Scene3dArenaSlot<Float32Array> | null;
  readonly csrOffsets?: Scene3dArenaSlot<Uint32Array> | null;
  readonly csrNeighbors?: Scene3dArenaSlot<Uint32Array> | null;
  readonly vertexCount?: number;
  readonly mode: Scene3dSculptModeCode;
  readonly symmetryMask?: number;
  readonly center: Scene3dVec3;
  readonly delta?: Scene3dVec3;
  readonly brushNormal?: Scene3dVec3;
  readonly radius: number;
  readonly strength: number;
}

export interface Scene3dArenaHybridSculptCall {
  readonly positions: Scene3dArenaSlot<Float32Array>;
  readonly indices?: Scene3dArenaSlot<Uint32Array> | null;
  readonly normals?: Scene3dArenaSlot<Float32Array> | null;
  readonly mask?: Scene3dArenaSlot<Float32Array> | null;
  readonly csrOffsets?: Scene3dArenaSlot<Uint32Array> | null;
  readonly csrNeighbors?: Scene3dArenaSlot<Uint32Array> | null;
  readonly vertexCount?: number;
  readonly brushKind: number;
  readonly symmetryMask?: number;
  readonly center: Scene3dVec3;
  readonly direction?: Scene3dVec3 | null;
  readonly radius: number;
  readonly strength: number;
}

export interface Scene3dArenaFrustumCullCall {
  readonly viewProj: Scene3dArenaSlot<Float32Array>;
  readonly boundsAndNormals: Scene3dArenaSlot<Float32Array>;
  readonly rolesAndGroups: Scene3dArenaSlot<Uint32Array>;
  readonly drawTemplates: Scene3dArenaSlot<Uint32Array>;
  readonly outVisibility: Scene3dArenaSlot<Uint8Array>;
  readonly outOpacity: Scene3dArenaSlot<Float32Array>;
  readonly outLod: Scene3dArenaSlot<Uint8Array>;
  readonly outIndirect: Scene3dArenaSlot<Uint32Array>;
  readonly outGroupSpans?: Scene3dArenaSlot<Uint32Array> | null;
  readonly objectCount: number;
  readonly cameraPos: Scene3dVec3;
  readonly targetPos: Scene3dVec3;
  readonly lodDistancesM: Scene3dVec3;
  readonly cutawayOpacity: number;
  readonly autoCutaway?: boolean;
  readonly ndcZeroToOne?: boolean;
}

export interface Scene3dArenaFrustumCullSummary {
  readonly visibleDrawCount: number;
  readonly cutawayCount: number;
  readonly groupCount: number;
}

export interface Scene3dArenaSpringBoneCall {
  readonly chainMeta: Scene3dArenaSlot<Uint32Array>;
  readonly chainRoots: Scene3dArenaSlot<Float32Array>;
  readonly jointParams: Scene3dArenaSlot<Float32Array>;
  readonly jointState: Scene3dArenaSlot<Float32Array>;
  readonly colliders?: Scene3dArenaSlot<Float32Array> | null;
  readonly outWorldQuats?: Scene3dArenaSlot<Float32Array> | null;
  readonly chainCount: number;
  readonly jointCount: number;
  readonly colliderCount?: number;
  readonly dt: number;
  readonly settleEps: number;
  readonly maxSteps: number;
  readonly startStepIndex?: number;
  readonly collisionIterations?: number;
  readonly windDir?: Scene3dVec3;
  readonly windStrength?: number;
  readonly windTurbulence?: number;
  readonly windSeed?: number;
  readonly windPhase?: number;
  readonly windPhaseStep?: number;
}

export interface Scene3dArenaSpringBoneSummary {
  readonly stepsExecuted: number;
  readonly maxDelta: number;
  readonly settled: boolean;
}

export interface Scene3dArenaSparseMorphCall {
  readonly basePositions: Scene3dArenaSlot<Float32Array>;
  readonly targetDeltas: Scene3dArenaSlot<Float32Array>;
  readonly weights: Scene3dArenaSlot<Float32Array>;
  readonly outPositions: Scene3dArenaSlot<Float32Array>;
  readonly coordCount?: number;
  readonly targetCount?: number;
  readonly weightEps?: number;
}

export interface Scene3dPersistentArena {
  readonly kernel: Scene3dWasmKernel;
  readonly memory64Active: boolean;
  readonly allocF32: (name: string, length: number, align?: number) => Scene3dArenaSlot<Float32Array>;
  readonly allocU32: (name: string, length: number, align?: number) => Scene3dArenaSlot<Uint32Array>;
  readonly allocU8: (name: string, length: number, align?: number) => Scene3dArenaSlot<Uint8Array>;
  readonly allocU8Clamped: (name: string, length: number, align?: number) => Scene3dArenaSlot<Uint8ClampedArray>;
  readonly allocU64: (name: string, length: number, align?: number) => Scene3dArenaSlot<BigUint64Array>;
  readonly getSlot: <TView extends ArrayBufferView = Float32Array>(name: string) => Scene3dArenaSlot<TView> | null;
  readonly getStats: () => Scene3dPersistentArenaStats;
  readonly runSculptInPlace: (call: Scene3dArenaSculptCall) => number;
  readonly runHybridSculptInPlace: (call: Scene3dArenaHybridSculptCall) => number;
  readonly runRecomputeNormalsInPlace: (
    positions: Scene3dArenaSlot<Float32Array>,
    indices: Scene3dArenaSlot<Uint32Array>,
    outNormals: Scene3dArenaSlot<Float32Array>,
    vertexCount?: number,
    indexCount?: number,
  ) => number;
  readonly runFrustumCullInPlace: (call: Scene3dArenaFrustumCullCall) => Scene3dArenaFrustumCullSummary;
  readonly runSpringBoneInPlace: (call: Scene3dArenaSpringBoneCall) => Scene3dArenaSpringBoneSummary;
  readonly runSparseMorphInPlace: (call: Scene3dArenaSparseMorphCall) => number;
  readonly runBatchTwoBoneIkInPlace: (
    limbsIn: Scene3dArenaSlot<Float32Array>,
    limbsOut: Scene3dArenaSlot<Float32Array>,
    limbCount: number,
  ) => number;
  readonly dispose: () => void;
}

type WasmPtr = number | bigint;
type RawWasmFn = (...args: WasmPtr[]) => WasmPtr | void;

const ELEM_BYTES: Readonly<Record<Scene3dArenaElementKind, number>> = Object.freeze({
  u8: 1,
  u8c: 1,
  u32: 4,
  f32: 4,
  u64: 8,
});

function makeView<TView extends ArrayBufferView>(
  kind: Scene3dArenaElementKind,
  buffer: ArrayBuffer,
  offset: number,
  length: number,
): TView {
  switch (kind) {
    case "u8": return new Uint8Array(buffer, offset, length) as unknown as TView;
    case "u8c": return new Uint8ClampedArray(buffer, offset, length) as unknown as TView;
    case "u32": return new Uint32Array(buffer, offset, length) as unknown as TView;
    case "f32": return new Float32Array(buffer, offset, length) as unknown as TView;
    case "u64": return new BigUint64Array(buffer, offset, length) as unknown as TView;
  }
}

function checkArenaRc(rc: number, label: string): number {
  if (rc < 0) throw new Error(`scene3d 상주 아레나 커널 실패(${label}): code=${rc}`);
  return rc;
}

/** 준비된 3D WASM 커널 위에 Zero-Copy 상주 아레나를 생성한다(미로딩·해제 시 `null`). */
export function createScene3dPersistentArena(
  kernelOverride?: Scene3dWasmKernel | null,
): Scene3dPersistentArena | null {
  const kernel = kernelOverride ?? getReadyScene3dWasmKernel();
  if (!kernel) return null;
  const raw: Scene3dWasmRawAccess = kernel.getRawAccess();
  if (raw.isDisposed()) return null;

  const ex = raw.exports;
  const memory = raw.memory;
  const callI32 = (fnName: string, ...args: WasmPtr[]): number => {
    const fn = ex[fnName];
    if (typeof fn !== "function") throw new Error(`필수 scene3d WASM export 누락: ${fnName}`);
    return Number((fn as RawWasmFn)(...args));
  };

  let disposed = false;
  let rebindCount = 0;
  let allocatedBytes = 0;
  const slots = new Map<string, Scene3dArenaSlot<ArrayBufferView>>();

  const assertAlive = (): void => {
    if (disposed || raw.isDisposed()) {
      throw new Error("해제된 scene3d 상주 아레나(또는 커널)는 사용할 수 없습니다.");
    }
  };

  function allocateSlot<TView extends ArrayBufferView>(
    name: string,
    kind: Scene3dArenaElementKind,
    initialLength: number,
    align = 16,
  ): Scene3dArenaSlot<TView> {
    assertAlive();
    if (!Number.isInteger(initialLength) || initialLength < 0) {
      throw new RangeError(`슬롯 길이가 올바르지 않습니다(${name}): ${initialLength}`);
    }
    const existing = slots.get(name);
    if (existing && !existing.isReleased()) {
      throw new Error(`이미 사용 중인 아레나 슬롯 이름입니다: ${name}`);
    }

    const elemSize = ELEM_BYTES[kind];
    const effAlign = Math.max(16, align);
    let length = initialLength;
    let capacityBytes = Math.max(16, length * elemSize);
    let ptr: WasmPtr = raw.alloc(capacityBytes, effAlign);
    let byteOffset = raw.toOffset(ptr);
    if (byteOffset === 0) {
      throw new Error(`scene3d 상주 슬롯 할당 실패(${name}, ${capacityBytes} B)`);
    }
    allocatedBytes += capacityBytes;

    let released = false;
    let cachedBuffer: ArrayBuffer = memory.buffer;
    let cachedView: TView = makeView<TView>(kind, cachedBuffer, byteOffset, length);

    const getView = (): TView => {
      assertAlive();
      if (released) throw new Error(`해제된 슬롯에 접근할 수 없습니다: ${name}`);
      const current = memory.buffer;
      if (current !== cachedBuffer) {
        cachedBuffer = current;
        cachedView = makeView<TView>(kind, current, byteOffset, length);
        rebindCount += 1;
      }
      return cachedView;
    };

    const resize = (nextLength: number): TView => {
      assertAlive();
      if (released) throw new Error(`해제된 슬롯을 리사이즈할 수 없습니다: ${name}`);
      if (!Number.isInteger(nextLength) || nextLength < 0) {
        throw new RangeError(`리사이즈 길이가 올바르지 않습니다(${name}): ${nextLength}`);
      }
      const nextBytes = nextLength * elemSize;
      if (nextBytes <= capacityBytes) {
        length = nextLength;
        cachedBuffer = memory.buffer;
        cachedView = makeView<TView>(kind, cachedBuffer, byteOffset, length);
        return cachedView;
      }
      const nextCap = Math.max(16, nextBytes);
      const nextPtr = raw.alloc(nextCap, effAlign);
      const nextOff = raw.toOffset(nextPtr);
      if (nextOff === 0) throw new Error(`scene3d 슬롯 확장 실패(${name}, ${nextCap} B)`);
      const copyBytes = Math.min(length * elemSize, nextBytes);
      if (copyBytes > 0) {
        new Uint8Array(memory.buffer, nextOff, copyBytes).set(
          new Uint8Array(memory.buffer, byteOffset, copyBytes),
        );
      }
      raw.free(ptr, capacityBytes, effAlign);
      allocatedBytes = allocatedBytes - capacityBytes + nextCap;
      ptr = nextPtr;
      byteOffset = nextOff;
      capacityBytes = nextCap;
      length = nextLength;
      cachedBuffer = memory.buffer;
      cachedView = makeView<TView>(kind, cachedBuffer, byteOffset, length);
      rebindCount += 1;
      return cachedView;
    };

    const zero = (): void => {
      assertAlive();
      if (released) return;
      if (length > 0) new Uint8Array(memory.buffer, byteOffset, length * elemSize).fill(0);
    };

    const release = (): void => {
      if (released) return;
      released = true;
      slots.delete(name);
      if (!raw.isDisposed()) raw.free(ptr, capacityBytes, effAlign);
      allocatedBytes = Math.max(0, allocatedBytes - capacityBytes);
    };

    const slot: Scene3dArenaSlot<TView> = {
      name,
      kind,
      get ptr() { return ptr; },
      get byteOffset() { return byteOffset; },
      get byteLength() { return length * elemSize; },
      get length() { return length; },
      get capacityBytes() { return capacityBytes; },
      alignment: effAlign,
      isReleased: () => released,
      getView,
      resize,
      zero,
      release,
    };
    slots.set(name, slot as unknown as Scene3dArenaSlot<ArrayBufferView>);
    return slot;
  }

  // 반복 호출 메타/파라미터용 소형 내부 스크래치 슬롯(매 프레임 할당 0건)
  const scratchParamsF32 = allocateSlot<Float32Array>("__scratch_params_f32", "f32", 16, 16);
  const scratchStatsU32 = allocateSlot<Uint32Array>("__scratch_stats_u32", "u32", 16, 16);
  const scratchSummaryF32 = allocateSlot<Float32Array>("__scratch_summary_f32", "f32", 8, 16);

  const arena: Scene3dPersistentArena = {
    kernel,
    memory64Active: raw.memory64Active,

    allocF32: (name, length, align) => allocateSlot<Float32Array>(name, "f32", length, align),
    allocU32: (name, length, align) => allocateSlot<Uint32Array>(name, "u32", length, align),
    allocU8: (name, length, align) => allocateSlot<Uint8Array>(name, "u8", length, align),
    allocU8Clamped: (name, length, align) => allocateSlot<Uint8ClampedArray>(name, "u8c", length, align),
    allocU64: (name, length, align) => allocateSlot<BigUint64Array>(name, "u64", length, align),

    getSlot: <TView extends ArrayBufferView = Float32Array>(name: string) =>
      (slots.get(name) as Scene3dArenaSlot<TView> | undefined) ?? null,

    getStats: () => Object.freeze({
      slotCount: Math.max(0, slots.size - 3),
      allocatedBytes,
      rebindCount,
      memoryByteLength: memory.buffer.byteLength,
      memory64Active: raw.memory64Active,
      disposed,
    }),

    runSculptInPlace: (c) => {
      assertAlive();
      const vCnt = c.vertexCount ?? Math.floor(c.positions.length / 3);
      const p = scratchParamsF32.getView();
      p[0] = c.center[0]; p[1] = c.center[1]; p[2] = c.center[2];
      p[3] = c.delta?.[0] ?? 0; p[4] = c.delta?.[1] ?? 0; p[5] = c.delta?.[2] ?? 0;
      p[6] = c.brushNormal?.[0] ?? 0; p[7] = c.brushNormal?.[1] ?? 1; p[8] = c.brushNormal?.[2] ?? 0;
      p[9] = c.radius; p[10] = c.strength;
      return checkArenaRc(callI32(
        "wasm_scene3d_sculpt_deform_symmetric_f32",
        c.positions.ptr,
        c.normals ? c.normals.ptr : raw.nullPtr,
        vCnt >>> 0,
        c.csrOffsets ? c.csrOffsets.ptr : raw.nullPtr,
        c.csrNeighbors ? c.csrNeighbors.ptr : raw.nullPtr,
        (c.csrNeighbors?.length ?? 0) >>> 0,
        c.mode >>> 0,
        (c.symmetryMask ?? 0) >>> 0,
        scratchParamsF32.ptr,
      ), "arena_sculpt");
    },

    runHybridSculptInPlace: (c) => {
      assertAlive();
      const vCnt = c.vertexCount ?? Math.floor(c.positions.length / 3);
      const p = scratchParamsF32.getView();
      p[0] = c.center[0]; p[1] = c.center[1]; p[2] = c.center[2];
      p[3] = c.direction?.[0] ?? 0; p[4] = c.direction?.[1] ?? 1; p[5] = c.direction?.[2] ?? 0;
      p[6] = c.radius; p[7] = c.strength;
      const flags = c.direction ? 1 : 0;
      return checkArenaRc(callI32(
        "wasm_scene3d_hybrid_sculpt_deform_f32",
        c.positions.ptr,
        vCnt >>> 0,
        c.indices ? c.indices.ptr : raw.nullPtr,
        (c.indices?.length ?? 0) >>> 0,
        c.normals ? c.normals.ptr : raw.nullPtr,
        c.mask ? c.mask.ptr : raw.nullPtr,
        c.csrOffsets ? c.csrOffsets.ptr : raw.nullPtr,
        c.csrNeighbors ? c.csrNeighbors.ptr : raw.nullPtr,
        (c.csrNeighbors?.length ?? 0) >>> 0,
        c.brushKind >>> 0,
        (c.symmetryMask ?? 0) >>> 0,
        flags,
        scratchParamsF32.ptr,
      ), "arena_hybrid_sculpt");
    },

    runRecomputeNormalsInPlace: (positions, indices, outNormals, vertexCount, indexCount) => {
      assertAlive();
      const vCnt = vertexCount ?? Math.floor(positions.length / 3);
      const iCnt = indexCount ?? indices.length;
      return checkArenaRc(callI32(
        "wasm_scene3d_recompute_area_weighted_normals_f32",
        positions.ptr, vCnt >>> 0, indices.ptr, iCnt >>> 0, outNormals.ptr,
      ), "arena_normals");
    },

    runFrustumCullInPlace: (c) => {
      assertAlive();
      const p = scratchParamsF32.getView();
      p[0] = c.cameraPos[0]; p[1] = c.cameraPos[1]; p[2] = c.cameraPos[2];
      p[3] = c.targetPos[0]; p[4] = c.targetPos[1]; p[5] = c.targetPos[2];
      p[6] = c.lodDistancesM[0]; p[7] = c.lodDistancesM[1]; p[8] = c.lodDistancesM[2];
      p[9] = c.cutawayOpacity;
      const flags = (c.autoCutaway === false ? 0 : SCENE3D_CULL_FLAG.AutoCutaway)
        | (c.ndcZeroToOne ? SCENE3D_CULL_FLAG.NdcZeroToOne : 0);
      const maxSpans = c.outGroupSpans ? Math.floor(c.outGroupSpans.length / 3) : 0;
      const visibleDrawCount = checkArenaRc(callI32(
        "wasm_scene3d_cull_frustum_cutaway_and_pack_indirect",
        c.viewProj.ptr, scratchParamsF32.ptr, flags, c.objectCount >>> 0,
        c.boundsAndNormals.ptr, c.rolesAndGroups.ptr, c.drawTemplates.ptr,
        c.outVisibility.ptr, c.outOpacity.ptr, c.outLod.ptr, c.outIndirect.ptr,
        c.outGroupSpans ? c.outGroupSpans.ptr : raw.nullPtr, maxSpans >>> 0, scratchStatsU32.ptr,
      ), "arena_cull");
      const stats = scratchStatsU32.getView();
      return { visibleDrawCount, cutawayCount: stats[1] ?? 0, groupCount: stats[2] ?? 0 };
    },

    runSpringBoneInPlace: (c) => {
      assertAlive();
      const p = scratchParamsF32.getView();
      p[0] = c.dt; p[1] = c.settleEps;
      p[2] = c.windDir?.[0] ?? 1; p[3] = c.windDir?.[1] ?? 0; p[4] = c.windDir?.[2] ?? 0;
      p[5] = c.windStrength ?? 0; p[6] = c.windTurbulence ?? 0;
      p[7] = c.windPhase ?? 0; p[8] = c.windPhaseStep ?? 0;
      const colCnt = c.colliderCount ?? (c.colliders ? Math.floor(c.colliders.length / 9) : 0);
      const stepsExecuted = checkArenaRc(callI32(
        "wasm_scene3d_settle_vrm_springbone_chains_f32",
        c.chainMeta.ptr, c.chainRoots.ptr, c.chainCount >>> 0,
        c.jointParams.ptr, c.jointState.ptr, c.jointCount >>> 0,
        colCnt > 0 && c.colliders ? c.colliders.ptr : raw.nullPtr, colCnt >>> 0,
        scratchParamsF32.ptr, c.maxSteps >>> 0, (c.startStepIndex ?? 0) >>> 0,
        (c.collisionIterations ?? 4) >>> 0, (c.windSeed ?? 1) | 0,
        c.outWorldQuats ? c.outWorldQuats.ptr : raw.nullPtr, scratchSummaryF32.ptr,
      ), "arena_springbone");
      const sum = scratchSummaryF32.getView();
      return { stepsExecuted, maxDelta: sum[0] ?? 0, settled: (sum[1] ?? 0) >= 0.5 };
    },

    runSparseMorphInPlace: (c) => {
      assertAlive();
      const coords = c.coordCount ?? c.basePositions.length;
      const targets = c.targetCount ?? c.weights.length;
      return checkArenaRc(callI32(
        "wasm_scene3d_accumulate_sparse_morph_targets_simd",
        c.basePositions.ptr, coords >>> 0, c.targetDeltas.ptr,
        c.weights.ptr, targets >>> 0, c.weightEps ?? 1e-5, c.outPositions.ptr,
      ), "arena_sparse_morph");
    },

    runBatchTwoBoneIkInPlace: (limbsIn, limbsOut, limbCount) => {
      assertAlive();
      return checkArenaRc(callI32(
        "wasm_scene3d_solve_batch_two_bone_ik_f32",
        limbsIn.ptr, limbCount >>> 0, limbsOut.ptr,
      ), "arena_batch_ik");
    },

    dispose() {
      if (disposed) return;
      disposed = true;
      for (const slot of Array.from(slots.values())) slot.release();
      slots.clear();
      allocatedBytes = 0;
    },
  };

  return arena;
}
