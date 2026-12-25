/**
 * 30Hz `TSSP` 3D 공간 포즈를 60Hz/120Hz/144Hz로 부드럽게 보간하는 순수 리프 수학 모듈.
 * Three.js·React 의존성 없이 `./studio-live-spatial-pose-datagram` 타입만 참조하며,
 * `step()`·`pushSample()` 핫패스에서 힙 할당 0건을 보장한다.
 */

import type {
  StudioSpatialPoseDatagram,
  StudioSpatialPoseKind,
} from "./studio-live-spatial-pose-datagram";

export const STUDIO_SPATIAL_INTERPOLATOR_DEFAULT_LAMBDA = 22 as const;
export const STUDIO_SPATIAL_INTERPOLATOR_MAX_SPEED_MPS = 20 as const;
export const STUDIO_SPATIAL_INTERPOLATOR_MAX_PREDICTION_HORIZON_MS = 40 as const;
export const STUDIO_SPATIAL_INTERPOLATOR_CUT_DISTANCE_METERS = 4.0 as const;
export const STUDIO_SPATIAL_INTERPOLATOR_CUT_ANGLE_DEGREES = 65 as const;
export const STUDIO_SPATIAL_INTERPOLATOR_CUT_SCALAR_DELTA = 1_500 as const;
export const STUDIO_SPATIAL_INTERPOLATOR_MIN_VELOCITY_DT_MS = 8 as const;
export const STUDIO_SPATIAL_INTERPOLATOR_MAX_VELOCITY_DT_MS = 200 as const;
export const STUDIO_SPATIAL_INTERPOLATOR_POS_EPSILON = 0.00025 as const;
export const STUDIO_SPATIAL_INTERPOLATOR_QUAT_DOT_EPSILON = 1e-7 as const;
export const STUDIO_SPATIAL_INTERPOLATOR_SCALAR_EPSILON = 0.5 as const;

const POS_EPSILON_SQ =
  STUDIO_SPATIAL_INTERPOLATOR_POS_EPSILON * STUDIO_SPATIAL_INTERPOLATOR_POS_EPSILON;
const QUAT_MIN_NORM_SQ = 1e-24;
const U32_MAX = 0xffff_ffff;
const U16_MAX = 0xffff;
const FNV1A_OFFSET_BASIS = 0x811c9dc5;
const FNV1A_PRIME = 0x01000193;

export interface StudioSpatialPoseInterpolatorOptions {
  readonly lambda?: number;
  readonly maxSpeedMetersPerSec?: number;
  readonly maxPredictionHorizonMs?: number;
  readonly cutDistanceMeters?: number;
  readonly cutAngleDegrees?: number;
  readonly cutScalarDelta?: number;
  readonly minVelocityDtMs?: number;
  readonly maxVelocityDtMs?: number;
}

export type StudioSpatialPosePushOutcome = "rejected" | "snapped" | "interpolating";

const posFinite = (v: number | undefined, fallback: number) =>
  typeof v === "number" && Number.isFinite(v) && v > 0 ? v : fallback;
const nonNegFinite = (v: number | undefined, fallback: number) =>
  typeof v === "number" && Number.isFinite(v) && v >= 0 ? v : fallback;
const isValidPoseKind = (kind: unknown): kind is StudioSpatialPoseKind =>
  kind === "camera-orbit"
  || kind === "gizmo-transform"
  || kind === "light-rig"
  || kind === "vrm-joint-pose";

/** 엔티티 키를 결정론적 비영 16비트 FNV-1a 태그(`1..=65535`, `0 -> 1`)로 변환한다. */
export function computeStudioSpatialEntityTag16(entityKey: string): number {
  let hash = FNV1A_OFFSET_BASIS;
  for (let i = 0; i < entityKey.length; i += 1) {
    hash = Math.imul(hash ^ entityKey.charCodeAt(i), FNV1A_PRIME);
  }
  const u32 = hash >>> 0;
  const folded = ((u32 >>> 16) ^ (u32 & 0xffff)) & 0xffff;
  return folded === 0 ? 1 : folded;
}

export class StudioSpatialPoseInterpolator {
  private readonly lambda: number;
  private readonly maxSpeedMetersPerSec: number;
  private readonly maxSpeedSq: number;
  private readonly maxPredictionHorizonMs: number;
  private readonly cutDistanceSq: number;
  private readonly cutQuatDotThreshold: number;
  private readonly cutScalarDelta: number;
  private readonly minVelocityDtMs: number;
  private readonly maxVelocityDtMs: number;

