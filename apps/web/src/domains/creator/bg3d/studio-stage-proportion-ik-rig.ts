/**
 * 통합 3D 스테이지 인체 비례 태그 스케일러 · 양발 바닥 고정 전신 IK · 손가락 통합 포저 엔진.
 *
 * 순수 기하학·역운동학(코사인 제2법칙 2-Bone IK 및 해부학적 가동 범위 클램프)에 기반한 자체 구현으로,
 * 캐릭터 등신비·부위 비율 조정 시 발바닥 Y=0 접지를 유지하고 양발 고정 스쿼트·짝다리 및 30개 손가락 마디를 제어한다.
 */

import { illustratedFingerTurns, prepareNumberedHand, STAGE_CLOSED_FIST, STAGE_INDEX_POINT } from "./studio-stage-illustrated-hands";
import {
  resolveStageHumanoidJointMap,
  stageEulerDegreesToQuaternion,
  type StageJointDescriptorLike,
} from "./studio-stage-pose-presets";

export interface BodyProportionTagSpec {
  /** 목표 등신비 (5.0 ~ 9.0등신, 기본 7.5) */
  readonly headUnits: number;
  /** 전체 신장 (cm, 130 ~ 215, 기본 170) */
  readonly heightCm: number;
  /** 어깨 너비 배율 (0.80 ~ 1.28, 기본 1.0) */
  readonly shoulderRatio: number;
  /** 상체(흉곽·허리) 길이 배율 (0.82 ~ 1.20, 기본 1.0) */
  readonly torsoRatio: number;
  /** 팔 길이 배율 (0.82 ~ 1.22, 기본 1.0) */
  readonly armRatio: number;
  /** 다리 길이 배율 (0.82 ~ 1.26, 기본 1.0) */
  readonly legRatio: number;
}

export interface BodyProportionPreset {
  readonly id: string;
  readonly labelKo: string;
  readonly labelEn: string;
  readonly badgeKo: string;
  readonly spec: BodyProportionTagSpec;
}

export interface BodyProportionEvaluation {
  readonly clampedSpec: BodyProportionTagSpec;
  /** 기준 신장(170cm) 대비 월드 루트 스케일 `[sx, sy, sz]` */
  readonly rootScaleXYZ: readonly [number, number, number];
  /** 머리 등신비 보정을 위한 머리 본 상대 스케일 배율 */
  readonly headLocalScale: number;
  /** 발바닥 Y=0 고정을 유지했을 때의 골반(Hips) 지상고(m) */
  readonly groundedPelvisHeightM: number;
  readonly summaryKo: string;
}

export const DEFAULT_BODY_PROPORTION_TAG_SPEC: BodyProportionTagSpec = Object.freeze({
  headUnits: 7.5,
  heightCm: 170,
  shoulderRatio: 1,
  torsoRatio: 1,
  armRatio: 1,
  legRatio: 1,
});

export const STUDIO_STAGE_PROPORTION_PRESETS: readonly BodyProportionPreset[] = Object.freeze([
  {
    id: "deformed-chibi",
    labelKo: "데포르메",
    labelEn: "Chibi",
    badgeKo: "일상·개그",
    spec: { headUnits: 5.2, heightCm: 145, shoulderRatio: 0.9, torsoRatio: 0.92, armRatio: 0.9, legRatio: 0.88 },
  },
  {
    id: "youth-academy",
    labelKo: "학원물",
    labelEn: "School",
    badgeKo: "학원·청춘",
    spec: { headUnits: 6.8, heightCm: 166, shoulderRatio: 0.98, torsoRatio: 0.98, armRatio: 0.99, legRatio: 1.02 },
  },
  {
    id: "standard-webtoon",
    labelKo: "현대극",
    labelEn: "Drama",
    badgeKo: "현대·드라마",
    spec: { headUnits: 7.5, heightCm: 172, shoulderRatio: 1.0, torsoRatio: 1.0, armRatio: 1.0, legRatio: 1.04 },
  },
  {
    id: "rofan-tall-lead",
    labelKo: "로판·액션",
    labelEn: "Fantasy",
    badgeKo: "로판·액션",
    spec: { headUnits: 8.4, heightCm: 186, shoulderRatio: 1.12, torsoRatio: 1.02, armRatio: 1.06, legRatio: 1.14 },
  },
]);

function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.max(min, Math.min(max, value));
}

function round3(value: number): number {
  return Math.round(value * 1000) / 1000;
}

/**
 * 인체 비례 태그 입력을 해부학적 안전 범위로 정규화하고, Y=0 바닥 착지를 보존하는 스케일 값을 계산한다.
 */
