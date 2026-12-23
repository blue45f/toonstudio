/**
 * 수직 접지축(Y+) VRM 1.0 휴머노이드 포즈 좌우 대칭 반전기 ·
 * 실시간 `.vrma` 1~5세그먼트 모션 리타게팅 · 관절 한계 클램핑 · 지면 접지(Y>=0) · 멀티컷 키프레임 추출기.
 */

import { sha256Hex } from "./cleanroom-sha256";
import type { Vec3Tuple } from "./parametric-3d-kitbash-editor";
import { assertManifestFreeOfSecrets } from "./pipeline-poses-and-secret-guard";

export type EulerDegTuple = readonly [number, number, number];

export const MIN_VRMA_SEGMENTS = 1;
export const MAX_VRMA_SEGMENTS = 5;
export const MAX_MULTICUT_EXTRACTIONS = 12;

export const VRM_HUMANOID_BONE_NAMES = [
  "hips", "spine", "chest", "upperChest", "neck", "head",
  "leftShoulder", "leftUpperArm", "leftLowerArm", "leftHand",
  "rightShoulder", "rightUpperArm", "rightLowerArm", "rightHand",
  "leftUpperLeg", "leftLowerLeg", "leftFoot",
  "rightUpperLeg", "rightLowerLeg", "rightFoot",
] as const;

export type VrmHumanoidBoneName = (typeof VRM_HUMANOID_BONE_NAMES)[number];
export type HumanoidBoneRotationMap = Partial<Record<VrmHumanoidBoneName, EulerDegTuple>>;

export interface JointAngleLimitDeg {
  readonly x: readonly [number, number];
  readonly y: readonly [number, number];
  readonly z: readonly [number, number];
}

export const VRM_HUMANOID_JOINT_LIMITS: Readonly<Record<VrmHumanoidBoneName, JointAngleLimitDeg>> =
  Object.freeze({
    hips: { x: [-90, 90], y: [-180, 180], z: [-90, 90] },
    spine: { x: [-45, 55], y: [-45, 45], z: [-35, 35] },
    chest: { x: [-40, 50], y: [-45, 45], z: [-35, 35] },
    upperChest: { x: [-30, 35], y: [-35, 35], z: [-25, 25] },
    neck: { x: [-45, 50], y: [-60, 60], z: [-40, 40] },
    head: { x: [-45, 50], y: [-75, 75], z: [-45, 45] },
    leftShoulder: { x: [-25, 25], y: [-30, 30], z: [-35, 35] },
    leftUpperArm: { x: [-135, 165], y: [-110, 110], z: [-95, 165] },
    leftLowerArm: { x: [-150, 10], y: [-90, 90], z: [-15, 15] },
    leftHand: { x: [-75, 75], y: [-40, 40], z: [-45, 45] },
    rightShoulder: { x: [-25, 25], y: [-30, 30], z: [-35, 35] },
    rightUpperArm: { x: [-135, 165], y: [-110, 110], z: [-165, 95] },
    rightLowerArm: { x: [-150, 10], y: [-90, 90], z: [-15, 15] },
    rightHand: { x: [-75, 75], y: [-40, 40], z: [-45, 45] },
    leftUpperLeg: { x: [-135, 65], y: [-65, 65], z: [-45, 75] },
    leftLowerLeg: { x: [-5, 150], y: [-20, 20], z: [-10, 10] },
    leftFoot: { x: [-55, 45], y: [-35, 35], z: [-30, 30] },
    rightUpperLeg: { x: [-135, 65], y: [-65, 65], z: [-75, 45] },
    rightLowerLeg: { x: [-5, 150], y: [-20, 20], z: [-10, 10] },
    rightFoot: { x: [-55, 45], y: [-35, 35], z: [-30, 30] },
  });

const VALID_BONE_SET: ReadonlySet<string> = new Set(VRM_HUMANOID_BONE_NAMES);

const MIRROR_BONE_MAP: Readonly<Record<VrmHumanoidBoneName, VrmHumanoidBoneName>> = Object.freeze({
  hips: "hips", spine: "spine", chest: "chest", upperChest: "upperChest", neck: "neck", head: "head",
  leftShoulder: "rightShoulder", rightShoulder: "leftShoulder",
  leftUpperArm: "rightUpperArm", rightUpperArm: "leftUpperArm",
  leftLowerArm: "rightLowerArm", rightLowerArm: "leftLowerArm",
  leftHand: "rightHand", rightHand: "leftHand",
  leftUpperLeg: "rightUpperLeg", rightUpperLeg: "leftUpperLeg",
  leftLowerLeg: "rightLowerLeg", rightLowerLeg: "leftLowerLeg",
  leftFoot: "rightFoot", rightFoot: "leftFoot",
});

