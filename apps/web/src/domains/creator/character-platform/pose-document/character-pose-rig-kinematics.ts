/**
 * 3D 캐릭터 포즈 키포인트 신뢰도 게이트 · 반각 Slerp 트위스트 · 접지 신장 · 가중치 히트맵 순수 유틸리티.
 *
 * 클린룸: 외부 상용 바이너리·역공학 원장은 보지 않고 단위 사원수(Quaternion) 기하,
 * 무게중심 평균 및 인체·의상 변형 감쇠 수식만으로 구현했다.
 */

import {
  SCENE3D_IK_STATUS_FLOOR_CLAMPED,
  SCENE3D_IK_STATUS_REACHABLE,
  SCENE3D_IK_STATUS_SOFT_CLAMPED,
  tryWasmDistributeQuatTwistAndGaze,
  tryWasmSolveBatchTwoBoneIk,
  type Scene3dQuat4,
  type WasmQuatTwistItem,
  type WasmTwoBoneIkLimbSpec,
  type WasmTwoBoneIkSolvedLimb,
} from "../../wasm64/scene3d-accelerator/scene3d-wasm64-extended-ops";
import {
  getReadyScene3dWasmKernel,
  preloadScene3dWasmKernel,
  type Scene3dWasmKernel,
} from "../../wasm64/scene3d-accelerator/scene3d-wasm64-loader";

export const POSE_ESTIMATION_24_KEYPOINTS = Object.freeze([
  "hips", "spine", "chest", "upperChest", "neck", "head",
  "leftShoulder", "leftUpperArm", "leftLowerArm", "leftHand",
  "rightShoulder", "rightUpperArm", "rightLowerArm", "rightHand",
  "leftUpperLeg", "leftLowerLeg", "leftFoot", "leftToes",
  "rightUpperLeg", "rightLowerLeg", "rightFoot", "rightToes",
  "leftEye", "rightEye",
] as const);

export type PosePoleRollMode = 0 | 1 | 2;

export interface PoseKeypointConfidenceResult {
  readonly accepted: boolean;
  readonly validJointCount: number;
  readonly rejectedJoints: readonly string[];
  readonly maxUncertaintyThreshold: number;
}

export function evaluatePoseKeypointConfidenceGate(
  uncertaintiesByJoint: Readonly<Record<string, number>>,
  maxUncertaintyThreshold = 0.03,
  minValidJoints = 12,
): PoseKeypointConfidenceResult {
  const rejected: string[] = [];
  let valid = 0;
  for (const joint of POSE_ESTIMATION_24_KEYPOINTS) {
    const u = uncertaintiesByJoint[joint];
    if (typeof u === "number" && Number.isFinite(u) && u >= 0 && u < maxUncertaintyThreshold) {
      valid += 1;
    } else {
      rejected.push(joint);
    }
  }
  return Object.freeze({
    accepted: valid >= minValidJoints,
    validJointCount: valid,
    rejectedJoints: Object.freeze(rejected),
    maxUncertaintyThreshold,
  });
}

export function cyclePosePoleRollMode(currentMode: PosePoleRollMode): {
  readonly nextMode: PosePoleRollMode;
  readonly rollOffsetDeg: 0 | 90 | 180;
  readonly label: string;
} {
  const nextMode = (((currentMode + 1) % 3) + 3) % 3 as PosePoleRollMode;
  if (nextMode === 1) {
    return { nextMode: 1, rollOffsetDeg: 90, label: "+90° 롤 보정 축 (Mode 1)" };
  }
  if (nextMode === 2) {
    return { nextMode: 2, rollOffsetDeg: 180, label: "+180° 반전 보정 축 (Mode 2)" };
  }
  return { nextMode: 0, rollOffsetDeg: 0, label: "기본 축 (0°)" };
}