  private hasPose = false;
  private settled = true;
  private kind: StudioSpatialPoseKind = "camera-orbit";
  private actorId = 0;
  private sequence = 0;
  private lastTargetMs = 0;
  private lastStepMs = 0;
  private curX = 0; private curY = 0; private curZ = 0;
  private curQx = 0; private curQy = 0; private curQz = 0; private curQw = 1;
  private curScalar = 0;
  private tgtX = 0; private tgtY = 0; private tgtZ = 0;
  private tgtQx = 0; private tgtQy = 0; private tgtQz = 0; private tgtQw = 1;
  private tgtScalar = 0;
  private velX = 0; private velY = 0; private velZ = 0;

  private readonly outPosition = { x: 0, y: 0, z: 0 };
  private readonly outQuaternion = { x: 0, y: 0, z: 0, w: 1 };
  private readonly outPose: {
    kind: StudioSpatialPoseKind;
    actorId: number;
    sequence: number;
    position: { x: number; y: number; z: number };
    quaternion: { x: number; y: number; z: number; w: number };
    scalarParam: number;
  } = {
    kind: "camera-orbit",
    actorId: 0,
    sequence: 0,
    position: this.outPosition,
    quaternion: this.outQuaternion,
    scalarParam: 0,
  };

  constructor(options: StudioSpatialPoseInterpolatorOptions = {}) {
    this.lambda = posFinite(options.lambda, STUDIO_SPATIAL_INTERPOLATOR_DEFAULT_LAMBDA);
    this.maxSpeedMetersPerSec = nonNegFinite(options.maxSpeedMetersPerSec, STUDIO_SPATIAL_INTERPOLATOR_MAX_SPEED_MPS);
    this.maxSpeedSq = this.maxSpeedMetersPerSec * this.maxSpeedMetersPerSec;
    this.maxPredictionHorizonMs = nonNegFinite(options.maxPredictionHorizonMs, STUDIO_SPATIAL_INTERPOLATOR_MAX_PREDICTION_HORIZON_MS);
    const cutDist = posFinite(options.cutDistanceMeters, STUDIO_SPATIAL_INTERPOLATOR_CUT_DISTANCE_METERS);
    this.cutDistanceSq = cutDist * cutDist;
    const cutAngleDeg = Math.min(180, posFinite(options.cutAngleDegrees, STUDIO_SPATIAL_INTERPOLATOR_CUT_ANGLE_DEGREES));
    this.cutQuatDotThreshold = Math.cos((cutAngleDeg * Math.PI) / 360);
    this.cutScalarDelta = nonNegFinite(options.cutScalarDelta, STUDIO_SPATIAL_INTERPOLATOR_CUT_SCALAR_DELTA);
    this.minVelocityDtMs = posFinite(options.minVelocityDtMs, STUDIO_SPATIAL_INTERPOLATOR_MIN_VELOCITY_DT_MS);
    this.maxVelocityDtMs = Math.max(
      this.minVelocityDtMs,
      posFinite(options.maxVelocityDtMs, STUDIO_SPATIAL_INTERPOLATOR_MAX_VELOCITY_DT_MS),
    );
  }

  hasSample(): boolean { return this.hasPose; }
  isSettled(): boolean { return !this.hasPose || this.settled; }
  getCurrentPose(): StudioSpatialPoseDatagram | null { return this.hasPose ? this.syncOutPose() : null; }

  reset(): void {
    this.hasPose = false; this.settled = true;
    this.actorId = 0; this.sequence = 0; this.lastTargetMs = 0; this.lastStepMs = 0;
    this.curX = 0; this.curY = 0; this.curZ = 0;
    this.curQx = 0; this.curQy = 0; this.curQz = 0; this.curQw = 1; this.curScalar = 0;
    this.tgtX = 0; this.tgtY = 0; this.tgtZ = 0;
    this.tgtQx = 0; this.tgtQy = 0; this.tgtQz = 0; this.tgtQw = 1; this.tgtScalar = 0;
    this.velX = 0; this.velY = 0; this.velZ = 0;
  }