export interface MirrorHumanoidPoseInput {
  readonly hipsPosition: Vec3Tuple;
  readonly boneRotationsDeg: HumanoidBoneRotationMap;
  readonly mirrorAxisOriginX?: number;
}

export interface MirrorHumanoidPoseResult {
  readonly hipsPosition: Vec3Tuple;
  readonly boneRotationsDeg: Readonly<Record<VrmHumanoidBoneName, EulerDegTuple>>;
  readonly mirroredBoneCount: number;
  readonly groundClamped: boolean;
}

export interface VrmaRawKeyframe {
  readonly timeSec: number;
  readonly hipsPosition?: Vec3Tuple;
  readonly boneRotationsDeg: HumanoidBoneRotationMap;
}

export interface VrmaMotionSegmentInput {
  readonly segmentId: string;
  readonly durationSec: number;
  readonly crossfadeSec?: number;
  readonly keyframes: readonly VrmaRawKeyframe[];
}

export interface VrmaRetargetMultiCutInput {
  readonly clipId: string;
  readonly segments: readonly VrmaMotionSegmentInput[];
  readonly sourceHipsHeightM: number;
  readonly targetHipsHeightM: number;
  readonly targetCutCount: number;
  readonly cutSelectionMode?: "uniform" | "action-peaks";
  readonly mirrorPose?: boolean;
  readonly enforceFootGrounding?: boolean;
}

export interface MultiCutPoseSnapshot {
  readonly cutIndex: number;
  readonly timestampSec: number;
  readonly normalizedProgress: number;
  readonly sourceSegmentId: string;
  readonly hipsPosition: Vec3Tuple;
  readonly leftFootY: number;
  readonly rightFootY: number;
  readonly motionEnergyScore: number;
  readonly boneRotationsDeg: Readonly<Record<VrmHumanoidBoneName, EulerDegTuple>>;
}

export interface VrmaRetargetMultiCutResult {
  readonly clipId: string;
  readonly segmentCount: number;
  readonly totalDurationSec: number;
  readonly hipsScaleRatio: number;
  readonly cutSelectionMode: "uniform" | "action-peaks";
  readonly mirrored: boolean;
  readonly clampedJointCount: number;
  readonly footGroundingCorrectionsCount: number;
  readonly allFeetGrounded: boolean;
  readonly extractedCuts: readonly MultiCutPoseSnapshot[];
  readonly manifestDigestSha256: string;
  readonly summaryKo: string;
}

const DEG_TO_RAD = Math.PI / 180;
const SAFE_ID_RE = /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,63}$/u;
const ZERO_EULER: EulerDegTuple = Object.freeze([0, 0, 0]);
const clamp = (v: number, min: number, max: number): number => Math.min(max, Math.max(min, v));
const roundTo = (v: number, digits = 4): number => {
  const r = Math.round(v * 10 ** digits) / 10 ** digits;
  return Object.is(r, -0) ? 0 : r;
};
const roundVec3 = (v: Vec3Tuple, digits = 4): Vec3Tuple => [roundTo(v[0], digits), roundTo(v[1], digits), roundTo(v[2], digits)];

function assertFiniteRange(name: string, value: number, min: number, max: number): number {
  if (!Number.isFinite(value) || value < min || value > max) {
    throw new RangeError(`${name} 값은 [${min}, ${max}] 범위의 유한한 숫자여야 합니다(입력: ${String(value)}).`);
  }
  return value;
}
function assertVec3(name: string, v: Vec3Tuple): Vec3Tuple {
  if (!Array.isArray(v) || v.length !== 3 || !v.every((n) => typeof n === "number" && Number.isFinite(n))) {
    throw new RangeError(`${name} 값은 유한한 3차원 숫자 튜플이어야 합니다.`);
  }
  return v;
}
function assertSafeId(name: string, id: string): string {
  if (typeof id !== "string" || !SAFE_ID_RE.test(id)) throw new RangeError(`${name} 식별자가 유효하지 않습니다.`);
  return id;
}