function solveWeightedTwistSlerpTs(
  targetQuat: Scene3dQuat4,
  weight = 0.5,
): Scene3dQuat4 {
  let [x, y, z, w] = targetQuat;
  const len = Math.hypot(x, y, z, w) || 1;
  x /= len;
  y /= len;
  z /= len;
  w /= len;
  if (w < 0) {
    x = -x;
    y = -y;
    z = -z;
    w = -w;
  }
  const t = Math.min(1, Math.max(0, Number.isFinite(weight) ? weight : 0.5));
  if (Math.abs(t - 0.5) <= 1e-6) {
    const hx = x * 0.5;
    const hy = y * 0.5;
    const hz = z * 0.5;
    const hw = 0.5 + w * 0.5;
    const hLen = Math.hypot(hx, hy, hz, hw) || 1;
    return [hx / hLen, hy / hLen, hz / hLen, hw / hLen];
  }
  const clampedW = Math.min(1, Math.max(-1, w));
  const theta = Math.acos(clampedW);
  const sinTheta = Math.sqrt(Math.max(0, 1 - clampedW * clampedW));
  if (sinTheta <= 1e-6) {
    const lx = x * t;
    const ly = y * t;
    const lz = z * t;
    const lw = (1 - t) + clampedW * t;
    const lLen = Math.hypot(lx, ly, lz, lw) || 1;
    return [lx / lLen, ly / lLen, lz / lLen, lw / lLen];
  }
  const scale = Math.sin(theta * t) / sinTheta;
  const cw = Math.cos(theta * t);
  const outLen = Math.hypot(x * scale, y * scale, z * scale, cw) || 1;
  return [(x * scale) / outLen, (y * scale) / outLen, (z * scale) / outLen, cw / outLen];
}

export function solveHalfAngleTwistSlerp(
  targetQuat: readonly [number, number, number, number],
): readonly [number, number, number, number] {
  const kernel = getReadyScene3dWasmKernel();
  if (kernel) {
    const wasm = tryWasmDistributeQuatTwistAndGaze(
      { twists: [{ quat: targetQuat, weight: 0.5 }] },
      kernel,
    );
    if (wasm && wasm.twistQuats.length === 1) return wasm.twistQuats[0]!;
  } else {
    void preloadScene3dWasmKernel();
  }
  return solveWeightedTwistSlerpTs(targetQuat, 0.5);
}

/** 다중 캐릭터·다중 관절 반각/가중 Quaternion Slerp 트위스트 배치 솔버(WASM64 우선). */
export function solveBatchWeightedTwistSlerp(
  items: readonly WasmQuatTwistItem[],
  kernelOverride?: Scene3dWasmKernel | null,
): {
  readonly twistQuats: readonly Scene3dQuat4[];
  readonly backend: "wasm64" | "wasm32" | "ts-fallback";
} {
  if (items.length === 0) {
    return { twistQuats: [], backend: "ts-fallback" };
  }
  const kernel = kernelOverride !== undefined ? kernelOverride : getReadyScene3dWasmKernel();
  if (kernel) {
    const wasm = tryWasmDistributeQuatTwistAndGaze({ twists: items }, kernel);
    if (wasm && wasm.twistQuats.length === items.length) {
      return { twistQuats: wasm.twistQuats, backend: kernel.backend };
    }
  } else if (kernelOverride === undefined) {
    void preloadScene3dWasmKernel();
  }
  return {
    twistQuats: items.map((item) => solveWeightedTwistSlerpTs(item.quat, item.weight ?? 0.5)),
    backend: "ts-fallback",
  };
}

type Vec3 = readonly [number, number, number];
const IK_ZERO_EPS = 1e-12;

