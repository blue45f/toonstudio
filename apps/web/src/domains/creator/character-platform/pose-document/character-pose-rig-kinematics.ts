/**
 * 3D 캐릭터 포즈 키포인트 신뢰도 게이트 · 반각 Slerp 트위스트 · 접지 신장 · 가중치 히트맵 순수 유틸리티.
 *
 * 클린룸: 외부 상용 바이너리·역공학 원장은 보지 않고 단위 사원수(Quaternion) 기하,
 * 무게중심 평균 및 인체·의상 변형 감쇠 수식만으로 구현했다.
 */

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

export function solveHalfAngleTwistSlerp(
  targetQuat: readonly [number, number, number, number],
): readonly [number, number, number, number] {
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
  const hx = x * 0.5;
  const hy = y * 0.5;
  const hz = z * 0.5;
  const hw = 0.5 + w * 0.5;
  const hLen = Math.hypot(hx, hy, hz, hw) || 1;
  return [hx / hLen, hy / hLen, hz / hLen, hw / hLen];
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
