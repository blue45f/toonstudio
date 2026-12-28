/**
 * 단일 3D 스테이지 내 리깅 캐릭터(VRM / GLB 스켈레톤)용 웹툰 연기 포즈·관절·표정 프리셋 해석기.
 *
 * VRM 0.x/1.0(`J_Bip_C_Hips` 등), Mixamo(`mixamorigHips` 등), Blender/일반 휴머노이드(`Hips`, `DEF-spine` 등)
 * 관절 명명 규칙을 하나의 정규 인체 부위 키로 통합 매핑하여, 배경과 같은 3D 공간 안에서
 * 복잡한 본 트리를 뒤지지 않고 원클릭 포즈와 부위별 슬라이더로 즉시 연기 연출이 가능하게 한다.
 */

import type { StageArmClearance, StageSleeveTurn } from "./studio-stage-arm-contact";
import { numberedPose } from "./studio-stage-numbered-pose";
import { fitStageArms, portraitPose } from "./studio-stage-portrait-pose";
import { STAGE_VRM_DIALOGUE_GESTURE, STAGE_VRM_ROOMY_SLEEVES, seatedOverSkirt, webtoonStanding } from "./studio-stage-vrm-gestures";

export type StageHumanoidBoneSlot =
  | "hips"
  | "spine"
  | "chest"
  | "neck"
  | "head"
  | "leftUpperArm"
  | "leftLowerArm"
  | "leftHand"
  | "rightUpperArm"
  | "rightLowerArm"
  | "rightHand"
  | "leftUpperLeg"
  | "leftLowerLeg"
  | "leftFoot"
  | "rightUpperLeg"
  | "rightLowerLeg"
  | "rightFoot";

export interface StageJointDescriptorLike {
  readonly key: string;
  readonly name: string;
  /** 같은 스킨에서 확인한 부모 관절이다. 계층을 모르는 리그에서는 생략한다. */
  readonly parentKey?: string | null;
  /** 관절의 기준 자세 좌표. 공용 모델 루트의 로컬 좌표계다. */
  readonly restPosition?: readonly [number, number, number];
  /** 기준 자세에서 모델 루트를 기준으로 본 축을 나타내는 단위 회전이다. */
  readonly restWorldRotation?: readonly [number, number, number, number];
  /** 앉을 때 허벅지 위 손목의 높이 비율, 손등의 기울기와 옆 기울기(도). */
  readonly lapContact?: readonly [number, number, number];
  /** 검수한 옷의 두께를 고려한 팔 길이 대비 허리 접촉 거리. */
  readonly waistContact?: number;
  /** 짝다리 자세에서 옷을 피해 늘어뜨린 팔을 여는 각도(도). */
  readonly freeArmDegrees?: number;
  /** 늘어뜨린 팔과 무릎에 놓은 팔의 의상별 여유각(도). */
  readonly armClearance?: StageArmClearance;
  /** 팔짱 자세에서 소매에 맞춰 추가하는 로컬 X·Z 회전(도). */
  readonly crossedSleeve?: StageSleeveTurn;
}