function v3Sub(a: Vec3, b: Vec3): Vec3 { return [a[0] - b[0], a[1] - b[1], a[2] - b[2]]; }
function v3Dot(a: Vec3, b: Vec3): number { return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]; }
function v3Cross(a: Vec3, b: Vec3): Vec3 {
  return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
}
function v3Len(v: Vec3): number { return Math.sqrt(v[0] * v[0] + v[1] * v[1] + v[2] * v[2]); }
function v3Norm(v: Vec3, fallback: Vec3): Vec3 {
  const len = v3Len(v);
  return len > IK_ZERO_EPS ? [v[0] / len, v[1] / len, v[2] / len] : fallback;
}
function quatNorm(q: Scene3dQuat4): Scene3dQuat4 {
  const len = Math.hypot(q[0], q[1], q[2], q[3]);
  return len > IK_ZERO_EPS ? [q[0] / len, q[1] / len, q[2] / len, q[3] / len] : [0, 0, 0, 1];
}
function quatMul(a: Scene3dQuat4, b: Scene3dQuat4): Scene3dQuat4 {
  return [
    a[0] * b[3] + a[3] * b[0] + a[1] * b[2] - a[2] * b[1],
    a[1] * b[3] + a[3] * b[1] + a[2] * b[0] - a[0] * b[2],
    a[2] * b[3] + a[3] * b[2] + a[0] * b[1] - a[1] * b[0],
    a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2],
  ];
}
function quatRotate(q: Scene3dQuat4, v: Vec3): Vec3 {
  const tx = 2 * (q[1] * v[2] - q[2] * v[1]);
  const ty = 2 * (q[2] * v[0] - q[0] * v[2]);
  const tz = 2 * (q[0] * v[1] - q[1] * v[0]);
  return [
    v[0] + q[3] * tx + q[1] * tz - q[2] * ty,
    v[1] + q[3] * ty + q[2] * tx - q[0] * tz,
    v[2] + q[3] * tz + q[0] * ty - q[1] * tx,
  ];
}
function quatFromUnitVectors(from: Vec3, to: Vec3): Scene3dQuat4 {
  const f = v3Norm(from, [0, -1, 0]);
  const t = v3Norm(to, [0, -1, 0]);
  const r = v3Dot(f, t) + 1;
  if (r < IK_ZERO_EPS) {
    return Math.abs(f[0]) > Math.abs(f[2])
      ? quatNorm([-f[1], f[0], 0, 0])
      : quatNorm([0, -f[2], f[1], 0]);
  }
  const c = v3Cross(f, t);
  return quatNorm([c[0], c[1], c[2], r]);
}
function quatFromBoneAndPole(boneDir: Vec3, poleDir: Vec3): Scene3dQuat4 {
  const swing = quatFromUnitVectors([0, -1, 0], boneDir);
  const localZ = quatRotate(swing, [0, 0, 1]);
  const dotCur = v3Dot(localZ, boneDir);
  const projCur: Vec3 = [
    localZ[0] - boneDir[0] * dotCur,
    localZ[1] - boneDir[1] * dotCur,
    localZ[2] - boneDir[2] * dotCur,
  ];
  const dotTgt = v3Dot(poleDir, boneDir);
  const projTgt: Vec3 = [
    poleDir[0] - boneDir[0] * dotTgt,
    poleDir[1] - boneDir[1] * dotTgt,
    poleDir[2] - boneDir[2] * dotTgt,
  ];
  const curLen = v3Len(projCur);
  const tgtLen = v3Len(projTgt);
  if (curLen <= 1e-6 || tgtLen <= 1e-6) return swing;
  const a: Vec3 = [projCur[0] / curLen, projCur[1] / curLen, projCur[2] / curLen];
  const b: Vec3 = [projTgt[0] / tgtLen, projTgt[1] / tgtLen, projTgt[2] / tgtLen];
  const cosA = Math.min(1, Math.max(-1, v3Dot(a, b)));
  const sinA = v3Dot(v3Cross(a, b), boneDir);
  const half = Math.atan2(sinA, cosA) * 0.5;
  const sh = Math.sin(half);
  const ch = Math.cos(half);
  const twist: Scene3dQuat4 = [boneDir[0] * sh, boneDir[1] * sh, boneDir[2] * sh, ch];
  return quatNorm(quatMul(twist, swing));
}

