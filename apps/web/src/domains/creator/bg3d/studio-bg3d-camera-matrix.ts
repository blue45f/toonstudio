/**
 * 3D 스튜디오 카메라 구도 4축 매트릭스(샷 × 앵글 × 8방위 × 렌즈),
 * 좌우 비대칭 표정 파츠 블렌드, 9종 블럭아웃 기본 도형 정의.
 *
 * Pure data/math module with zero Three.js or DOM runtime imports so BG3D and Poser
 * share identical framing without enlarging initial chunks.
 */

import type { StageMorphTargetLike } from "./studio-unified-stage-inspector-types";

export type StageCameraShotSizeId =
  | "extreme-closeup"
  | "closeup"
  | "bust"
  | "waist"
  | "knee"
  | "full"
  | "long";

export type StageCameraAngleId =
  | "birds-eye"
  | "high"
  | "eye-level"
  | "low"
  | "worms-eye";

export type StageCameraOrbitDirId =
  | "front"
  | "front-left"
  | "left"
  | "back-left"
  | "back"
  | "back-right"
  | "right"
  | "front-right";

export type StageCameraLensCategoryId = "telephoto" | "standard" | "wide";

export interface StageCameraShotSpec {
  readonly id: StageCameraShotSizeId;
  readonly labelKo: string;
  readonly labelEn: string;
  readonly distanceMultiplier: number;
  readonly targetYRatio: number;
}

export interface StageCameraAngleSpec {
  readonly id: StageCameraAngleId;
  readonly labelKo: string;
  readonly labelEn: string;
  readonly cameraPitchDeg: number;
}

export interface StageCameraOrbitSpec {
  readonly id: StageCameraOrbitDirId;
  readonly labelKo: string;
  readonly labelEn: string;
  readonly azimuthDeg: number;
}

export interface StageCameraLensSpec {
  readonly id: StageCameraLensCategoryId;
  readonly labelKo: string;
  readonly labelEn: string;
  readonly fovDeg: number;
}

export const STAGE_CAMERA_SHOT_SPECS: readonly StageCameraShotSpec[] = Object.freeze([
  { id: "extreme-closeup", labelKo: "극클로즈업", labelEn: "ECU", distanceMultiplier: 0.48, targetYRatio: 0.90 },
  { id: "closeup", labelKo: "클로즈업", labelEn: "CU", distanceMultiplier: 0.72, targetYRatio: 0.86 },
  { id: "bust", labelKo: "가슴 위", labelEn: "Bust", distanceMultiplier: 1.0, targetYRatio: 0.76 },
  { id: "waist", labelKo: "허리 위", labelEn: "Waist", distanceMultiplier: 1.28, targetYRatio: 0.65 },
  { id: "knee", labelKo: "무릎 위", labelEn: "Knee", distanceMultiplier: 1.58, targetYRatio: 0.56 },
  { id: "full", labelKo: "전신", labelEn: "Full", distanceMultiplier: 2.05, targetYRatio: 0.48 },
  { id: "long", labelKo: "원경", labelEn: "Long", distanceMultiplier: 3.1, targetYRatio: 0.48 },
]);

export const STAGE_CAMERA_ANGLE_SPECS: readonly StageCameraAngleSpec[] = Object.freeze([
  { id: "birds-eye", labelKo: "머리 위에서", labelEn: "Bird's-Eye", cameraPitchDeg: 58 },
  { id: "high", labelKo: "위에서", labelEn: "High", cameraPitchDeg: 28 },
  { id: "eye-level", labelKo: "눈높이", labelEn: "Eye", cameraPitchDeg: 0 },
  { id: "low", labelKo: "아래에서", labelEn: "Low", cameraPitchDeg: -22 },
  { id: "worms-eye", labelKo: "바닥에서", labelEn: "Worm's-Eye", cameraPitchDeg: -48 },
]);