/** 캐릭터에 입힐 때처럼 three의 XYZ 오일러(Rx·Ry·Rz)로 돌린다. */
function rotateVecByEulerXyzDeg(v: Vec3Tuple, eulerDeg: EulerDegTuple): Vec3Tuple {
  const [rx, ry, rz] = [eulerDeg[0] * DEG_TO_RAD, eulerDeg[1] * DEG_TO_RAD, eulerDeg[2] * DEG_TO_RAD];
  const [cx, sx, cy, sy, cz, sz] = [Math.cos(rx), Math.sin(rx), Math.cos(ry), Math.sin(ry), Math.cos(rz), Math.sin(rz)];
  const x1 = v[0] * cz - v[1] * sz;
  const y1 = v[0] * sz + v[1] * cz;
  const x2 = x1 * cy + v[2] * sy;
  const z2 = -x1 * sy + v[2] * cy;
  return [x2, y1 * cx - z2 * sx, y1 * sx + z2 * cx];
}

function clampBoneEuler(bone: VrmHumanoidBoneName, euler: EulerDegTuple): { clamped: EulerDegTuple; wasClamped: boolean } {
  const lim = VRM_HUMANOID_JOINT_LIMITS[bone];
  const [nx, ny, nz] = [clamp(euler[0], lim.x[0], lim.x[1]), clamp(euler[1], lim.y[0], lim.y[1]), clamp(euler[2], lim.z[0], lim.z[1])];
  return { clamped: [roundTo(nx, 3), roundTo(ny, 3), roundTo(nz, 3)], wasClamped: nx !== euler[0] || ny !== euler[1] || nz !== euler[2] };
}

function validateBoneRotationMap(map: HumanoidBoneRotationMap): void {
  for (const [key, val] of Object.entries(map)) {
    if (!VALID_BONE_SET.has(key)) throw new RangeError(`알 수 없는 VRM 1.0 휴머노이드 본 이름입니다: '${key}'.`);
    if (val !== undefined) assertVec3(`boneRotationsDeg.${key}`, val);
  }
}

/** 수직 접지축(Y+) 평면 기준 VRM 1.0 휴머노이드 포즈 좌우 대칭 반전기(이중 반전 시 원본 복원). */
export function mirrorHumanoidPoseAcrossVerticalPlane(input: MirrorHumanoidPoseInput): MirrorHumanoidPoseResult {
  const hips = assertVec3("hipsPosition", input.hipsPosition);
  const originX = assertFiniteRange("mirrorAxisOriginX", input.mirrorAxisOriginX ?? 0, -1000, 1000);
  validateBoneRotationMap(input.boneRotationsDeg);

  const groundClamped = hips[1] < 0;
  const mirroredHips: Vec3Tuple = roundVec3([2 * originX - hips[0], Math.max(0, hips[1]), hips[2]], 4);
  const out = {} as Record<VrmHumanoidBoneName, EulerDegTuple>;
  let mirroredBoneCount = 0;

  for (const bone of VRM_HUMANOID_BONE_NAMES) {
    const src = input.boneRotationsDeg[MIRROR_BONE_MAP[bone]];
    if (src) {
      out[bone] = clampBoneEuler(bone, [src[0], -src[1], -src[2]]).clamped;
      mirroredBoneCount += 1;
    } else {
      out[bone] = ZERO_EULER;
    }
  }
  return { hipsPosition: mirroredHips, boneRotationsDeg: out, mirroredBoneCount, groundClamped };
}

function evaluateFootY(
  hipsPos: Vec3Tuple,
  rotations: Readonly<Record<VrmHumanoidBoneName, EulerDegTuple>>,
  side: "left" | "right",
  targetHipsHeightM: number,
): number {
  const thighLen = targetHipsHeightM * 0.48;
  const shinLen = targetHipsHeightM * 0.44;
  const ankleHeight = targetHipsHeightM * 0.08;
  const thighRot = rotations[side === "left" ? "leftUpperLeg" : "rightUpperLeg"];
  const kneeRot = rotations[side === "left" ? "leftLowerLeg" : "rightLowerLeg"];
  const thighVec = rotateVecByEulerXyzDeg(rotateVecByEulerXyzDeg([0, -thighLen, 0], thighRot), rotations.hips);
  const shinLocal = rotateVecByEulerXyzDeg([0, -shinLen, 0], kneeRot);
  const shinVec = rotateVecByEulerXyzDeg(rotateVecByEulerXyzDeg(shinLocal, thighRot), rotations.hips);
  return hipsPos[1] + thighVec[1] + shinVec[1] - ankleHeight;
}