function solveTwoBoneIkLimbTs(limb: WasmTwoBoneIkLimbSpec): WasmTwoBoneIkSolvedLimb {
  const root: Vec3 = [limb.root[0], limb.root[1], limb.root[2]];
  const pole: Vec3 = [limb.pole[0], limb.pole[1], limb.pole[2]];
  let targetY = limb.target[1];
  const upperLen = Math.max(1e-5, limb.upperLen);
  const lowerLen = Math.max(1e-5, limb.lowerLen);
  const poleRollMode = ((((limb.poleRollMode ?? 0) % 3) + 3) % 3) as PosePoleRollMode;
  const floorY = limb.floorY ?? 0;
  const soleOffset = limb.footSoleOffset ?? 0;

  let statusBits = 0;
  if (limb.clampFloor) {
    const minY = floorY + soleOffset;
    if (targetY < minY) {
      targetY = minY;
      statusBits |= SCENE3D_IK_STATUS_FLOOR_CLAMPED;
    }
  }
  const target: Vec3 = [limb.target[0], targetY, limb.target[2]];
  const totalLen = upperLen + lowerLen;
  const minReach = Math.max(1e-4, Math.abs(upperLen - lowerLen));
  const softRatio = limb.softExtensionRatio;
  const maxReach = softRatio !== undefined && softRatio > 0.5 && softRatio < 1
    ? totalLen * softRatio
    : Math.max(minReach, totalLen - 1e-5);

  const delta = v3Sub(target, root);
  const dist = v3Len(delta);
  if (dist <= totalLen + 1e-5 && dist >= minReach - 1e-5) statusBits |= SCENE3D_IK_STATUS_REACHABLE;
  if (dist > maxReach) statusBits |= SCENE3D_IK_STATUS_SOFT_CLAMPED;
  const clampedDist = Math.min(maxReach, Math.max(minReach, dist));
  const dir = v3Norm(delta, [0, -1, 0]);

  const cosRoot = Math.min(1, Math.max(-1, (upperLen * upperLen + clampedDist * clampedDist - lowerLen * lowerLen) / (2 * upperLen * clampedDist)));
  const sinRoot = Math.sqrt(Math.max(0, 1 - cosRoot * cosRoot));
  const cosMid = Math.min(1, Math.max(-1, (upperLen * upperLen + lowerLen * lowerLen - clampedDist * clampedDist) / (2 * upperLen * lowerLen)));
  const bendAngleRad = Math.PI - Math.acos(cosMid);

  const toPole = v3Sub(pole, root);
  const proj = v3Dot(toPole, dir);
  let bendNormal: Vec3 = [toPole[0] - dir[0] * proj, toPole[1] - dir[1] * proj, toPole[2] - dir[2] * proj];
  if (v3Len(bendNormal) < 1e-5) {
    bendNormal = v3Cross(dir, Math.abs(dir[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0]);
  }
  const baseBend = v3Norm(bendNormal, [0, 0, 1]);
  const bendDir: Vec3 = poleRollMode === 1
    ? v3Norm(v3Cross(dir, baseBend), baseBend)
    : poleRollMode === 2
      ? [-baseBend[0], -baseBend[1], -baseBend[2]]
      : baseBend;

  const mid: Vec3 = [
    root[0] + dir[0] * (upperLen * cosRoot) + bendDir[0] * (upperLen * sinRoot),
    root[1] + dir[1] * (upperLen * cosRoot) + bendDir[1] * (upperLen * sinRoot),
    root[2] + dir[2] * (upperLen * cosRoot) + bendDir[2] * (upperLen * sinRoot),
  ];
  const end: Vec3 = [
    root[0] + dir[0] * clampedDist,
    root[1] + dir[1] * clampedDist,
    root[2] + dir[2] * clampedDist,
  ];
  const targetError = v3Len(v3Sub(end, target));
  const upperQuat = quatFromBoneAndPole(v3Norm(v3Sub(mid, root), dir), bendDir);
  const lowerQuat = quatFromBoneAndPole(v3Norm(v3Sub(end, mid), dir), bendDir);

  return {
    mid,
    end,
    upperQuat,
    lowerQuat,
    bendAngleRad,
    targetError,
    clampedTargetY: targetY,
    statusBits,
    reachable: (statusBits & SCENE3D_IK_STATUS_REACHABLE) !== 0,
    floorClamped: (statusBits & SCENE3D_IK_STATUS_FLOOR_CLAMPED) !== 0,
  };
}

/** 다중 캐릭터·다중 사지 해석적 Two-Bone IK 일괄 솔버(WASM64 우선, 폴 롤 모드 0/1/2 + 바닥 접지). */
export function solveBatchRigTwoBoneIk(
  limbs: readonly WasmTwoBoneIkLimbSpec[],
  kernelOverride?: Scene3dWasmKernel | null,
): {
  readonly limbs: readonly WasmTwoBoneIkSolvedLimb[];
  readonly backend: "wasm64" | "wasm32" | "ts-fallback";
} {
  if (limbs.length === 0) return { limbs: [], backend: "ts-fallback" };
  const kernel = kernelOverride !== undefined ? kernelOverride : getReadyScene3dWasmKernel();
  if (kernel) {
    const wasm = tryWasmSolveBatchTwoBoneIk(limbs, kernel);
    if (wasm && wasm.limbs.length === limbs.length) {
      return { limbs: wasm.limbs, backend: kernel.backend };
    }
  } else if (kernelOverride === undefined) {
    void preloadScene3dWasmKernel();
  }
  return {
    limbs: limbs.map(solveTwoBoneIkLimbTs),
    backend: "ts-fallback",
  };
}

export function computeGroundedBodyHeightCm(input: {
  readonly headTopY: number;
  readonly leftAnkleY: number;
  readonly rightAnkleY: number;
  readonly soleOffsetMeters?: number;
}): {
  readonly minAnkleY: number;
  readonly groundingOffsetY: number;
  readonly heightCm: number;
  readonly formattedBadge: string;
} {
  const soleOffset = input.soleOffsetMeters ?? 0.03;
  const minAnkleY = Math.min(input.leftAnkleY, input.rightAnkleY);
  const groundingOffsetY = Number((soleOffset - minAnkleY).toFixed(4));
  const heightCm = Math.round((input.headTopY + groundingOffsetY) * 100);
  return Object.freeze({
    minAnkleY,
    groundingOffsetY,
    heightCm,
    formattedBadge: `신장 : ${heightCm} cm`,
  });
}

export function computeBodyGarmentMorphAttenuation(
  muscleRatio01: number,
  fatRatio01: number,
): {
  readonly bodyMuscleWeight: number;
  readonly bodyFatWeight: number;
  readonly costumeMuscleWeight: number;
  readonly costumeFatWeight: number;
  readonly shoeMuscleWeight: 0;
  readonly shoeFatWeight: 0;
} {
  const m = Math.min(1, Math.max(0, Number.isFinite(muscleRatio01) ? muscleRatio01 : 0));
  const f = Math.min(1, Math.max(0, Number.isFinite(fatRatio01) ? fatRatio01 : 0));
  return Object.freeze({
    bodyMuscleWeight: Math.round(m * 100),
    bodyFatWeight: Math.round(f * 100),
    costumeMuscleWeight: Math.round(m * 90),
    costumeFatWeight: Math.round(f * 90),
    shoeMuscleWeight: 0,
    shoeFatWeight: 0,
  });
}

export function mirrorPoseEffectorOffset<TBone extends string>(
  bone: TBone,
  offset: readonly [number, number, number],
  mirrorMap: Readonly<Record<TBone, TBone>>,
): {
  readonly mirroredBone: TBone;
  readonly mirroredOffset: readonly [number, number, number];
  readonly ikYawOffsetDeg: 180;
} {
  const mirroredBone = mirrorMap[bone] ?? bone;
  const mirroredOffset: readonly [number, number, number] = [
    offset[0] === 0 ? 0 : -offset[0],
    offset[1],
    offset[2],
  ];
  return Object.freeze({
    mirroredBone,
    mirroredOffset,
    ikYawOffsetDeg: 180,
  });
}

export function computeMultiBoneSelectionPivot(
  selectedBones: readonly {
    readonly boneId: string;
    readonly position: readonly [number, number, number];
    readonly parentDepth: number;
  }[],
  mode: "ik" | "fk",
): {
  readonly anchorBoneId: string | null;
  readonly pivotPosition: readonly [number, number, number];
  readonly activeGizmos: readonly ("move" | "rotate")[];
} {
  if (selectedBones.length === 0) {
    return Object.freeze({
      anchorBoneId: null,
      pivotPosition: [0, 0, 0] as const,
      activeGizmos: mode === "ik" ? (["move", "rotate"] as const) : (["rotate"] as const),
    });
  }
  if (mode === "fk") {
    const shallowest = [...selectedBones].sort((a, b) => a.parentDepth - b.parentDepth)[0]!;
    return Object.freeze({
      anchorBoneId: shallowest.boneId,
      pivotPosition: shallowest.position,
      activeGizmos: Object.freeze(["rotate"] as const),
    });
  }
  let sx = 0;
  let sy = 0;
  let sz = 0;
  for (const b of selectedBones) {
    sx += b.position[0];
    sy += b.position[1];
    sz += b.position[2];
  }
  const n = selectedBones.length;
  return Object.freeze({
    anchorBoneId: selectedBones[0]!.boneId,
    pivotPosition: Object.freeze([Number((sx / n).toFixed(6)), Number((sy / n).toFixed(6)), Number((sz / n).toFixed(6))] as const),
    activeGizmos: Object.freeze(["move", "rotate"] as const),
  });
}

export function computeSkinWeightHeatmapColor(input: {
  readonly slot: 0 | 1 | 2 | 3;
  readonly secondaryWeight1: number;
  readonly state: "selected" | "unselected";
}): {
  readonly amplifiedWeight: number;
  readonly rgb: readonly [number, number, number];
} {
  const w1 = Math.min(1, Math.max(0, Number.isFinite(input.secondaryWeight1) ? input.secondaryWeight1 : 0));
  const amplifiedWeight = Number(Math.min(1, 4 * w1 * w1).toFixed(5));
  if (input.state !== "selected") {
    const g = Number((0.35 + amplifiedWeight * 0.4).toFixed(2));
    return Object.freeze({ amplifiedWeight, rgb: Object.freeze([g, g, g] as const) });
  }
  const fade = Number((1 - amplifiedWeight).toFixed(2));
  return Object.freeze({
    amplifiedWeight,
    rgb: Object.freeze([1, fade, fade] as const),
  });
}