export const STAGE_CAMERA_ORBIT_SPECS: readonly StageCameraOrbitSpec[] = Object.freeze([
  { id: "front", labelKo: "정면", labelEn: "Front", azimuthDeg: 0 },
  { id: "front-left", labelKo: "왼쪽 앞", labelEn: "FL", azimuthDeg: -45 },
  { id: "left", labelKo: "왼쪽", labelEn: "Left", azimuthDeg: -90 },
  { id: "back-left", labelKo: "왼쪽 뒤", labelEn: "BL", azimuthDeg: -135 },
  { id: "back", labelKo: "후면", labelEn: "Back", azimuthDeg: 180 },
  { id: "back-right", labelKo: "오른쪽 뒤", labelEn: "BR", azimuthDeg: 135 },
  { id: "right", labelKo: "오른쪽", labelEn: "Right", azimuthDeg: 90 },
  { id: "front-right", labelKo: "오른쪽 앞", labelEn: "FR", azimuthDeg: 45 },
]);

export const STAGE_CAMERA_LENS_SPECS: readonly StageCameraLensSpec[] = Object.freeze([
  { id: "telephoto", labelKo: "망원", labelEn: "Telephoto", fovDeg: 22 },
  { id: "standard", labelKo: "표준", labelEn: "Standard", fovDeg: 40 },
  { id: "wide", labelKo: "광각", labelEn: "Wide", fovDeg: 68 },
]);

export interface StageCameraMatrixTransform {
  readonly position: readonly [number, number, number];
  readonly target: readonly [number, number, number];
  readonly fovDegrees: number;
  readonly lensShift?: readonly [number, number];
}

export const STAGE_ARTWORK_SHIFT_LIMIT = 0.4;

export interface StageCameraMatrixSelection {
  readonly shotId: StageCameraShotSizeId;
  readonly angleId: StageCameraAngleId;
  readonly orbitId: StageCameraOrbitDirId;
  readonly lensId: StageCameraLensCategoryId;
}

/**
 * 4축 카메라 구도 매트릭스(샷 크기 × 앙각 × 8방향 방위 × 렌즈 화각)를 월드 좌표 카메라로 변환한다.
 */