export function evaluateBodyProportionPlan(
  spec: Partial<BodyProportionTagSpec>,
  referenceHeightCm = 170,
  referenceHeadUnits = 7.5,
): BodyProportionEvaluation {
  const clampedSpec: BodyProportionTagSpec = {
    headUnits: round3(clamp(spec.headUnits ?? DEFAULT_BODY_PROPORTION_TAG_SPEC.headUnits, 5.0, 9.0)),
    heightCm: Math.round(clamp(spec.heightCm ?? DEFAULT_BODY_PROPORTION_TAG_SPEC.heightCm, 130, 215)),
    shoulderRatio: round3(clamp(spec.shoulderRatio ?? DEFAULT_BODY_PROPORTION_TAG_SPEC.shoulderRatio, 0.8, 1.28)),
    torsoRatio: round3(clamp(spec.torsoRatio ?? DEFAULT_BODY_PROPORTION_TAG_SPEC.torsoRatio, 0.82, 1.2)),
    armRatio: round3(clamp(spec.armRatio ?? DEFAULT_BODY_PROPORTION_TAG_SPEC.armRatio, 0.82, 1.22)),
    legRatio: round3(clamp(spec.legRatio ?? DEFAULT_BODY_PROPORTION_TAG_SPEC.legRatio, 0.82, 1.26)),
  };

  const baseHeightScale = clampedSpec.heightCm / Math.max(120, referenceHeightCm);
  const verticalComposite = (clampedSpec.torsoRatio * 0.47 + clampedSpec.legRatio * 0.53);
  const sy = round3(baseHeightScale * verticalComposite);
  const sx = round3(baseHeightScale * clampedSpec.shoulderRatio);
  const sz = round3(baseHeightScale * ((1 + clampedSpec.shoulderRatio) * 0.5));

  const headLocalScale = round3(referenceHeadUnits / clampedSpec.headUnits);
  const totalMeters = clampedSpec.heightCm / 100;
  const groundedPelvisHeightM = round3(totalMeters * 0.53 * clampedSpec.legRatio);

  return {
    clampedSpec,
    rootScaleXYZ: [sx, sy, sz],
    headLocalScale,
    groundedPelvisHeightM,
    summaryKo: `${clampedSpec.headUnits.toFixed(1)}등신 · 신장 ${clampedSpec.heightCm}cm · 다리 ×${clampedSpec.legRatio.toFixed(2)} (골반 높이 ${groundedPelvisHeightM.toFixed(2)}m)`,
  };
}

export interface FootPinnedIkInput {
  /** 양발 바닥 고정 상태에서 골반을 낮추는 깊이 (0 ~ 0.55m) */
  readonly pelvisDropMeters: number;
  /** 좌우 체중 이동 (-0.25m 좌측 ~ +0.25m 우측) */
  readonly weightShiftXMeters: number;
  /** 상체 앞뒤 숙임 각도 (-25° 뒤로 젖힘 ~ +45° 앞으로 숙임) */
  readonly torsoForwardLeanDeg: number;
  /** 좌우 발 벌림 보폭 각도 (0° ~ 28°) */
  readonly stanceSpreadDeg?: number;
  /** 허벅지·종아리 기준 분절 길이 (m, 기본 각 0.43m) */
  readonly thighLengthM?: number;
  readonly calfLengthM?: number;
}

export interface FootPinnedIkResult {
  readonly kneeBendLeftDeg: number;
  readonly kneeBendRightDeg: number;
  readonly hipPitchLeftDeg: number;
  readonly hipPitchRightDeg: number;
  readonly ankleCounterLeftDeg: number;
  readonly ankleCounterRightDeg: number;
  readonly hipRollDeg: number;
  readonly spineCounterRollDeg: number;
  /** 스테이지 캐릭터에 바로 적용 가능한 관절 쿼터니언 배열 */
  readonly jointOverrides: readonly {
    readonly jointKey: string;
    readonly rotation: readonly [number, number, number, number];
  }[];
}

/**
 * 코사인 제2법칙 기반 2-Bone 다리 역운동학(IK):
 * 발목이 바닥(Y=0)에 핀 고정된 상태에서 골반 하강·좌우 체중 이동 시
 * 무릎 굴곡, 고관절 굴곡, 발목 수평 보정 각도를 해석적으로 산출한다.
 */
