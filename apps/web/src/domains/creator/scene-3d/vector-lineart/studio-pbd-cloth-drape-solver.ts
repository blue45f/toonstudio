/**
 * 경량 PBD(Position-Based Dynamics) 의상 주름·드레이프 클린룸 솔버.
 *
 * - 거리 제약(구조·전단 XPBD compliance) + 4정점 이면각(dihedral) 굽힘 제약
 * - 중력 및 공간-시간 난류 바람 외력
 * - 캐릭터 구(sphere)·캡슐(capsule) 콜라이더 및 바닥 평면 충돌 투영 + 접선 마찰
 * - 평탄 TypedArray(`Float32Array`/`Float64Array`/`Uint32Array`) 제약·콜라이더 패킹 + AABB 브로드페이즈
 * - WGSL Compute 셰이더(`STUDIO_PBD_CLOTH_DRAPE_WGSL`)와 1:1 동일 수학 CPU 솔버
 * - NaN/Inf 복구·속도/변위 상한·감쇠 폭발 방지 가드 내장
 */

import type { IndexedTriangleMesh } from "./studio-3d-vector-lineart-math";
import {
  STUDIO_PBD_CLOTH_DRAPE_WGSL,
  STUDIO_PBD_CLOTH_WGSL_ENTRY_POINTS,
  STUDIO_PBD_CLOTH_WGSL_PARAM_FIELDS,
  STUDIO_PBD_CLOTH_WGSL_WORKGROUP_SIZE,
  buildPbdClothWebGpuSubstepPlan,
  packPbdClothUniforms,
  packPbdClothWebGpuBuffers,
  type PbdClothWebGpuBufferBundle,
  type PbdClothWebGpuPassDescriptor,
} from "./studio-pbd-cloth-drape-wgsl";
import {
  colorConstraintBatches,
  computeClothVertexNormals,
  computeDihedralAngle,
  createClothGarmentMesh,
  type ClothBendingConstraint,
  type ClothBodyCollider,
  type ClothCapsuleCollider,
  type ClothConstraintBatch,
  type ClothDistanceConstraint,
  type ClothGarmentMeshData,
  type ClothGarmentMeshOptions,
  type ClothGarmentPreset,
  type ClothPinMode,
  type ClothSphereCollider,
  type ClothVec3,
} from "./studio-pbd-cloth-garment-mesh";

export {
  STUDIO_PBD_CLOTH_DRAPE_WGSL, STUDIO_PBD_CLOTH_WGSL_ENTRY_POINTS,
  STUDIO_PBD_CLOTH_WGSL_PARAM_FIELDS, STUDIO_PBD_CLOTH_WGSL_WORKGROUP_SIZE,
  buildPbdClothWebGpuSubstepPlan, colorConstraintBatches, computeClothVertexNormals,
  computeDihedralAngle, createClothGarmentMesh, packPbdClothUniforms, packPbdClothWebGpuBuffers,
  type ClothBendingConstraint, type ClothBodyCollider, type ClothCapsuleCollider,
  type ClothConstraintBatch, type ClothDistanceConstraint, type ClothGarmentMeshData,
  type ClothGarmentMeshOptions, type ClothGarmentPreset, type ClothPinMode,
  type ClothSphereCollider, type ClothVec3,
  type PbdClothWebGpuBufferBundle, type PbdClothWebGpuPassDescriptor,
};

export interface PbdClothSolverConfig {
  readonly gravity?: ClothVec3;
  readonly wind?: ClothVec3;
  readonly windGustFrequencyHz?: number;
  readonly windTurbulence?: number;
  readonly timeStepSec?: number;
  readonly subSteps?: number;
  readonly solverIterations?: number;
  /** 서브스텝 속도 감쇠 계수(0..0.95). 기본 `0.03`. */
  readonly damping?: number;
  /** 폭발 방지 최대 파티클 속도(m/s). 기본 `20`. */
  readonly maxSpeed?: number;
  /** 서브스텝당 최대 변위(m). 기본 `0.2`. */
  readonly maxSubstepDisplacement?: number;
  /** 충돌 여유 두께(m). 기본 `0.006`. */
  readonly collisionMargin?: number;
  /** 선택적 바닥 충돌 평면 Y 좌표(null이면 비활성). */
  readonly groundY?: number | null;
}

export interface ResolvedPbdClothSolverConfig {
  readonly gravity: ClothVec3;
  readonly wind: ClothVec3;
  readonly windGustFrequencyHz: number;
  readonly windTurbulence: number;
  readonly timeStepSec: number;
  readonly subSteps: number;
  readonly solverIterations: number;
  readonly damping: number;
  readonly maxSpeed: number;
  readonly maxSubstepDisplacement: number;
  readonly collisionMargin: number;
  readonly groundY: number | null;
}