export interface StagePoseEulerDegrees {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

type StageJointAngles = Partial<Record<StageHumanoidBoneSlot, readonly [number, number, number]>>;

export interface StudioStageActingPosePreset {
  readonly id: string;
  readonly labelKo: string;
  readonly labelEn: string;
  readonly summaryKo: string;
  readonly summaryEn: string;
  /** 인체 부위별 오일러 회전(도 단위, XYZ 순서) */
  readonly rotationsDeg: StageJointAngles;
  /** 팔을 내린 24관절 리그에서 기준 자세·로컬 축이 다른 부위의 회전만 교체한다. */
  readonly loweredArmRigDeg?: StageJointAngles;
  /** 같은 뼈대에서 양팔을 벌린 모델은 팔의 로컬 축과 발의 기본 기울기가 다르다. */
  readonly extendedArmRigDeg?: StageJointAngles;
  /** 양팔을 벌린 일러스트 인물의 신발과 다리 길이에 맞춘 회전이다. */
  readonly illustratedRigDeg?: StageJointAngles;
  /** 자체 웹툰 인물의 수평 T자 기준 자세에 맞춘 전신 회전이다. */
  readonly webtoonStandingDeg?: StageJointAngles;
  readonly webtoonSeatedDeg?: StageJointAngles;
}

export interface StudioStageBodyPartControlSpec {
  readonly slot: StageHumanoidBoneSlot;
  readonly group: "head" | "torso" | "arms" | "legs";
  readonly labelKo: string;
  readonly labelEn: string;
}

export interface StudioStageExpressionPreset {
  readonly id: string;
  readonly labelKo: string;
  readonly labelEn: string;
  /** 통합 표정이 없는 웹툰 VRM의 부위별 표정 가중치. */
  readonly facsWeights?: Readonly<Record<string, number>>;
  /** 매칭할 모프 타겟 키워드와 가중치(0~1) */
  readonly weights: readonly { readonly patterns: readonly RegExp[]; readonly weight: number }[];
}

export const STUDIO_STAGE_BODY_PART_CONTROLS: readonly StudioStageBodyPartControlSpec[] = Object.freeze([
  { slot: "head", group: "head", labelKo: "머리 (시선)", labelEn: "Head" },
  { slot: "neck", group: "head", labelKo: "목", labelEn: "Neck" },
  { slot: "chest", group: "torso", labelKo: "가슴·상체", labelEn: "Chest" },
  { slot: "spine", group: "torso", labelKo: "허리", labelEn: "Spine" },
  { slot: "hips", group: "torso", labelKo: "골반 중심", labelEn: "Hips" },
  { slot: "leftUpperArm", group: "arms", labelKo: "왼팔 (어깨)", labelEn: "Left Arm" },
  { slot: "leftLowerArm", group: "arms", labelKo: "왼팔꿈치", labelEn: "Left Elbow" },
  { slot: "leftHand", group: "arms", labelKo: "왼손목", labelEn: "Left Wrist" },
  { slot: "rightUpperArm", group: "arms", labelKo: "오른팔 (어깨)", labelEn: "Right Arm" },
  { slot: "rightLowerArm", group: "arms", labelKo: "오른팔꿈치", labelEn: "Right Elbow" },
  { slot: "rightHand", group: "arms", labelKo: "오른손목", labelEn: "Right Wrist" },
  { slot: "leftUpperLeg", group: "legs", labelKo: "왼다리 (허벅지)", labelEn: "Left Thigh" },
  { slot: "leftLowerLeg", group: "legs", labelKo: "왼무릎", labelEn: "Left Knee" },
  { slot: "rightUpperLeg", group: "legs", labelKo: "오른다리 (허벅지)", labelEn: "Right Thigh" },
  { slot: "rightLowerLeg", group: "legs", labelKo: "오른무릎", labelEn: "Right Knee" },
]);

const BONE_SLOT_PATTERNS: Readonly<Record<StageHumanoidBoneSlot, readonly RegExp[]>> = {
  hips: [/^j_bip_c_hips$/iu, /mixamorighips/iu, /(?:^|[_.:-])hips$/iu, /pelvis/iu],
  spine: [/^j_bip_c_spine$/iu, /mixamorigspine$/iu, /(?:^|[_.:-])spine(?:01|_01|1)?$/iu],
  chest: [/^j_bip_c_(?:upper)?chest$/iu, /mixamorigspine2/iu, /(?:^|[_.:-])(?:upper[_-]?)?chest$/iu, /thorax/iu],
  neck: [/^j_bip_c_neck$/iu, /mixamorigneck/iu, /(?:^|[_.:-])neck$/iu],
  head: [/^j_bip_c_head$/iu, /mixamorighead$/iu, /(?:^|[_.:-])head$/iu],
  leftUpperArm: [
    /^j_bip_l_upperarm$/iu,
    /mixamorigleftarm$/iu,
    /(?:left|[_.:-]l[_.:-]?)(?:upper[_-]?)?arm/iu,
    /upper[_-]?arm[_.:-]?l$/iu,
  ],
  leftLowerArm: [
    /^j_bip_l_lowerarm$/iu,
    /mixamorigleftforearm$/iu,
    /(?:left|[_.:-]l[_.:-]?)(?:lower[_-]?arm|forearm)/iu,
    /(?:lower[_-]?arm|forearm)[_.:-]?l$/iu,
  ],
  leftHand: [
    /^j_bip_l_hand$/iu,
    /mixamoriglefthand$/iu,
    /(?:left|[_.:-]l[_.:-]?)hand$/iu,
    /hand[_.:-]?l$/iu,
  ],
  rightUpperArm: [
    /^j_bip_r_upperarm$/iu,
    /mixamorigrightarm$/iu,
    /(?:right|[_.:-]r[_.:-]?)(?:upper[_-]?)?arm/iu,
    /upper[_-]?arm[_.:-]?r$/iu,
  ],
  rightLowerArm: [
    /^j_bip_r_lowerarm$/iu,
    /mixamorigrightforearm$/iu,
    /(?:right|[_.:-]r[_.:-]?)(?:lower[_-]?arm|forearm)/iu,
    /(?:lower[_-]?arm|forearm)[_.:-]?r$/iu,
  ],
  rightHand: [
    /^j_bip_r_hand$/iu,
    /mixamorigrighthand$/iu,
    /(?:right|[_.:-]r[_.:-]?)hand$/iu,
    /hand[_.:-]?r$/iu,
  ],
  leftUpperLeg: [
    /^j_bip_l_upperleg$/iu,
    /mixamorigleftupleg$/iu,
    /(?:left|[_.:-]l[_.:-]?)(?:upper[_-]?leg|thigh|upleg)/iu,
    /(?:upper[_-]?leg|thigh)[_.:-]?l$/iu,
  ],
  leftLowerLeg: [
    /^j_bip_l_lowerleg$/iu,
    /mixamorigleftleg$/iu,
    /^leftleg$/iu,
    /(?:left|[_.:-]l[_.:-]?)(?:lower[_-]?leg|calf|shin|knee)/iu,
    /(?:lower[_-]?leg|calf|shin)[_.:-]?l$/iu,
  ],
  leftFoot: [
    /^j_bip_l_foot$/iu,
    /mixamorigleftfoot$/iu,
    /(?:left|[_.:-]l[_.:-]?)foot$/iu,
    /foot[_.:-]?l$/iu,
  ],
  rightUpperLeg: [
    /^j_bip_r_upperleg$/iu,
    /mixamorigrightupleg$/iu,
    /(?:right|[_.:-]r[_.:-]?)(?:upper[_-]?leg|thigh|upleg)/iu,
    /(?:upper[_-]?leg|thigh)[_.:-]?r$/iu,
  ],
  rightLowerLeg: [
    /^j_bip_r_lowerleg$/iu,
    /mixamorigrightleg$/iu,
    /^rightleg$/iu,
    /(?:right|[_.:-]r[_.:-]?)(?:lower[_-]?leg|calf|shin|knee)/iu,
    /(?:lower[_-]?leg|calf|shin)[_.:-]?r$/iu,
  ],
  rightFoot: [
    /^j_bip_r_foot$/iu,
    /mixamorigrightfoot$/iu,
    /(?:right|[_.:-]r[_.:-]?)foot$/iu,
    /foot[_.:-]?r$/iu,
  ],
};

/** 보조 의상·머리카락·롤 본(`J_Sec_`, `J_Roll_`, `J_Aim_`)은 주 관절 매칭에서 제외한다. */
function isSecondaryHelperJointName(name: string): boolean {
  return /(?:^|:)j_(?:sec|roll|aim|adj)_/iu.test(name.trim());
}

export function resolveStageHumanoidJointMap(
  joints: readonly StageJointDescriptorLike[],
): ReadonlyMap<StageHumanoidBoneSlot, StageJointDescriptorLike> {
  return resolveStageHumanoidRig(joints).slots;
}

function armIsExtended(shoulder?: StageJointDescriptorLike, elbow?: StageJointDescriptorLike): boolean {
  const a = shoulder?.restPosition;
  const b = elbow?.restPosition;
  if (!a || !b) return false;
  const width = Math.abs(a[0] - b[0]);
  return Number.isFinite(width) && width > Math.hypot(a[1] - b[1], a[2] - b[2]);
}

function resolveStageHumanoidRig(joints: readonly StageJointDescriptorLike[]) {
  const slots = new Map<StageHumanoidBoneSlot, StageJointDescriptorLike>();
  // 파일에 기록된 mixamorig:Spine2와 Three.js가 정리한 mixamorigSpine2를 같은 본으로 찾는다.
  const primaryJoints = joints
    .filter((joint) => !isSecondaryHelperJointName(joint.name))
    .map((joint) => ({ joint, name: joint.name.trim().replace(/mixamorig[:_.-]+/iu, "mixamorig") }));

  for (const [slot, patterns] of Object.entries(BONE_SLOT_PATTERNS) as ReadonlyArray<
    readonly [StageHumanoidBoneSlot, readonly RegExp[]]
  >) {
    for (const pattern of patterns) {
      const found = primaryJoints.find(({ name }) => pattern.test(name));
      if (found) {
        slots.set(slot, found.joint);
        break;
      }
    }
  }
  const byName = new Map(primaryJoints.map(({ name, joint }) => [name.toLowerCase(), joint] as const));
  // 번호가 붙은 척추는 허리부터 목까지 순서가 확인될 때만 가장 위 마디를 가슴으로 쓴다.
  const lower = byName.get("spine"), middle = byName.get("spine1"), upper = byName.get("spine2");
  if (!slots.has("chest") && lower && middle && upper && middle.parentKey === lower.key
    && upper.parentKey === middle.key && slots.get("neck")?.parentKey === upper.key) {
    slots.set("spine", lower).set("chest", upper);
  }
  // 24관절 리그는 Hips → Spine02 → Spine01 → Spine → neck 순서라 고유한 본 조합을 확인한다.
  const waist = byName.get("spine02"), chest = byName.get("spine");
  if (waist && chest && [
    "hips", "spine01", "headfront", "head_end", "leftshoulder", "rightshoulder",
    "leftarm", "rightarm", "leftforearm", "rightforearm", "leftupleg", "rightupleg", "leftleg", "rightleg",
  ].every(name => byName.has(name))) {
    slots.set("spine", waist);
    slots.set("chest", chest);
    const extended = armIsExtended(slots.get("leftUpperArm"), slots.get("leftLowerArm"))
      || armIsExtended(slots.get("rightUpperArm"), slots.get("rightLowerArm"));
    return { slots, calibrated: true, extended, webtoon: false, illustrated: false };
  }
  // 손가락을 추가한 일러스트 인물도 기존 어깨·팔다리의 기준 축과 동작을 유지한다.
  if (byName.has("ts_headcrown") && byName.has("mixamorigspine2")
    && byName.has("mixamoriglefthandmiddle1") && byName.has("mixamorigrighthandmiddle1")) {
    const extended = armIsExtended(slots.get("leftUpperArm"), slots.get("leftLowerArm"))
      || armIsExtended(slots.get("rightUpperArm"), slots.get("rightLowerArm"));
    return { slots, calibrated: true, extended, webtoon: false, illustrated: true };
  }
  // 일반 휴머노이드와 구분한다. 불러오기 전후에 콜론이 제거되더라도 같은 관절을 찾는다.
  const webtoon = byName.has("ts_jaw") && byName.has("mixamorigspine2")
    && byName.has("mixamoriglefthandmiddle1") && byName.has("mixamorigrighthandmiddle1")
    && armIsExtended(slots.get("leftUpperArm"), slots.get("leftLowerArm"))
    && armIsExtended(slots.get("rightUpperArm"), slots.get("rightLowerArm"));
  return { slots, calibrated: false, extended: false, webtoon, illustrated: false };
}

/** XYZ 오일러 각도(도)를 단위 쿼터니언 `[x, y, z, w]`으로 변환한다(Three.js 비의존 순수 수학). */
export function stageEulerDegreesToQuaternion(
  xDeg: number,
  yDeg: number,
  zDeg: number,
): readonly [number, number, number, number] {
  const halfRad = Math.PI / 360;
  const rx = xDeg * halfRad;
  const ry = yDeg * halfRad;
  const rz = zDeg * halfRad;

  const cx = Math.cos(rx);
  const sx = Math.sin(rx);
  const cy = Math.cos(ry);
  const sy = Math.sin(ry);
  const cz = Math.cos(rz);
  const sz = Math.sin(rz);

  // Three.js 기본 XYZ intrinsic 순서와 동일
  const x = sx * cy * cz + cx * sy * sz;
  const y = cx * sy * cz - sx * cy * sz;
  const z = cx * cy * sz + sx * sy * cz;
  const w = cx * cy * cz - sx * sy * sz;
  // 소수점으로 반올림한 회전은 길이가 1이 아니어서 원고의 무손실 변환에서 인물이 빠진다.
  const scale = (w < 0 ? -1 : 1) / Math.hypot(x, y, z, w);
  const component = (v: number) => v === 0 ? 0 : v * scale;
  return [component(x), component(y), component(z), component(w)];
}

// 이 24관절 리그의 위팔은 수평에서 약 68°(A자) 또는 13°(T자) 내려와 있다.
// 팔꿈치와 손목은 로컬 +Y 방향, 정면(+Z)으로 다리를 들 때의 허벅지 회전은 -X다.
export const STUDIO_STAGE_ACTING_POSE_PRESETS: readonly StudioStageActingPosePreset[] = Object.freeze([
  {
    id: "relaxed-stand",
    webtoonStandingDeg: webtoonStanding,
    labelKo: "차렷·자연 서기",
    labelEn: "Relaxed Stand",
    summaryKo: "T포즈 팔을 자연스럽게 내린 기본 웹툰 서기 자세",
    summaryEn: "Natural relaxed standing posture from T-pose",
    rotationsDeg: {
      spine: [2, 0, 0],
      chest: [-2, 0, 0],
      head: [0, 3, 0],
      leftUpperArm: [4, 0, -68],
      leftLowerArm: [0, 14, -8],
      rightUpperArm: [4, 0, 68],
      rightLowerArm: [0, -14, 8],
      leftUpperLeg: [-2, 3, -2],
      rightUpperLeg: [-2, -3, 2],
    },
    loweredArmRigDeg: {
      leftUpperArm: [1, 0, -3], leftLowerArm: [-2, 0, -24],
      leftUpperLeg: [0, 0, 0],
      rightUpperArm: [0, 0, 5], rightLowerArm: [-2, 0, 21],
      rightUpperLeg: [0, 0, 0],
    },
    extendedArmRigDeg: {
      leftUpperArm: [5, -5, -59], leftLowerArm: [37, -5, -17], leftHand: [-3, 0, -11],
      rightUpperArm: [7, 10, 61], rightLowerArm: [31, 10, 16], rightHand: [1, -2, 10],
    },
  },
  {
    id: "dialogue-explain",
    webtoonStandingDeg: {
      ...webtoonStanding, ...STAGE_VRM_DIALOGUE_GESTURE,
      // 개인 포즈 선택 시 모델 외곽 치수가 없어도 넓은 치마 앞쪽으로 손을 내린다.
      leftUpperArm: [-10, -7, -71], leftLowerArm: [0, -34, -15], leftHand: [0, 10, -4],
    },
    labelKo: "자연스러운 대화",
    labelEn: "Dialogue Gesture",
    summaryKo: "한 손을 들어 설명하며 상대 인물을 바라보는 대화 연기",
    summaryEn: "Conversational pose with expressive hand gesture",
    rotationsDeg: {
      hips: [0, -6, 0],
      spine: [3, 5, -2],
      chest: [-2, 6, 0],
      neck: [0, 4, 2],
      head: [-3, 8, 2],
      leftUpperArm: [12, 8, -62],
      leftLowerArm: [18, 22, -12],
      rightUpperArm: [28, -14, 46],
      rightLowerArm: [42, -38, 18],
      rightHand: [-8, -12, 10],
      leftUpperLeg: [-4, 4, -3],
      rightUpperLeg: [3, -6, 4],
    },
    loweredArmRigDeg: {
      leftUpperArm: [6, 0, -6], leftLowerArm: [0, 0, -22],
      leftUpperLeg: [-1, 0, -1],
      rightUpperArm: [20, 4, 22], rightLowerArm: [59, 26, 44], rightHand: [2, -14, 7],
      rightUpperLeg: [2, 0, 1],
    },
    extendedArmRigDeg: {
      leftUpperArm: [9, -7, -56], leftLowerArm: [33, -7, -22], leftHand: [-6, 0, -7],
      rightUpperArm: [47, -1, 45], rightLowerArm: [131, 0, -77], rightHand: [-8, 5, 8],
    },
  },
  {
    id: "confident-crossed",
    labelKo: "팔짱·냉정한 대치",
    labelEn: "Arms Crossed",
    summaryKo: "상체를 세우고 팔짱을 낀 긴장감 있는 대치 자세",
    summaryEn: "Confident standoff pose with folded arms",
    rotationsDeg: {
      hips: [0, 8, 0],
      spine: [-3, -4, 0],
      chest: [-4, -4, 0],
      head: [4, -8, -2],
      leftUpperArm: [38, 28, -42],
      leftLowerArm: [18, 78, -18],
      rightUpperArm: [36, -28, 42],
      rightLowerArm: [18, -78, 18],
      leftUpperLeg: [-2, 6, -4],
      rightUpperLeg: [4, -6, 4],
    },
    loweredArmRigDeg: {
      leftUpperArm: [36, -12, -36], leftLowerArm: [5, -5, -97],
      leftUpperLeg: [0, 2, -3],
      rightUpperArm: [28, 9, 35], rightLowerArm: [-2, -2, 88],
      rightUpperLeg: [0, -2, 3],
    },
    extendedArmRigDeg: {
      leftUpperArm: [71.1, -23.4, -11.1], leftLowerArm: [81.9, -35.3, -10.9], leftHand: [26.5, -22, -21.8],
      rightUpperArm: [51.7, 46.4, 31], rightLowerArm: [-28.1, 39.2, 102.9], rightHand: [-18.2, 9.9, 36.1],
    },
  },
  {
    id: "contrapposto-idle",
    webtoonStandingDeg: {
      ...webtoonStanding,
      hips: [0, 3, 1.5], spine: [1, -2, -1], chest: [-1, -1, -1.5], head: [-1, 0, 1],
      leftUpperArm: [-6, -3, -72], leftLowerArm: [0, -17, -10],
      rightUpperArm: [-4, 3, 75], rightLowerArm: [0, 14, 9],
      leftUpperLeg: [-1, 4, 0.5], leftLowerLeg: [2, 0, 0], leftFoot: [-1, 0, -2],
      rightUpperLeg: [-7, -4, -1], rightLowerLeg: [10, 0, 0], rightFoot: [-3, 0, -0.5],
    },
    labelKo: "짝다리·일상 여유",
    labelEn: "Weight Shift",
    summaryKo: "한쪽 다리에 무게중심을 실은 자연스러운 일상 대기 포즈",
    summaryEn: "Casual contrapposto stance with hip tilt",
    rotationsDeg: {
      hips: [0, 5, 6],
      spine: [2, -3, -4],
      chest: [-2, -2, -3],
      head: [-2, 6, 3],
      leftUpperArm: [6, 0, -66],
      leftLowerArm: [8, 16, -6],
      rightUpperArm: [-8, 6, 62],
      rightLowerArm: [14, -24, 12],
      leftUpperLeg: [-3, 2, -5],
      leftLowerLeg: [4, 0, 0],
      rightUpperLeg: [8, -6, 6],
      rightLowerLeg: [-14, 0, 0],
    },
    loweredArmRigDeg: {
      leftUpperArm: [1, 0, -3], leftLowerArm: [-2, 0, -24],
      leftUpperLeg: [0, 0, 4], leftLowerLeg: [0, 0, 0],
      rightUpperArm: [6, -1, -22], rightLowerArm: [11, 10, 88],
      rightUpperLeg: [-8, 0, 8], rightLowerLeg: [14, 0, 0],
    },
    extendedArmRigDeg: {
      leftUpperArm: [3, -5, -56], leftLowerArm: [37, -7, -21], leftHand: [-2, -1, -5],
      rightUpperArm: [-8.4, 3.3, 25.8], rightLowerArm: [96.9, 40.3, 28.4], rightHand: [-2.4, -17.9, 26.4],
      leftUpperLeg: [0, 0, 10],
      rightUpperLeg: [-14, -5, 13], rightLowerLeg: [24, 0, 0], rightFoot: [14, 0, 0],
    },
  },
  {
    id: "chair-seated",
    labelKo: "의자·소파 착석",
    labelEn: "Seated on Chair",
    summaryKo: "책상 의자·카페 테이블·소파에 앉아 대화하는 착석 포즈",
    summaryEn: "Seated posture for desks, cafe tables, and sofas",
    // 자체 인물의 무릎은 -X로 굽혀야 정면(+Z)을 향한다.
    // 골반·허벅지·정강이의 누적 경사를 발목에서 되돌려 두 밑창을 수평으로 둔다.
    webtoonSeatedDeg: {
      hips: [4, 0, 0], spine: [-2, 0, 0], chest: [1, 0, 0], head: [-3, 0, 0],
      // 손바닥이 무릎을 향하도록 회전을 아래팔과 손목으로 나눈다.
      leftUpperArm: [-12, 2, -78], leftLowerArm: [85.7, -39.7, 51], leftHand: [19.2, -8, -1],
      rightUpperArm: [-12, -2, 78], rightLowerArm: [85.7, 39.7, -51], rightHand: [19.2, 8, 1],
      leftUpperLeg: [-87, 0, 2.2], leftLowerLeg: [92, 0, 0], leftFoot: [-9, 4, -2.2],
      rightUpperLeg: [-87, 0, -2.2], rightLowerLeg: [92, 0, 0], rightFoot: [-9, -4, 2.2],
    },
    rotationsDeg: {
      hips: [-4, 0, 0],
      spine: [6, 0, 0],
      chest: [4, 0, 0],
      head: [-4, 0, 0],
      leftUpperArm: [24, 8, -54],
      leftLowerArm: [38, 18, -10],
      rightUpperArm: [24, -8, 54],
      rightLowerArm: [38, -18, 10],
      leftUpperLeg: [86, 4, -4],
      leftLowerLeg: [-88, 0, 0],
      leftFoot: [4, 0, 0],
      rightUpperLeg: [86, -4, 4],
      rightLowerLeg: [-88, 0, 0],
      rightFoot: [4, 0, 0],
    },
    loweredArmRigDeg: {
      leftUpperArm: [11, -2, -21], leftLowerArm: [34, -21, -52], leftHand: [17, 0, 0],
      leftUpperLeg: [-74, 0, -8], leftLowerLeg: [74, 0, 0],
      rightUpperArm: [11, 2, 23], rightLowerArm: [34, 21, 50], rightHand: [17, 0, 0],
      rightUpperLeg: [-74, 0, 8], rightLowerLeg: [74, 0, 0],
    },
    extendedArmRigDeg: {
      leftUpperArm: [28.9, -17, -41.7], leftLowerArm: [73.6, 45.7, -19.8], leftHand: [-8.9, 14.8, 21],
      rightUpperArm: [23, 26.6, 46.5], rightLowerArm: [127.1, -64.1, 65.6], rightHand: [-18.8, 7.2, -0.1],
    },
  },
  {
    id: "walk-forward",
    labelKo: "걸어 나오는 동선",
    labelEn: "Walking Forward",
    summaryKo: "복도나 거리를 걸어 나오는 자연스러운 보행 순간 포착",
    summaryEn: "Mid-walk stride for hallway and street entrances",
    rotationsDeg: {
      hips: [3, -6, 2],
      spine: [4, 6, -2],
      chest: [2, 6, 0],
      head: [-3, -4, 0],
      leftUpperArm: [-18, 0, -64],
      leftLowerArm: [18, 12, -6],
      rightUpperArm: [22, 0, 64],
      rightLowerArm: [24, -12, 6],
      leftUpperLeg: [24, 0, -2],
      leftLowerLeg: [-18, 0, 0],
      leftFoot: [-8, 0, 0],
      rightUpperLeg: [-20, 0, 2],
      rightLowerLeg: [-24, 0, 0],
      rightFoot: [16, 0, 0],
    },
    loweredArmRigDeg: {
      leftUpperArm: [-16, -2, 12], leftLowerArm: [-5, 1, -19],
      leftUpperLeg: [-21, 0, -2], leftLowerLeg: [13, 0, 0], leftFoot: [6, 0, 0],
      rightUpperArm: [16, 3, 19], rightLowerArm: [12, 3, 31],
      rightUpperLeg: [13, 0, 2], rightLowerLeg: [11, 0, 0], rightFoot: [-3, 0, 0],
    },
    extendedArmRigDeg: {
      leftUpperArm: [-14, 3, -57], leftLowerArm: [35, 2, -24], leftHand: [3, 3, -7],
      rightUpperArm: [17, 18, 53], rightLowerArm: [56, 13, 1], rightHand: [-5, -6, 18],
      leftUpperLeg: [-19, 0, 1], leftLowerLeg: [8, 0, 0], leftFoot: [-16, -4, 0],
      rightFoot: [-14, 0, 0],
    },
  },
  {
    id: "surprised-step-back",
    labelKo: "놀람·뒷걸음 리액션",
    labelEn: "Surprised Step Back",
    summaryKo: "충격적인 대사나 사건 앞에서 상체를 뒤로 빼며 놀라는 리액션",
    summaryEn: "Dramatic startled reaction leaning back",
    rotationsDeg: {
      hips: [-6, 8, 0],
      spine: [-8, -4, 0],
      chest: [-6, -4, 0],
      head: [8, -6, -3],
      leftUpperArm: [34, 18, -42],
      leftLowerArm: [56, 28, -16],
      rightUpperArm: [38, -18, 42],
      rightLowerArm: [60, -28, 16],
      leftUpperLeg: [16, 4, -4],
      leftLowerLeg: [-22, 0, 0],
      rightUpperLeg: [-14, -4, 4],
      rightLowerLeg: [-18, 0, 0],
    },
    loweredArmRigDeg: {
      leftUpperArm: [55, -12, -22], leftLowerArm: [72, -17, -31],
      leftUpperLeg: [-10, 0, -5], leftLowerLeg: [22, 0, 0],
      rightUpperArm: [58, 12, 22], rightLowerArm: [75, 19, 33],
      rightUpperLeg: [15, 0, 5], rightLowerLeg: [14, 0, 0], rightFoot: [3, 0, 0],
    },
    extendedArmRigDeg: {
      leftUpperArm: [54, -6, -20], leftLowerArm: [23, 23, 50], leftHand: [-18, -5, 22],
      rightUpperArm: [58, 3, 19], rightLowerArm: [21, -22, -40], rightHand: [-23, -2, -22],
      rightFoot: [-7, 0, 0],
    },
    illustratedRigDeg: {
      // 앞발 밑창은 거의 평평하게 두고 뒷발은 앞축으로 버틴다.
      leftUpperLeg: [-5, 0, -1], leftLowerLeg: [12, 0, 0], rightFoot: [-16, 0, 0],
    },
  },
  {
    id: "dramatic-point",
    labelKo: "정면 지목·선언",
    labelEn: "Dramatic Point",
    summaryKo: "카메라나 상대를 향해 오른팔을 뻗어 지목하는 클라이맥스 구도",
    summaryEn: "Climactic pointing pose toward camera or opponent",
    rotationsDeg: {
      hips: [0, -14, 0],
      spine: [4, 10, 0],
      chest: [4, 12, 0],
      head: [-4, 14, 0],
      leftUpperArm: [-10, 8, -62],
      leftLowerArm: [22, 18, -8],
      rightUpperArm: [78, -8, 14],
      rightLowerArm: [6, -6, 2],
      leftUpperLeg: [-8, 6, -5],
      rightUpperLeg: [12, -8, 6],
      rightLowerLeg: [-12, 0, 0],
    },
    loweredArmRigDeg: {
      leftUpperArm: [-8, -1, 6], leftLowerArm: [-3, 0, -19],
      leftUpperLeg: [6, 2, -5],
      rightUpperArm: [61, 31, 50], rightLowerArm: [-3, 0, 5],
      rightUpperLeg: [-12, -2, 6], rightLowerLeg: [12, 0, 0],
    },
    extendedArmRigDeg: {
      head: [-4, -9, 2],
      leftUpperArm: [-4, -2, -58], leftLowerArm: [35, -3, -23], leftHand: [9, -1, 2],
      rightUpperArm: [76, 6, -5], rightLowerArm: [24, 25, -32], rightHand: [4, 1, 18],
      leftUpperLeg: [13, 4, -5], leftFoot: [-14, 0, 0],
      rightUpperLeg: [-15, -3, 3], rightLowerLeg: [13, 0, 0], rightFoot: [8, 0, 0],
    },
  },
]);

export const STUDIO_STAGE_EXPRESSION_PRESETS = Object.freeze<readonly StudioStageExpressionPreset[]>([
  {
    id: "neutral",
    labelKo: "평온·기본",
    labelEn: "Neutral",
    weights: [],
  },
  {
    id: "joy",
    facsWeights: { mouthSmile: 0.95, eyeSquint: 0.5, browOuterUp: 0.22 },
    labelKo: "밝은 미소",
    labelEn: "Happy Smile",
    weights: [
      { patterns: [/fcl_all_joy/iu, /fcl_all_fun/iu, /(?:^|[_.:-])(?:joy|happy|smile|fun)$/iu], weight: 0.85 },
    ],
  },
  {
    id: "angry",
    facsWeights: { browDown: 0.92, noseSneer: 0.5, mouthFrown: 0.55, eyeSquint: 0.3 },
    labelKo: "분노·단호",
    labelEn: "Angry",
    weights: [
      { patterns: [/fcl_all_angry/iu, /(?:^|[_.:-])angry$/iu], weight: 0.85 },
    ],
  },
  {
    id: "sorrow",
    facsWeights: { browInnerUp: 0.85, mouthFrown: 0.65, eyeSquint: 0.2 },
    labelKo: "슬픔·당황",
    labelEn: "Sorrow",
    weights: [
      { patterns: [/fcl_all_sorrow/iu, /(?:^|[_.:-])(?:sorrow|sad)$/iu], weight: 0.85 },
    ],
  },
  {
    id: "surprised",
    facsWeights: { eyeWide: 0.88, browInnerUp: 0.65, browOuterUp: 0.55, jawOpen: 0.52 },
    labelKo: "놀람·충격",
    labelEn: "Surprised",
    weights: [
      { patterns: [/fcl_all_surprised/iu, /(?:^|[_.:-])surprised$/iu], weight: 0.9 },
    ],
  },
]);

type JointPoint = NonNullable<StageJointDescriptorLike["restPosition"]>;

function jointDistance(a: JointPoint, b: JointPoint): number {
  return Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
}

type ContactSlots = ReadonlyMap<StageHumanoidBoneSlot, StageJointDescriptorLike>;

function measureLimb(slots: ContactSlots, side: "left" | "right", hip: JointPoint) {
  const shoulder = slots.get(`${side}UpperArm`)?.restPosition;
  const elbow = slots.get(`${side}LowerArm`)?.restPosition;
  const wrist = slots.get(`${side}Hand`)?.restPosition;
  const thigh = slots.get(`${side}UpperLeg`)?.restPosition;
  const knee = slots.get(`${side}LowerLeg`)?.restPosition;
  if (!shoulder || !elbow || !wrist || !thigh || !knee) return;
  const upper = jointDistance(shoulder, elbow);
  const forearm = jointDistance(elbow, wrist);
  const femur = jointDistance(thigh, knee);
  if (![upper, forearm, femur].every(length => length > 0 && Number.isFinite(length))) return;
  const arm = upper + forearm;
  return {
    shoulder, thigh, arm,
    reach: (shoulder[1] - hip[1]) / arm,
    elbowDrop: (shoulder[1] - elbow[1]) / upper,
    kneeDepth: (knee[2] - thigh[2]) / femur,
  };
}

// T자 인물 여섯 명의 손·옷·신발 스킨 접점을 기준으로 각도 보정 범위를 제한한다.
// 길이는 같은 기준 자세에서 비율로 환산해 가져오기 단위나 배치 크기에 영향을 받지 않는다.
function adjustLimbContacts(slots: ContactSlots, id: string, rotations: StageJointAngles) {
  if (!["relaxed-stand", "dialogue-explain", "chair-seated", "confident-crossed", "contrapposto-idle", "walk-forward"].includes(id)) return;
  const hip = slots.get("hips")?.restPosition;
  if (!hip || !hip.every(Number.isFinite)) return;
  const left = measureLimb(slots, "left", hip);
  const right = measureLimb(slots, "right", hip);
  if (!left || !right) return;
  const arm = (left.arm + right.arm) / 2;
  if (!Number.isFinite(arm)) return;
  const shoulders = Math.abs(left.shoulder[0] - right.shoulder[0]) / arm;
  const pelvis = Math.abs(left.thigh[0] - right.thigh[0]) / arm;
  const torso = (left.reach + right.reach) / 2;
  const drop = (left.elbowDrop + right.elbowDrop) / 2;
  const unit = (value: number) => Math.max(0, Math.min(1, value));
  const reach = unit((torso - 0.742) / (0.856 - 0.742));
  // 팔과 골반 사이의 여유, 골반 너비, 팔 길이에 비한 상체 높이, 기준 팔꿈치 높이를 각각 반영한다.
  const tight = unit((0.48 - (shoulders - pelvis)) / 0.2);
  const slim = unit((0.32 - pelvis) / 0.05);
  const tall = unit((torso - 0.86) / 0.08);
  const raised = unit((0.22 - drop) / 0.04 - 0.6 * tall);
  const rotate = (slot: StageHumanoidBoneSlot, x: number, y: number, z: number) => {
    const base = rotations[slot];
    if (base) rotations[slot] = [base[0] + x, base[1] + y, base[2] + z];
  };
  if (id === "relaxed-stand" || id === "dialogue-explain") {
    // 골반 쪽으로 내린 손이 겉옷 안으로 들어가지 않도록 간격을 둔다.
    rotate("leftUpperArm", 0, 0, 2 * tight + raised);
    if (id === "relaxed-stand") {
      rotate("rightUpperArm", 0, 0, -4 * tight);
      rotate("rightLowerArm", 0, 0, -5 * tight);
    }
  } else if (id === "chair-seated") {
    // 소매가 허벅지에 걸리지 않게 양팔의 굽힘과 손바닥의 경사를 함께 맞춘다.
    rotate("leftUpperArm", 5.5 * tall, 0, -2 * tight - 4.5 * slim - 7 * tall);
    rotate("leftLowerArm", 5.8 * reach - 1.5 * slim + 5 * raised - 2.5 * tall,
      4.6 * reach + 6 * tall, -9.2 * reach - 2 * tight + 12.5 * raised + tall);
    rotate("leftHand", -14.5 * raised - 18.5 * tall, 0, -10 * tight - 9 * slim - 4 * tall);
    rotate("rightUpperArm", -10 * tight, 0, 8.5 * slim - 6.5 * raised + 9 * tall);
    rotate("rightLowerArm", -5.1 * reach - 7.5 * slim + 14 * raised,
      -0.7 * reach, 5.9 * reach - 12 * tight + 2 * slim - 7.5 * raised + 1.5 * tall);
    rotate("rightHand", 20 * tight - 13.5 * raised - 16.5 * tall, 0, 0);
  } else if (id === "confident-crossed") {
    // 위쪽 손은 반대 소매를 감싸고 아래쪽 손은 팔꿈치를 받친다.
    const lift = 2.4 * reach
      + 3.8 * tight + 1.35 * slim - 0.8 * raised + 2.15 * tall;
    rotate("rightLowerArm", 0, lift, lift);
    rotate("leftLowerArm", 0, 0, -2.3 * tight - 1.3 * slim + 3.3 * raised - 0.15 * tall);
  } else if (id === "contrapposto-idle") {
    rotate("leftUpperArm", 0, 0, 6 * tight + 3 * slim + 1.5 * tall - 1.5 * raised);
    rotate("rightLowerArm", 0, 0, -2 * tight + 3.5 * slim - 2.6 * raised - tall);
  } else {
    // 앞발 뒤꿈치와 뒷발 발끝이 동시에 바닥을 짚도록 양다리의 보폭을 나눠 조절한다.
    const knee = unit(((left.kneeDepth + right.kneeDepth) / 2 - 0.126) / 0.028);
    const stride = 3 * knee + 2.7 * slim + 1.65 * tall - 0.3 * raised;
    rotate("leftUpperLeg", stride, 0, 0);
    rotate("rightLowerLeg", 0.7 * stride, 0, 0);
  }
}

export function buildStagePoseJointOverrides(
  joints: readonly StageJointDescriptorLike[],
  preset: StudioStageActingPosePreset,
  restSize?: readonly [number, number, number],
): readonly { readonly jointKey: string; readonly rotation: readonly [number, number, number, number] }[] {
  const { slots, calibrated, extended, webtoon, illustrated } = resolveStageHumanoidRig(joints);
  const numbered = numberedPose(joints, slots, preset);
  if (numbered) return numbered;
  const portrait = portraitPose(joints, slots, preset);
  if (portrait) return fitStageArms(joints, slots, preset.id, portrait);
  const extension = extended ? preset.extendedArmRigDeg : undefined;
  const standing = webtoon ? preset.webtoonStandingDeg : undefined;
  const seated = webtoon ? preset.webtoonSeatedDeg : undefined;
  const rotations: StageJointAngles = calibrated
    ? { ...preset.rotationsDeg, ...preset.loweredArmRigDeg, ...extension, ...(extended && illustrated && preset.illustratedRigDeg) }
    : standing && preset.id !== "dialogue-explain" && restSize && restSize[2] > restSize[1] * 0.3
      ? { ...standing, ...STAGE_VRM_ROOMY_SLEEVES }
      : seated && restSize && restSize[2] > restSize[1] * 0.4
        ? { ...seated, ...seatedOverSkirt } : standing ?? seated ?? preset.rotationsDeg;
  if (extension) adjustLimbContacts(slots, preset.id, rotations);
  // 걷기와 뒷걸음의 지지발은 정강이의 기준 기울기에 맞춰 발끝을 보정한다.
  // 두 리그에서 실측한 기울기 범위 안에서만 보상하고 원본 프리셋은 바꾸지 않는다.
  if (extension?.rightFoot && (preset.id === "walk-forward" || preset.id === "surprised-step-back")) {
    const knee = slots.get("rightLowerLeg")?.restPosition;
    const ankle = slots.get("rightFoot")?.restPosition;
    if (knee && ankle && knee[1] > ankle[1]) {
      const tilt = Math.atan2(ankle[2] - knee[2], knee[1] - ankle[1]) * 180 / Math.PI;
      if (Number.isFinite(tilt)) {
        const [x, y, z] = rotations.rightFoot ?? extension.rightFoot;
        rotations.rightFoot = [x - 2 * Math.max(-9, Math.min(1, tilt)), y, z];
      }
    }
  }
  return fitStageArms(joints, slots, preset.id, buildStageJointAngleOverrides(slots, rotations));
}

/** 같은 배역의 여러 연기 후보를 비교할 때 관절 이름과 축은 한 번만 찾는다. */
export function buildStageJointAngleOverrides(slots: ContactSlots, rotations: StageJointAngles) {
  const overrides: { readonly jointKey: string; readonly rotation: readonly [number, number, number, number] }[] = [];
  for (const [slot, euler] of Object.entries(rotations) as ReadonlyArray<
    readonly [StageHumanoidBoneSlot, readonly [number, number, number] | undefined]
  >) {
    if (!euler) continue;
    const joint = slots.get(slot);
    if (!joint) continue;
    overrides.push({
      jointKey: joint.key,
      rotation: stageEulerDegreesToQuaternion(euler[0], euler[1], euler[2]),
    });
  }
  return overrides;
}

export function buildStageExpressionMorphWeights(
  morphTargets: readonly { readonly key: string; readonly name: string }[],
  preset: StudioStageExpressionPreset,
): readonly { readonly key: string; readonly weight: number }[] {
  if (preset.weights.length === 0 && !preset.facsWeights) return [];
  const results: { readonly key: string; readonly weight: number }[] = [];
  for (const rule of preset.weights) {
    const matched = morphTargets.find((target) =>
      rule.patterns.some((pattern) => pattern.test(target.name) || pattern.test(target.key)),
    );
    if (matched) {
      results.push({ key: matched.key, weight: rule.weight });
    }
  }
  // 동일한 채널이 눈썹·속눈썹·얼굴·입 메시마다 따로 있으므로 메시별 키를 모두 반영한다.
  if (results.length === 0 && preset.facsWeights) {
    const seen = new Set<string>();
    for (const target of morphTargets) {
      const channel = /^facs[:_.-]?([a-z]+)$/iu.exec(target.name)?.[1];
      if (!channel || seen.has(target.key)) continue;
      const weight = preset.facsWeights[channel];
      if (typeof weight !== "number") continue;
      seen.add(target.key);
      results.push({ key: target.key, weight });
    }
  }
  return results;
}
