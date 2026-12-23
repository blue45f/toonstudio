/**
 * `studio-wasm64-scene3d-kernels` XPBD 의상 거리 제약 · 스웹 캡슐 충돌 · 인체 캡슐 접촉 투영 ·
 * 자가충돌 쌍 투영 · 후처리 속도/마찰 및 10종 메트릭 집계 브리지.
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

export const SCENE3D_XPBD_SOLVE_DISTANCE_EXPORT_NAME =
  "wasm_scene3d_xpbd_solve_distance_constraints_f32";
export const SCENE3D_XPBD_SOLVE_CAPSULES_EXPORT_NAME =
  "wasm_scene3d_xpbd_solve_sampled_capsules_f32";
export const SCENE3D_XPBD_PROJECT_BODY_CAPSULES_EXPORT_NAME =
  "wasm_scene3d_xpbd_project_body_capsule_contacts_f32";
export const SCENE3D_XPBD_SOLVE_SELF_COLLISION_EXPORT_NAME =
  "wasm_scene3d_xpbd_solve_self_collision_f32";
export const SCENE3D_XPBD_FINALIZE_VELOCITY_METRICS_EXPORT_NAME =
  "wasm_scene3d_xpbd_finalize_velocity_friction_and_metrics_f32";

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

type WasmPtr = number | bigint;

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
      callI32: (...args) => Number((fn as Scene3dRawWasmFn)(...args)),
    });
  } catch {
    return null;
  } finally {
    if (slabUsed) raw.resetSlab();
    for (const item of heapFallback) raw.free(item.ptr, item.bytes, item.align);
  }
}

function isFiniteVec3(v: readonly [number, number, number]): boolean {
  return v.length === 3 && Number.isFinite(v[0]) && Number.isFinite(v[1]) && Number.isFinite(v[2]);
}

function packSampledCapsulesF64(
  capsules: readonly WasmXpbdSampledCapsuleFrame[],
  capView: Float64Array,
): boolean {
  for (let i = 0; i < capsules.length; i += 1) {
    const c = capsules[i]!;
    const friction = c.friction ?? 0;
    const compliance = c.compliance ?? 0;
    if (
      !isFiniteVec3(c.previousHead) || !isFiniteVec3(c.previousTail)
      || !isFiniteVec3(c.currentHead) || !isFiniteVec3(c.currentTail)
      || !Number.isFinite(c.radius) || !Number.isFinite(friction) || !Number.isFinite(compliance)
    ) {
      return false;
    }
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
    if (!sel) {
      selIdxView[p] = -1;
      continue;
    }
    selIdxView[p] = sel.capsuleIndex | 0;
    const b = p * SELECTED_CONTACT_F32_STRIDE;
    selF32View[b] = sel.penetration;
    selF32View[b + 1] = sel.nx; selF32View[b + 2] = sel.ny; selF32View[b + 3] = sel.nz;
    selF32View[b + 4] = sel.friction;
    selF32View[b + 5] = sel.colliderVx; selF32View[b + 6] = sel.colliderVy; selF32View[b + 7] = sel.colliderVz;
  }
}

/** 1) 순차 Gauss-Seidel XPBD 거리 제약 해결 WASM 가속 (`cloth-xpbd-kernel.ts` 동등). */
export function tryWasmSolveXpbdDistanceConstraints(
  positions: Float32Array,
  inverseMasses: Float32Array,
  kinematicMask: Uint8Array,
  pairs: Uint32Array,
  restLengths: Float32Array,
  compliance: number | Float32Array,
  lambdas: Float32Array,
  iterations = 1,
  kernelOverride?: Scene3dWasmKernel | null,
): true | null {
  if (positions.length % 3 !== 0 || pairs.length % 2 !== 0) return null;
  const particleCount = positions.length / 3;
  const constraintCount = restLengths.length;
  if (
    !Number.isSafeInteger(particleCount) || !Number.isSafeInteger(constraintCount)
    || particleCount > MAX_XPBD_PARTICLE_COUNT || constraintCount > MAX_XPBD_CONSTRAINT_COUNT
    || inverseMasses.length !== particleCount || kinematicMask.length !== particleCount
    || pairs.length !== constraintCount * 2 || lambdas.length !== constraintCount
    || !Number.isSafeInteger(iterations) || iterations < 0 || iterations > 0xffff_ffff
  ) {
    return null;
  }
  const perConstraint = compliance instanceof Float32Array;
  if (perConstraint) {
    if (compliance.length !== constraintCount) return null;
  } else if (typeof compliance !== "number" || !Number.isFinite(compliance) || compliance < 0) {
    return null;
  }

  return withScratch(SCENE3D_XPBD_SOLVE_DISTANCE_EXPORT_NAME, kernelOverride, (s) => {
    if (constraintCount === 0 || iterations === 0) return true;
    const posLen = positions.length;
    const posPtr = s.alloc(posLen * 4, 16);
    const invPtr = s.alloc(particleCount * 4, 16);
    const kinPtr = s.alloc(particleCount, 16);
    const pairPtr = s.alloc(pairs.length * 4, 16);
    const restPtr = s.alloc(constraintCount * 4, 16);
    const compPtr = perConstraint ? s.alloc(constraintCount * 4, 16) : s.nullPtr;
    const lamPtr = s.alloc(constraintCount * 4, 16);

    const buf = s.raw.memory.buffer;
    new Float32Array(buf, s.raw.toOffset(posPtr), posLen).set(positions);
    new Float32Array(buf, s.raw.toOffset(invPtr), particleCount).set(inverseMasses);
    new Uint8Array(buf, s.raw.toOffset(kinPtr), particleCount).set(kinematicMask);
    new Uint32Array(buf, s.raw.toOffset(pairPtr), pairs.length).set(pairs);
    new Float32Array(buf, s.raw.toOffset(restPtr), constraintCount).set(restLengths);
    if (perConstraint) new Float32Array(buf, s.raw.toOffset(compPtr), constraintCount).set(compliance);
    new Float32Array(buf, s.raw.toOffset(lamPtr), constraintCount).set(lambdas);

    const rc = s.callI32(
      posPtr, particleCount >>> 0, invPtr, kinPtr, pairPtr, restPtr, compPtr,
      perConstraint ? 0 : compliance, constraintCount >>> 0, lamPtr, iterations >>> 0,
    );
    if (rc < 0) return null;

    const outBuf = s.raw.memory.buffer;
    positions.set(new Float32Array(outBuf, s.raw.toOffset(posPtr), posLen));
    lambdas.set(new Float32Array(outBuf, s.raw.toOffset(lamPtr), constraintCount));
    return true;
  });
}

