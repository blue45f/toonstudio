/**
 * `studio-wasm64-scene3d-kernels` XPBD 의상 거리 제약 · 스웹 캡슐 충돌 · 인체 캡슐 접촉 투영 ·
 * 자가충돌 쌍 투영 · 후처리 속도/마찰 및 10종 메트릭 집계 · 단일 호출 융합 서브스텝(#51) ·
 * 무문자열 정수 공간 해시 자가충돌 브로드페이즈(#52) 브리지.
 *
 * - 외부 런타임 의존성 0개이며 `scene3d-wasm64-loader.ts`를 수정하지 않고 `raw.exports[fnName]`으로 조회한다.
 * - 미로딩·해제·입력 불일치·오류 코드 반환 시 호출자 버퍼를 손상시키지 않고 예외 없이 `null`을 반환한다(Fail-Closed).
 * - 모든 선형 메모리 할당을 입력 복사보다 선행하고 호출 뒤 `memory.buffer`를 재조회해 `memory.grow`에도 안전하다.
 */

import {
  getReadyScene3dWasmKernel,
  type Scene3dRawWasmFn,
  type Scene3dWasmKernel,
  type Scene3dWasmRawAccess,
} from "./scene3d-wasm64-loader";
import { getOrCreateXpbdTopologySlots } from "./scene3d-wasm64-xpbd-arena-cache";

export const SCENE3D_XPBD_SOLVE_DISTANCE_EXPORT_NAME = "wasm_scene3d_xpbd_solve_distance_constraints_f32";
export const SCENE3D_XPBD_SOLVE_CAPSULES_EXPORT_NAME = "wasm_scene3d_xpbd_solve_sampled_capsules_f32";
export const SCENE3D_XPBD_PROJECT_BODY_CAPSULES_EXPORT_NAME = "wasm_scene3d_xpbd_project_body_capsule_contacts_f32";
export const SCENE3D_XPBD_SOLVE_SELF_COLLISION_EXPORT_NAME = "wasm_scene3d_xpbd_solve_self_collision_f32";
export const SCENE3D_XPBD_FINALIZE_VELOCITY_METRICS_EXPORT_NAME = "wasm_scene3d_xpbd_finalize_velocity_friction_and_metrics_f32";
export const SCENE3D_XPBD_STEP_SUBSTEP_EXPORT_NAME = "wasm_scene3d_xpbd_step_substep_f32";
export const SCENE3D_XPBD_BUILD_SELF_COLLISION_PAIRS_EXPORT_NAME = "wasm_scene3d_xpbd_build_self_collision_pairs_f32";

const SLAB_LIMIT_BYTES = 32 * 1024 * 1024;
const MAX_XPBD_PARTICLE_COUNT = Math.floor(0x4000_0000 / 32);
const MAX_XPBD_CONSTRAINT_COUNT = Math.floor(0x4000_0000 / 8);
const MAX_XPBD_CAPSULE_COUNT = Math.floor(0x4000_0000 / 120);
const MAX_XPBD_LAMBDA_COUNT = Math.floor(0x4000_0000 / 4);
const SAMPLED_CAPSULE_F64_STRIDE = 15;
const SELECTED_CONTACT_F32_STRIDE = 8;
const BODY_CAPSULE_F64_STRIDE = 7;
const PIN_FRAME_F64_STRIDE = 6;
const FINALIZE_METRICS_F32_LEN = 10;
const SUBSTEP_PARAMS_F64_LEN = 9;
const SUBSTEP_COUNTS_U32_LEN = 5;
const SUBSTEP_FLAG_SELF_COLLISION = 1;
const SELF_COLLISION_STATS_U32_LEN = 4;
const EMPTY_U32 = new Uint32Array(0);
const EMPTY_F32 = new Float32Array(0);

export interface WasmXpbdSampledCapsuleFrame {
  readonly previousHead: readonly [number, number, number];
  readonly previousTail: readonly [number, number, number];
  readonly currentHead: readonly [number, number, number];
  readonly currentTail: readonly [number, number, number];
  readonly radius: number;
  readonly friction?: number;
  readonly compliance?: number;
}

export interface WasmXpbdSelectedCapsuleContact {
  readonly capsuleIndex: number;
  readonly penetration: number;
  readonly nx: number;
  readonly ny: number;
  readonly nz: number;
  readonly friction: number;
  readonly colliderVx: number;
  readonly colliderVy: number;
  readonly colliderVz: number;
}

export interface WasmXpbdNamedBodyCapsule {
  readonly id: string;
  readonly proxy: {
    readonly currentHead: readonly [number, number, number];
    readonly currentTail: readonly [number, number, number];
    readonly radius: number;
  };
}

export interface WasmXpbdBodyCapsuleProjectionResult {
  readonly maxDisplacementM: number;
  readonly maxPenetrationM: number;
  readonly perCapsulePenetration: Float32Array;
  readonly finalCapsulePenetrationById: Readonly<Record<string, number>>;
}

export interface WasmXpbdKinematicPinFrame {
  readonly particle: number;
  readonly previous: readonly [number, number, number];
  readonly current: readonly [number, number, number];
}

export interface WasmXpbdFinalizeInput {
  readonly positions: Float32Array;
  readonly oldPositions: Float32Array;
  readonly inverseMasses: Float32Array;
  readonly particleRadii?: Float32Array;
  readonly kinematicMask: Uint8Array;
  readonly pins?: readonly WasmXpbdKinematicPinFrame[];
  readonly selectedContacts?: readonly (WasmXpbdSelectedCapsuleContact | undefined)[];
  readonly dt: number;
  readonly velocities: Float32Array;
  readonly structuralPairs?: Uint32Array;
  readonly structuralRestLengths?: Float32Array;
  readonly structuralLambdas?: Float32Array;
  readonly bendPairs?: Uint32Array;
  readonly bendRestLengths?: Float32Array;
  readonly bendLambdas?: Float32Array;
  readonly seamPairs?: Uint32Array;
  readonly seamRestLengths?: Float32Array;
  readonly seamLambdas?: Float32Array;
  readonly selfPairs?: Uint32Array;
  readonly selfCollisionLambdas?: Float32Array;
  readonly capsules?: readonly WasmXpbdSampledCapsuleFrame[];
  readonly capsuleLambdas?: Float32Array;
}

export interface WasmXpbdFinalizeMetrics {
  readonly maxStructuralError: number;
  readonly maxBendError: number;
  readonly maxSeamError: number;
  readonly maxCapsulePenetration: number;
  readonly maxSelfCollisionPenetration: number;
  readonly structuralLambdaL1: number;
  readonly bendLambdaL1: number;
  readonly seamLambdaL1: number;
  readonly capsuleLambdaL1: number;
  readonly selfCollisionLambdaL1: number;
}