function sampleSegmentPose(
  seg: VrmaMotionSegmentInput,
  localTime: number,
  defaultHipsY: number,
): { hips: Vec3Tuple; bones: Record<VrmHumanoidBoneName, EulerDegTuple> } {
  const kfs = seg.keyframes;
  const t = clamp(localTime, 0, seg.durationSec);
  let leftIdx = 0;
  let rightIdx = 0;
  for (let i = 0; i < kfs.length; i += 1) {
    const kf = kfs[i];
    if (kf && kf.timeSec <= t) leftIdx = i;
    if (kf && kf.timeSec >= t) {
      rightIdx = i;
      break;
    }
    rightIdx = i;
  }
  const kfA = kfs[leftIdx];
  const kfB = kfs[rightIdx];
  if (!kfA || !kfB) throw new RangeError(`세그먼트 '${seg.segmentId}'에 유효한 키프레임이 없습니다.`);
  const span = kfB.timeSec - kfA.timeSec;
  const alpha = span > 1e-6 ? clamp((t - kfA.timeSec) / span, 0, 1) : 0;
  const hipsA = kfA.hipsPosition ?? [0, defaultHipsY, 0];
  const hipsB = kfB.hipsPosition ?? [0, defaultHipsY, 0];
  const hips: Vec3Tuple = [
    hipsA[0] + (hipsB[0] - hipsA[0]) * alpha,
    hipsA[1] + (hipsB[1] - hipsA[1]) * alpha,
    hipsA[2] + (hipsB[2] - hipsA[2]) * alpha,
  ];
  const bones = {} as Record<VrmHumanoidBoneName, EulerDegTuple>;
  for (const bone of VRM_HUMANOID_BONE_NAMES) {
    const a = kfA.boneRotationsDeg[bone] ?? ZERO_EULER;
    const b = kfB.boneRotationsDeg[bone] ?? ZERO_EULER;
    bones[bone] = [a[0] + (b[0] - a[0]) * alpha, a[1] + (b[1] - a[1]) * alpha, a[2] + (b[2] - a[2]) * alpha];
  }
  return { hips, bones };
}