function solveTwoSegmentLegBendDeg(
  thighM: number,
  calfM: number,
  targetReachM: number,
): { readonly hipFlexDeg: number; readonly kneeFlexDeg: number; readonly ankleFlexDeg: number } {
  const maxReach = (thighM + calfM) * 0.998;
  const minReach = Math.min(maxReach, Math.max(0.18, Math.abs(thighM - calfM) + 0.08));
  const d = clamp(targetReachM, minReach, maxReach);

  const cosHip = clamp((thighM * thighM + d * d - calfM * calfM) / (2 * thighM * d), -1, 1);
  const cosKneeInterior = clamp(
    (thighM * thighM + calfM * calfM - d * d) / (2 * thighM * calfM),
    -1,
    1,
  );

  const hipFlexDeg = clamp((Math.acos(cosHip) * 180) / Math.PI, 0, 118);
  const kneeFlexDeg = clamp(180 - (Math.acos(cosKneeInterior) * 180) / Math.PI, 0, 142);
  const ankleFlexDeg = clamp(kneeFlexDeg - hipFlexDeg, -42, 48);

  return {
    hipFlexDeg: round3(hipFlexDeg),
    kneeFlexDeg: round3(kneeFlexDeg),
    ankleFlexDeg: round3(ankleFlexDeg),
  };
}

export function solveFootPinnedPelvisIkPose(
  joints: readonly StageJointDescriptorLike[],
  input: FootPinnedIkInput,
): FootPinnedIkResult {
  // The live editor measures a real normalized rig before calling this solver. Do not
  // silently replace measured short or long segments with the former generic limits.
  const length = (value: number | undefined) => value !== undefined && Number.isFinite(value) && value > 1e-6 ? value : 0.43;
  const thighM = length(input.thighLengthM);
  const calfM = length(input.calfLengthM);
  const restLegM = thighM + calfM;

  const dropM = clamp(input.pelvisDropMeters, 0, 0.55);
  const shiftX = clamp(input.weightShiftXMeters, -0.25, 0.25);
  const leanDeg = clamp(input.torsoForwardLeanDeg, -25, 45);
  const spreadDeg = clamp(input.stanceSpreadDeg ?? 6, 0, 28);

  // 체중이 실린 다리는 더 곧게 펴지고 반대쪽 유각 다리는 자연스럽게 무릎이 굽혀지는 비대칭 역운동학
  const leftExtraDrop = shiftX > 0 ? shiftX * 0.28 : 0;
  const rightExtraDrop = shiftX < 0 ? -shiftX * 0.28 : 0;

  const leftLeg = solveTwoSegmentLegBendDeg(thighM, calfM, restLegM - dropM - leftExtraDrop);
  const rightLeg = solveTwoSegmentLegBendDeg(thighM, calfM, restLegM - dropM - rightExtraDrop);

  const hipRollDeg = round3(clamp((shiftX / 0.25) * 9.5, -12, 12));
  const spineCounterRollDeg = round3(-hipRollDeg * 0.68);
  const spineForwardDeg = round3(leanDeg * 0.55);
  const chestForwardDeg = round3(leanDeg * 0.45);
  const headCounterPitchDeg = round3(-leanDeg * 0.45);

  const slotMap = resolveStageHumanoidJointMap(joints);
  const overrides: { jointKey: string; rotation: readonly [number, number, number, number] }[] = [];
  const pushSlot = (slot: Parameters<typeof slotMap.get>[0], x: number, y: number, z: number) => {
    const joint = slotMap.get(slot);
    if (joint) {
      overrides.push({ jointKey: joint.key, rotation: stageEulerDegreesToQuaternion(x, y, z) });
    }
  };

  pushSlot("hips", round3(-leanDeg * 0.15), 0, hipRollDeg);
  pushSlot("spine", spineForwardDeg, 0, spineCounterRollDeg);
  pushSlot("chest", chestForwardDeg, 0, round3(spineCounterRollDeg * 0.5));
  pushSlot("head", headCounterPitchDeg, 0, round3(-hipRollDeg * 0.2));

  pushSlot("leftUpperLeg", leftLeg.hipFlexDeg, round3(spreadDeg * 0.35), round3(-spreadDeg - hipRollDeg * 0.6));
  pushSlot("leftLowerLeg", -leftLeg.kneeFlexDeg, 0, 0);
  pushSlot("leftFoot", leftLeg.ankleFlexDeg, 0, round3(spreadDeg * 0.5));

  pushSlot("rightUpperLeg", rightLeg.hipFlexDeg, round3(-spreadDeg * 0.35), round3(spreadDeg - hipRollDeg * 0.6));
  pushSlot("rightLowerLeg", -rightLeg.kneeFlexDeg, 0, 0);
  pushSlot("rightFoot", rightLeg.ankleFlexDeg, 0, round3(-spreadDeg * 0.5));

  // 스쿼트·체중 이동 시 양팔 자연 균형 보정
  const armBalancePitch = round3(clamp(dropM * 42 + leanDeg * 0.3, -15, 38));
  pushSlot("leftUpperArm", armBalancePitch, 6, -64);
  pushSlot("leftLowerArm", round3(12 + dropM * 36), 14, -8);
  pushSlot("rightUpperArm", armBalancePitch, -6, 64);
  pushSlot("rightLowerArm", round3(12 + dropM * 36), -14, 8);

  return {
    kneeBendLeftDeg: leftLeg.kneeFlexDeg,
    kneeBendRightDeg: rightLeg.kneeFlexDeg,
    hipPitchLeftDeg: leftLeg.hipFlexDeg,
    hipPitchRightDeg: rightLeg.hipFlexDeg,
    ankleCounterLeftDeg: leftLeg.ankleFlexDeg,
    ankleCounterRightDeg: rightLeg.ankleFlexDeg,
    hipRollDeg,
    spineCounterRollDeg,
    jointOverrides: overrides,
  };
}