interface NormalizedCollider {
  readonly id: string;
  readonly sx: number;
  readonly sy: number;
  readonly sz: number;
  readonly ex: number;
  readonly ey: number;
  readonly ez: number;
  readonly radius: number;
  readonly friction: number;
}

export interface PbdClothDiagnostics {
  readonly simTimeSec: number;
  readonly totalSteps: number;
  readonly particleCount: number;
  readonly pinnedCount: number;
  readonly distanceConstraintCount: number;
  readonly bendingConstraintCount: number;
  readonly distanceBatchCount: number;
  readonly bendingBatchCount: number;
  readonly nanGuardsTriggered: number;
  readonly maxParticleSpeed: number;
  readonly maxStretchRatio: number;
  readonly maxColliderPenetration: number;
  readonly averageDihedralBendRad: number;
  readonly allFinite: boolean;
}

const MAX_COORD = 1000;
const SAFE_LIMIT = 10_000;
/** 평탄 콜라이더 버퍼 스트라이드: `[sx,sy,sz, abx,aby,abz, invAbLenSq, radius, friction, minX,minY,minZ, maxX,maxY,maxZ]`. */
const COLLIDER_STRIDE = 15;

function clamp(v: number, min: number, max: number): number {
  if (!Number.isFinite(v)) return min;
  return v < min ? min : v > max ? max : v;
}

function sanitizeVec3(v: ClothVec3 | undefined, fallback: ClothVec3, maxAbs = 200): ClothVec3 {
  if (!v) return fallback;
  return [clamp(v[0], -maxAbs, maxAbs), clamp(v[1], -maxAbs, maxAbs), clamp(v[2], -maxAbs, maxAbs)];
}

function isSafeVec3(x: number, y: number, z: number): boolean {
  return (
    Number.isFinite(x) && Math.abs(x) < SAFE_LIMIT &&
    Number.isFinite(y) && Math.abs(y) < SAFE_LIMIT &&
    Number.isFinite(z) && Math.abs(z) < SAFE_LIMIT
  );
}

function resolveSolverConfig(config?: PbdClothSolverConfig): ResolvedPbdClothSolverConfig {
  return {
    gravity: sanitizeVec3(config?.gravity, [0, -9.81, 0], 100),
    wind: sanitizeVec3(config?.wind, [0, 0, 0], 100),
    windGustFrequencyHz: clamp(config?.windGustFrequencyHz ?? 0.85, 0, 20),
    windTurbulence: clamp(config?.windTurbulence ?? 0.25, 0, 5),
    timeStepSec: clamp(config?.timeStepSec ?? 1 / 60, 1 / 480, 1 / 15),
    subSteps: Math.max(1, Math.min(32, Math.floor(config?.subSteps ?? 4))),
    solverIterations: Math.max(1, Math.min(24, Math.floor(config?.solverIterations ?? 4))),
    damping: clamp(config?.damping ?? 0.03, 0, 0.95),
    maxSpeed: clamp(config?.maxSpeed ?? 20, 0.1, 200),
    maxSubstepDisplacement: clamp(config?.maxSubstepDisplacement ?? 0.2, 0.005, 5),
    collisionMargin: clamp(config?.collisionMargin ?? 0.006, 0, 0.25),
    groundY:
      config?.groundY !== undefined && config.groundY !== null && Number.isFinite(config.groundY)
        ? clamp(config.groundY, -MAX_COORD, MAX_COORD)
        : null,
  };
}

function normalizeColliders(colliders: readonly ClothBodyCollider[]): readonly NormalizedCollider[] {
  const out: NormalizedCollider[] = [];
  for (const col of colliders) {
    const radius = clamp(col.radius, 0.001, 50);
    const friction = clamp(col.friction ?? 0.35, 0, 1);
    if (col.kind === "sphere") {
      const c = sanitizeVec3(col.center, [0, 0, 0], MAX_COORD);
      out.push({ id: col.id, sx: c[0], sy: c[1], sz: c[2], ex: c[0], ey: c[1], ez: c[2], radius, friction });
    } else {
      const s = sanitizeVec3(col.start, [0, 0, 0], MAX_COORD);
      const e = sanitizeVec3(col.end, [0, 1, 0], MAX_COORD);
      out.push({ id: col.id, sx: s[0], sy: s[1], sz: s[2], ex: e[0], ey: e[1], ez: e[2], radius, friction });
    }
  }
  return out;
}