export interface WasmXpbdBuildSelfCollisionPairsInput {
  readonly positions: Float32Array;
  readonly particleRadii: Float32Array;
  readonly exclusionPairs: Uint32Array;
  readonly cellSize: number;
  readonly availableWorkUnits: number;
  readonly solverIterations: number;
  readonly maxSelfCollisionPairs: number;
}

export type WasmXpbdBuildSelfCollisionPairsResult =
  | { readonly kind: "ok"; readonly pairs: Uint32Array; readonly candidateCheckCount: number; readonly broadphaseWorkUnits: number }
  | { readonly kind: "work-budget-exceeded"; readonly candidateCheckCount: number; readonly broadphaseWorkUnits: number }
  | { readonly kind: "pair-budget-exceeded"; readonly candidateCheckCount: number; readonly broadphaseWorkUnits: number };

export interface WasmXpbdStepSubstepInput {
  readonly positions: Float32Array;
  readonly velocities: Float32Array;
  readonly restPositions: Float32Array;
  readonly inverseMasses: Float32Array;
  readonly particleRadii: Float32Array;
  readonly fixedMask: Uint8Array;
  readonly pins?: readonly WasmXpbdKinematicPinFrame[];
  readonly structuralPairs?: Uint32Array;
  readonly structuralRestLengths?: Float32Array;
  readonly bendPairs?: Uint32Array;
  readonly bendRestLengths?: Float32Array;
  readonly seamPairs?: Uint32Array;
  readonly seamRestLengths?: Float32Array;
  readonly seamCompliances?: Float32Array;
  readonly capsules?: readonly WasmXpbdSampledCapsuleFrame[];
  readonly exclusionPairs?: Uint32Array;
  readonly stepSeconds: number;
  readonly damping: number;
  readonly gravity: readonly [number, number, number];
  readonly structuralCompliance: number;
  readonly bendCompliance: number;
  readonly selfCollisionCompliance: number;
  readonly selfCollisionEnabled: boolean;
  readonly selfCollisionCellSize: number;
  readonly solverIterations: number;
  readonly availableWorkUnits: number;
  readonly maxSelfCollisionPairs: number;
}

export type WasmXpbdStepSubstepResult =
  | {
      readonly kind: "ok";
      readonly metrics: WasmXpbdFinalizeMetrics;
      readonly capsuleContactCount: number;
      readonly selfCollisionPairCount: number;
      readonly selfCollisionCandidateCheckCount: number;
      readonly selfCollisionBroadphaseWorkUnits: number;
    }
  | { readonly kind: "work-budget-exceeded"; readonly candidateCheckCount: number; readonly broadphaseWorkUnits: number }
  | { readonly kind: "pair-budget-exceeded"; readonly candidateCheckCount: number; readonly broadphaseWorkUnits: number };

type WasmPtr = number | bigint;

interface ScratchScope {
  readonly raw: Scene3dWasmRawAccess;
  readonly nullPtr: WasmPtr;
  readonly alloc: (bytes: number, align?: number) => WasmPtr;
  readonly setF32: (buf: ArrayBufferLike, ptr: WasmPtr, src: Float32Array) => void;
  readonly setU32: (buf: ArrayBufferLike, ptr: WasmPtr, src: Uint32Array) => void;
  readonly setU8: (buf: ArrayBufferLike, ptr: WasmPtr, src: Uint8Array) => void;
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
      if (raw.toOffset(p) !== 0) { slabUsed = true; return p; }
    }
    const p = raw.alloc(bytesLen, effAlign);
    if (raw.toOffset(p) === 0) throw new Error(`scene3d WASM 할당 실패(${bytesLen} B)`);
    heapFallback.push({ ptr: p, bytes: bytesLen, align: effAlign });
    return p;
  };

  try {
    return body({
      raw, nullPtr: raw.nullPtr, alloc,
      setF32: (buf, ptr, src) => { if (src.length > 0) new Float32Array(buf, raw.toOffset(ptr), src.length).set(src); },
      setU32: (buf, ptr, src) => { if (src.length > 0) new Uint32Array(buf, raw.toOffset(ptr), src.length).set(src); },
      setU8: (buf, ptr, src) => { if (src.length > 0) new Uint8Array(buf, raw.toOffset(ptr), src.length).set(src); },
      callI32: (...args) => Number((fn as Scene3dRawWasmFn)(...args)),
    });
  } catch {
    return null;
  } finally {
    if (slabUsed) raw.resetSlab();
    for (const item of heapFallback) raw.free(item.ptr, item.bytes, item.align);
  }
}

const isFiniteVec3 = (v: readonly [number, number, number]): boolean =>
  v.length === 3 && Number.isFinite(v[0]) && Number.isFinite(v[1]) && Number.isFinite(v[2]);

const isU32Int = (v: number): boolean => Number.isSafeInteger(v) && v >= 0 && v <= 0xffff_ffff;

function packSampledCapsulesF64(capsules: readonly WasmXpbdSampledCapsuleFrame[], capView: Float64Array): boolean {
  for (let i = 0; i < capsules.length; i += 1) {
    const c = capsules[i]!;
    const friction = c.friction ?? 0, compliance = c.compliance ?? 0;
    if (!isFiniteVec3(c.previousHead) || !isFiniteVec3(c.previousTail) || !isFiniteVec3(c.currentHead)
      || !isFiniteVec3(c.currentTail) || !Number.isFinite(c.radius) || !Number.isFinite(friction) || !Number.isFinite(compliance)) return false;
    const o = i * SAMPLED_CAPSULE_F64_STRIDE;
    capView[o] = c.previousHead[0]; capView[o + 1] = c.previousHead[1]; capView[o + 2] = c.previousHead[2];
    capView[o + 3] = c.previousTail[0]; capView[o + 4] = c.previousTail[1]; capView[o + 5] = c.previousTail[2];
    capView[o + 6] = c.currentHead[0]; capView[o + 7] = c.currentHead[1]; capView[o + 8] = c.currentHead[2];
    capView[o + 9] = c.currentTail[0]; capView[o + 10] = c.currentTail[1]; capView[o + 11] = c.currentTail[2];
    capView[o + 12] = c.radius; capView[o + 13] = friction; capView[o + 14] = compliance;
  }
  return true;
}