/** 2) 3점 샘플링(`0, 0.5, 1`) 스웹 캡슐 충돌 해결 WASM 가속 (`cloth-xpbd-kernel.ts` 동등). */
export function tryWasmSolveXpbdSampledCapsules(
  positions: Float32Array,
  inverseMasses: Float32Array,
  particleRadii: Float32Array,
  kinematicMask: Uint8Array,
  capsules: readonly WasmXpbdSampledCapsuleFrame[],
  lambdas: Float32Array,
  contactMask: Uint8Array,
  selectedContacts: Array<WasmXpbdSelectedCapsuleContact | undefined>,
  kernelOverride?: Scene3dWasmKernel | null,
): true | null {
  if (positions.length % 3 !== 0) return null;
  const particleCount = positions.length / 3;
  const capsuleCount = capsules.length;
  const lambdaLen = particleCount * capsuleCount;
  if (
    !Number.isSafeInteger(particleCount) || !Number.isSafeInteger(capsuleCount) || !Number.isSafeInteger(lambdaLen)
    || particleCount > MAX_XPBD_PARTICLE_COUNT || capsuleCount > MAX_XPBD_CAPSULE_COUNT || lambdaLen > MAX_XPBD_LAMBDA_COUNT
    || inverseMasses.length !== particleCount || particleRadii.length !== particleCount
    || kinematicMask.length !== particleCount || lambdas.length !== lambdaLen
    || contactMask.length !== lambdaLen || selectedContacts.length !== particleCount
  ) {
    return null;
  }

  return withScratch(SCENE3D_XPBD_SOLVE_CAPSULES_EXPORT_NAME, kernelOverride, (s) => {
    if (particleCount === 0 || capsuleCount === 0) return true;
    const posLen = positions.length;
    const capF64Len = capsuleCount * SAMPLED_CAPSULE_F64_STRIDE;
    const selF32Len = particleCount * SELECTED_CONTACT_F32_STRIDE;

    const posPtr = s.alloc(posLen * 4, 16);
    const invPtr = s.alloc(particleCount * 4, 16);
    const radPtr = s.alloc(particleCount * 4, 16);
    const kinPtr = s.alloc(particleCount, 16);
    const capPtr = s.alloc(capF64Len * 8, 16);
    const lamPtr = s.alloc(lambdaLen * 4, 16);
    const maskPtr = s.alloc(lambdaLen, 16);
    const selIdxPtr = s.alloc(particleCount * 4, 16);
    const selF32Ptr = s.alloc(selF32Len * 4, 16);

    const buf = s.raw.memory.buffer;
    new Float32Array(buf, s.raw.toOffset(posPtr), posLen).set(positions);
    new Float32Array(buf, s.raw.toOffset(invPtr), particleCount).set(inverseMasses);
    new Float32Array(buf, s.raw.toOffset(radPtr), particleCount).set(particleRadii);
    new Uint8Array(buf, s.raw.toOffset(kinPtr), particleCount).set(kinematicMask);
    new Float32Array(buf, s.raw.toOffset(lamPtr), lambdaLen).set(lambdas);
    new Uint8Array(buf, s.raw.toOffset(maskPtr), lambdaLen).set(contactMask);
    if (!packSampledCapsulesF64(capsules, new Float64Array(buf, s.raw.toOffset(capPtr), capF64Len))) return null;
    packSelectedContacts(
      selectedContacts,
      new Int32Array(buf, s.raw.toOffset(selIdxPtr), particleCount),
      new Float32Array(buf, s.raw.toOffset(selF32Ptr), selF32Len),
    );

    const rc = s.callI32(
      posPtr, particleCount >>> 0, invPtr, radPtr, kinPtr, capPtr, capsuleCount >>> 0,
      lamPtr, maskPtr, selIdxPtr, selF32Ptr,
    );
    if (rc < 0) return null;

    const outBuf = s.raw.memory.buffer;
    positions.set(new Float32Array(outBuf, s.raw.toOffset(posPtr), posLen));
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
      if (
        prev !== undefined && prev.capsuleIndex === idx
        && Object.is(prev.penetration, pen) && Object.is(prev.nx, nx) && Object.is(prev.ny, ny) && Object.is(prev.nz, nz)
        && Object.is(prev.friction, friction) && Object.is(prev.colliderVx, colliderVx)
        && Object.is(prev.colliderVy, colliderVy) && Object.is(prev.colliderVz, colliderVz)
      ) {
        continue;
      }
      selectedContacts[p] = { capsuleIndex: idx, penetration: pen, nx, ny, nz, friction, colliderVx, colliderVy, colliderVz };
    }
    return true;
  });
}