  pushSample(pose: StudioSpatialPoseDatagram, nowMs: number): StudioSpatialPosePushOutcome {
    if (
      !pose || typeof pose !== "object" || !Number.isFinite(nowMs) || !isValidPoseKind(pose.kind) ||
      !Number.isInteger(pose.actorId) || pose.actorId < 0 || pose.actorId > U32_MAX ||
      !Number.isInteger(pose.sequence) || pose.sequence < 0 || pose.sequence > U32_MAX ||
      !pose.position || !pose.quaternion
    ) {
      return "rejected";
    }
    const { x: px, y: py, z: pz } = pose.position;
    const { x: qx, y: qy, z: qz, w: qw } = pose.quaternion;
    const rawScalar = pose.scalarParam;
    const qNormSq = qx * qx + qy * qy + qz * qz + qw * qw;
    if (
      !Number.isFinite(px) || !Number.isFinite(py) || !Number.isFinite(pz) ||
      !Number.isFinite(qx) || !Number.isFinite(qy) || !Number.isFinite(qz) || !Number.isFinite(qw) ||
      !Number.isFinite(qNormSq) || qNormSq <= QUAT_MIN_NORM_SQ ||
      !Number.isFinite(rawScalar) || rawScalar < 0 || rawScalar > U16_MAX
    ) {
      return "rejected";
    }

    const invQNorm = 1 / Math.sqrt(qNormSq);
    const nqx = qx * invQNorm, nqy = qy * invQNorm, nqz = qz * invQNorm, nqw = qw * invQNorm;
    const scalar = Math.round(rawScalar);
    const nextActor = pose.actorId >>> 0;
    const nextSeq = pose.sequence >>> 0;

    let shouldSnap =
      !this.hasPose
      || nextActor !== this.actorId
      || pose.kind !== this.kind
      || (pose.kind === "vrm-joint-pose" && scalar !== this.tgtScalar);
    if (!shouldSnap) {
      const dx = px - this.tgtX, dy = py - this.tgtY, dz = pz - this.tgtZ;
      const qDotAbs = Math.abs(
        this.tgtQx * nqx + this.tgtQy * nqy + this.tgtQz * nqz + this.tgtQw * nqw,
      );
      if (
        dx * dx + dy * dy + dz * dz > this.cutDistanceSq ||
        qDotAbs < this.cutQuatDotThreshold ||
        Math.abs(scalar - this.tgtScalar) > this.cutScalarDelta
      ) {
        shouldSnap = true;
      }
    }

    if (shouldSnap) {
      this.hasPose = true; this.kind = pose.kind;
      this.actorId = nextActor; this.sequence = nextSeq;
      this.tgtX = px; this.tgtY = py; this.tgtZ = pz;
      this.tgtQx = nqx; this.tgtQy = nqy; this.tgtQz = nqz; this.tgtQw = nqw;
      this.tgtScalar = scalar;
      this.velX = 0; this.velY = 0; this.velZ = 0;
      this.snapCurrentToTarget();
      this.lastTargetMs = nowMs; this.lastStepMs = nowMs; this.settled = true;
      this.syncOutPose();
      return "snapped";
    }

    const dtMs = nowMs - this.lastTargetMs;
    if (dtMs >= this.minVelocityDtMs && dtMs <= this.maxVelocityDtMs && this.maxSpeedSq > 0) {
      const invDtSec = 1000 / dtMs;
      let vx = (px - this.tgtX) * invDtSec;
      let vy = (py - this.tgtY) * invDtSec;
      let vz = (pz - this.tgtZ) * invDtSec;
      const speedSq = vx * vx + vy * vy + vz * vz;
      if (speedSq > this.maxSpeedSq) {
        const scale = this.maxSpeedMetersPerSec / Math.sqrt(speedSq);
        vx *= scale; vy *= scale; vz *= scale;
      }
      this.velX = vx; this.velY = vy; this.velZ = vz;
    } else {
      this.velX = 0; this.velY = 0; this.velZ = 0;
    }

    this.sequence = nextSeq;
    this.tgtX = px; this.tgtY = py; this.tgtZ = pz;
    this.tgtQx = nqx; this.tgtQy = nqy; this.tgtQz = nqz; this.tgtQw = nqw;
    this.tgtScalar = scalar;
    this.lastTargetMs = nowMs;
    if (this.settled || nowMs < this.lastStepMs) this.lastStepMs = nowMs;
    this.settled = false;
    return "interpolating";
  }