function packSelectedContacts(
  selectedContacts: readonly (WasmXpbdSelectedCapsuleContact | undefined)[],
  selIdxView: Int32Array,
  selF32View: Float32Array,
): void {
  for (let p = 0; p < selectedContacts.length; p += 1) {
    const sel = selectedContacts[p];
    if (!sel) { selIdxView[p] = -1; continue; }
    selIdxView[p] = sel.capsuleIndex | 0;
    const b = p * SELECTED_CONTACT_F32_STRIDE;
    selF32View[b] = sel.penetration;
    selF32View[b + 1] = sel.nx; selF32View[b + 2] = sel.ny; selF32View[b + 3] = sel.nz;
    selF32View[b + 4] = sel.friction;
    selF32View[b + 5] = sel.colliderVx; selF32View[b + 6] = sel.colliderVy; selF32View[b + 7] = sel.colliderVz;
  }
}

function packPinsF64(
  pins: readonly WasmXpbdKinematicPinFrame[],
  particleCount: number,
  pIdxView: Uint32Array,
  pFrmView: Float64Array,
): boolean {
  for (let i = 0; i < pins.length; i += 1) {
    const pin = pins[i]!;
    if (!Number.isInteger(pin.particle) || pin.particle < 0 || pin.particle >= particleCount
      || !isFiniteVec3(pin.previous) || !isFiniteVec3(pin.current)) return false;
    pIdxView[i] = pin.particle >>> 0;
    const o = i * PIN_FRAME_F64_STRIDE;
    pFrmView[o] = pin.previous[0]; pFrmView[o + 1] = pin.previous[1]; pFrmView[o + 2] = pin.previous[2];
    pFrmView[o + 3] = pin.current[0]; pFrmView[o + 4] = pin.current[1]; pFrmView[o + 5] = pin.current[2];
  }
  return true;
}

function readFinalizeMetrics(m: Float32Array): WasmXpbdFinalizeMetrics {
  return {
    maxStructuralError: m[0]!, maxBendError: m[1]!, maxSeamError: m[2]!,
    maxCapsulePenetration: m[3]!, maxSelfCollisionPenetration: m[4]!,
    structuralLambdaL1: m[5]!, bendLambdaL1: m[6]!, seamLambdaL1: m[7]!,
    capsuleLambdaL1: m[8]!, selfCollisionLambdaL1: m[9]!,
  };
}

/** 1) 순차 Gauss-Seidel XPBD 거리 제약 해결 WASM 가속 (`cloth-xpbd-kernel.ts` 동등). */
export function tryWasmSolveXpbdDistanceConstraints(
  positions: Float32Array, inverseMasses: Float32Array, kinematicMask: Uint8Array,
  pairs: Uint32Array, restLengths: Float32Array, compliance: number | Float32Array,
  lambdas: Float32Array, iterations = 1, kernelOverride?: Scene3dWasmKernel | null,
): true | null {
  if (positions.length % 3 !== 0 || pairs.length % 2 !== 0) return null;
  const particleCount = positions.length / 3, constraintCount = restLengths.length;
  if (
    !Number.isSafeInteger(particleCount) || !Number.isSafeInteger(constraintCount)
    || particleCount > MAX_XPBD_PARTICLE_COUNT || constraintCount > MAX_XPBD_CONSTRAINT_COUNT
    || inverseMasses.length !== particleCount || kinematicMask.length !== particleCount
    || pairs.length !== constraintCount * 2 || lambdas.length !== constraintCount || !isU32Int(iterations)
  ) return null;
  const perConstraint = compliance instanceof Float32Array;
  if (perConstraint) {
    if (compliance.length !== constraintCount) return null;
  } else if (typeof compliance !== "number" || !Number.isFinite(compliance) || compliance < 0) return null;

  return withScratch(SCENE3D_XPBD_SOLVE_DISTANCE_EXPORT_NAME, kernelOverride, (s) => {
    if (constraintCount === 0 || iterations === 0) return true;
    const posPtr = s.alloc(positions.length * 4), invPtr = s.alloc(particleCount * 4);
    const kinPtr = s.alloc(particleCount), pairPtr = s.alloc(pairs.length * 4), restPtr = s.alloc(constraintCount * 4);
    const compPtr = perConstraint ? s.alloc(constraintCount * 4) : s.nullPtr, lamPtr = s.alloc(constraintCount * 4);

    const buf = s.raw.memory.buffer;
    s.setF32(buf, posPtr, positions); s.setF32(buf, invPtr, inverseMasses); s.setU8(buf, kinPtr, kinematicMask);
    s.setU32(buf, pairPtr, pairs); s.setF32(buf, restPtr, restLengths); s.setF32(buf, lamPtr, lambdas);
    if (perConstraint) s.setF32(buf, compPtr, compliance);

    const rc = s.callI32(
      posPtr, particleCount >>> 0, invPtr, kinPtr, pairPtr, restPtr, compPtr,
      perConstraint ? 0 : compliance, constraintCount >>> 0, lamPtr, iterations >>> 0,
    );
    if (rc < 0) return null;
    const outBuf = s.raw.memory.buffer;
    positions.set(new Float32Array(outBuf, s.raw.toOffset(posPtr), positions.length));
    lambdas.set(new Float32Array(outBuf, s.raw.toOffset(lamPtr), constraintCount));
    return true;
  });
}