export function computeStageCameraMatrixTransform(params: StageCameraMatrixSelection & {
  readonly subjectCenter?: readonly [number, number, number];
  readonly subjectHeightMeters?: number;
  readonly subjectYawRadians?: number;
  readonly measured?: {
    readonly pitchDeg: number;
    readonly fovDegrees: number;
    readonly horizonYRatio: number;
  };
}): StageCameraMatrixTransform {
  const shot = STAGE_CAMERA_SHOT_SPECS.find((s) => s.id === params.shotId) ?? STAGE_CAMERA_SHOT_SPECS[2]!;
  const angle = STAGE_CAMERA_ANGLE_SPECS.find((a) => a.id === params.angleId) ?? STAGE_CAMERA_ANGLE_SPECS[2]!;
  const orbit = STAGE_CAMERA_ORBIT_SPECS.find((o) => o.id === params.orbitId) ?? STAGE_CAMERA_ORBIT_SPECS[0]!;
  const lens = STAGE_CAMERA_LENS_SPECS.find((l) => l.id === params.lensId) ?? STAGE_CAMERA_LENS_SPECS[1]!;

  const heightM = params.subjectHeightMeters && Number.isFinite(params.subjectHeightMeters) && params.subjectHeightMeters > 0
    ? params.subjectHeightMeters : 1.7;
  const [originX, originY, originZ] = params.subjectCenter ?? [0, 0, 0];
  const measured = params.measured;
  const reading = measured && measured.pitchDeg >= -65 && measured.pitchDeg <= 75
    && measured.fovDegrees >= 18 && measured.fovDegrees <= 90
    && measured.horizonYRatio >= 0 && measured.horizonYRatio <= 1
    && [measured.pitchDeg, measured.fovDegrees, measured.horizonYRatio].every(Number.isFinite)
    ? measured : null;
  const fovDegrees = reading?.fovDegrees ?? lens.fovDeg;
  const stdHalfRad = (20 * Math.PI) / 180;
  const lensHalfRad = ((fovDegrees / 2) * Math.PI) / 180;
  const distanceScale = Math.tan(stdHalfRad) / Math.max(0.08, Math.tan(lensHalfRad));
  const radius = 2 * shot.distanceMultiplier * distanceScale * (heightM / 1.7);

  const pitchRad = ((reading?.pitchDeg ?? angle.cameraPitchDeg) * Math.PI) / 180;
  const yawRad = (orbit.azimuthDeg * Math.PI) / 180 + (params.subjectYawRadians ?? 0);
  const focus = originY + heightM * shot.targetYRatio;
  const targetY = reading ? focus : Number(focus.toFixed(3));
  if (reading) {
    // 지면에 닿는 로우 앵글은 기울기를 눕히지 않고 피사체 쪽으로 당긴다.
    const distance = pitchRad < 0
      ? Math.min(radius, (targetY - originY - 0.03 * heightM) / -Math.sin(pitchRad)) : radius;
    const horizontal = distance * Math.cos(pitchRad);
    // 위에서 잰 수평선과 투영된 수평선의 차이만큼 렌즈를 옮긴다. 중심 피사체는 화면 안에 둔다.
    const horizon = 0.5 - Math.tan(pitchRad) / (2 * Math.tan(lensHalfRad));
    const shiftY = Math.max(-STAGE_ARTWORK_SHIFT_LIMIT, Math.min(STAGE_ARTWORK_SHIFT_LIMIT, horizon - reading.horizonYRatio));
    return {
      position: [
        originX + horizontal * Math.sin(yawRad),
        targetY + distance * Math.sin(pitchRad),
        originZ + horizontal * Math.cos(yawRad),
      ],
      target: [originX, targetY, originZ],
      fovDegrees,
      lensShift: [0, shiftY],
    };
  }
  const camX = Number((originX + radius * Math.cos(pitchRad) * Math.sin(yawRad)).toFixed(3));
  const camY = Number(Math.max(originY + 0.03 * heightM, targetY + radius * Math.sin(pitchRad)).toFixed(3));
  const camZ = Number((originZ + radius * Math.cos(pitchRad) * Math.cos(yawRad)).toFixed(3));

  return {
    position: [camX, camY, camZ],
    target: [originX, targetY, originZ],
    fovDegrees: lens.fovDeg,
  };
}

export interface StageAsymmetricExpressionState {
  readonly leftEyebrow: number;
  readonly rightEyebrow: number;
  readonly leftEye: number;
  readonly rightEye: number;
  readonly mouth: number;
}

export const DEFAULT_ASYMMETRIC_EXPRESSION_STATE: StageAsymmetricExpressionState = Object.freeze({
  leftEyebrow: 0,
  rightEyebrow: 0,
  leftEye: 0,
  rightEye: 0,
  mouth: 0,
});

interface MorphRule {
  readonly field: keyof StageAsymmetricExpressionState;
  readonly patterns: readonly RegExp[];
  readonly inversePatterns?: readonly RegExp[];
}

const ASYMMETRIC_MORPH_RULES: readonly MorphRule[] = [
  {
    field: "leftEyebrow",
    patterns: [/brow.*left|left.*brow|eyebrow_l|brow_l|fcl_brw.*l/iu],
    inversePatterns: [/brow.*down.*l|fcl_brw_angry/iu],
  },
  {
    field: "rightEyebrow",
    patterns: [/brow.*right|right.*brow|eyebrow_r|brow_r|fcl_brw.*r/iu],
    inversePatterns: [/brow.*down.*r|fcl_brw_sorrow/iu],
  },
  {
    field: "leftEye",
    patterns: [/blink_l|eye.*left|left.*eye|wink_l|fcl_eye_close_l/iu],
  },
  {
    field: "rightEye",
    patterns: [/blink_r|eye.*right|right.*eye|wink_r|fcl_eye_close_r/iu],
  },
  {
    field: "mouth",
    patterns: [/mouth|smile|happy|fcl_mth|aa|oh|jawopen/iu],
  },
];

