/**
 * VRM 스프링본(`three-vrm 3.5.3` 결정론 Verlet 적분) Rust WASM64/WASM32 다중 스텝 정착 브리지.
 *
 * - `StudioVrmSpringBoneState`의 계층 객체 상태를 평탄 SoA 버퍼(`chainMeta`, `chainRoots`,
 *   `jointParams`, `jointState`, `colliders`)로 직렬화해 `settleVrmSpringBoneChains`를 1회 호출로 실행한다.
 * - 재사용 스크래치 슬랩을 보유해 다중 정착 호출 간 JS 힙 할당을 최소화한다.
 * - ADR-0018 준수: 명시적 `"wasm64"` 요청 시 커널 미준비면 예외로 실패를 드러내며,
 *   사전 협상(`"auto"`) 단계에서만 실행 전 단일 백엔드를 확정한다.
 */

import {
  getReadyScene3dWasmKernel,
  type Scene3dWasmBackend,
  type Scene3dWasmKernel,
} from "../wasm64/scene3d-accelerator/scene3d-wasm64-loader";
import {
  createScene3dPersistentArena,
  type Scene3dArenaSlot,
  type Scene3dPersistentArena,
} from "../wasm64/scene3d-accelerator/scene3d-wasm64-persistent-arena";
import type {
  SpringCollider,
  SpringSettleReport,
  StudioVrmSpringBoneState,
} from "./studio-vrm-springbone-core";

export type StudioVrmSpringBoneSettleBackend = Scene3dWasmBackend | "ts-reference";

export interface StudioVrmSpringBoneWasmSettleOptions {
  readonly dt: number;
  readonly maxSteps: number;
  /** `0`이면 수렴 조기 종료 없이 정확히 `maxSteps`를 실행한다(고정 스텝 정착). */
  readonly settleEps?: number;
  readonly includeWorldQuats?: boolean;
  readonly kernel?: Scene3dWasmKernel | null;
}

export interface StudioVrmSpringBoneWasmSettleResult extends SpringSettleReport {
  readonly backend: Scene3dWasmBackend;
  readonly addressBits: 64 | 32;
  readonly worldQuats: Float32Array | null;
}

export interface StudioVrmSpringBoneFlatBuffers {
  readonly chainCount: number;
  readonly totalJoints: number;
  readonly colliderCount: number;
  readonly chainMeta: Uint32Array;
  readonly chainRoots: Float32Array;
  readonly jointParams: Float32Array;
  readonly jointState: Float32Array;
  readonly colliders: Float32Array;
}

const CHAIN_META_STRIDE = 2;
const CHAIN_ROOT_STRIDE = 7;
const JOINT_PARAM_STRIDE = 11;
const JOINT_STATE_STRIDE = 6;
const COLLIDER_STRIDE = 9;

/** WASM64 다중 스텝 정착 시 `f32` 상태 양자화 정밀도를 보장하는 최소 수렴 임계값. */
export const STUDIO_VRM_SPRINGBONE_WASM_MIN_EPSILON = 1e-6;

/** 평탄 SoA 변환용 재사용 스크래치 버퍼. */
export class StudioVrmSpringBoneWasmScratch {
  private chainCap = 0;
  private jointCap = 0;
  private colliderCap = 0;
  private chainMeta = new Uint32Array(0);
  private chainRoots = new Float32Array(0);
  private jointParams = new Float32Array(0);
  private jointState = new Float32Array(0);
  private colliders = new Float32Array(0);

  private ensure(chainCount: number, totalJoints: number, colliderCount: number): void {
    if (chainCount > this.chainCap) {
      this.chainCap = Math.max(8, chainCount);
      this.chainMeta = new Uint32Array(this.chainCap * CHAIN_META_STRIDE);
      this.chainRoots = new Float32Array(this.chainCap * CHAIN_ROOT_STRIDE);
    }
    if (totalJoints > this.jointCap) {
      this.jointCap = Math.max(32, totalJoints);
      this.jointParams = new Float32Array(this.jointCap * JOINT_PARAM_STRIDE);
      this.jointState = new Float32Array(this.jointCap * JOINT_STATE_STRIDE);
    }
    if (colliderCount > this.colliderCap) {
      this.colliderCap = Math.max(16, colliderCount);
      this.colliders = new Float32Array(this.colliderCap * COLLIDER_STRIDE);
    }
  }

