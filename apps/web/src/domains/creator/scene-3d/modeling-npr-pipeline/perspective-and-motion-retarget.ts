/**
 * 웹툰 초광각 원근(12~24mm)·포쇼트닝 카메라 솔버 및
 * 수직 접지축 포즈 반전 · `.vrma` 모션 리타게팅 배럴 모듈.
 */

import type { Vec3Tuple } from "./parametric-3d-kitbash-editor";

export {
  MAX_MULTICUT_EXTRACTIONS,
  MAX_VRMA_SEGMENTS,
  MIN_VRMA_SEGMENTS,
  VRM_HUMANOID_BONE_NAMES,
  VRM_HUMANOID_JOINT_LIMITS,
  mirrorHumanoidPoseAcrossVerticalPlane,
  retargetVrmaMotionToMultiCutKeyframes,
  type EulerDegTuple,
  type HumanoidBoneRotationMap,
  type JointAngleLimitDeg,
  type MirrorHumanoidPoseInput,
  type MirrorHumanoidPoseResult,
  type MultiCutPoseSnapshot,
  type VrmHumanoidBoneName,
  type VrmaMotionSegmentInput,
  type VrmaRawKeyframe,
  type VrmaRetargetMultiCutInput,
  type VrmaRetargetMultiCutResult,
} from "./vrma-motion-retarget-and-mirror";

export type ForeshorteningLimbId = "leftArm" | "rightArm" | "leftLeg" | "rightLeg" | "weaponProp";
export type ExtremeLensPresetId =
  | "ultra-wide-12mm"
  | "dynamic-action-16mm"
  | "hero-low-angle-20mm"
  | "corridor-depth-24mm";

export const EXTREME_PERSPECTIVE_MIN_FOCAL_MM = 12;
export const EXTREME_PERSPECTIVE_MAX_FOCAL_MM = 24;
export const STANDARD_CAMERA_MAX_FOCAL_MM = 200;
export const FULL_FRAME_SENSOR_HEIGHT_MM = 24;
export const MAX_SAFE_CAMERA_PITCH_DEG = 85;
export const MAX_FORESHORTENING_GAIN = 2.5;

export interface ExtremeLensPreset {
  readonly id: ExtremeLensPresetId;
  readonly labelKo: string;
  readonly focalLengthMm: number;
  readonly defaultExaggeration: number;
  readonly usageKo: string;
}

export const EXTREME_PERSPECTIVE_LENS_PRESETS: Readonly<Record<ExtremeLensPresetId, ExtremeLensPreset>> =
  Object.freeze({
    "ultra-wide-12mm": {
      id: "ultra-wide-12mm",
      labelKo: "초광각 12mm 타격·돌진",
      focalLengthMm: 12,
      defaultExaggeration: 0.85,
      usageKo: "주먹·검 끝이 화면 앞으로 튀어나오는 극단적 액션 컷",
    },
    "dynamic-action-16mm": {
      id: "dynamic-action-16mm",
      labelKo: "광각 16mm 대각선 액션",
      focalLengthMm: 16,
      defaultExaggeration: 0.65,
      usageKo: "공중 도약·검기 스윙·강한 사선 구도",
    },
    "hero-low-angle-20mm": {
      id: "hero-low-angle-20mm",
      labelKo: "광각 20mm 로우앵글 위압",
      focalLengthMm: 20,
      defaultExaggeration: 0.45,
      usageKo: "인물 전신 위엄·등장 컷·발치 로우샷",
    },
    "corridor-depth-24mm": {
      id: "corridor-depth-24mm",
      labelKo: "광각 24mm 복도·소실점",
      focalLengthMm: 24,
      defaultExaggeration: 0.25,
      usageKo: "실내 복도·계단·배경 깊이감 강조 컷",
    },
  });

export interface ForeshorteningLimbTarget {
  readonly limbId: ForeshorteningLimbId;
  readonly jointWorldPos: Vec3Tuple;
  readonly tipWorldPos: Vec3Tuple;
  readonly exaggerationStrength: number;
}

export interface ExtremePerspectiveSolverInput {
  readonly focalLengthMm: number;
  readonly cameraPosition: Vec3Tuple;
  readonly targetPosition: Vec3Tuple;
  readonly worldUp?: Vec3Tuple;
  readonly rollDeg?: number;
  readonly aspectRatio?: number;
  readonly sensorHeightMm?: number;
  readonly nearM?: number;
  readonly farM?: number;
  readonly limbs?: readonly ForeshorteningLimbTarget[];
}

export interface ForeshorteningLimbResult {
  readonly limbId: ForeshorteningLimbId;
  readonly cameraAlignmentDot: number;
  readonly depthProximityFactor: number;
  readonly exaggerationVector: Vec3Tuple;
  readonly adjustedTipWorldPos: Vec3Tuple;
  readonly distalScaleMultiplier: number;
}

