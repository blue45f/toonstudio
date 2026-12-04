/**
 * 단일 3D 스테이지 내 리깅 캐릭터(VRM / GLB 스켈레톤)용 웹툰 연기 포즈·관절·표정 프리셋 해석기.
 *
 * VRM 0.x/1.0(`J_Bip_C_Hips` 등), Mixamo(`mixamorigHips` 등), Blender/일반 휴머노이드(`Hips`, `DEF-spine` 등)
 * 관절 명명 규칙을 하나의 정규 인체 부위 키로 통합 매핑하여, 배경과 같은 3D 공간 안에서
 * 복잡한 본 트리를 뒤지지 않고 원클릭 포즈와 부위별 슬라이더로 즉시 연기 연출이 가능하게 한다.
 */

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
}

export interface StagePoseEulerDegrees {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

export interface StudioStageActingPosePreset {
  readonly id: string;
  readonly labelKo: string;
  readonly labelEn: string;
  readonly summaryKo: string;
  readonly summaryEn: string;
  /** 인체 부위별 오일러 회전(도 단위, XYZ 순서) */
  readonly rotationsDeg: Partial<Record<StageHumanoidBoneSlot, readonly [number, number, number]>>;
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
  return /^(?:j_sec_|j_roll_|j_aim_|j_adj_)/iu.test(name.trim());
}

export function resolveStageHumanoidJointMap(
  joints: readonly StageJointDescriptorLike[],
): ReadonlyMap<StageHumanoidBoneSlot, StageJointDescriptorLike> {
  const resolved = new Map<StageHumanoidBoneSlot, StageJointDescriptorLike>();
  const primaryJoints = joints.filter((joint) => !isSecondaryHelperJointName(joint.name));

  for (const [slot, patterns] of Object.entries(BONE_SLOT_PATTERNS) as ReadonlyArray<
    readonly [StageHumanoidBoneSlot, readonly RegExp[]]
  >) {
    for (const pattern of patterns) {
      const found = primaryJoints.find((joint) => pattern.test(joint.name.trim()));
      if (found) {
        resolved.set(slot, found);
        break;
      }
    }
  }
  return resolved;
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
  return [
    Number(x.toFixed(6)),
    Number(y.toFixed(6)),
    Number(z.toFixed(6)),
    Number(w.toFixed(6)),
  ];
}

export const STUDIO_STAGE_ACTING_POSE_PRESETS: readonly StudioStageActingPosePreset[] = Object.freeze([
  {
    id: "relaxed-stand",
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
  },
  {
    id: "dialogue-explain",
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
  },
  {
    id: "contrapposto-idle",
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
  },
  {
    id: "chair-seated",
    labelKo: "의자·소파 착석",
    labelEn: "Seated on Chair",
    summaryKo: "책상 의자·카페 테이블·소파에 앉아 대화하는 착석 포즈",
    summaryEn: "Seated posture for desks, cafe tables, and sofas",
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
  },
]);

export const STUDIO_STAGE_EXPRESSION_PRESETS: readonly StudioStageExpressionPreset[] = Object.freeze([
  {
    id: "neutral",
    labelKo: "평온·기본",
    labelEn: "Neutral",
    weights: [],
  },
  {
    id: "joy",
    labelKo: "밝은 미소",
    labelEn: "Happy Smile",
    weights: [
      { patterns: [/fcl_all_joy/iu, /fcl_all_fun/iu, /(?:^|[_.:-])(?:joy|happy|smile|fun)$/iu], weight: 0.85 },
    ],
  },
  {
    id: "angry",
    labelKo: "분노·단호",
    labelEn: "Angry",
    weights: [
      { patterns: [/fcl_all_angry/iu, /(?:^|[_.:-])angry$/iu], weight: 0.85 },
    ],
  },
  {
    id: "sorrow",
    labelKo: "슬픔·당황",
    labelEn: "Sorrow",
    weights: [
      { patterns: [/fcl_all_sorrow/iu, /(?:^|[_.:-])(?:sorrow|sad)$/iu], weight: 0.85 },
    ],
  },
  {
    id: "surprised",
    labelKo: "놀람·충격",
    labelEn: "Surprised",
    weights: [
      { patterns: [/fcl_all_surprised/iu, /(?:^|[_.:-])surprised$/iu], weight: 0.9 },
    ],
  },
]);

export function buildStagePoseJointOverrides(
  joints: readonly StageJointDescriptorLike[],
  preset: StudioStageActingPosePreset,
): readonly { readonly jointKey: string; readonly rotation: readonly [number, number, number, number] }[] {
  const slotMap = resolveStageHumanoidJointMap(joints);
  const overrides: { readonly jointKey: string; readonly rotation: readonly [number, number, number, number] }[] = [];

  for (const [slot, euler] of Object.entries(preset.rotationsDeg) as ReadonlyArray<
    readonly [StageHumanoidBoneSlot, readonly [number, number, number] | undefined]
  >) {
    if (!euler) continue;
    const joint = slotMap.get(slot);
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
  if (preset.weights.length === 0) return [];
  const results: { readonly key: string; readonly weight: number }[] = [];
  for (const rule of preset.weights) {
    const matched = morphTargets.find((target) =>
      rule.patterns.some((pattern) => pattern.test(target.name) || pattern.test(target.key)),
    );
    if (matched) {
      results.push({ key: matched.key, weight: rule.weight });
    }
  }
  return results;
}