function packCollidersFlat(colliders: readonly NormalizedCollider[]): Float64Array {
  const data = new Float64Array(colliders.length * COLLIDER_STRIDE);
  for (let i = 0; i < colliders.length; i += 1) {
    const col = colliders[i]!;
    const abx = col.ex - col.sx;
    const aby = col.ey - col.sy;
    const abz = col.ez - col.sz;
    const abLenSq = abx * abx + aby * aby + abz * abz;
    const r = col.radius;
    const b = i * COLLIDER_STRIDE;
    data[b] = col.sx; data[b + 1] = col.sy; data[b + 2] = col.sz;
    data[b + 3] = abx; data[b + 4] = aby; data[b + 5] = abz;
    data[b + 6] = abLenSq > 1e-10 ? 1 / abLenSq : 0;
    data[b + 7] = r; data[b + 8] = col.friction;
    data[b + 9] = Math.min(col.sx, col.ex) - r;
    data[b + 10] = Math.min(col.sy, col.ey) - r;
    data[b + 11] = Math.min(col.sz, col.ez) - r;
    data[b + 12] = Math.max(col.sx, col.ex) + r;
    data[b + 13] = Math.max(col.sy, col.ey) + r;
    data[b + 14] = Math.max(col.sz, col.ez) + r;
  }
  return data;
}

/**
 * WebGPU WGSL Compute 셰이더와 1:1 동일 수학으로 동작하는 경량 PBD 의상 드레이프 솔버.
 */
export class StudioPbdClothDrapeSolver {
  private readonly mesh: ClothGarmentMeshData;
  private readonly restPositions: Float32Array;
  private readonly positions: Float32Array;
  private readonly predicted: Float32Array;
  private readonly velocities: Float32Array;
  private readonly invMasses: Float32Array;
  private readonly orderedDistance: readonly ClothDistanceConstraint[];
  private readonly distanceBatches: readonly ClothConstraintBatch[];
  private readonly orderedBending: readonly ClothBendingConstraint[];
  private readonly bendingBatches: readonly ClothConstraintBatch[];
  private readonly distVerts: Uint32Array;
  private readonly distParams: Float64Array;
  private readonly bendVerts: Uint32Array;
  private readonly bendParams: Float64Array;
  private colliders: readonly NormalizedCollider[] = [];
  private colliderData: Float64Array = new Float64Array(0);
  private config: ResolvedPbdClothSolverConfig;
  private simTimeSec = 0;
  private totalSteps = 0;
  private nanGuardsTriggered = 0;
  private scratchX = 0;
  private scratchY = 0;
  private scratchZ = 0;

  constructor(
    mesh: ClothGarmentMeshData,
    config?: PbdClothSolverConfig,
    colliders?: readonly ClothBodyCollider[],
  ) {
    this.mesh = mesh;
    this.restPositions = Float32Array.from(mesh.positions);
    this.positions = Float32Array.from(mesh.positions);
    this.predicted = Float32Array.from(mesh.positions);
    this.velocities = new Float32Array(mesh.particleCount * 3);
    this.invMasses = Float32Array.from(mesh.invMasses);
    this.config = resolveSolverConfig(config);
    if (colliders) {
      this.colliders = normalizeColliders(colliders);
      this.colliderData = packCollidersFlat(this.colliders);
    }

    const distColored = colorConstraintBatches(mesh.distanceConstraints, (c) => [c.p1, c.p2]);
    this.orderedDistance = distColored.ordered;
    this.distanceBatches = distColored.batches;
    this.distVerts = new Uint32Array(this.orderedDistance.length * 2);
    this.distParams = new Float64Array(this.orderedDistance.length * 2);
    for (let i = 0; i < this.orderedDistance.length; i += 1) {
      const c = this.orderedDistance[i]!;
      this.distVerts[i * 2] = c.p1; this.distVerts[i * 2 + 1] = c.p2;
      this.distParams[i * 2] = c.restLength; this.distParams[i * 2 + 1] = c.compliance;
    }

    const bendColored = colorConstraintBatches(mesh.bendingConstraints, (c) => [c.p1, c.p2, c.p3, c.p4]);
    this.orderedBending = bendColored.ordered;
    this.bendingBatches = bendColored.batches;
    this.bendVerts = new Uint32Array(this.orderedBending.length * 4);
    this.bendParams = new Float64Array(this.orderedBending.length * 2);
    for (let i = 0; i < this.orderedBending.length; i += 1) {
      const bc = this.orderedBending[i]!;
      const b4 = i * 4;
      this.bendVerts[b4] = bc.p1; this.bendVerts[b4 + 1] = bc.p2;
      this.bendVerts[b4 + 2] = bc.p3; this.bendVerts[b4 + 3] = bc.p4;
      this.bendParams[i * 2] = bc.restAngle; this.bendParams[i * 2 + 1] = bc.compliance;
    }
  }