export interface ExtremePerspectiveSolverResult {
  readonly focalLengthMm: number;
  readonly isExtremeMangaLens: boolean;
  readonly verticalFovDeg: number;
  readonly horizontalFovDeg: number;
  readonly pitchDeg: number;
  readonly yawDeg: number;
  readonly rollDeg: number;
  readonly gimbalFlipPrevented: boolean;
  readonly forwardAxis: Vec3Tuple;
  readonly rightAxis: Vec3Tuple;
  readonly upAxis: Vec3Tuple;
  readonly perspectiveDistortionRatio: number;
  readonly nearM: number;
  readonly farM: number;
  readonly limbForeshortening: readonly ForeshorteningLimbResult[];
  readonly summaryKo: string;
}

const DEG_TO_RAD = Math.PI / 180;
const RAD_TO_DEG = 180 / Math.PI;

const clamp = (v: number, min: number, max: number): number => Math.min(max, Math.max(min, v));
const roundTo = (v: number, digits = 4): number => {
  const s = 10 ** digits;
  const r = Math.round(v * s) / s;
  return Object.is(r, -0) ? 0 : r;
};
const roundVec3 = (v: Vec3Tuple, digits = 4): Vec3Tuple => [
  roundTo(v[0], digits), roundTo(v[1], digits), roundTo(v[2], digits),
];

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

const sub3 = (a: Vec3Tuple, b: Vec3Tuple): Vec3Tuple => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const add3 = (a: Vec3Tuple, b: Vec3Tuple): Vec3Tuple => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const scale3 = (v: Vec3Tuple, s: number): Vec3Tuple => [v[0] * s, v[1] * s, v[2] * s];
const dot3 = (a: Vec3Tuple, b: Vec3Tuple): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const len3 = (v: Vec3Tuple): number => Math.hypot(v[0], v[1], v[2]);
const cross3 = (a: Vec3Tuple, b: Vec3Tuple): Vec3Tuple => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];

function normalize3(v: Vec3Tuple, fallback: Vec3Tuple): Vec3Tuple {
  const l = len3(v);
  return l < 1e-8 ? fallback : [v[0] / l, v[1] / l, v[2] / l];
}

function rotateVectorAroundAxis(v: Vec3Tuple, axis: Vec3Tuple, rad: number): Vec3Tuple {
  const c = Math.cos(rad);
  const s = Math.sin(rad);
  const kDotV = dot3(axis, v);
  const kCrossV = cross3(axis, v);
  return [
    v[0] * c + kCrossV[0] * s + axis[0] * kDotV * (1 - c),
    v[1] * c + kCrossV[1] * s + axis[1] * kDotV * (1 - c),
    v[2] * c + kCrossV[2] * s + axis[2] * kDotV * (1 - c),
  ];
}