  public pack(state: StudioVrmSpringBoneState): StudioVrmSpringBoneFlatBuffers {
    const chainCount = state.chains.length;
    let totalJoints = 0;
    for (let c = 0; c < chainCount; c += 1) {
      totalJoints += state.chains[c]!.joints.length;
    }
    const colliderCount = state.colliders.length;
    this.ensure(chainCount, totalJoints, colliderCount);

    let jointCursor = 0;
    for (let c = 0; c < chainCount; c += 1) {
      const chain = state.chains[c]!;
      const jCount = chain.joints.length;
      const metaOff = c * CHAIN_META_STRIDE;
      this.chainMeta[metaOff] = jointCursor >>> 0;
      this.chainMeta[metaOff + 1] = jCount >>> 0;

      const rootOff = c * CHAIN_ROOT_STRIDE;
      this.chainRoots[rootOff] = chain.def.origin.x;
      this.chainRoots[rootOff + 1] = chain.def.origin.y;
      this.chainRoots[rootOff + 2] = chain.def.origin.z;
      this.chainRoots[rootOff + 3] = chain.def.rootRotation.x;
      this.chainRoots[rootOff + 4] = chain.def.rootRotation.y;
      this.chainRoots[rootOff + 5] = chain.def.rootRotation.z;
      this.chainRoots[rootOff + 6] = chain.def.rootRotation.w;

      for (let j = 0; j < jCount; j += 1) {
        const def = chain.def.joints[j]!;
        const st = chain.joints[j]!;
        const pOff = jointCursor * JOINT_PARAM_STRIDE;
        this.jointParams[pOff] = def.restDir.x;
        this.jointParams[pOff + 1] = def.restDir.y;
        this.jointParams[pOff + 2] = def.restDir.z;
        this.jointParams[pOff + 3] = def.length;
        this.jointParams[pOff + 4] = def.settings.stiffness;
        this.jointParams[pOff + 5] = def.settings.drag;
        this.jointParams[pOff + 6] = def.settings.gravityPower;
        this.jointParams[pOff + 7] = def.settings.gravityDir.x;
        this.jointParams[pOff + 8] = def.settings.gravityDir.y;
        this.jointParams[pOff + 9] = def.settings.gravityDir.z;
        this.jointParams[pOff + 10] = def.settings.hitRadius;

        const sOff = jointCursor * JOINT_STATE_STRIDE;
        this.jointState[sOff] = st.currentTail.x;
        this.jointState[sOff + 1] = st.currentTail.y;
        this.jointState[sOff + 2] = st.currentTail.z;
        this.jointState[sOff + 3] = st.prevTail.x;
        this.jointState[sOff + 4] = st.prevTail.y;
        this.jointState[sOff + 5] = st.prevTail.z;

        jointCursor += 1;
      }
    }

    for (let k = 0; k < colliderCount; k += 1) {
      packSpringColliderInto(state.colliders[k]!, this.colliders, k * COLLIDER_STRIDE);
    }

    return {
      chainCount,
      totalJoints,
      colliderCount,
      chainMeta: this.chainMeta.subarray(0, chainCount * CHAIN_META_STRIDE),
      chainRoots: this.chainRoots.subarray(0, chainCount * CHAIN_ROOT_STRIDE),
      jointParams: this.jointParams.subarray(0, totalJoints * JOINT_PARAM_STRIDE),
      jointState: this.jointState.subarray(0, totalJoints * JOINT_STATE_STRIDE),
      colliders: this.colliders.subarray(0, colliderCount * COLLIDER_STRIDE),
    };
  }
}

function packSpringColliderInto(collider: SpringCollider, dst: Float32Array, offset: number): void {
  if (collider.kind === "sphere") {
    dst[offset] = 0;
    dst[offset + 1] = collider.center.x;
    dst[offset + 2] = collider.center.y;
    dst[offset + 3] = collider.center.z;
    dst[offset + 4] = 0;
    dst[offset + 5] = 0;
    dst[offset + 6] = 0;
    dst[offset + 7] = collider.radius;
    dst[offset + 8] = collider.inside ? 1 : 0;
    return;
  }
  dst[offset] = 1;
  dst[offset + 1] = collider.head.x;
  dst[offset + 2] = collider.head.y;
  dst[offset + 3] = collider.head.z;
  dst[offset + 4] = collider.tail.x;
  dst[offset + 5] = collider.tail.y;
  dst[offset + 6] = collider.tail.z;
  dst[offset + 7] = collider.radius;
  dst[offset + 8] = collider.inside ? 1 : 0;
}

function unpackJointStateInto(state: StudioVrmSpringBoneState, flatJointState: Float32Array): void {
  let jointCursor = 0;
  for (let c = 0; c < state.chains.length; c += 1) {
    const chain = state.chains[c]!;
    for (let j = 0; j < chain.joints.length; j += 1) {
      const joint = chain.joints[j]!;
      const sOff = jointCursor * JOINT_STATE_STRIDE;
      joint.currentTail.x = flatJointState[sOff]!;
      joint.currentTail.y = flatJointState[sOff + 1]!;
      joint.currentTail.z = flatJointState[sOff + 2]!;
      joint.prevTail.x = flatJointState[sOff + 3]!;
      joint.prevTail.y = flatJointState[sOff + 4]!;
      joint.prevTail.z = flatJointState[sOff + 5]!;
      jointCursor += 1;
    }
  }
}