/** 3) 다중 패스 인체 캡슐 접촉 투영 + 캡슐별 최종 관통량 측정 통합 WASM 가속. */
export function tryWasmProjectVrmGarmentBodyCapsuleContacts(
  positions: Float32Array,
  pinned: Uint8Array | Uint32Array,
  particleRadii: Float32Array,
  capsules: readonly WasmXpbdNamedBodyCapsule[],
  fallbackDir: readonly [number, number, number],
  passes = 8,
  kernelOverride?: Scene3dWasmKernel | null,
): WasmXpbdBodyCapsuleProjectionResult | null {
  if (positions.length % 3 !== 0 || !isFiniteVec3(fallbackDir)) return null;
  const particleCount = positions.length / 3;
  const capsuleCount = capsules.length;
  if (
    !Number.isSafeInteger(particleCount) || !Number.isSafeInteger(capsuleCount)
    || particleCount > MAX_XPBD_PARTICLE_COUNT || capsuleCount > MAX_XPBD_CAPSULE_COUNT
    || particleRadii.length !== particleCount
    || !Number.isSafeInteger(passes) || passes < 0 || passes > 0xffff_ffff
  ) {
    return null;
  }
  const pinnedIsMask = pinned instanceof Uint8Array;
  if (pinnedIsMask) {
    if (pinned.length !== particleCount) return null;
  } else {
    for (let i = 0; i < pinned.length; i += 1) {
      if (pinned[i]! >= particleCount) return null;
    }
  }

  return withScratch(SCENE3D_XPBD_PROJECT_BODY_CAPSULES_EXPORT_NAME, kernelOverride, (s) => {
    const posLen = positions.length;
    const capF64Len = capsuleCount * BODY_CAPSULE_F64_STRIDE;

    const posPtr = s.alloc(posLen * 4, 16);
    const pinPtr = s.alloc(particleCount, 16);
    const radPtr = s.alloc(particleCount * 4, 16);
    const capPtr = s.alloc(capF64Len * 8, 16);
    const fbPtr = s.alloc(3 * 8, 16);
    const sumPtr = s.alloc(2 * 8, 16);
    const perCapPtr = s.alloc(capsuleCount * 4, 16);

    const buf = s.raw.memory.buffer;
    if (posLen > 0) {
      new Float32Array(buf, s.raw.toOffset(posPtr), posLen).set(positions);
      new Float32Array(buf, s.raw.toOffset(radPtr), particleCount).set(particleRadii);
      const pinView = new Uint8Array(buf, s.raw.toOffset(pinPtr), particleCount);
      if (pinnedIsMask) {
        pinView.set(pinned);
      } else {
        pinView.fill(0);
        for (let i = 0; i < pinned.length; i += 1) pinView[pinned[i]!] = 1;
      }
    }
    if (capsuleCount > 0) {
      const capView = new Float64Array(buf, s.raw.toOffset(capPtr), capF64Len);
      for (let i = 0; i < capsuleCount; i += 1) {
        const proxy = capsules[i]!.proxy;
        if (!isFiniteVec3(proxy.currentHead) || !isFiniteVec3(proxy.currentTail) || !Number.isFinite(proxy.radius)) {
          return null;
        }
        const o = i * BODY_CAPSULE_F64_STRIDE;
        capView[o] = proxy.currentHead[0]; capView[o + 1] = proxy.currentHead[1]; capView[o + 2] = proxy.currentHead[2];
        capView[o + 3] = proxy.currentTail[0]; capView[o + 4] = proxy.currentTail[1]; capView[o + 5] = proxy.currentTail[2];
        capView[o + 6] = proxy.radius;
      }
    }
    new Float64Array(buf, s.raw.toOffset(fbPtr), 3).set(fallbackDir);

    const rc = s.callI32(
      posPtr, particleCount >>> 0, pinPtr, radPtr, capPtr, capsuleCount >>> 0,
      fbPtr, passes >>> 0, sumPtr, perCapPtr,
    );
    if (rc < 0) return null;

    const outBuf = s.raw.memory.buffer;
    if (posLen > 0) positions.set(new Float32Array(outBuf, s.raw.toOffset(posPtr), posLen));
    const summary = new Float64Array(outBuf, s.raw.toOffset(sumPtr), 2);
    const perCapsulePenetration = capsuleCount > 0
      ? new Float32Array(outBuf, s.raw.toOffset(perCapPtr), capsuleCount).slice()
      : new Float32Array(0);
    const byId: Record<string, number> = {};
    for (let i = 0; i < capsuleCount; i += 1) byId[capsules[i]!.id] = perCapsulePenetration[i]!;
    return {
      maxDisplacementM: summary[0]!,
      maxPenetrationM: summary[1]!,
      perCapsulePenetration,
      finalCapsulePenetrationById: Object.freeze(byId),
    };
  });
}