  public getConfig(): ResolvedPbdClothSolverConfig {
    return this.config;
  }

  public setConfig(patch: PbdClothSolverConfig): void {
    this.config = resolveSolverConfig({ ...this.config, ...patch });
  }

  public setColliders(colliders: readonly ClothBodyCollider[]): void {
    this.colliders = normalizeColliders(colliders);
    this.colliderData = packCollidersFlat(this.colliders);
  }

  public getPositions(): Float32Array {
    return this.positions;
  }

  public getVelocities(): Float32Array {
    return this.velocities;
  }

  public getInvMasses(): Float32Array {
    return this.invMasses;
  }

  public getIndices(): Uint32Array {
    return this.mesh.indices;
  }

  public pinParticle(index: number, position?: ClothVec3): void {
    if (index < 0 || index >= this.mesh.particleCount) return;
    const off = index * 3;
    this.invMasses[index] = 0;
    this.velocities[off] = 0; this.velocities[off + 1] = 0; this.velocities[off + 2] = 0;
    if (position) {
      const sx = clamp(position[0], -MAX_COORD, MAX_COORD);
      const sy = clamp(position[1], -MAX_COORD, MAX_COORD);
      const sz = clamp(position[2], -MAX_COORD, MAX_COORD);
      this.positions[off] = sx; this.positions[off + 1] = sy; this.positions[off + 2] = sz;
      this.predicted[off] = sx; this.predicted[off + 1] = sy; this.predicted[off + 2] = sz;
    }
  }

  public unpinParticle(index: number, invMass = 20): void {
    if (index < 0 || index >= this.mesh.particleCount) return;
    this.invMasses[index] = clamp(invMass, 1e-4, 1000);
  }

  public reset(): void {
    this.positions.set(this.restPositions);
    this.predicted.set(this.restPositions);
    this.velocities.fill(0);
    this.invMasses.set(this.mesh.invMasses);
    this.simTimeSec = 0;
    this.totalSteps = 0;
    this.nanGuardsTriggered = 0;
  }

  /** 시뮬레이션을 1 프레임(`dtSec` 미지정 시 `config.timeStepSec`) 전진시킨다. */
  public step(dtSec?: number): void {
    const frameDt = clamp(dtSec ?? this.config.timeStepSec, 1 / 480, 1 / 15);
    const subSteps = this.config.subSteps;
    const solverIterations = this.config.solverIterations;
    const subDt = frameDt / subSteps;
    const dampingFactor = Math.pow(1 - this.config.damping, 1 / subSteps);

    for (let s = 0; s < subSteps; s += 1) {
      this.simTimeSec += subDt;
      this.runPredictPass(subDt, dampingFactor);
      for (let iter = 0; iter < solverIterations; iter += 1) {
        this.runDistanceBatchPass(subDt);
        this.runBendingBatchPass(subDt);
      }
      this.runColliderAndIntegratePass(subDt);
    }
    this.totalSteps += 1;
  }

  public stepMany(steps: number, dtSec?: number): void {
    const count = Math.max(0, Math.floor(steps));
    for (let i = 0; i < count; i += 1) this.step(dtSec);
  }

  private clampDispToScratch(dx: number, dy: number, dz: number, maxLen: number): void {
    if (!isSafeVec3(dx, dy, dz)) {
      this.nanGuardsTriggered += 1;
      this.scratchX = 0; this.scratchY = 0; this.scratchZ = 0;
      return;
    }
    const lenSq = dx * dx + dy * dy + dz * dz;
    if (lenSq > maxLen * maxLen && lenSq > 1e-12) {
      const s = maxLen / Math.sqrt(lenSq);
      this.scratchX = dx * s; this.scratchY = dy * s; this.scratchZ = dz * s;
      return;
    }
    this.scratchX = dx; this.scratchY = dy; this.scratchZ = dz;
  }

  private applyBendVert(off: number, w: number, qx: number, qy: number, qz: number, factor: number, maxBendDisp: number): void {
    if (w <= 0) return;
    const wf = w * factor;
    this.clampDispToScratch(qx * wf, qy * wf, qz * wf, maxBendDisp);
    this.predicted[off] = this.predicted[off]! + this.scratchX;
    this.predicted[off + 1] = this.predicted[off + 1]! + this.scratchY;
    this.predicted[off + 2] = this.predicted[off + 2]! + this.scratchZ;
  }