/** 초광각 12~24mm 만화 원근 카메라 · 짐벌 플립 방지 · 사지 포쇼트닝 과장 벡터 솔버. */
export function solveExtremePerspectiveCamera(input: ExtremePerspectiveSolverInput): ExtremePerspectiveSolverResult {
  const focalLengthMm = assertFiniteRange("focalLengthMm", input.focalLengthMm, EXTREME_PERSPECTIVE_MIN_FOCAL_MM, STANDARD_CAMERA_MAX_FOCAL_MM);
  const camPos = assertVec3("cameraPosition", input.cameraPosition);
  const tgtPos = assertVec3("targetPosition", input.targetPosition);
  const worldUp = assertVec3("worldUp", input.worldUp ?? [0, 1, 0]);
  const rollDeg = assertFiniteRange("rollDeg", input.rollDeg ?? 0, -60, 60);
  const aspectRatio = assertFiniteRange("aspectRatio", input.aspectRatio ?? 16 / 9, 0.25, 4);
  const sensorHeightMm = assertFiniteRange("sensorHeightMm", input.sensorHeightMm ?? FULL_FRAME_SENSOR_HEIGHT_MM, 5, 70);
  const nearM = assertFiniteRange("nearM", input.nearM ?? 0.05, 0.01, 5);
  const farM = assertFiniteRange("farM", input.farM ?? 500, nearM + 0.5, 50_000);

  const rawDir = sub3(tgtPos, camPos);
  if (len3(rawDir) < 1e-4) {
    throw new RangeError("cameraPosition과 targetPosition이 겹쳐 시선 벡터를 계산할 수 없습니다.");
  }
  if (len3(worldUp) < 1e-6) throw new RangeError("worldUp 벡터 길이는 0보다 커야 합니다.");
  const unitWorldUp = normalize3(worldUp, [0, 1, 0]);

  let forward = normalize3(rawDir, [0, 0, -1]);
  const rawPitchDeg = Math.asin(clamp(forward[1], -1, 1)) * RAD_TO_DEG;
  const upCollinear = Math.abs(dot3(forward, unitWorldUp)) > Math.sin(MAX_SAFE_CAMERA_PITCH_DEG * DEG_TO_RAD);
  let gimbalFlipPrevented = false;
  let pitchDeg = rawPitchDeg;

  if (Math.abs(rawPitchDeg) > MAX_SAFE_CAMERA_PITCH_DEG || upCollinear) {
    gimbalFlipPrevented = true;
    pitchDeg = clamp(rawPitchDeg, -MAX_SAFE_CAMERA_PITCH_DEG, MAX_SAFE_CAMERA_PITCH_DEG);
    const horizLen = Math.hypot(forward[0], forward[2]);
    const horizX = horizLen > 1e-6 ? forward[0] / horizLen : 0;
    const horizZ = horizLen > 1e-6 ? forward[2] / horizLen : -1;
    const cosP = Math.cos(pitchDeg * DEG_TO_RAD);
    const sinP = Math.sin(pitchDeg * DEG_TO_RAD);
    forward = normalize3([horizX * cosP, sinP, horizZ * cosP], [0, 0, -1]);
  }

  const yawDeg = Math.atan2(forward[0], -forward[2]) * RAD_TO_DEG;
  const baseRight = normalize3(cross3(forward, unitWorldUp), [1, 0, 0]);
  const baseUp = normalize3(cross3(baseRight, forward), [0, 1, 0]);
  const rightAxis = normalize3(rotateVectorAroundAxis(baseRight, forward, rollDeg * DEG_TO_RAD), baseRight);
  const upAxis = normalize3(cross3(rightAxis, forward), baseUp);

  const vFovRad = 2 * Math.atan(sensorHeightMm / (2 * focalLengthMm));
  const hFovRad = 2 * Math.atan(Math.tan(vFovRad / 2) * aspectRatio);
  const perspectiveDistortionRatio = Math.tan(vFovRad / 2) / (sensorHeightMm / 100);
  const isExtremeMangaLens = focalLengthMm <= EXTREME_PERSPECTIVE_MAX_FOCAL_MM;
  const lensBoost = clamp(24 / focalLengthMm, 0.2, 2.0);

  const limbForeshortening: ForeshorteningLimbResult[] = (input.limbs ?? []).map((limb) => {
    const joint = assertVec3(`limbs.${limb.limbId}.jointWorldPos`, limb.jointWorldPos);
    const tip = assertVec3(`limbs.${limb.limbId}.tipWorldPos`, limb.tipWorldPos);
    const strength = assertFiniteRange(`limbs.${limb.limbId}.exaggerationStrength`, limb.exaggerationStrength, 0, 1);
    const limbVec = sub3(tip, joint);
    const limbLen = len3(limbVec);
    const tipToCam = sub3(camPos, tip);
    const tipCamDist = len3(tipToCam);
    const toCamDir = tipCamDist > 1e-6 ? scale3(tipToCam, 1 / tipCamDist) : scale3(forward, -1);
    const limbDir = limbLen > 1e-6 ? scale3(limbVec, 1 / limbLen) : toCamDir;
    const cameraAlignmentDot = clamp(dot3(limbDir, toCamDir), -1, 1);
    const depthProximityFactor = clamp(1 / (1 + Math.max(nearM, tipCamDist) * 0.65), 0, 1);
    const maxSafeThrust = Math.max(0, tipCamDist - nearM - 0.02);
    const desiredThrust = Math.max(0, cameraAlignmentDot) * strength * depthProximityFactor * limbLen * 0.45 * lensBoost;
    const exVec = scale3(toCamDir, Math.min(desiredThrust, limbLen * 0.8, maxSafeThrust));
    const distalScale = clamp(
      1 + Math.max(0, cameraAlignmentDot) * strength * depthProximityFactor * perspectiveDistortionRatio * 0.35,
      1,
      MAX_FORESHORTENING_GAIN,
    );
    return {
      limbId: limb.limbId,
      cameraAlignmentDot: roundTo(cameraAlignmentDot, 4),
      depthProximityFactor: roundTo(depthProximityFactor, 4),
      exaggerationVector: roundVec3(exVec, 4),
      adjustedTipWorldPos: roundVec3(add3(tip, exVec), 4),
      distalScaleMultiplier: roundTo(distalScale, 4),
    };
  });

  return {
    focalLengthMm: roundTo(focalLengthMm, 2),
    isExtremeMangaLens,
    verticalFovDeg: roundTo(vFovRad * RAD_TO_DEG, 3),
    horizontalFovDeg: roundTo(hFovRad * RAD_TO_DEG, 3),
    pitchDeg: roundTo(pitchDeg, 3),
    yawDeg: roundTo(yawDeg, 3),
    rollDeg: roundTo(rollDeg, 3),
    gimbalFlipPrevented,
    forwardAxis: roundVec3(forward, 5),
    rightAxis: roundVec3(rightAxis, 5),
    upAxis: roundVec3(upAxis, 5),
    perspectiveDistortionRatio: roundTo(perspectiveDistortionRatio, 4),
    nearM: roundTo(nearM, 4),
    farM: roundTo(farM, 2),
    limbForeshortening,
    summaryKo: isExtremeMangaLens
      ? `초광각 ${roundTo(focalLengthMm, 1)}mm(수직 FOV ${roundTo(vFovRad * RAD_TO_DEG, 1)}°) 만화 원근 솔버 적용`
      : `표준·망원 ${roundTo(focalLengthMm, 1)}mm(수직 FOV ${roundTo(vFovRad * RAD_TO_DEG, 1)}°) 구도 계산 완료`,
  };
}