/** 2) 3점 샘플링(`0, 0.5, 1`) 스웹 캡슐 충돌 해결 WASM 가속 (`cloth-xpbd-kernel.ts` 동등). */
export function tryWasmSolveXpbdSampledCapsules(
  positions: Float32Array, inverseMasses: Float32Array, particleRadii: Float32Array,
  kinematicMask: Uint8Array, capsules: readonly WasmXpbdSampledCapsuleFrame[],
  lambdas: Float32Array, contactMask: Uint8Array,
  selectedContacts: Array<WasmXpbdSelectedCapsuleContact | undefined>,
  kernelOverride?: Scene3dWasmKernel | null,
): true | null {
  if (positions.length % 3 !== 0) return null;
  const particleCount = positions.length / 3, capsuleCount = capsules.length, lambdaLen = particleCount * capsuleCount;
  if (
    !Number.isSafeInteger(particleCount) || !Number.isSafeInteger(capsuleCount) || !Number.isSafeInteger(lambdaLen)
    || particleCount > MAX_XPBD_PARTICLE_COUNT || capsuleCount > MAX_XPBD_CAPSULE_COUNT || lambdaLen > MAX_XPBD_LAMBDA_COUNT
    || inverseMasses.length !== particleCount || particleRadii.length !== particleCount
    || kinematicMask.length !== particleCount || lambdas.length !== lambdaLen
    || contactMask.length !== lambdaLen || selectedContacts.length !== particleCount
  ) return null;

  return withScratch(SCENE3D_XPBD_SOLVE_CAPSULES_EXPORT_NAME, kernelOverride, (s) => {
    if (particleCount === 0 || capsuleCount === 0) return true;
    const capF64Len = capsuleCount * SAMPLED_CAPSULE_F64_STRIDE, selF32Len = particleCount * SELECTED_CONTACT_F32_STRIDE;
    const posPtr = s.alloc(positions.length * 4), invPtr = s.alloc(particleCount * 4), radPtr = s.alloc(particleCount * 4);
    const kinPtr = s.alloc(particleCount), capPtr = s.alloc(capF64Len * 8), lamPtr = s.alloc(lambdaLen * 4);
    const maskPtr = s.alloc(lambdaLen), selIdxPtr = s.alloc(particleCount * 4), selF32Ptr = s.alloc(selF32Len * 4);

    const buf = s.raw.memory.buffer;
    s.setF32(buf, posPtr, positions); s.setF32(buf, invPtr, inverseMasses); s.setF32(buf, radPtr, particleRadii);
    s.setU8(buf, kinPtr, kinematicMask); s.setF32(buf, lamPtr, lambdas); s.setU8(buf, maskPtr, contactMask);
    if (!packSampledCapsulesF64(capsules, new Float64Array(buf, s.raw.toOffset(capPtr), capF64Len))) return null;
    packSelectedContacts(selectedContacts, new Int32Array(buf, s.raw.toOffset(selIdxPtr), particleCount), new Float32Array(buf, s.raw.toOffset(selF32Ptr), selF32Len));

    const rc = s.callI32(posPtr, particleCount >>> 0, invPtr, radPtr, kinPtr, capPtr, capsuleCount >>> 0, lamPtr, maskPtr, selIdxPtr, selF32Ptr);
    if (rc < 0) return null;

    const outBuf = s.raw.memory.buffer;
    positions.set(new Float32Array(outBuf, s.raw.toOffset(posPtr), positions.length));
    lambdas.set(new Float32Array(outBuf, s.raw.toOffset(lamPtr), lambdaLen));
    contactMask.set(new Uint8Array(outBuf, s.raw.toOffset(maskPtr), lambdaLen));
    const outSelIdx = new Int32Array(outBuf, s.raw.toOffset(selIdxPtr), particleCount);
    const outSelF32 = new Float32Array(outBuf, s.raw.toOffset(selF32Ptr), selF32Len);
    for (let p = 0; p < particleCount; p += 1) {
      const idx = outSelIdx[p]!;
      if (idx < 0) continue;
      const b = p * SELECTED_CONTACT_F32_STRIDE;
      const pen = outSelF32[b]!, nx = outSelF32[b + 1]!, ny = outSelF32[b + 2]!, nz = outSelF32[b + 3]!;
      const friction = outSelF32[b + 4]!, colliderVx = outSelF32[b + 5]!, colliderVy = outSelF32[b + 6]!, colliderVz = outSelF32[b + 7]!;
      const prev = selectedContacts[p];
      if (prev !== undefined && prev.capsuleIndex === idx
        && Object.is(prev.penetration, pen) && Object.is(prev.nx, nx) && Object.is(prev.ny, ny) && Object.is(prev.nz, nz)
        && Object.is(prev.friction, friction) && Object.is(prev.colliderVx, colliderVx)
        && Object.is(prev.colliderVy, colliderVy) && Object.is(prev.colliderVz, colliderVz)) continue;
      selectedContacts[p] = { capsuleIndex: idx, penetration: pen, nx, ny, nz, friction, colliderVx, colliderVy, colliderVz };
    }
    return true;
  });
}

/** 3) 다중 패스 인체 캡슐 접촉 투영 + 캡슐별 최종 관통량 측정 통합 WASM 가속. */
export function tryWasmProjectVrmGarmentBodyCapsuleContacts(
  positions: Float32Array, pinned: Uint8Array | Uint32Array, particleRadii: Float32Array,
  capsules: readonly WasmXpbdNamedBodyCapsule[], fallbackDir: readonly [number, number, number],
  passes = 8, kernelOverride?: Scene3dWasmKernel | null,
): WasmXpbdBodyCapsuleProjectionResult | null {
  if (positions.length % 3 !== 0 || !isFiniteVec3(fallbackDir)) return null;
  const particleCount = positions.length / 3, capsuleCount = capsules.length;
  if (
    !Number.isSafeInteger(particleCount) || !Number.isSafeInteger(capsuleCount)
    || particleCount > MAX_XPBD_PARTICLE_COUNT || capsuleCount > MAX_XPBD_CAPSULE_COUNT
    || particleRadii.length !== particleCount || !isU32Int(passes)
  ) return null;
  const pinnedIsMask = pinned instanceof Uint8Array;
  if (pinnedIsMask) {
    if (pinned.length !== particleCount) return null;
  } else {
    for (let i = 0; i < pinned.length; i += 1) if (pinned[i]! >= particleCount) return null;
  }

  return withScratch(SCENE3D_XPBD_PROJECT_BODY_CAPSULES_EXPORT_NAME, kernelOverride, (s) => {
    const posLen = positions.length, capF64Len = capsuleCount * BODY_CAPSULE_F64_STRIDE;
    const posPtr = s.alloc(posLen * 4), pinPtr = s.alloc(particleCount), radPtr = s.alloc(particleCount * 4);
    const capPtr = s.alloc(capF64Len * 8), fbPtr = s.alloc(3 * 8), sumPtr = s.alloc(2 * 8), perCapPtr = s.alloc(capsuleCount * 4);

    const buf = s.raw.memory.buffer;
    if (posLen > 0) {
      s.setF32(buf, posPtr, positions); s.setF32(buf, radPtr, particleRadii);
      const pinView = new Uint8Array(buf, s.raw.toOffset(pinPtr), particleCount);
      if (pinnedIsMask) pinView.set(pinned);
      else { pinView.fill(0); for (let i = 0; i < pinned.length; i += 1) pinView[pinned[i]!] = 1; }
    }
    if (capsuleCount > 0) {
      const capView = new Float64Array(buf, s.raw.toOffset(capPtr), capF64Len);
      for (let i = 0; i < capsuleCount; i += 1) {
        const proxy = capsules[i]!.proxy;
        if (!isFiniteVec3(proxy.currentHead) || !isFiniteVec3(proxy.currentTail) || !Number.isFinite(proxy.radius)) return null;
        const o = i * BODY_CAPSULE_F64_STRIDE;
        capView[o] = proxy.currentHead[0]; capView[o + 1] = proxy.currentHead[1]; capView[o + 2] = proxy.currentHead[2];
        capView[o + 3] = proxy.currentTail[0]; capView[o + 4] = proxy.currentTail[1]; capView[o + 5] = proxy.currentTail[2];
        capView[o + 6] = proxy.radius;
      }
    }
    new Float64Array(buf, s.raw.toOffset(fbPtr), 3).set(fallbackDir);

    const rc = s.callI32(posPtr, particleCount >>> 0, pinPtr, radPtr, capPtr, capsuleCount >>> 0, fbPtr, passes >>> 0, sumPtr, perCapPtr);
    if (rc < 0) return null;

    const outBuf = s.raw.memory.buffer;
    if (posLen > 0) positions.set(new Float32Array(outBuf, s.raw.toOffset(posPtr), posLen));
    const summary = new Float64Array(outBuf, s.raw.toOffset(sumPtr), 2);
    const perCapsulePenetration = capsuleCount > 0 ? new Float32Array(outBuf, s.raw.toOffset(perCapPtr), capsuleCount).slice() : new Float32Array(0);
    const byId: Record<string, number> = {};
    for (let i = 0; i < capsuleCount; i += 1) byId[capsules[i]!.id] = perCapsulePenetration[i]!;
    return { maxDisplacementM: summary[0]!, maxPenetrationM: summary[1]!, perCapsulePenetration, finalCapsulePenetrationById: Object.freeze(byId) };
  });
}