  private runPredictPass(subDt: number, dampingFactor: number): void {
    const n = this.mesh.particleCount;
    const { positions, predicted, velocities, restPositions, invMasses, config } = this;
    const [gx, gy, gz] = config.gravity;
    const [wx, wy, wz] = config.wind;
    const gustPhase = this.simTimeSec * 6.2831853 * config.windGustFrequencyHz;
    const turbAmp = config.windTurbulence;
    const turbT1 = this.simTimeSec * 7.3;
    const turbT2 = this.simTimeSec * 11.1;
    const hasWind = wx !== 0 || wy !== 0 || wz !== 0;
    const { maxSpeed, maxSubstepDisplacement: maxDisp } = config;

    for (let i = 0; i < n; i += 1) {
      const off = i * 3;
      const w = invMasses[i]!;
      let px = positions[off]!; let py = positions[off + 1]!; let pz = positions[off + 2]!;
      if (!isSafeVec3(px, py, pz)) {
        px = restPositions[off]!; py = restPositions[off + 1]!; pz = restPositions[off + 2]!;
        positions[off] = px; positions[off + 1] = py; positions[off + 2] = pz;
        velocities[off] = 0; velocities[off + 1] = 0; velocities[off + 2] = 0;
        this.nanGuardsTriggered += 1;
      }
      if (w <= 0) {
        predicted[off] = px; predicted[off + 1] = py; predicted[off + 2] = pz;
        velocities[off] = 0; velocities[off + 1] = 0; velocities[off + 2] = 0;
        continue;
      }

      let vx = velocities[off]!; let vy = velocities[off + 1]!; let vz = velocities[off + 2]!;
      if (!isSafeVec3(vx, vy, vz)) {
        vx = 0; vy = 0; vz = 0;
        this.nanGuardsTriggered += 1;
      }

      let ax = gx; let ay = gy; let az = gz;
      if (hasWind) {
        const gust = 1 + 0.35 * Math.sin(gustPhase + px * 2.1 + pz * 1.7);
        const turb = turbAmp * (0.5 * Math.sin(turbT1 + py * 3.1) + 0.5 * Math.cos(turbT2 + px * 2.7));
        const ws = gust + turb;
        ax += wx * ws; ay += wy * ws; az += wz * ws;
      }

      this.clampDispToScratch((vx + ax * subDt) * dampingFactor, (vy + ay * subDt) * dampingFactor, (vz + az * subDt) * dampingFactor, maxSpeed);
      const nvx = this.scratchX; const nvy = this.scratchY; const nvz = this.scratchZ;
      this.clampDispToScratch(nvx * subDt, nvy * subDt, nvz * subDt, maxDisp);
      velocities[off] = nvx; velocities[off + 1] = nvy; velocities[off + 2] = nvz;
      predicted[off] = px + this.scratchX;
      predicted[off + 1] = py + this.scratchY;
      predicted[off + 2] = pz + this.scratchZ;
    }
  }

  private runDistanceBatchPass(subDt: number): void {
    const invDtSq = 1 / Math.max(subDt * subDt, 1e-10);
    const maxDisp = this.config.maxSubstepDisplacement;
    const { invMasses, predicted, distVerts: verts, distParams: params } = this;
    const count = this.orderedDistance.length;

    for (let i = 0; i < count; i += 1) {
      const b2 = i * 2;
      const p1 = verts[b2]!; const p2 = verts[b2 + 1]!;
      const w1 = invMasses[p1]!; const w2 = invMasses[p2]!;
      const wSum = w1 + w2;
      if (wSum <= 1e-8) continue;

      const o1 = p1 * 3; const o2 = p2 * 3;
      const dx = predicted[o1]! - predicted[o2]!;
      const dy = predicted[o1 + 1]! - predicted[o2 + 1]!;
      const dz = predicted[o1 + 2]! - predicted[o2 + 2]!;
      const dist = Math.sqrt(dx * dx + dy * dy + dz * dz);
      if (!Number.isFinite(dist) || dist <= 1e-6) continue;

      const deltaLambda = -(dist - params[b2]!) / (wSum + params[b2 + 1]! * invDtSq);
      const scale = deltaLambda / dist;
      this.clampDispToScratch(dx * scale, dy * scale, dz * scale, maxDisp);
      const cx = this.scratchX; const cy = this.scratchY; const cz = this.scratchZ;
      if (w1 > 0) {
        predicted[o1] = predicted[o1]! + cx * w1;
        predicted[o1 + 1] = predicted[o1 + 1]! + cy * w1;
        predicted[o1 + 2] = predicted[o1 + 2]! + cz * w1;
      }
      if (w2 > 0) {
        predicted[o2] = predicted[o2]! - cx * w2;
        predicted[o2 + 1] = predicted[o2 + 1]! - cy * w2;
        predicted[o2 + 2] = predicted[o2 + 2]! - cz * w2;
      }
    }
  }