/** 4) 순차 Gauss-Seidel XPBD 자가충돌 쌍 부등식 투영 WASM 가속 (`cloth-xpbd-kernel.ts` 동등). */
export function tryWasmSolveXpbdSelfCollisionPairs(
  positions: Float32Array,
  inverseMasses: Float32Array,
  particleRadiiOrMinDistance: Float32Array | number,
  kinematicMask: Uint8Array,
  pairs: Uint32Array,
  compliance: number,
  lambdas: Float32Array,
  iterations = 1,
  kernelOverride?: Scene3dWasmKernel | null,
): true | null {
  if (positions.length % 3 !== 0 || pairs.length % 2 !== 0) return null;
  const particleCount = positions.length / 3;
  const pairCount = lambdas.length;
  if (
    !Number.isSafeInteger(particleCount) || !Number.isSafeInteger(pairCount)
    || particleCount > MAX_XPBD_PARTICLE_COUNT || pairCount > MAX_XPBD_CONSTRAINT_COUNT
    || inverseMasses.length !== particleCount || kinematicMask.length !== particleCount
    || pairs.length !== pairCount * 2
    || !Number.isFinite(compliance) || compliance < 0
    || !Number.isSafeInteger(iterations) || iterations < 0 || iterations > 0xffff_ffff
  ) {
    return null;
  }
  const perParticleRadii = particleRadiiOrMinDistance instanceof Float32Array;
  if (perParticleRadii) {
    if (particleRadiiOrMinDistance.length !== particleCount) return null;
  } else if (typeof particleRadiiOrMinDistance !== "number" || !Number.isFinite(particleRadiiOrMinDistance) || particleRadiiOrMinDistance < 0) {
    return null;
  }

  return withScratch(SCENE3D_XPBD_SOLVE_SELF_COLLISION_EXPORT_NAME, kernelOverride, (s) => {
    if (pairCount === 0 || iterations === 0) return true;
    const posLen = positions.length;
    const posPtr = s.alloc(posLen * 4, 16);
    const invPtr = s.alloc(particleCount * 4, 16);
    const radPtr = perParticleRadii ? s.alloc(particleCount * 4, 16) : s.nullPtr;
    const kinPtr = s.alloc(particleCount, 16);
    const pairPtr = s.alloc(pairs.length * 4, 16);
    const lamPtr = s.alloc(pairCount * 4, 16);

    const buf = s.raw.memory.buffer;
    new Float32Array(buf, s.raw.toOffset(posPtr), posLen).set(positions);
    new Float32Array(buf, s.raw.toOffset(invPtr), particleCount).set(inverseMasses);
    if (perParticleRadii) new Float32Array(buf, s.raw.toOffset(radPtr), particleCount).set(particleRadiiOrMinDistance);
    new Uint8Array(buf, s.raw.toOffset(kinPtr), particleCount).set(kinematicMask);
    new Uint32Array(buf, s.raw.toOffset(pairPtr), pairs.length).set(pairs);
    new Float32Array(buf, s.raw.toOffset(lamPtr), pairCount).set(lambdas);

    const rc = s.callI32(
      posPtr, particleCount >>> 0, invPtr, radPtr,
      perParticleRadii ? 0 : particleRadiiOrMinDistance,
      kinPtr, pairPtr, pairCount >>> 0, compliance, lamPtr, iterations >>> 0,
    );
    if (rc < 0) return null;

    const outBuf = s.raw.memory.buffer;
    positions.set(new Float32Array(outBuf, s.raw.toOffset(posPtr), posLen));
    lambdas.set(new Float32Array(outBuf, s.raw.toOffset(lamPtr), pairCount));
    return true;
  });
}