/** 4) 순차 Gauss-Seidel XPBD 자가충돌 쌍 부등식 투영 WASM 가속 (`cloth-xpbd-kernel.ts` 동등). */
export function tryWasmSolveXpbdSelfCollisionPairs(
  positions: Float32Array, inverseMasses: Float32Array, particleRadiiOrMinDistance: Float32Array | number,
  kinematicMask: Uint8Array, pairs: Uint32Array, compliance: number,
  lambdas: Float32Array, iterations = 1, kernelOverride?: Scene3dWasmKernel | null,
): true | null {
  if (positions.length % 3 !== 0 || pairs.length % 2 !== 0) return null;
  const particleCount = positions.length / 3, pairCount = lambdas.length;
  if (
    !Number.isSafeInteger(particleCount) || !Number.isSafeInteger(pairCount)
    || particleCount > MAX_XPBD_PARTICLE_COUNT || pairCount > MAX_XPBD_CONSTRAINT_COUNT
    || inverseMasses.length !== particleCount || kinematicMask.length !== particleCount
    || pairs.length !== pairCount * 2 || !Number.isFinite(compliance) || compliance < 0 || !isU32Int(iterations)
  ) return null;
  const perParticleRadii = particleRadiiOrMinDistance instanceof Float32Array;
  if (perParticleRadii) {
    if (particleRadiiOrMinDistance.length !== particleCount) return null;
  } else if (typeof particleRadiiOrMinDistance !== "number" || !Number.isFinite(particleRadiiOrMinDistance) || particleRadiiOrMinDistance < 0) return null;

  return withScratch(SCENE3D_XPBD_SOLVE_SELF_COLLISION_EXPORT_NAME, kernelOverride, (s) => {
    if (pairCount === 0 || iterations === 0) return true;
    const posPtr = s.alloc(positions.length * 4), invPtr = s.alloc(particleCount * 4);
    const radPtr = perParticleRadii ? s.alloc(particleCount * 4) : s.nullPtr;
    const kinPtr = s.alloc(particleCount), pairPtr = s.alloc(pairs.length * 4), lamPtr = s.alloc(pairCount * 4);

    const buf = s.raw.memory.buffer;
    s.setF32(buf, posPtr, positions); s.setF32(buf, invPtr, inverseMasses);
    if (perParticleRadii) s.setF32(buf, radPtr, particleRadiiOrMinDistance);
    s.setU8(buf, kinPtr, kinematicMask); s.setU32(buf, pairPtr, pairs); s.setF32(buf, lamPtr, lambdas);

    const rc = s.callI32(
      posPtr, particleCount >>> 0, invPtr, radPtr, perParticleRadii ? 0 : particleRadiiOrMinDistance,
      kinPtr, pairPtr, pairCount >>> 0, compliance, lamPtr, iterations >>> 0,
    );
    if (rc < 0) return null;
    const outBuf = s.raw.memory.buffer;
    positions.set(new Float32Array(outBuf, s.raw.toOffset(posPtr), positions.length));
    lambdas.set(new Float32Array(outBuf, s.raw.toOffset(lamPtr), pairCount));
    return true;
  });
}

