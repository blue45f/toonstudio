/**
 * 통합 3D 스테이지 해부학 무게중심(COM) 균형 판정 · 원근 과장(Foreshortening) 렌즈 · 동세 크로키 타이머 엔진.
 *
 * 인체 분절 질량 비율에 기반한 무게중심 수직선(Plumb Line) 및 발 지지면 안정성 판정,
 * 피사체 화면 크기를 유지한 채 원근감만 증폭하는 달리-줌(Dolly-Zoom) 수학,
 * 30초·60초·90초 동세 크로키 스터디 시퀀서를 제공한다.
 */

import type { StageHumanoidBoneSlot } from "./studio-stage-pose-presets";

export interface SegmentWorldPositionsMeters {
  readonly head?: readonly [number, number, number];
  readonly chest?: readonly [number, number, number];
  readonly pelvis: readonly [number, number, number];
  readonly leftHand?: readonly [number, number, number];
  readonly rightHand?: readonly [number, number, number];
  readonly leftFoot: readonly [number, number, number];
  readonly rightFoot: readonly [number, number, number];
}

export type PoseBalanceState = "balanced" | "dynamic-lean" | "airborne-unbalanced";

export interface CenterOfMassEvaluation {
  /** 합성 3D 무게중심 월드 좌표 `[x, y, z]` (m) */
  readonly comWorldMeters: readonly [number, number, number];
  /** 바닥면(Y=0) 수직 투영점 `[x, z]` (m) */
  readonly plumbFloorXZ: readonly [number, number];
  /** 양발 지지 중심점으로부터의 수평 이탈 거리 (m) */
  readonly offsetFromSupportCenterM: number;
  /** 지지 반경 대비 여유 거리 (양수면 지지면 내부, 음수면 지지면 이탈) */
  readonly supportMarginMeters: number;
  readonly state: PoseBalanceState;
  readonly labelKo: string;
  readonly summaryKo: string;
}

/**
 * 표준 생체역학 인체 분절 질량비(머리·목 8.1%, 몸통·골반 49.7%, 상지 10.0%, 하지 32.2%)를 이용해
 * 무게중심(COM) 바닥 수직선과 양발 지지면(Support Base) 내부 안착 여부를 판정한다.
 */