const sharedScratch = new StudioVrmSpringBoneWasmScratch();

interface SpringBoneArenaCache {
  readonly arena: Scene3dPersistentArena;
  readonly chainMeta: Scene3dArenaSlot<Uint32Array>;
  readonly chainRoots: Scene3dArenaSlot<Float32Array>;
  readonly jointParams: Scene3dArenaSlot<Float32Array>;
  readonly jointState: Scene3dArenaSlot<Float32Array>;
  readonly colliders: Scene3dArenaSlot<Float32Array>;
  readonly worldQuats: Scene3dArenaSlot<Float32Array>;
}

const springBoneArenaByKernel = new WeakMap<Scene3dWasmKernel, SpringBoneArenaCache>();

function getOrCreateSpringBoneArena(kernel: Scene3dWasmKernel): SpringBoneArenaCache | null {
  const existing = springBoneArenaByKernel.get(kernel);
  if (existing && !existing.arena.getStats().disposed) return existing;
  const arena = createScene3dPersistentArena(kernel);
  if (!arena) return null;
  const cache: SpringBoneArenaCache = {
    arena,
    chainMeta: arena.allocU32("sb_chain_meta", 16),
    chainRoots: arena.allocF32("sb_chain_roots", 56),
    jointParams: arena.allocF32("sb_joint_params", 352),
    jointState: arena.allocF32("sb_joint_state", 192),
    colliders: arena.allocF32("sb_colliders", 144),
    worldQuats: arena.allocF32("sb_world_quats", 128),
  };
  springBoneArenaByKernel.set(kernel, cache);
  kernel.getRawAccess().onDispose(() => {
    springBoneArenaByKernel.delete(kernel);
    cache.arena.dispose();
  });
  return cache;
}

/** `StudioVrmSpringBoneState`를 평탄 SoA TypedArray로 패킹한다(테스트·진단용). */
export function packStudioVrmSpringBoneStateToFlat(
  state: StudioVrmSpringBoneState,
  scratch: StudioVrmSpringBoneWasmScratch = new StudioVrmSpringBoneWasmScratch(),
): StudioVrmSpringBoneFlatBuffers {
  return scratch.pack(state);
}

/**
 * 준비된 Rust WASM64/WASM32 커널로 스프링본 다중 스텝 정착을 일괄 실행한다.
 * 커널이 준비되지 않았으면 명시적으로 예외를 발생시킨다(은밀한 폴백 금지).
 */