const EMPTY_U32 = new Uint32Array(0);
const EMPTY_F32 = new Float32Array(0);

/** 5) 후처리 속도 도출 · 접촉 법선 클램프 및 접선 마찰 감쇠 · 10종 메트릭 집계 WASM 가속. */
export function tryWasmFinalizeXpbdVelocityFrictionAndMetrics(
  input: WasmXpbdFinalizeInput,
  kernelOverride?: Scene3dWasmKernel | null,
): WasmXpbdFinalizeMetrics | null {
  const { positions, oldPositions, inverseMasses, kinematicMask, velocities, dt } = input;
  if (
    positions.length % 3 !== 0 || oldPositions.length !== positions.length
    || velocities.length !== positions.length || !Number.isFinite(dt) || dt <= 0
  ) {
    return null;
  }
  const particleCount = positions.length / 3;
  if (
    !Number.isSafeInteger(particleCount) || particleCount > MAX_XPBD_PARTICLE_COUNT
    || inverseMasses.length !== particleCount || kinematicMask.length !== particleCount
  ) {
    return null;
  }

  const pins = input.pins ?? [];
  const selectedContacts = input.selectedContacts;
  if (selectedContacts && selectedContacts.length !== particleCount) return null;

  const sPairs = input.structuralPairs ?? EMPTY_U32;
  const sRest = input.structuralRestLengths ?? EMPTY_F32;
  const sLam = input.structuralLambdas ?? EMPTY_F32;
  const bPairs = input.bendPairs ?? EMPTY_U32;
  const bRest = input.bendRestLengths ?? EMPTY_F32;
  const bLam = input.bendLambdas ?? EMPTY_F32;
  const mPairs = input.seamPairs ?? EMPTY_U32;
  const mRest = input.seamRestLengths ?? EMPTY_F32;
  const mLam = input.seamLambdas ?? EMPTY_F32;
  const selfPairs = input.selfPairs ?? EMPTY_U32;
  const selfLam = input.selfCollisionLambdas ?? EMPTY_F32;
  const capsules = input.capsules ?? [];
  const capLam = input.capsuleLambdas ?? EMPTY_F32;

  const sCnt = sRest.length, bCnt = bRest.length, mCnt = mRest.length;
  const totalDist = sCnt + bCnt + mCnt;
  const selfCnt = selfLam.length;
  const capCnt = capsules.length;
  const capLamLen = particleCount * capCnt;
  if (
    sPairs.length !== sCnt * 2 || sLam.length !== sCnt
    || bPairs.length !== bCnt * 2 || bLam.length !== bCnt
    || mPairs.length !== mCnt * 2 || mLam.length !== mCnt
    || selfPairs.length !== selfCnt * 2 || capLam.length !== capLamLen
    || totalDist > MAX_XPBD_CONSTRAINT_COUNT || selfCnt > MAX_XPBD_CONSTRAINT_COUNT
    || capCnt > MAX_XPBD_CAPSULE_COUNT || capLamLen > MAX_XPBD_LAMBDA_COUNT
  ) {
    return null;
  }
  const radii = input.particleRadii;
  if ((selfCnt > 0 || capCnt > 0) && (!radii || radii.length !== particleCount)) return null;
  if (radii && radii.length !== particleCount) return null;

  return withScratch(SCENE3D_XPBD_FINALIZE_VELOCITY_METRICS_EXPORT_NAME, kernelOverride, (s) => {
    const posLen = positions.length;
    const pinCnt = pins.length;
    const hasSel = selectedContacts !== undefined;
    const selF32Len = hasSel ? particleCount * SELECTED_CONTACT_F32_STRIDE : 0;
    const capF64Len = capCnt * SAMPLED_CAPSULE_F64_STRIDE;

    const posPtr = s.alloc(posLen * 4, 16);
    const oldPtr = s.alloc(posLen * 4, 16);
    const invPtr = s.alloc(particleCount * 4, 16);
    const radPtr = radii ? s.alloc(particleCount * 4, 16) : s.nullPtr;
    const kinPtr = s.alloc(particleCount, 16);
    const pinIdxPtr = pinCnt > 0 ? s.alloc(pinCnt * 4, 16) : s.nullPtr;
    const pinFramePtr = pinCnt > 0 ? s.alloc(pinCnt * PIN_FRAME_F64_STRIDE * 8, 16) : s.nullPtr;
    const selIdxPtr = hasSel ? s.alloc(particleCount * 4, 16) : s.nullPtr;
    const selF32Ptr = hasSel ? s.alloc(selF32Len * 4, 16) : s.nullPtr;
    const velPtr = s.alloc(posLen * 4, 16);
    const distPairsPtr = totalDist > 0 ? s.alloc(totalDist * 2 * 4, 16) : s.nullPtr;
    const distRestPtr = totalDist > 0 ? s.alloc(totalDist * 4, 16) : s.nullPtr;
    const distLamPtr = totalDist > 0 ? s.alloc(totalDist * 4, 16) : s.nullPtr;
    const distCountsPtr = s.alloc(3 * 4, 16);
    const selfPairsPtr = selfCnt > 0 ? s.alloc(selfCnt * 2 * 4, 16) : s.nullPtr;
    const selfLamPtr = selfCnt > 0 ? s.alloc(selfCnt * 4, 16) : s.nullPtr;
    const capPtr = capCnt > 0 ? s.alloc(capF64Len * 8, 16) : s.nullPtr;
    const capLamPtr = capLamLen > 0 ? s.alloc(capLamLen * 4, 16) : s.nullPtr;
    const outMetricsPtr = s.alloc(FINALIZE_METRICS_F32_LEN * 4, 16);

    const buf = s.raw.memory.buffer;
    if (posLen > 0) {
      new Float32Array(buf, s.raw.toOffset(posPtr), posLen).set(positions);
      new Float32Array(buf, s.raw.toOffset(oldPtr), posLen).set(oldPositions);
      new Float32Array(buf, s.raw.toOffset(invPtr), particleCount).set(inverseMasses);
      if (radii) new Float32Array(buf, s.raw.toOffset(radPtr), particleCount).set(radii);
      new Uint8Array(buf, s.raw.toOffset(kinPtr), particleCount).set(kinematicMask);
      new Float32Array(buf, s.raw.toOffset(velPtr), posLen).set(velocities);
    }
    if (pinCnt > 0) {
      const pIdxView = new Uint32Array(buf, s.raw.toOffset(pinIdxPtr), pinCnt);
      const pFrmView = new Float64Array(buf, s.raw.toOffset(pinFramePtr), pinCnt * PIN_FRAME_F64_STRIDE);
      for (let i = 0; i < pinCnt; i += 1) {
        const pin = pins[i]!;
        if (!Number.isInteger(pin.particle) || pin.particle < 0 || pin.particle >= particleCount
          || !isFiniteVec3(pin.previous) || !isFiniteVec3(pin.current)) {
          return null;
        }
        pIdxView[i] = pin.particle >>> 0;
        const o = i * PIN_FRAME_F64_STRIDE;
        pFrmView[o] = pin.previous[0]; pFrmView[o + 1] = pin.previous[1]; pFrmView[o + 2] = pin.previous[2];
        pFrmView[o + 3] = pin.current[0]; pFrmView[o + 4] = pin.current[1]; pFrmView[o + 5] = pin.current[2];
      }
    }
    if (hasSel && particleCount > 0) {
      packSelectedContacts(
        selectedContacts,
        new Int32Array(buf, s.raw.toOffset(selIdxPtr), particleCount),
        new Float32Array(buf, s.raw.toOffset(selF32Ptr), selF32Len),
      );
    }
    new Uint32Array(buf, s.raw.toOffset(distCountsPtr), 3).set([sCnt >>> 0, bCnt >>> 0, mCnt >>> 0]);
    if (totalDist > 0) {
      const dpView = new Uint32Array(buf, s.raw.toOffset(distPairsPtr), totalDist * 2);
      const drView = new Float32Array(buf, s.raw.toOffset(distRestPtr), totalDist);
      const dlView = new Float32Array(buf, s.raw.toOffset(distLamPtr), totalDist);
      if (sCnt > 0) { dpView.set(sPairs, 0); drView.set(sRest, 0); dlView.set(sLam, 0); }
      if (bCnt > 0) { dpView.set(bPairs, sCnt * 2); drView.set(bRest, sCnt); dlView.set(bLam, sCnt); }
      if (mCnt > 0) { dpView.set(mPairs, (sCnt + bCnt) * 2); drView.set(mRest, sCnt + bCnt); dlView.set(mLam, sCnt + bCnt); }
    }
    if (selfCnt > 0) {
      new Uint32Array(buf, s.raw.toOffset(selfPairsPtr), selfCnt * 2).set(selfPairs);
      new Float32Array(buf, s.raw.toOffset(selfLamPtr), selfCnt).set(selfLam);
    }
    if (capCnt > 0) {
      if (!packSampledCapsulesF64(capsules, new Float64Array(buf, s.raw.toOffset(capPtr), capF64Len))) return null;
      if (capLamLen > 0) new Float32Array(buf, s.raw.toOffset(capLamPtr), capLamLen).set(capLam);
    }

    const rc = s.callI32(
      posPtr, oldPtr, particleCount >>> 0, invPtr, radPtr, kinPtr,
      pinIdxPtr, pinFramePtr, pinCnt >>> 0, selIdxPtr, selF32Ptr, dt, velPtr,
      distPairsPtr, distRestPtr, distLamPtr, distCountsPtr,
      selfPairsPtr, selfLamPtr, selfCnt >>> 0, capPtr, capLamPtr, capCnt >>> 0, outMetricsPtr,
    );
    if (rc < 0) return null;

    const outBuf = s.raw.memory.buffer;
    if (posLen > 0) velocities.set(new Float32Array(outBuf, s.raw.toOffset(velPtr), posLen));
    const m = new Float32Array(outBuf, s.raw.toOffset(outMetricsPtr), FINALIZE_METRICS_F32_LEN);
    return {
      maxStructuralError: m[0]!,
      maxBendError: m[1]!,
      maxSeamError: m[2]!,
      maxCapsulePenetration: m[3]!,
      maxSelfCollisionPenetration: m[4]!,
      structuralLambdaL1: m[5]!,
      bendLambdaL1: m[6]!,
      seamLambdaL1: m[7]!,
      capsuleLambdaL1: m[8]!,
      selfCollisionLambdaL1: m[9]!,
    };
  });
}