/** 5) 후처리 속도 도출 · 접촉 법선 클램프 및 접선 마찰 감쇠 · 10종 메트릭 집계 WASM 가속. */
export function tryWasmFinalizeXpbdVelocityFrictionAndMetrics(
  input: WasmXpbdFinalizeInput,
  kernelOverride?: Scene3dWasmKernel | null,
): WasmXpbdFinalizeMetrics | null {
  const { positions, oldPositions, inverseMasses, kinematicMask, velocities, dt } = input;
  if (positions.length % 3 !== 0 || oldPositions.length !== positions.length || velocities.length !== positions.length || !Number.isFinite(dt) || dt <= 0) return null;
  const particleCount = positions.length / 3;
  if (!Number.isSafeInteger(particleCount) || particleCount > MAX_XPBD_PARTICLE_COUNT || inverseMasses.length !== particleCount || kinematicMask.length !== particleCount) return null;

  const pins = input.pins ?? [], selectedContacts = input.selectedContacts;
  if (selectedContacts && selectedContacts.length !== particleCount) return null;
  const sPairs = input.structuralPairs ?? EMPTY_U32, sRest = input.structuralRestLengths ?? EMPTY_F32, sLam = input.structuralLambdas ?? EMPTY_F32;
  const bPairs = input.bendPairs ?? EMPTY_U32, bRest = input.bendRestLengths ?? EMPTY_F32, bLam = input.bendLambdas ?? EMPTY_F32;
  const mPairs = input.seamPairs ?? EMPTY_U32, mRest = input.seamRestLengths ?? EMPTY_F32, mLam = input.seamLambdas ?? EMPTY_F32;
  const selfPairs = input.selfPairs ?? EMPTY_U32, selfLam = input.selfCollisionLambdas ?? EMPTY_F32;
  const capsules = input.capsules ?? [], capLam = input.capsuleLambdas ?? EMPTY_F32;
  const sCnt = sRest.length, bCnt = bRest.length, mCnt = mRest.length, totalDist = sCnt + bCnt + mCnt;
  const selfCnt = selfLam.length, capCnt = capsules.length, capLamLen = particleCount * capCnt;
  if (
    sPairs.length !== sCnt * 2 || sLam.length !== sCnt || bPairs.length !== bCnt * 2 || bLam.length !== bCnt
    || mPairs.length !== mCnt * 2 || mLam.length !== mCnt || selfPairs.length !== selfCnt * 2 || capLam.length !== capLamLen
    || totalDist > MAX_XPBD_CONSTRAINT_COUNT || selfCnt > MAX_XPBD_CONSTRAINT_COUNT || capCnt > MAX_XPBD_CAPSULE_COUNT || capLamLen > MAX_XPBD_LAMBDA_COUNT
  ) return null;
  const radii = input.particleRadii;
  if (((selfCnt > 0 || capCnt > 0) && (!radii || radii.length !== particleCount)) || (radii && radii.length !== particleCount)) return null;

  return withScratch(SCENE3D_XPBD_FINALIZE_VELOCITY_METRICS_EXPORT_NAME, kernelOverride, (s) => {
    const posLen = positions.length, pinCnt = pins.length, hasSel = selectedContacts !== undefined;
    const selF32Len = hasSel ? particleCount * SELECTED_CONTACT_F32_STRIDE : 0, capF64Len = capCnt * SAMPLED_CAPSULE_F64_STRIDE;

    const posPtr = s.alloc(posLen * 4), oldPtr = s.alloc(posLen * 4), invPtr = s.alloc(particleCount * 4);
    const radPtr = radii ? s.alloc(particleCount * 4) : s.nullPtr, kinPtr = s.alloc(particleCount);
    const pinIdxPtr = pinCnt > 0 ? s.alloc(pinCnt * 4) : s.nullPtr, pinFramePtr = pinCnt > 0 ? s.alloc(pinCnt * PIN_FRAME_F64_STRIDE * 8) : s.nullPtr;
    const selIdxPtr = hasSel ? s.alloc(particleCount * 4) : s.nullPtr, selF32Ptr = hasSel ? s.alloc(selF32Len * 4) : s.nullPtr;
    const velPtr = s.alloc(posLen * 4), distPairsPtr = totalDist > 0 ? s.alloc(totalDist * 2 * 4) : s.nullPtr;
    const distRestPtr = totalDist > 0 ? s.alloc(totalDist * 4) : s.nullPtr, distLamPtr = totalDist > 0 ? s.alloc(totalDist * 4) : s.nullPtr;
    const distCountsPtr = s.alloc(3 * 4), selfPairsPtr = selfCnt > 0 ? s.alloc(selfCnt * 2 * 4) : s.nullPtr;
    const selfLamPtr = selfCnt > 0 ? s.alloc(selfCnt * 4) : s.nullPtr, capPtr = capCnt > 0 ? s.alloc(capF64Len * 8) : s.nullPtr;
    const capLamPtr = capLamLen > 0 ? s.alloc(capLamLen * 4) : s.nullPtr, outMetricsPtr = s.alloc(FINALIZE_METRICS_F32_LEN * 4);

    const buf = s.raw.memory.buffer;
    s.setF32(buf, posPtr, positions); s.setF32(buf, oldPtr, oldPositions); s.setF32(buf, invPtr, inverseMasses);
    if (radii) s.setF32(buf, radPtr, radii);
    s.setU8(buf, kinPtr, kinematicMask); s.setF32(buf, velPtr, velocities);
    if (pinCnt > 0 && !packPinsF64(pins, particleCount, new Uint32Array(buf, s.raw.toOffset(pinIdxPtr), pinCnt), new Float64Array(buf, s.raw.toOffset(pinFramePtr), pinCnt * PIN_FRAME_F64_STRIDE))) return null;
    if (hasSel && particleCount > 0) packSelectedContacts(selectedContacts, new Int32Array(buf, s.raw.toOffset(selIdxPtr), particleCount), new Float32Array(buf, s.raw.toOffset(selF32Ptr), selF32Len));
    new Uint32Array(buf, s.raw.toOffset(distCountsPtr), 3).set([sCnt >>> 0, bCnt >>> 0, mCnt >>> 0]);
    if (totalDist > 0) {
      const dpView = new Uint32Array(buf, s.raw.toOffset(distPairsPtr), totalDist * 2);
      const drView = new Float32Array(buf, s.raw.toOffset(distRestPtr), totalDist);
      const dlView = new Float32Array(buf, s.raw.toOffset(distLamPtr), totalDist);
      if (sCnt > 0) { dpView.set(sPairs, 0); drView.set(sRest, 0); dlView.set(sLam, 0); }
      if (bCnt > 0) { dpView.set(bPairs, sCnt * 2); drView.set(bRest, sCnt); dlView.set(bLam, sCnt); }
      if (mCnt > 0) { dpView.set(mPairs, (sCnt + bCnt) * 2); drView.set(mRest, sCnt + bCnt); dlView.set(mLam, sCnt + bCnt); }
    }
    if (selfCnt > 0) { s.setU32(buf, selfPairsPtr, selfPairs); s.setF32(buf, selfLamPtr, selfLam); }
    if (capCnt > 0) {
      if (!packSampledCapsulesF64(capsules, new Float64Array(buf, s.raw.toOffset(capPtr), capF64Len))) return null;
      if (capLamLen > 0) s.setF32(buf, capLamPtr, capLam);
    }

    const rc = s.callI32(
      posPtr, oldPtr, particleCount >>> 0, invPtr, radPtr, kinPtr, pinIdxPtr, pinFramePtr, pinCnt >>> 0,
      selIdxPtr, selF32Ptr, dt, velPtr, distPairsPtr, distRestPtr, distLamPtr, distCountsPtr,
      selfPairsPtr, selfLamPtr, selfCnt >>> 0, capPtr, capLamPtr, capCnt >>> 0, outMetricsPtr,
    );
    if (rc < 0) return null;
    const outBuf = s.raw.memory.buffer;
    if (posLen > 0) velocities.set(new Float32Array(outBuf, s.raw.toOffset(velPtr), posLen));
    return readFinalizeMetrics(new Float32Array(outBuf, s.raw.toOffset(outMetricsPtr), FINALIZE_METRICS_F32_LEN));
  });
}