export type HandPosePresetId =
  | "relaxed-natural"
  | "closed-fist"
  | "index-point"
  | "phone-hold"
  | "weapon-pen-grip"
  | "open-spread";

export interface StageHandFingerPoseSpec {
  /** 손가락 전체 말아쥐기 (0 = 폄, 1 = 주먹) */
  readonly curl01: number;
  /** 손가락 좌우 벌림 (-0.3 = 모음, 0 = 기본, 1 = 크게 펼침) */
  readonly spread01: number;
  /** 엄지 대립 말아쥐기 (0 ~ 1) */
  readonly thumbOpposition01: number;
  /** 적용 대상 손 */
  readonly side: "left" | "right" | "both";
  /** 검지 독립 폄 여부 (지목 제스처용) */
  readonly keepIndexExtended?: boolean;
}

export interface StageHandPosePreset {
  readonly id: HandPosePresetId;
  readonly labelKo: string;
  readonly labelEn: string;
  readonly spec: Omit<StageHandFingerPoseSpec, "side">;
}

/** 짝다리로 설 때만 쓰는 기본 손 모양. 조절값으로부터 관절을 만들고 다시 읽을 때 함께 사용한다. */
export const STAGE_WAIST_HAND = { curl01: 0.23, spread01: -0.3, thumbOpposition01: 0.14 } as const;

/** 팔을 쭉 뻗어 지목할 때는 중지부터 소지까지 살짝 모으고, 검지를 따로 펼 때보다 덜 감는다. */
export const STAGE_POINTING_HAND = { curl01: 0.86, spread01: -0.04, thumbOpposition01: 0.7, keepIndexExtended: true } as const;

export const STUDIO_STAGE_HAND_POSE_PRESETS: readonly StageHandPosePreset[] = Object.freeze([
  {
    id: "relaxed-natural",
    labelKo: "자연 이완",
    labelEn: "Relaxed Hand",
    spec: { curl01: 0.22, spread01: 0.12, thumbOpposition01: 0.18 },
  },
  {
    id: "closed-fist",
    labelKo: "주먹 쥐기",
    labelEn: "Closed Fist",
    spec: STAGE_CLOSED_FIST,
  },
  {
    id: "index-point",
    labelKo: "검지 지목",
    labelEn: "Index Point",
    spec: STAGE_INDEX_POINT,
  },
  {
    id: "phone-hold",
    labelKo: "스마트폰 파지",
    labelEn: "Phone Grip",
    spec: { curl01: 0.56, spread01: 0.08, thumbOpposition01: 0.64 },
  },
  {
    id: "weapon-pen-grip",
    labelKo: "검·펜 파지",
    labelEn: "Sword / Pen Grip",
    spec: { curl01: 0.78, spread01: -0.08, thumbOpposition01: 0.82 },
  },
  {
    id: "open-spread",
    labelKo: "손바닥 활짝",
    labelEn: "Wide Spread",
    spec: { curl01: 0.02, spread01: 0.92, thumbOpposition01: 0.05 },
  },
]);

type FingerDigit = "thumb" | "index" | "middle" | "ring" | "little";

const FINGER_SPREAD_WEIGHT: Readonly<Record<FingerDigit, number>> = {
  thumb: 1.2,
  index: 0.65,
  middle: 0.0,
  ring: -0.55,
  little: -1.1,
};