/** 좌우 비대칭 눈썹·눈·입 강도(-1..1 또는 0..1)를 로드된 VRM/GLB 모프 타겟 가중치로 매핑한다. */
export function buildAsymmetricExpressionMorphWeights(
  morphTargets: readonly StageMorphTargetLike[],
  state: StageAsymmetricExpressionState,
): readonly { readonly key: string; readonly weight: number }[] {
  const weights: { readonly key: string; readonly weight: number }[] = [];
  const usedKeys = new Set<string>();

  for (const rule of ASYMMETRIC_MORPH_RULES) {
    const raw = state[rule.field];
    const magnitude = Math.min(1, Math.max(0, Math.abs(raw)));
    if (magnitude < 0.01) continue;
    const patterns = raw < 0 && rule.inversePatterns ? rule.inversePatterns : rule.patterns;
    const matched = morphTargets.find(
      (target) =>
        !usedKeys.has(target.key)
        && patterns.some((pattern) => pattern.test(target.name) || pattern.test(target.key)),
    );
    if (matched) {
      usedKeys.add(matched.key);
      weights.push({ key: matched.key, weight: Number(magnitude.toFixed(3)) });
    }
  }
  return weights;
}

export type StageBlockoutPrimitiveId =
  | "box"
  | "capsule"
  | "circle"
  | "cone"
  | "cylinder"
  | "plane"
  | "sphere"
  | "tetrahedron"
  | "torus";

export interface StageBlockoutPrimitiveSpec {
  readonly id: StageBlockoutPrimitiveId;
  readonly labelKo: string;
  readonly labelEn: string;
  readonly schemaKind: "box" | "capsule" | "cone" | "cylinder" | "plane" | "sphere" | "pyramid" | "torus";
  readonly overrideScale?: readonly [number, number, number];
  readonly overridePosition?: readonly [number, number, number];
  readonly overrideColor?: string;
}

/** 3D 배경·소품 1단계 블럭아웃을 위한 9종 기본 도형 팔레트. */
export const STAGE_BLOCKOUT_PRIMITIVES: readonly StageBlockoutPrimitiveSpec[] = Object.freeze([
  { id: "box", labelKo: "Box · 상자", labelEn: "Box", schemaKind: "box" },
  { id: "capsule", labelKo: "Capsule · 캡슐", labelEn: "Capsule", schemaKind: "capsule" },
  {
    id: "circle",
    labelKo: "Circle · 원판",
    labelEn: "Circle",
    schemaKind: "cylinder",
    overrideScale: [1, 0.04, 1],
    overridePosition: [0, 0.02, 0],
    overrideColor: "#9eb8d0",
  },
  { id: "cone", labelKo: "Cone · 원뿔", labelEn: "Cone", schemaKind: "cone" },
  { id: "cylinder", labelKo: "Cylinder · 원기둥", labelEn: "Cylinder", schemaKind: "cylinder" },
  { id: "plane", labelKo: "Plane · 평면", labelEn: "Plane", schemaKind: "plane" },
  { id: "sphere", labelKo: "Sphere · 구", labelEn: "Sphere", schemaKind: "sphere" },
  {
    id: "tetrahedron",
    labelKo: "Tetrahedron · 사면체",
    labelEn: "Tetrahedron",
    schemaKind: "pyramid",
    overrideScale: [0.92, 0.92, 0.92],
    overridePosition: [0, 0.46, 0],
    overrideColor: "#d1a377",
  },
  { id: "torus", labelKo: "Torus · 토러스", labelEn: "Torus", schemaKind: "torus" },
]);