export function evaluatePoseCenterOfMassBalance(
  positions: SegmentWorldPositionsMeters,
  footSupportPadRadiusM = 0.14,
): CenterOfMassEvaluation {
  const pelvis = positions.pelvis;
  const chest = positions.chest ?? [pelvis[0], pelvis[1] + 0.28, pelvis[2]];
  const head = positions.head ?? [chest[0], chest[1] + 0.34, chest[2]];
  const leftFoot = positions.leftFoot;
  const rightFoot = positions.rightFoot;
  const leftHand = positions.leftHand ?? [chest[0] - 0.28, pelvis[1], chest[2]];
  const rightHand = positions.rightHand ?? [chest[0] + 0.28, pelvis[1], chest[2]];

  const leftLegMid: readonly [number, number, number] = [
    (pelvis[0] + leftFoot[0]) * 0.5,
    (pelvis[1] + leftFoot[1]) * 0.5,
    (pelvis[2] + leftFoot[2]) * 0.5,
  ];
  const rightLegMid: readonly [number, number, number] = [
    (pelvis[0] + rightFoot[0]) * 0.5,
    (pelvis[1] + rightFoot[1]) * 0.5,
    (pelvis[2] + rightFoot[2]) * 0.5,
  ];

  const weighted = [
    { pos: head, mass: 0.081 },
    { pos: chest, mass: 0.287 },
    { pos: pelvis, mass: 0.21 },
    { pos: leftHand, mass: 0.05 },
    { pos: rightHand, mass: 0.05 },
    { pos: leftLegMid, mass: 0.161 },
    { pos: rightLegMid, mass: 0.161 },
  ] as const;

  let cx = 0;
  let cy = 0;
  let cz = 0;
  for (const item of weighted) {
    cx += item.pos[0] * item.mass;
    cy += item.pos[1] * item.mass;
    cz += item.pos[2] * item.mass;
  }

  const comWorldMeters: readonly [number, number, number] = [
    Math.round(cx * 1000) / 1000,
    Math.round(cy * 1000) / 1000,
    Math.round(cz * 1000) / 1000,
  ];
  const plumbFloorXZ: readonly [number, number] = [comWorldMeters[0], comWorldMeters[2]];

  const leftGrounded = leftFoot[1] <= 0.06;
  const rightGrounded = rightFoot[1] <= 0.06;

  if (!leftGrounded && !rightGrounded) {
    return {
      comWorldMeters,
      plumbFloorXZ,
      offsetFromSupportCenterM: Math.round(Math.hypot(cx - pelvis[0], cz - pelvis[2]) * 1000) / 1000,
      supportMarginMeters: -0.25,
      state: "airborne-unbalanced",
      labelKo: "체공·도약 동작",
      summaryKo: "양발이 지면에서 떨어진 점프·질주 순간 구도예요.",
    };
  }

  // 수직선과 양발 선분(또는 한 발 접지점) 사이의 최소 거리 계산
  const ax = leftGrounded ? leftFoot[0] : rightFoot[0];
  const az = leftGrounded ? leftFoot[2] : rightFoot[2];
  const bx = rightGrounded ? rightFoot[0] : leftFoot[0];
  const bz = rightGrounded ? rightFoot[2] : leftFoot[2];

  const abx = bx - ax;
  const abz = bz - az;
  const abLenSq = abx * abx + abz * abz;
  const t = abLenSq > 1e-6
    ? Math.max(0, Math.min(1, ((cx - ax) * abx + (cz - az) * abz) / abLenSq))
    : 0;
  const closestX = ax + abx * t;
  const closestZ = az + abz * t;

  const distToSegment = Math.hypot(cx - closestX, cz - closestZ);
  const supportCenterX = (ax + bx) * 0.5;
  const supportCenterZ = (az + bz) * 0.5;
  const offsetFromSupportCenterM = Math.round(Math.hypot(cx - supportCenterX, cz - supportCenterZ) * 1000) / 1000;
  const margin = Math.round((footSupportPadRadiusM - distToSegment) * 1000) / 1000;

  if (margin >= 0.02) {
    return {
      comWorldMeters,
      plumbFloorXZ,
      offsetFromSupportCenterM,
      supportMarginMeters: margin,
      state: "balanced",
      labelKo: "안정적 무게중심",
      summaryKo: `무게중심 수직선이 발 지지면 안쪽(+${(margin * 100).toFixed(1)}cm 여유)에 안정적으로 놓여 있어요.`,
    };
  }
  if (margin >= -0.09) {
    return {
      comWorldMeters,
      plumbFloorXZ,
      offsetFromSupportCenterM,
      supportMarginMeters: margin,
      state: "dynamic-lean",
      labelKo: "역동적 기울임",
      summaryKo: "무게중심이 지지면 경계에 걸려 출발·회피·긴장감이 살아나는 동세예요.",
    };
  }
  return {
    comWorldMeters,
    plumbFloorXZ,
    offsetFromSupportCenterM,
    supportMarginMeters: margin,
    state: "airborne-unbalanced",
    labelKo: "중심 이탈 (액션·낙하)",
    summaryKo: `무게중심이 지지면 밖(${Math.abs(margin * 100).toFixed(1)}cm 이탈)에 있어 타격·돌진·넘어짐 연출에 적합해요.`,
  };
}

export interface ForeshorteningLensPreset {
  readonly id: string;
  readonly labelKo: string;
  readonly focalLengthMm: number;
  readonly verticalFovDeg: number;
  readonly badgeKo: string;
}

export const STUDIO_STAGE_FORESHORTENING_PRESETS: readonly ForeshorteningLensPreset[] = Object.freeze([
  { id: "ultra-action-14mm", labelKo: "초광각 원근 과장 (14mm)", focalLengthMm: 14, verticalFovDeg: 82, badgeKo: "주먹·발 돌출" },
  { id: "dynamic-wide-22mm", labelKo: "역동 광각 (22mm)", focalLengthMm: 22, verticalFovDeg: 56, badgeKo: "액션·추격" },
  { id: "natural-cinema-35mm", labelKo: "자연 시선 (35mm)", focalLengthMm: 35, verticalFovDeg: 38, badgeKo: "일상·대화" },
  { id: "portrait-flat-85mm", labelKo: "인물 망원 압축 (85mm)", focalLengthMm: 85, verticalFovDeg: 16, badgeKo: "감정 클로즈업" },
]);