/** 6) 무문자열 정수 공간 해시 자가충돌 쌍 구축 WASM 가속 (Export #52, `buildSelfCollisionPairs` 동등). */
export function tryWasmBuildXpbdSelfCollisionPairs(
  input: WasmXpbdBuildSelfCollisionPairsInput,
  kernelOverride?: Scene3dWasmKernel | null,
): WasmXpbdBuildSelfCollisionPairsResult | null {
  const { positions, particleRadii, exclusionPairs, cellSize, availableWorkUnits, solverIterations, maxSelfCollisionPairs } = input;
  if (positions.length % 3 !== 0 || exclusionPairs.length % 2 !== 0) return null;
  const particleCount = positions.length / 3, exclCnt = exclusionPairs.length / 2;
  if (
    !Number.isSafeInteger(particleCount) || particleCount > MAX_XPBD_PARTICLE_COUNT
    || particleRadii.length !== particleCount || exclCnt > MAX_XPBD_CONSTRAINT_COUNT
    || !Number.isFinite(cellSize) || cellSize <= 0
    || !isU32Int(availableWorkUnits) || !isU32Int(solverIterations) || !isU32Int(maxSelfCollisionPairs)
  ) return null;

  const maxPossible = particleCount > 1 ? Math.floor((particleCount * (particleCount - 1)) / 2) : 0;
  const outPairCap = Math.min(maxSelfCollisionPairs, maxPossible);
  if (outPairCap > MAX_XPBD_CONSTRAINT_COUNT) return null;

  return withScratch(SCENE3D_XPBD_BUILD_SELF_COLLISION_PAIRS_EXPORT_NAME, kernelOverride, (s) => {
    const posPtr = positions.length > 0 ? s.alloc(positions.length * 4) : s.nullPtr;
    const radPtr = particleCount > 0 ? s.alloc(particleCount * 4) : s.nullPtr;
    const exclPtr = exclCnt > 0 ? s.alloc(exclusionPairs.length * 4) : s.nullPtr;
    const outPairsPtr = outPairCap > 0 ? s.alloc(outPairCap * 2 * 4) : s.nullPtr;
    const outStatsPtr = s.alloc(SELF_COLLISION_STATS_U32_LEN * 4);

    const buf = s.raw.memory.buffer;
    s.setF32(buf, posPtr, positions); s.setF32(buf, radPtr, particleRadii); s.setU32(buf, exclPtr, exclusionPairs);

    const rc = s.callI32(
      posPtr, particleCount >>> 0, radPtr, exclPtr, exclCnt >>> 0, cellSize,
      availableWorkUnits >>> 0, solverIterations >>> 0, maxSelfCollisionPairs >>> 0,
      outPairsPtr, outPairCap >>> 0, outStatsPtr,
    );
    if (rc < 0) return null;

    const outBuf = s.raw.memory.buffer;
    const st = new Uint32Array(outBuf, s.raw.toOffset(outStatsPtr), SELF_COLLISION_STATS_U32_LEN);
    if (st[3] === 1) return { kind: "work-budget-exceeded", candidateCheckCount: st[1]!, broadphaseWorkUnits: st[2]! };
    if (st[3] === 2) return { kind: "pair-budget-exceeded", candidateCheckCount: st[1]!, broadphaseWorkUnits: st[2]! };
    if (st[3] !== 0) return null;
    const pairs = rc > 0 ? new Uint32Array(outBuf, s.raw.toOffset(outPairsPtr), rc * 2).slice() : new Uint32Array(0);
    return { kind: "ok", pairs, candidateCheckCount: st[1]!, broadphaseWorkUnits: st[2]! };
  });
}