/** 실시간 `.vrma` 1~5세그먼트 모션 리타게팅 · 관절 한계 클램핑 · 지면 접지(Y>=0) · 멀티컷 키프레임 추출기. */
export function retargetVrmaMotionToMultiCutKeyframes(input: VrmaRetargetMultiCutInput): VrmaRetargetMultiCutResult {
  const clipId = assertSafeId("clipId", input.clipId);
  if (!Array.isArray(input.segments) || input.segments.length < MIN_VRMA_SEGMENTS || input.segments.length > MAX_VRMA_SEGMENTS) {
    throw new RangeError(`segments 개수는 ${MIN_VRMA_SEGMENTS}~${MAX_VRMA_SEGMENTS}개여야 합니다.`);
  }
  const sourceHipsHeightM = assertFiniteRange("sourceHipsHeightM", input.sourceHipsHeightM, 0.3, 1.8);
  const targetHipsHeightM = assertFiniteRange("targetHipsHeightM", input.targetHipsHeightM, 0.3, 1.8);
  const targetCutCount = assertFiniteRange("targetCutCount", input.targetCutCount, 1, MAX_MULTICUT_EXTRACTIONS);
  if (!Number.isInteger(targetCutCount)) throw new RangeError("targetCutCount는 정수여야 합니다.");
  const cutSelectionMode = input.cutSelectionMode ?? "action-peaks";
  const enforceFootGrounding = input.enforceFootGrounding ?? true;
  const mirrorPose = input.mirrorPose ?? false;
  const hipsScaleRatio = targetHipsHeightM / sourceHipsHeightM;

  const spans: { seg: VrmaMotionSegmentInput; startSec: number; endSec: number; overlapSec: number }[] = [];
  let cursorSec = 0;

  for (let i = 0; i < input.segments.length; i += 1) {
    const seg = input.segments[i];
    if (!seg) throw new RangeError("비어 있는 모션 세그먼트입니다.");
    assertSafeId(`segments[${i}].segmentId`, seg.segmentId);
    const dur = assertFiniteRange(`segments[${i}].durationSec`, seg.durationSec, 0.05, 120);
    const maxFade = i === 0 ? 0 : Math.min(dur * 0.45, (spans[i - 1]?.seg.durationSec ?? dur) * 0.45);
    const crossfade = i === 0 ? 0 : assertFiniteRange(`segments[${i}].crossfadeSec`, seg.crossfadeSec ?? 0, 0, maxFade);
    if (!Array.isArray(seg.keyframes) || seg.keyframes.length === 0) {
      throw new RangeError(`세그먼트 '${seg.segmentId}'에 최소 1개의 키프레임이 필요합니다.`);
    }
    let prevTime = -1;
    for (let k = 0; k < seg.keyframes.length; k += 1) {
      const kf = seg.keyframes[k];
      if (!kf) throw new RangeError("유효하지 않은 키프레임 항목입니다.");
      const kt = assertFiniteRange(`segments[${i}].keyframes[${k}].timeSec`, kf.timeSec, 0, dur);
      if (kt < prevTime) throw new RangeError(`세그먼트 '${seg.segmentId}' 키프레임 시간이 오름차순이 아닙니다.`);
      prevTime = kt;
      if (kf.hipsPosition !== undefined) assertVec3(`segments[${i}].keyframes[${k}].hipsPosition`, kf.hipsPosition);
      validateBoneRotationMap(kf.boneRotationsDeg);
    }
    const startSec = Math.max(0, cursorSec - crossfade);
    spans.push({ seg, startSec, endSec: startSec + dur, overlapSec: crossfade });
    cursorSec = startSec + dur;
  }

  const totalDurationSec = cursorSec;
  let clampedJointCount = 0;
  let footGroundingCorrectionsCount = 0;

  const evaluateTimeline = (timeSec: number, countDiag: boolean) => {
    const t = clamp(timeSec, 0, totalDurationSec);
    let idx = 0;
    for (let i = 0; i < spans.length; i += 1) {
      if ((spans[i]?.startSec ?? Infinity) <= t) {
        idx = i;
      }
    }
    const curr = spans[idx];
    if (!curr) throw new RangeError("타임라인 구간을 찾을 수 없습니다.");
    const currPose = sampleSegmentPose(curr.seg, t - curr.startSec, sourceHipsHeightM);
    let hips = currPose.hips;
    let bones = currPose.bones;

    const prev = idx > 0 ? spans[idx - 1] : undefined;
    if (prev && curr.overlapSec > 1e-6 && t < prev.endSec) {
      const wRaw = clamp((t - curr.startSec) / curr.overlapSec, 0, 1);
      const w = wRaw * wRaw * (3 - 2 * wRaw);
      const prevPose = sampleSegmentPose(prev.seg, t - prev.startSec, sourceHipsHeightM);
      hips = [
        prevPose.hips[0] + (currPose.hips[0] - prevPose.hips[0]) * w,
        prevPose.hips[1] + (currPose.hips[1] - prevPose.hips[1]) * w,
        prevPose.hips[2] + (currPose.hips[2] - prevPose.hips[2]) * w,
      ];
      const blended = {} as Record<VrmHumanoidBoneName, EulerDegTuple>;
      for (const b of VRM_HUMANOID_BONE_NAMES) {
        const a = prevPose.bones[b];
        const c = currPose.bones[b];
        blended[b] = [a[0] + (c[0] - a[0]) * w, a[1] + (c[1] - a[1]) * w, a[2] + (c[2] - a[2]) * w];
      }
      bones = blended;
    }

    let scaledHips: Vec3Tuple = [hips[0] * hipsScaleRatio, hips[1] * hipsScaleRatio, hips[2] * hipsScaleRatio];
    let clampedBones = {} as Record<VrmHumanoidBoneName, EulerDegTuple>;
    for (const bone of VRM_HUMANOID_BONE_NAMES) {
      const res = clampBoneEuler(bone, bones[bone]);
      clampedBones[bone] = res.clamped;
      if (countDiag && res.wasClamped) clampedJointCount += 1;
    }
    if (mirrorPose) {
      const mirrored = mirrorHumanoidPoseAcrossVerticalPlane({ hipsPosition: scaledHips, boneRotationsDeg: clampedBones });
      scaledHips = mirrored.hipsPosition;
      clampedBones = { ...mirrored.boneRotationsDeg };
    }

    let leftFootY = evaluateFootY(scaledHips, clampedBones, "left", targetHipsHeightM);
    let rightFootY = evaluateFootY(scaledHips, clampedBones, "right", targetHipsHeightM);
    const minFootY = Math.min(leftFootY, rightFootY);
    if (enforceFootGrounding && minFootY < 0) {
      const lift = -minFootY;
      scaledHips = [scaledHips[0], scaledHips[1] + lift, scaledHips[2]];
      leftFootY += lift;
      rightFootY += lift;
      if (countDiag) footGroundingCorrectionsCount += 1;
    }
    return {
      sourceSegmentId: curr.seg.segmentId,
      hipsPosition: roundVec3(scaledHips, 4),
      leftFootY: roundTo(leftFootY, 4),
      rightFootY: roundTo(rightFootY, 4),
      boneRotationsDeg: clampedBones,
    };
  };

  const denseCount = Math.max(targetCutCount * 4, 24);
  const denseTimes = Array.from({ length: denseCount }, (_, i) => (i / (denseCount - 1)) * totalDurationSec);
  const densePoses = denseTimes.map((t) => evaluateTimeline(t, false));
  const denseEnergies = densePoses.map((pose, i) => {
    let extremitySum = 0;
    let deltaSum = 0;
    const prevPose = i > 0 ? densePoses[i - 1] : undefined;
    for (const bone of VRM_HUMANOID_BONE_NAMES) {
      const b = pose.boneRotationsDeg[bone];
      extremitySum += Math.abs(b[0]) + Math.abs(b[1]) + Math.abs(b[2]);
      if (prevPose) {
        const a = prevPose.boneRotationsDeg[bone];
        deltaSum += Math.abs(b[0] - a[0]) + Math.abs(b[1] - a[1]) + Math.abs(b[2] - a[2]);
      }
    }
    const extremityScore = clamp(extremitySum / 600, 0, 1);
    const dt = i > 0 ? Math.max(1e-4, (denseTimes[i] ?? 0) - (denseTimes[i - 1] ?? 0)) : 1;
    const velocityScore = prevPose ? clamp(deltaSum / (dt * 900), 0, 1) : 0;
    return clamp(extremityScore * 0.6 + velocityScore * 0.4, 0, 1);
  });

  const selectedTimes = Array.from({ length: targetCutCount }, (_, c) => {
    if (cutSelectionMode === "uniform") {
      const progress = targetCutCount === 1 ? 0.5 : c / (targetCutCount - 1);
      const nearestIdx = clamp(Math.round(progress * (denseCount - 1)), 0, denseCount - 1);
      return { timeSec: progress * totalDurationSec, energy: denseEnergies[nearestIdx] ?? 0 };
    }
    const wStart = Math.floor((c * denseCount) / targetCutCount);
    const wEnd = Math.max(wStart + 1, Math.floor(((c + 1) * denseCount) / targetCutCount));
    let bestIdx = wStart;
    let bestEnergy = -1;
    for (let i = wStart; i < wEnd; i += 1) {
      if ((denseEnergies[i] ?? 0) > bestEnergy) {
        bestEnergy = denseEnergies[i] ?? 0;
        bestIdx = i;
      }
    }
    return { timeSec: denseTimes[bestIdx] ?? 0, energy: Math.max(0, bestEnergy) };
  });

  const extractedCuts: MultiCutPoseSnapshot[] = selectedTimes.map((item, idx) => {
    const ev = evaluateTimeline(item.timeSec, true);
    return {
      cutIndex: idx + 1,
      timestampSec: roundTo(item.timeSec, 4),
      normalizedProgress: roundTo(totalDurationSec > 0 ? item.timeSec / totalDurationSec : 0, 4),
      sourceSegmentId: ev.sourceSegmentId,
      hipsPosition: ev.hipsPosition,
      leftFootY: ev.leftFootY,
      rightFootY: ev.rightFootY,
      motionEnergyScore: roundTo(item.energy, 4),
      boneRotationsDeg: ev.boneRotationsDeg,
    };
  });

  const allFeetGrounded = extractedCuts.every((cut) => cut.leftFootY >= -1e-4 && cut.rightFootY >= -1e-4);
  const result: VrmaRetargetMultiCutResult = {
    clipId,
    segmentCount: input.segments.length,
    totalDurationSec: roundTo(totalDurationSec, 4),
    hipsScaleRatio: roundTo(hipsScaleRatio, 4),
    cutSelectionMode,
    mirrored: mirrorPose,
    clampedJointCount,
    footGroundingCorrectionsCount,
    allFeetGrounded,
    extractedCuts,
    manifestDigestSha256: sha256Hex(JSON.stringify({ clipId, totalDurationSec: roundTo(totalDurationSec, 4), extractedCuts })),
    summaryKo: `${input.segments.length}세그먼트(${roundTo(totalDurationSec, 2)}초) 리타게팅 후 웹툰 멀티컷 ${extractedCuts.length}장 추출 완료`,
  };
  assertManifestFreeOfSecrets(result);
  return result;
}