export interface ForeshorteningCameraPlan {
  readonly verticalFovDeg: number;
  /** 피사체 화면 높이를 동일하게 유지하는 달리-줌 카메라 거리 (m) */
  readonly compensatedCameraDistanceM: number;
  /** 기준 35mm 대비 전경-배경 원근 과장 배율 */
  readonly depthExaggerationRatio: number;
}

/**
 * 피사체의 컷 내 크기(높이)를 일정하게 유지하면서 화각(FOV)에 따라 카메라 거리를 역산(Dolly-Zoom)하여
 * 손·발 원근 과장 강도만 독립적으로 제어한다.
 */
export function computeForeshorteningCameraPlan(
  verticalFovDeg: number,
  framedSubjectHeightM = 1.75,
  referenceFovDeg = 38,
): ForeshorteningCameraPlan {
  const clampedFov = Math.max(10, Math.min(92, verticalFovDeg));
  const halfRad = (clampedFov * Math.PI) / 360;
  const refHalfRad = (referenceFovDeg * Math.PI) / 360;

  const distance = (Math.max(0.4, framedSubjectHeightM) * 0.5) / Math.tan(halfRad);
  const ratio = Math.tan(halfRad) / Math.tan(refHalfRad);

  return {
    verticalFovDeg: Math.round(clampedFov * 10) / 10,
    compensatedCameraDistanceM: Math.round(distance * 1000) / 1000,
    depthExaggerationRatio: Math.round(ratio * 100) / 100,
  };
}

export interface DynamicCroquisPoseCard {
  readonly id: string;
  readonly labelKo: string;
  readonly labelEn: string;
  readonly focusMuscleGroupKo: string;
  readonly recommendedFovDeg: number;
  readonly rotationsDeg: Partial<Record<StageHumanoidBoneSlot, readonly [number, number, number]>>;
}