export function settleStudioVrmSpringBonesWithWasm(
  state: StudioVrmSpringBoneState,
  options: StudioVrmSpringBoneWasmSettleOptions,
  scratch: StudioVrmSpringBoneWasmScratch = sharedScratch,
): StudioVrmSpringBoneWasmSettleResult {
  const kernel = options.kernel ?? getReadyScene3dWasmKernel();
  if (!kernel) {
    throw new Error("scene3d WASM 커널이 준비되지 않아 VRM 스프링본 WASM 정착을 실행할 수 없습니다.");
  }

  const safeSteps = Math.max(0, Math.floor(options.maxSteps));
  const settleEps = options.settleEps ?? 0;
  if (safeSteps === 0 || !Number.isFinite(options.dt) || options.dt <= 0) {
    return {
      steps: 0,
      maxDelta: safeSteps === 0 ? state.lastMaxDelta : 0,
      settled: settleEps > 0 ? state.lastMaxDelta <= settleEps : false,
      backend: kernel.backend,
      addressBits: kernel.addressBits,
      worldQuats: options.includeWorldQuats ? new Float32Array(0) : null,
    };
  }

  const packed = scratch.pack(state);
  if (packed.totalJoints === 0) {
    state.stepIndex += 1;
    state.lastMaxDelta = 0;
    return {
      steps: 1,
      maxDelta: 0,
      settled: settleEps > 0 ? true : false,
      backend: kernel.backend,
      addressBits: kernel.addressBits,
      worldQuats: options.includeWorldQuats ? new Float32Array(0) : null,
    };
  }

  const arenaCache = getOrCreateSpringBoneArena(kernel);
  let res: { readonly stepsExecuted: number; readonly maxDelta: number; readonly settled: boolean; readonly worldQuats: Float32Array | null };
  if (arenaCache) {
    const cmSlot = arenaCache.chainMeta;
    const crSlot = arenaCache.chainRoots;
    const jpSlot = arenaCache.jointParams;
    const jsSlot = arenaCache.jointState;
    const colSlot = arenaCache.colliders;
    const wqSlot = arenaCache.worldQuats;
    const cmView = cmSlot.length === packed.chainMeta.length ? cmSlot.getView() : cmSlot.resize(packed.chainMeta.length);
    const crView = crSlot.length === packed.chainRoots.length ? crSlot.getView() : crSlot.resize(packed.chainRoots.length);
    const jpView = jpSlot.length === packed.jointParams.length ? jpSlot.getView() : jpSlot.resize(packed.jointParams.length);
    const jsView = jsSlot.length === packed.jointState.length ? jsSlot.getView() : jsSlot.resize(packed.jointState.length);
    cmView.set(packed.chainMeta);
    crView.set(packed.chainRoots);
    jpView.set(packed.jointParams);
    jsView.set(packed.jointState);
    if (packed.colliderCount > 0) {
      const colView = colSlot.length === packed.colliders.length ? colSlot.getView() : colSlot.resize(packed.colliders.length);
      colView.set(packed.colliders);
    }
    const wantQuats = options.includeWorldQuats === true;
    const qLen = packed.totalJoints * 4;
    if (wantQuats && wqSlot.length !== qLen) wqSlot.resize(qLen);
    const sbRes = arenaCache.arena.runSpringBoneInPlace({
      chainMeta: cmSlot,
      chainRoots: crSlot,
      jointParams: jpSlot,
      jointState: jsSlot,
      colliders: packed.colliderCount > 0 ? colSlot : null,
      outWorldQuats: wantQuats ? wqSlot : null,
      chainCount: packed.chainCount,
      jointCount: packed.totalJoints,
      colliderCount: packed.colliderCount,
      dt: options.dt,
      settleEps,
      maxSteps: safeSteps,
      startStepIndex: state.stepIndex,
      collisionIterations: state.collisionIterations,
      windDir: [state.wind.dir.x, state.wind.dir.y, state.wind.dir.z],
      windStrength: state.wind.strength,
      windTurbulence: state.wind.turbulence,
      windSeed: state.wind.seed,
      windPhase: state.wind.phase,
      windPhaseStep: state.wind.phaseStep,
    });
    packed.jointState.set(jsSlot.getView());
    res = {
      stepsExecuted: sbRes.stepsExecuted,
      maxDelta: sbRes.maxDelta,
      settled: sbRes.settled,
      worldQuats: wantQuats ? wqSlot.getView().slice() : null,
    };
  } else {
    res = kernel.settleVrmSpringBoneChains({
      chainMeta: packed.chainMeta,
      chainRoots: packed.chainRoots,
      jointParams: packed.jointParams,
      jointState: packed.jointState,
      colliders: packed.colliderCount > 0 ? packed.colliders : undefined,
      dt: options.dt,
      settleEps,
      maxSteps: safeSteps,
      startStepIndex: state.stepIndex,
      collisionIterations: state.collisionIterations,
      windDir: [state.wind.dir.x, state.wind.dir.y, state.wind.dir.z],
      windStrength: state.wind.strength,
      windTurbulence: state.wind.turbulence,
      windSeed: state.wind.seed,
      windPhase: state.wind.phase,
      windPhaseStep: state.wind.phaseStep,
      includeWorldQuats: options.includeWorldQuats ?? false,
    });
  }

  unpackJointStateInto(state, packed.jointState);
  state.stepIndex += res.stepsExecuted;
  state.lastMaxDelta = res.maxDelta;

  return {
    steps: res.stepsExecuted,
    maxDelta: res.maxDelta,
    settled: res.settled,
    backend: kernel.backend,
    addressBits: kernel.addressBits,
    worldQuats: res.worldQuats,
  };
}

/**
 * `studio-vrm-springbone-core.ts` 사전 협상 훅:
 * 실행 시작 전에 준비된 WASM 커널과 정밀도 조건을 점검해 WASM 경로로 단일 디스패치한다.
 * 커널 미준비 또는 `f32` 양자화 한계보다 작은 초정밀 `settleEps` 요구 시 `null`을 반환해
 * 호출자가 시작 전 `ts-reference`를 선택하게 한다.
 */
export function trySettleStudioVrmSpringBonesWithReadyWasm(
  state: StudioVrmSpringBoneState,
  options: {
    readonly dt: number;
    readonly maxSteps: number;
    readonly settleEps?: number;
    readonly includeWorldQuats?: boolean;
    readonly kernel?: Scene3dWasmKernel | null;
  },
): StudioVrmSpringBoneWasmSettleResult | null {
  const kernel = options.kernel ?? getReadyScene3dWasmKernel();
  if (!kernel) return null;
  const settleEps = options.settleEps ?? 0;
  if (settleEps > 0 && settleEps < STUDIO_VRM_SPRINGBONE_WASM_MIN_EPSILON) {
    return null;
  }
  return settleStudioVrmSpringBonesWithWasm(state, { ...options, kernel });
}