function parseFingerBoneIdentity(
  name: string,
): { readonly side: "left" | "right"; readonly digit: FingerDigit; readonly phalanx: 1 | 2 | 3 } | null {
  const trimmed = name.trim();
  // 번호형 뼈대의 계층 검사가 실패하면 보조 본에 적힌 손가락 이름으로 고정축을 적용하지 않는다.
  if (/^(?:j_sec_|j_roll_|j_aim_|HandLoRA_Bip01_)/iu.test(trimmed)) return null;
  // Mixamo의 네 번째 마디는 손끝 위치 표식이다. 첫 마디의 굽힘·벌림을 중복 적용하지 않는다.
  if (/(?:thumb|index|middle|ring|little|pinky)[_.:-]?(?:0*4|end)(?:$|[_.:-])/iu.test(trimmed)) return null;

  let side: "left" | "right" | null = null;
  if (/(?:^|[_.:-])l[_.:-]|left/iu.test(trimmed) || /[_.:-]l$/iu.test(trimmed)) side = "left";
  else if (/(?:^|[_.:-])r[_.:-]|right/iu.test(trimmed) || /[_.:-]r$/iu.test(trimmed)) side = "right";
  if (!side) return null;

  let digit: FingerDigit | null = null;
  if (/thumb/iu.test(trimmed)) digit = "thumb";
  else if (/index/iu.test(trimmed)) digit = "index";
  else if (/middle/iu.test(trimmed)) digit = "middle";
  else if (/ring/iu.test(trimmed)) digit = "ring";
  else if (/little|pinky/iu.test(trimmed)) digit = "little";
  if (!digit) return null;

  let phalanx: 1 | 2 | 3 = 1;
  if (/distal|3(?:$|[_.:-])/iu.test(trimmed)) phalanx = 3;
  else if (/intermediate|middle(?=1|2|3|\b)|2(?:$|[_.:-])/iu.test(trimmed) && !/handmiddle1/iu.test(trimmed)) {
    phalanx = /2(?:$|[_.:-])/iu.test(trimmed) || /intermediate/iu.test(trimmed) ? 2 : 1;
  }

  return { side, digit, phalanx };
}

/**
 * VRM / Mixamo / 표준 GLB 휴머노이드의 양손 30개 손가락 관절을 자동 탐색해
 * 쥐기(Curl)·벌림(Spread)·엄지 대립(Opposition) 쿼터니언을 일괄 생성한다.
 */
export function buildStageHandFingerJointOverrides(
  joints: readonly StageJointDescriptorLike[],
  spec: StageHandFingerPoseSpec,
): readonly { readonly jointKey: string; readonly rotation: readonly [number, number, number, number] }[] {
  const curl = clamp(spec.curl01, 0, 1);
  const spread = clamp(spec.spread01, -0.3, 1);
  const thumbOpp = clamp(spec.thumbOpposition01, 0, 1);
  const values = { ...spec, curl01: curl, spread01: spread, thumbOpposition01: thumbOpp };
  const illustrated = illustratedFingerTurns(joints, values);
  if (illustrated) return illustrated;

  const left = spec.side !== "right" && prepareNumberedHand(joints, "left");
  const right = spec.side !== "left" && prepareNumberedHand(joints, "right");
  if (left || right) return [...(left ? left.pose(values) : []), ...(right ? right.pose(values) : [])];

  const overrides: { jointKey: string; rotation: readonly [number, number, number, number] }[] = [];

  for (const joint of joints) {
    const parsed = parseFingerBoneIdentity(joint.name);
    if (!parsed) continue;
    if (spec.side !== "both" && parsed.side !== spec.side) continue;

    const sign = parsed.side === "left" ? 1 : -1;

    if (parsed.digit === "thumb") {
      const flexDeg = thumbOpp * (parsed.phalanx === 1 ? 28 : parsed.phalanx === 2 ? 36 : 32);
      const abductDeg = spread * 18 * sign;
      overrides.push({
        jointKey: joint.key,
        rotation: stageEulerDegreesToQuaternion(flexDeg * 0.55, abductDeg, -sign * flexDeg * 0.75),
      });
      continue;
    }

    const effectiveCurl = spec.keepIndexExtended && parsed.digit === "index" ? curl * 0.06 : curl;
    const phalanxMaxDeg = parsed.phalanx === 1 ? 76 : parsed.phalanx === 2 ? 88 : 58;
    const bendZ = -sign * effectiveCurl * phalanxMaxDeg;
    const splayY = parsed.phalanx === 1 ? sign * spread * 14 * FINGER_SPREAD_WEIGHT[parsed.digit] : 0;

    overrides.push({
      jointKey: joint.key,
      rotation: stageEulerDegreesToQuaternion(0, splayY, bendZ),
    });
  }

  return overrides;
}