  private runBendingBatchPass(subDt: number): void {
    const invDtSq = 1 / Math.max(subDt * subDt, 1e-10);
    const maxBendDisp = this.config.maxSubstepDisplacement * 0.5;
    const { invMasses, predicted, bendVerts: verts, bendParams: params } = this;
    const count = this.orderedBending.length;

    for (let i = 0; i < count; i += 1) {
      const b4 = i * 4;
      const p1 = verts[b4]!; const p2 = verts[b4 + 1]!;
      const p3 = verts[b4 + 2]!; const p4 = verts[b4 + 3]!;
      const w1 = invMasses[p1]!; const w2 = invMasses[p2]!;
      const w3 = invMasses[p3]!; const w4 = invMasses[p4]!;
      if (w1 + w2 + w3 + w4 <= 1e-8) continue;

      const o1 = p1 * 3; const o2 = p2 * 3; const o3 = p3 * 3; const o4 = p4 * 3;
      const x1 = predicted[o1]!; const y1 = predicted[o1 + 1]!; const z1 = predicted[o1 + 2]!;
      const e2x = predicted[o2]! - x1; const e2y = predicted[o2 + 1]! - y1; const e2z = predicted[o2 + 2]! - z1;
      const e3x = predicted[o3]! - x1; const e3y = predicted[o3 + 1]! - y1; const e3z = predicted[o3 + 2]! - z1;
      const e4x = predicted[o4]! - x1; const e4y = predicted[o4 + 1]! - y1; const e4z = predicted[o4 + 2]! - z1;

      const c1x = e2y * e3z - e2z * e3y; const c1y = e2z * e3x - e2x * e3z; const c1z = e2x * e3y - e2y * e3x;
      const c2x = e4y * e2z - e4z * e2y; const c2y = e4z * e2x - e4x * e2z; const c2z = e4x * e2y - e4y * e2x;
      const len1 = Math.sqrt(c1x * c1x + c1y * c1y + c1z * c1z);
      const len2 = Math.sqrt(c2x * c2x + c2y * c2y + c2z * c2z);
      if (len1 <= 1e-6 || len2 <= 1e-6) continue;

      const invL1 = 1 / len1; const invL2 = 1 / len2;
      const n1x = c1x * invL1; const n1y = c1y * invL1; const n1z = c1z * invL1;
      const n2x = c2x * invL2; const n2y = c2y * invL2; const n2z = c2z * invL2;
      const d = clamp(n1x * n2x + n1y * n2y + n1z * n2z, -0.999999, 0.999999);
      const cErr = Math.acos(d) - params[i * 2]!;
      if (Math.abs(cErr) <= 1e-5) continue;

      const d1x = n2x - n1x * d; const d1y = n2y - n1y * d; const d1z = n2z - n1z * d;
      const d2x = n1x - n2x * d; const d2y = n1y - n2y * d; const d2z = n1z - n2z * d;
      const q3x = (d1y * e2z - d1z * e2y) * invL1;
      const q3y = (d1z * e2x - d1x * e2z) * invL1;
      const q3z = (d1x * e2y - d1y * e2x) * invL1;
      const q4x = (e2y * d2z - e2z * d2y) * invL2;
      const q4y = (e2z * d2x - e2x * d2z) * invL2;
      const q4z = (e2x * d2y - e2y * d2x) * invL2;
      const q2x = (e3y * d1z - e3z * d1y) * invL1 + (d2y * e4z - d2z * e4y) * invL2;
      const q2y = (e3z * d1x - e3x * d1z) * invL1 + (d2z * e4x - d2x * e4z) * invL2;
      const q2z = (e3x * d1y - e3y * d1x) * invL1 + (d2x * e4y - d2y * e4x) * invL2;
      const q1x = -(q2x + q3x + q4x); const q1y = -(q2y + q3y + q4y); const q1z = -(q2z + q3z + q4z);

      const oneMinusD2 = Math.max(0, 1 - d * d);
      const denom =
        w1 * (q1x * q1x + q1y * q1y + q1z * q1z) +
        w2 * (q2x * q2x + q2y * q2y + q2z * q2z) +
        w3 * (q3x * q3x + q3y * q3y + q3z * q3z) +
        w4 * (q4x * q4x + q4y * q4y + q4z * q4z) +
        params[i * 2 + 1]! * invDtSq * oneMinusD2;
      if (denom <= 1e-10) continue;

      const factor = (cErr * Math.sqrt(oneMinusD2)) / denom;
      this.applyBendVert(o1, w1, q1x, q1y, q1z, factor, maxBendDisp);
      this.applyBendVert(o2, w2, q2x, q2y, q2z, factor, maxBendDisp);
      this.applyBendVert(o3, w3, q3x, q3y, q3z, factor, maxBendDisp);
      this.applyBendVert(o4, w4, q4x, q4y, q4z, factor, maxBendDisp);
    }
  }