export const STUDIO_STAGE_DYNAMIC_CROQUIS_DECK: readonly DynamicCroquisPoseCard[] = Object.freeze([
  {
    id: "croquis-torso-twist-lookback",
    labelKo: "등 뒤 돌아보기 (흉곽·골반 비틀림)",
    labelEn: "Over-Shoulder Twist",
    focusMuscleGroupKo: "광배근 · 외복사근 · 흉쇄유돌근",
    recommendedFovDeg: 38,
    rotationsDeg: {
      hips: [0, 22, 4],
      spine: [4, -26, -3],
      chest: [2, -28, -2],
      neck: [-4, -18, 3],
      head: [-6, -24, 4],
      leftUpperArm: [18, 12, -58],
      leftLowerArm: [32, 18, -10],
      rightUpperArm: [-16, -14, 52],
      rightLowerArm: [24, -16, 8],
      leftUpperLeg: [12, 6, -5],
      leftLowerLeg: [-16, 0, 0],
      rightUpperLeg: [-10, -8, 6],
    },
  },
  {
    id: "croquis-foreshortened-punch",
    labelKo: "카메라 정면 돌진 펀치 (원근 단축)",
    labelEn: "Foreshortened Strike",
    focusMuscleGroupKo: "삼각근 · 삼두근 · 대흉근 · 대퇴사두근",
    recommendedFovDeg: 76,
    rotationsDeg: {
      hips: [14, -28, -6],
      spine: [18, 24, 4],
      chest: [12, 28, 4],
      head: [-12, -16, -2],
      rightUpperArm: [88, -12, 18],
      rightLowerArm: [8, -6, 0],
      leftUpperArm: [-28, 22, -46],
      leftLowerArm: [96, 28, -18],
      leftUpperLeg: [48, 12, -14],
      leftLowerLeg: [-54, 0, 0],
      rightUpperLeg: [-34, -14, 14],
      rightLowerLeg: [-18, 0, 0],
    },
  },
  {
    id: "croquis-hero-landing",
    labelKo: "3점 히어로 착지 (극단 굴곡)",
    labelEn: "Three-Point Landing",
    focusMuscleGroupKo: "대둔근 · 햄스트링 · 승모근 · 전거근",
    recommendedFovDeg: 64,
    rotationsDeg: {
      hips: [28, -12, 6],
      spine: [32, 8, -4],
      chest: [22, 10, 0],
      head: [-38, -6, 0],
      rightUpperArm: [64, -8, 12],
      rightLowerArm: [14, 0, 0],
      leftUpperArm: [-32, 14, -48],
      leftLowerArm: [28, 12, -8],
      leftUpperLeg: [98, 10, -10],
      leftLowerLeg: [-108, 0, 0],
      rightUpperLeg: [46, -12, 16],
      rightLowerLeg: [-92, 0, 0],
    },
  },
  {
    id: "croquis-airborne-leap",
    labelKo: "공중 도약 아치 (전신 신전·수축)",
    labelEn: "Airborne Leap",
    focusMuscleGroupKo: "복직근 · 장요근 · 비복근",
    recommendedFovDeg: 56,
    rotationsDeg: {
      hips: [-12, 10, -4],
      spine: [-14, -6, 2],
      chest: [-10, -6, 0],
      head: [10, 8, 0],
      leftUpperArm: [112, 14, -24],
      leftLowerArm: [22, 10, -6],
      rightUpperArm: [-36, -12, 46],
      rightLowerArm: [48, -16, 10],
      leftUpperLeg: [68, 6, -6],
      leftLowerLeg: [-76, 0, 0],
      rightUpperLeg: [-38, -6, 6],
      rightLowerLeg: [-42, 0, 0],
    },
  },
  {
    id: "croquis-sword-slash-diagonal",
    labelKo: "대각선 참격 동세 (S자 액션 라인)",
    labelEn: "Diagonal Slash",
    focusMuscleGroupKo: "삼각근 · 전완근 · 내전근",
    recommendedFovDeg: 58,
    rotationsDeg: {
      hips: [10, 26, -8],
      spine: [12, -22, 4],
      chest: [8, -26, 6],
      head: [-8, 22, -4],
      rightUpperArm: [66, 32, 34],
      rightLowerArm: [34, -18, 12],
      leftUpperArm: [42, -24, -28],
      leftLowerArm: [46, 18, -12],
      leftUpperLeg: [42, 16, -18],
      leftLowerLeg: [-48, 0, 0],
      rightUpperLeg: [-26, -18, 18],
      rightLowerLeg: [-14, 0, 0],
    },
  },
  {
    id: "croquis-defensive-crouch",
    labelKo: "낮은 엄폐·경계 자세 (압축 실루엣)",
    labelEn: "Defensive Crouch",
    focusMuscleGroupKo: "척추기립근 · 대퇴사두근 · 전경골근",
    recommendedFovDeg: 46,
    rotationsDeg: {
      hips: [18, 8, 4],
      spine: [24, -6, -2],
      chest: [14, -6, 0],
      head: [-26, 12, 2],
      leftUpperArm: [54, 24, -32],
      leftLowerArm: [88, 24, -14],
      rightUpperArm: [48, -22, 34],
      rightLowerArm: [82, -22, 14],
      leftUpperLeg: [82, 8, -8],
      leftLowerLeg: [-96, 0, 0],
      rightUpperLeg: [74, -8, 8],
      rightLowerLeg: [-88, 0, 0],
    },
  },
]);

export interface CroquisTimerSessionState {
  readonly activeIndex: number;
  readonly durationSec: 30 | 60 | 90;
  readonly remainingSec: number;
  readonly running: boolean;
  readonly silhouetteContrastMode: boolean;
}

export function stepCroquisSessionState(
  state: CroquisTimerSessionState,
  elapsedSec = 1,
): CroquisTimerSessionState {
  if (!state.running) return state;
  const nextRemaining = state.remainingSec - Math.max(0, elapsedSec);
  if (nextRemaining > 0) {
    return { ...state, remainingSec: nextRemaining };
  }
  const deckSize = STUDIO_STAGE_DYNAMIC_CROQUIS_DECK.length;
  const nextIndex = (state.activeIndex + 1) % deckSize;
  return {
    ...state,
    activeIndex: nextIndex,
    remainingSec: state.durationSec,
  };
}