/** 7) 단일 호출 융합 XPBD 서브스텝 WASM 가속 (Export #51, 예측→브로드페이즈→반복 솔버→후처리 일괄 수행). */
export function tryWasmStepXpbdSubstep(
  input: WasmXpbdStepSubstepInput,
  kernelOverride?: Scene3dWasmKernel | null,
): WasmXpbdStepSubstepResult | null {
  const {
    positions, velocities, restPositions, inverseMasses, particleRadii, fixedMask,
    stepSeconds, damping, gravity, structuralCompliance, bendCompliance, selfCollisionCompliance,
    selfCollisionEnabled, selfCollisionCellSize, solverIterations, availableWorkUnits, maxSelfCollisionPairs,
  } = input;
  if (positions.length % 3 !== 0 || velocities.length !== positions.length || restPositions.length !== positions.length) return null;
  const particleCount = positions.length / 3, pins = input.pins ?? [];
  const sPairs = input.structuralPairs ?? EMPTY_U32, sRest = input.structuralRestLengths ?? EMPTY_F32;
  const bPairs = input.bendPairs ?? EMPTY_U32, bRest = input.bendRestLengths ?? EMPTY_F32;
  const mPairs = input.seamPairs ?? EMPTY_U32, mRest = input.seamRestLengths ?? EMPTY_F32, mComp = input.seamCompliances ?? EMPTY_F32;
  const capsules = input.capsules ?? [], exclPairs = input.exclusionPairs ?? EMPTY_U32;
  const sCnt = sRest.length, bCnt = bRest.length, mCnt = mRest.length, totalDist = sCnt + bCnt + mCnt;
  const capCnt = capsules.length, exclCnt = exclPairs.length / 2;
  if (
    !Number.isSafeInteger(particleCount) || particleCount > MAX_XPBD_PARTICLE_COUNT
    || inverseMasses.length !== particleCount || particleRadii.length !== particleCount || fixedMask.length !== particleCount
    || sPairs.length !== sCnt * 2 || bPairs.length !== bCnt * 2 || mPairs.length !== mCnt * 2 || mComp.length !== mCnt
    || exclPairs.length % 2 !== 0 || totalDist > MAX_XPBD_CONSTRAINT_COUNT || exclCnt > MAX_XPBD_CONSTRAINT_COUNT
    || capCnt > MAX_XPBD_CAPSULE_COUNT || particleCount * capCnt > MAX_XPBD_LAMBDA_COUNT
    || !Number.isFinite(stepSeconds) || stepSeconds <= 0 || !Number.isFinite(damping) || damping < 0
    || !isFiniteVec3(gravity) || !Number.isFinite(structuralCompliance) || structuralCompliance < 0
    || !Number.isFinite(bendCompliance) || bendCompliance < 0 || !Number.isFinite(selfCollisionCompliance) || selfCollisionCompliance < 0
    || !Number.isFinite(selfCollisionCellSize) || (selfCollisionEnabled ? selfCollisionCellSize <= 0 : selfCollisionCellSize < 0)
    || !isU32Int(solverIterations) || !isU32Int(availableWorkUnits) || !isU32Int(maxSelfCollisionPairs)
  ) return null;

  const resolvedKernel = kernelOverride ?? getReadyScene3dWasmKernel();
  return withScratch(SCENE3D_XPBD_STEP_SUBSTEP_EXPORT_NAME, resolvedKernel, (s) => {
    const posLen = positions.length, pinCnt = pins.length, capF64Len = capCnt * SAMPLED_CAPSULE_F64_STRIDE;
    const topo = resolvedKernel && particleCount > 0
      ? getOrCreateXpbdTopologySlots(resolvedKernel, restPositions, inverseMasses, particleRadii, fixedMask, sPairs, sRest, bPairs, bRest, mPairs, mRest, mComp, exclPairs)
      : null;
    const posPtr = posLen > 0 ? s.alloc(posLen * 4) : s.nullPtr, velPtr = posLen > 0 ? s.alloc(posLen * 4) : s.nullPtr;
    const restPtr = topo ? topo.restSlot.ptr : (posLen > 0 ? s.alloc(posLen * 4) : s.nullPtr);
    const invPtr = topo ? topo.invSlot.ptr : (particleCount > 0 ? s.alloc(particleCount * 4) : s.nullPtr);
    const radPtr = topo ? topo.radSlot.ptr : (particleCount > 0 ? s.alloc(particleCount * 4) : s.nullPtr);
    const fixPtr = topo ? topo.fixSlot.ptr : (particleCount > 0 ? s.alloc(particleCount) : s.nullPtr);
    const pinIdxPtr = pinCnt > 0 ? s.alloc(pinCnt * 4) : s.nullPtr, pinFramePtr = pinCnt > 0 ? s.alloc(pinCnt * PIN_FRAME_F64_STRIDE * 8) : s.nullPtr;
    const distPairsPtr = topo ? (topo.distPairsSlot?.ptr ?? s.nullPtr) : (totalDist > 0 ? s.alloc(totalDist * 2 * 4) : s.nullPtr);
    const distRestPtr = topo ? (topo.distRestSlot?.ptr ?? s.nullPtr) : (totalDist > 0 ? s.alloc(totalDist * 4) : s.nullPtr);
    const distCountsPtr = s.alloc(3 * 4);
    const seamCompPtr = topo ? (topo.seamCompSlot?.ptr ?? s.nullPtr) : (mCnt > 0 ? s.alloc(mCnt * 4) : s.nullPtr);
    const capPtr = capCnt > 0 ? s.alloc(capF64Len * 8) : s.nullPtr;
    const exclPtr = topo ? (topo.exclSlot?.ptr ?? s.nullPtr) : (exclCnt > 0 ? s.alloc(exclPairs.length * 4) : s.nullPtr);
    const paramsPtr = s.alloc(SUBSTEP_PARAMS_F64_LEN * 8), outMetricsPtr = s.alloc(FINALIZE_METRICS_F32_LEN * 4);
    const outCountsPtr = s.alloc(SUBSTEP_COUNTS_U32_LEN * 4);

    const buf = s.raw.memory.buffer;
    s.setF32(buf, posPtr, positions); s.setF32(buf, velPtr, velocities);
    if (!topo) {
      s.setF32(buf, restPtr, restPositions);
      s.setF32(buf, invPtr, inverseMasses); s.setF32(buf, radPtr, particleRadii); s.setU8(buf, fixPtr, fixedMask);
      if (totalDist > 0) {
        const dpView = new Uint32Array(buf, s.raw.toOffset(distPairsPtr), totalDist * 2);
        const drView = new Float32Array(buf, s.raw.toOffset(distRestPtr), totalDist);
        if (sCnt > 0) { dpView.set(sPairs, 0); drView.set(sRest, 0); }
        if (bCnt > 0) { dpView.set(bPairs, sCnt * 2); drView.set(bRest, sCnt); }
        if (mCnt > 0) { dpView.set(mPairs, (sCnt + bCnt) * 2); drView.set(mRest, sCnt + bCnt); s.setF32(buf, seamCompPtr, mComp); }
      }
      s.setU32(buf, exclPtr, exclPairs);
    }
    if (pinCnt > 0 && !packPinsF64(pins, particleCount, new Uint32Array(buf, s.raw.toOffset(pinIdxPtr), pinCnt), new Float64Array(buf, s.raw.toOffset(pinFramePtr), pinCnt * PIN_FRAME_F64_STRIDE))) return null;
    new Uint32Array(buf, s.raw.toOffset(distCountsPtr), 3).set([sCnt >>> 0, bCnt >>> 0, mCnt >>> 0]);
    if (capCnt > 0 && !packSampledCapsulesF64(capsules, new Float64Array(buf, s.raw.toOffset(capPtr), capF64Len))) return null;
    new Float64Array(buf, s.raw.toOffset(paramsPtr), SUBSTEP_PARAMS_F64_LEN).set([
      stepSeconds, damping, gravity[0], gravity[1], gravity[2],
      structuralCompliance, bendCompliance, selfCollisionCompliance, selfCollisionCellSize,
    ]);

    const rc = s.callI32(
      posPtr, velPtr, restPtr, particleCount >>> 0, invPtr, radPtr, fixPtr,
      pinIdxPtr, pinFramePtr, pinCnt >>> 0, distPairsPtr, distRestPtr, distCountsPtr, seamCompPtr,
      capPtr, capCnt >>> 0, exclPtr, exclCnt >>> 0, paramsPtr, solverIterations >>> 0,
      selfCollisionEnabled ? SUBSTEP_FLAG_SELF_COLLISION : 0,
      availableWorkUnits >>> 0, maxSelfCollisionPairs >>> 0, outMetricsPtr, outCountsPtr,
    );
    if (rc < 0) return null;

    const outBuf = s.raw.memory.buffer;
    const cnt = new Uint32Array(outBuf, s.raw.toOffset(outCountsPtr), SUBSTEP_COUNTS_U32_LEN);
    if (cnt[4] === 1) return { kind: "work-budget-exceeded", candidateCheckCount: cnt[2]!, broadphaseWorkUnits: cnt[3]! };
    if (cnt[4] === 2) return { kind: "pair-budget-exceeded", candidateCheckCount: cnt[2]!, broadphaseWorkUnits: cnt[3]! };
    if (cnt[4] !== 0) return null;
    if (posLen > 0) {
      positions.set(new Float32Array(outBuf, s.raw.toOffset(posPtr), posLen));
      velocities.set(new Float32Array(outBuf, s.raw.toOffset(velPtr), posLen));
    }
    return {
      kind: "ok",
      metrics: readFinalizeMetrics(new Float32Array(outBuf, s.raw.toOffset(outMetricsPtr), FINALIZE_METRICS_F32_LEN)),
      capsuleContactCount: cnt[0]!, selfCollisionPairCount: cnt[1]!,
      selfCollisionCandidateCheckCount: cnt[2]!, selfCollisionBroadphaseWorkUnits: cnt[3]!,
    };
  });
}