  /** `nowMs` 시점으로 1프레임 보간 전진(호출당 힙 할당 0건). */
  step(nowMs: number): StudioSpatialPoseDatagram | null {
    if (!this.hasPose) return null;
    if (!Number.isFinite(nowMs) || this.settled) return this.syncOutPose();

    const dtMs = nowMs > this.lastStepMs ? nowMs - this.lastStepMs : 0;
    if (nowMs > this.lastStepMs) this.lastStepMs = nowMs;
    const alpha = dtMs > 0 ? 1 - Math.exp(-this.lambda * dtMs * 0.001) : 0;

    const sinceTargetMs = nowMs - this.lastTargetMs;
    const predSec =
      sinceTargetMs > 0 && sinceTargetMs < this.maxPredictionHorizonMs ? sinceTargetMs * 0.001 : 0;

    if (alpha > 0) {
      this.curX += (this.tgtX + this.velX * predSec - this.curX) * alpha;
      this.curY += (this.tgtY + this.velY * predSec - this.curY) * alpha;
      this.curZ += (this.tgtZ + this.velZ * predSec - this.curZ) * alpha;

      const dot =
        this.curQx * this.tgtQx + this.curQy * this.tgtQy +
        this.curQz * this.tgtQz + this.curQw * this.tgtQw;
      const sign = dot < 0 ? -1 : 1;
      const qtx = this.tgtQx * sign, qty = this.tgtQy * sign;
      const qtz = this.tgtQz * sign, qtw = this.tgtQw * sign;
      const nx = this.curQx + (qtx - this.curQx) * alpha;
      const ny = this.curQy + (qty - this.curQy) * alpha;
      const nz = this.curQz + (qtz - this.curQz) * alpha;
      const nw = this.curQw + (qtw - this.curQw) * alpha;
      const normSq = nx * nx + ny * ny + nz * nz + nw * nw;
      if (normSq > QUAT_MIN_NORM_SQ) {
        const inv = 1 / Math.sqrt(normSq);
        this.curQx = nx * inv; this.curQy = ny * inv; this.curQz = nz * inv; this.curQw = nw * inv;
      } else {
        this.curQx = qtx; this.curQy = qty; this.curQz = qtz; this.curQw = qtw;
      }
      this.curScalar += (this.tgtScalar - this.curScalar) * alpha;
    }

    if (nowMs >= this.lastTargetMs + this.maxPredictionHorizonMs) {
      const ex = this.curX - this.tgtX, ey = this.curY - this.tgtY, ez = this.curZ - this.tgtZ;
      const qDotAbs = Math.abs(
        this.curQx * this.tgtQx + this.curQy * this.tgtQy +
        this.curQz * this.tgtQz + this.curQw * this.tgtQw,
      );
      if (
        ex * ex + ey * ey + ez * ez <= POS_EPSILON_SQ &&
        1 - Math.min(1, qDotAbs) <= STUDIO_SPATIAL_INTERPOLATOR_QUAT_DOT_EPSILON &&
        Math.abs(this.curScalar - this.tgtScalar) <= STUDIO_SPATIAL_INTERPOLATOR_SCALAR_EPSILON
      ) {
        this.snapCurrentToTarget();
        this.settled = true;
      }
    }
    return this.syncOutPose();
  }

  private snapCurrentToTarget(): void {
    this.curX = this.tgtX; this.curY = this.tgtY; this.curZ = this.tgtZ;
    this.curQx = this.tgtQx; this.curQy = this.tgtQy; this.curQz = this.tgtQz; this.curQw = this.tgtQw;
    this.curScalar = this.tgtScalar;
  }

  private syncOutPose(): StudioSpatialPoseDatagram {
    this.outPose.kind = this.kind;
    this.outPose.actorId = this.actorId;
    this.outPose.sequence = this.sequence;
    this.outPosition.x = this.curX; this.outPosition.y = this.curY; this.outPosition.z = this.curZ;
    this.outQuaternion.x = this.curQx; this.outQuaternion.y = this.curQy;
    this.outQuaternion.z = this.curQz; this.outQuaternion.w = this.curQw;
    const rounded = Math.round(this.curScalar);
    this.outPose.scalarParam = rounded < 0 ? 0 : rounded > U16_MAX ? U16_MAX : rounded;
    return this.outPose;
  }
}