  private runColliderAndIntegratePass(subDt: number): void {
    const n = this.mesh.particleCount;
    const { positions, predicted, velocities, invMasses, colliderData: colData, config } = this;
    const colLen = colData.length;
    const invDt = 1 / Math.max(subDt, 1e-6);
    const { collisionMargin: margin, maxSubstepDisplacement: maxDisp, maxSpeed, groundY } = config;

    for (let i = 0; i < n; i += 1) {
      const off = i * 3;
      const w = invMasses[i]!;
      const prevX = positions[off]!; const prevY = positions[off + 1]!; const prevZ = positions[off + 2]!;
      if (w <= 0) {
        predicted[off] = prevX; predicted[off + 1] = prevY; predicted[off + 2] = prevZ;
        velocities[off] = 0; velocities[off + 1] = 0; velocities[off + 2] = 0;
        continue;
      }

      let px = predicted[off]!; let py = predicted[off + 1]!; let pz = predicted[off + 2]!;
      if (!isSafeVec3(px, py, pz)) {
        px = prevX; py = prevY; pz = prevZ;
        this.nanGuardsTriggered += 1;
      }

      this.clampDispToScratch(px - prevX, py - prevY, pz - prevZ, maxDisp);
      px = prevX + this.scratchX; py = prevY + this.scratchY; pz = prevZ + this.scratchZ;

      for (let b = 0; b < colLen; b += COLLIDER_STRIDE) {
        // AABB 브로드페이즈 조기 기각(margin 포함)
        if (
          px < colData[b + 9]! - margin || px > colData[b + 12]! + margin ||
          py < colData[b + 10]! - margin || py > colData[b + 13]! + margin ||
          pz < colData[b + 11]! - margin || pz > colData[b + 14]! + margin
        ) {
          continue;
        }
        const sx = colData[b]!; const sy = colData[b + 1]!; const sz = colData[b + 2]!;
        const abx = colData[b + 3]!; const aby = colData[b + 4]!; const abz = colData[b + 5]!;
        const invAbLenSq = colData[b + 6]!;
        const targetR = colData[b + 7]! + margin;
        const friction = colData[b + 8]!;

        const t = invAbLenSq > 0
          ? clamp(((px - sx) * abx + (py - sy) * aby + (pz - sz) * abz) * invAbLenSq, 0, 1)
          : 0;
        const qx = sx + abx * t; const qy = sy + aby * t; const qz = sz + abz * t;
        const dx = px - qx; const dy = py - qy; const dz = pz - qz;
        const distSq = dx * dx + dy * dy + dz * dz;
        if (distSq < targetR * targetR) {
          const dist = Math.sqrt(distSq);
          const nx = dist > 1e-6 ? dx / dist : 0;
          const ny = dist > 1e-6 ? dy / dist : 1;
          const nz = dist > 1e-6 ? dz / dist : 0;
          px = qx + nx * targetR; py = qy + ny * targetR; pz = qz + nz * targetR;

          const dispX = px - prevX; const dispY = py - prevY; const dispZ = pz - prevZ;
          const dotN = dispX * nx + dispY * ny + dispZ * nz;
          px -= (dispX - nx * dotN) * friction;
          py -= (dispY - ny * dotN) * friction;
          pz -= (dispZ - nz * dotN) * friction;

          const postDx = px - qx; const postDy = py - qy; const postDz = pz - qz;
          const postDistSq = postDx * postDx + postDy * postDy + postDz * postDz;
          if (postDistSq < targetR * targetR) {
            const postDist = Math.sqrt(postDistSq);
            const pnx = postDist > 1e-6 ? postDx / postDist : nx;
            const pny = postDist > 1e-6 ? postDy / postDist : ny;
            const pnz = postDist > 1e-6 ? postDz / postDist : nz;
            px = qx + pnx * targetR; py = qy + pny * targetR; pz = qz + pnz * targetR;
          }
        }
      }

      if (groundY !== null) {
        const minY = groundY + margin;
        if (py < minY) {
          py = minY;
          px = prevX + (px - prevX) * 0.5;
          pz = prevZ + (pz - prevZ) * 0.5;
        }
      }

      px = clamp(px, -MAX_COORD, MAX_COORD);
      py = clamp(py, -MAX_COORD, MAX_COORD);
      pz = clamp(pz, -MAX_COORD, MAX_COORD);
      this.clampDispToScratch((px - prevX) * invDt, (py - prevY) * invDt, (pz - prevZ) * invDt, maxSpeed);

      positions[off] = px; positions[off + 1] = py; positions[off + 2] = pz;
      predicted[off] = px; predicted[off + 1] = py; predicted[off + 2] = pz;
      velocities[off] = this.scratchX; velocities[off + 1] = this.scratchY; velocities[off + 2] = this.scratchZ;
    }
  }

  public computeVertexNormals(): Float32Array {
    return computeClothVertexNormals(this.positions, this.mesh.indices, this.mesh.particleCount);
  }

  public toIndexedTriangleMesh(): IndexedTriangleMesh {
    return {
      positions: Float32Array.from(this.positions),
      indices: Uint32Array.from(this.mesh.indices),
    };
  }

  public buildWebGpuBuffers(): PbdClothWebGpuBufferBundle {
    return packPbdClothWebGpuBuffers({
      particleCount: this.mesh.particleCount,
      positions: this.positions,
      predicted: this.predicted,
      velocities: this.velocities,
      invMasses: this.invMasses,
      orderedDistance: this.orderedDistance,
      orderedBending: this.orderedBending,
      colliders: this.colliders,
      distanceBatches: this.distanceBatches,
      bendingBatches: this.bendingBatches,
      solverIterations: this.config.solverIterations,
    });
  }

  public computeDiagnostics(): PbdClothDiagnostics {
    const n = this.mesh.particleCount;
    const { positions, velocities, invMasses, colliderData: colData } = this;
    const colLen = colData.length;
    let pinnedCount = 0; let maxSpeed = 0; let allFinite = true; let maxPenetration = 0;
    const margin = this.config.collisionMargin;

    for (let i = 0; i < n; i += 1) {
      const w = invMasses[i]!;
      if (w <= 0) pinnedCount += 1;
      const off = i * 3;
      const px = positions[off]!; const py = positions[off + 1]!; const pz = positions[off + 2]!;
      const vx = velocities[off]!; const vy = velocities[off + 1]!; const vz = velocities[off + 2]!;
      if (!isSafeVec3(px, py, pz) || !isSafeVec3(vx, vy, vz)) allFinite = false;
      const speed = Math.hypot(vx, vy, vz);
      if (speed > maxSpeed) maxSpeed = speed;

      if (w > 0) {
        for (let b = 0; b < colLen; b += COLLIDER_STRIDE) {
          const sx = colData[b]!; const sy = colData[b + 1]!; const sz = colData[b + 2]!;
          const abx = colData[b + 3]!; const aby = colData[b + 4]!; const abz = colData[b + 5]!;
          const invAbLenSq = colData[b + 6]!;
          const t = invAbLenSq > 0
            ? clamp(((px - sx) * abx + (py - sy) * aby + (pz - sz) * abz) * invAbLenSq, 0, 1)
            : 0;
          const dist = Math.hypot(px - (sx + abx * t), py - (sy + aby * t), pz - (sz + abz * t));
          const pen = colData[b + 7]! + margin - dist;
          if (pen > maxPenetration) maxPenetration = pen;
        }
      }
    }

    let maxStretchRatio = 1;
    const distVerts = this.distVerts;
    const distParams = this.distParams;
    const distCount = this.orderedDistance.length;
    for (let i = 0; i < distCount; i += 1) {
      const o1 = distVerts[i * 2]! * 3;
      const o2 = distVerts[i * 2 + 1]! * 3;
      const dist = Math.hypot(
        positions[o1]! - positions[o2]!,
        positions[o1 + 1]! - positions[o2 + 1]!,
        positions[o1 + 2]! - positions[o2 + 2]!,
      );
      const ratio = dist / Math.max(distParams[i * 2]!, 1e-6);
      if (ratio > maxStretchRatio) maxStretchRatio = ratio;
    }

    let sumBend = 0;
    const bendVerts = this.bendVerts;
    const bendParams = this.bendParams;
    const bendCount = this.orderedBending.length;
    for (let i = 0; i < bendCount; i += 1) {
      const b4 = i * 4;
      sumBend += Math.abs(
        computeDihedralAngle(positions, bendVerts[b4]!, bendVerts[b4 + 1]!, bendVerts[b4 + 2]!, bendVerts[b4 + 3]!)
        - bendParams[i * 2]!,
      );
    }

    return {
      simTimeSec: this.simTimeSec,
      totalSteps: this.totalSteps,
      particleCount: n,
      pinnedCount,
      distanceConstraintCount: distCount,
      bendingConstraintCount: bendCount,
      distanceBatchCount: this.distanceBatches.length,
      bendingBatchCount: this.bendingBatches.length,
      nanGuardsTriggered: this.nanGuardsTriggered,
      maxParticleSpeed: maxSpeed,
      maxStretchRatio,
      maxColliderPenetration: maxPenetration,
      averageDihedralBendRad: bendCount > 0 ? sumBend / bendCount : 0,
      allFinite,
    };
  }
}
