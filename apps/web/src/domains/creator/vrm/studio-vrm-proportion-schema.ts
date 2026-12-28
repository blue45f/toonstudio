/**
 * VRM 체형 비율(프로포션) 스키마 · 상수 · 레퍼런스 rest 골격 · 정규화/직렬화 모듈.
 *
 * `studio-vrm-proportion-core.ts`의 리프 의존성으로, 코어 모듈을 역참조하지 않는다.
 * three.js / @pixiv/three-vrm 런타임 객체를 전혀 참조하지 않는 순수 데이터 계약을 유지한다.
 */

import { STUDIO_HUMANOID_BONE_NAMES, type StudioHumanoidBoneName } from "./humanoid-bones";
import { sanitizeStudioVrmBodyShape, type StudioVrmBodyShape } from "./studio-vrm-body-shape-core";

export const STUDIO_VRM_PROPORTION_VERSION = 1 as const;

/** VRM 1.0 이 필수로 요구하는 휴머노이드 본. 스냅샷 검증 기준(개명·삭제 금지 대상). */
export const STUDIO_VRM_REQUIRED_HUMANOID_BONES = Object.freeze([
  "hips",
  "spine",
  "head",
  "leftUpperLeg",
  "leftLowerLeg",
  "leftFoot",
  "rightUpperLeg",
  "rightLowerLeg",
  "rightFoot",
  "leftUpperArm",
  "leftLowerArm",
  "leftHand",
  "rightUpperArm",
  "rightLowerArm",
  "rightHand",
] as const) as readonly StudioHumanoidBoneName[];

export const STUDIO_VRM_PROPORTION_KEYS = Object.freeze([
  "overallHeight",
  "headBodyRatio",
  "armLength",
  "legLength",
  "torsoLength",
  "shoulderWidth",
  "handScale",
  "footScale",
  "neckLength",
] as const);

export type StudioVrmProportionKey = (typeof STUDIO_VRM_PROPORTION_KEYS)[number];

/**
 * 캐릭터 1인의 체형 비율. 모든 값은 rest 대비 **정규화 배수**이고 중립은 정확히 `1.0`이다.
 */
export type StudioVrmProportions = {
  readonly version: typeof STUDIO_VRM_PROPORTION_VERSION;
  readonly presetId?: string;
  readonly overallHeight: number;
  readonly headBodyRatio: number;
  readonly armLength: number;
  readonly legLength: number;
  readonly torsoLength: number;
  readonly shoulderWidth: number;
  readonly handScale: number;
  readonly footScale: number;
  readonly neckLength: number;
  readonly bodyShape?: StudioVrmBodyShape;
};

export type StudioVrmProportionLimit = {
  readonly label: string;
  readonly hint: string;
  readonly min: number;
  readonly max: number;
  readonly step: number;
  readonly unit?: string;
};

/** 슬라이더 UI 와 방어적 클램프가 공유하는 단일 소스. 중립은 언제나 1.0 이며 모든 구간에 포함된다. */
export const STUDIO_VRM_PROPORTION_LIMITS: Readonly<
  Record<StudioVrmProportionKey, StudioVrmProportionLimit>
> = Object.freeze({
  overallHeight: { label: "전체 키", hint: "관절 간격 전체 배수(두신비 불변)", min: 0.55, max: 1.6, step: 0.01, unit: "×" },
  headBodyRatio: { label: "두신비(머리 크기)", hint: "클수록 머리가 커지고 두신 수가 줄어들어요", min: 0.5, max: 3.6, step: 0.01, unit: "×" },
  armLength: { label: "팔 길이", hint: "위팔+아래팔", min: 0.6, max: 1.45, step: 0.01, unit: "×" },
  legLength: { label: "다리 길이", hint: "허벅지+정강이", min: 0.55, max: 1.55, step: 0.01, unit: "×" },
  torsoLength: { label: "몸통 길이", hint: "골반→목 밑", min: 0.7, max: 1.35, step: 0.01, unit: "×" },
  shoulderWidth: { label: "어깨 너비", hint: "쇄골 좌우 오프셋", min: 0.7, max: 1.4, step: 0.01, unit: "×" },
  handScale: { label: "손 크기", hint: "손가락까지 균등", min: 0.6, max: 1.6, step: 0.01, unit: "×" },
  footScale: { label: "발 크기", hint: "발가락까지 균등", min: 0.6, max: 1.6, step: 0.01, unit: "×" },
  neckLength: { label: "목 길이", hint: "목→머리 관절", min: 0.3, max: 1.8, step: 0.01, unit: "×" },
});

/** 모든 파라미터가 정확히 1.0 인 중립 상태. */
export const NEUTRAL_STUDIO_VRM_PROPORTIONS: StudioVrmProportions = Object.freeze({
  version: STUDIO_VRM_PROPORTION_VERSION,
  overallHeight: 1,
  headBodyRatio: 1,
  armLength: 1,
  legLength: 1,
  torsoLength: 1,
  shoulderWidth: 1,
  handScale: 1,
  footScale: 1,
  neckLength: 1,
});

export type StudioVrmVec3 = readonly [number, number, number];

/** rest 자세에서의 본 한 개 — 이름·부모·부모 로컬 오프셋(길이는 이 벡터의 크기). */
export type StudioVrmBoneRest = {
  readonly name: StudioHumanoidBoneName;
  readonly parent: StudioHumanoidBoneName | null;
  /** 부모 본 로컬 좌표계에서의 rest 위치. 세그먼트 길이 = 이 벡터의 노름. */
  readonly restOffset: StudioVrmVec3;
};

/**
 * 엔진 비의존 rest 골격 스냅샷. `headLength` 는 head 관절에서 정수리까지의 거리이며,
 * 두신비 계산의 유일한 머리 길이 기준이다.
 */
export type StudioVrmBoneHierarchySnapshot = {
  readonly bones: readonly StudioVrmBoneRest[];
  readonly headLength: number;
};

/** 플랜 한 줄 — `scale` 은 **스칼라 균등 배수**라 비균등(=전단) 스케일을 표현할 수 없다. */
export type StudioVrmProportionOp = {
  readonly boneName: StudioHumanoidBoneName;
  /** 균등 스케일 배수. 1 = 변화 없음. */
  readonly scale: number;
  /** 부모 로컬 좌표계에서 rest 위치에 **더할** 델타. [0,0,0] = 변화 없음. */
  readonly translateLocal: StudioVrmVec3;
};

export type StudioVrmProportionPlan = readonly StudioVrmProportionOp[];

/** 플랜 적용 후 각 본의 로컬 절대 트랜스폼(통합 레이어가 그대로 대입하면 된다). */
export type StudioVrmProportionBoneTarget = {
  readonly boneName: StudioHumanoidBoneName;
  readonly position: StudioVrmVec3;
  readonly scale: number;
};

/** 플랜을 전개한 월드(모델 루트 기준) 관절 위치·누적 스케일. */
export type StudioVrmProportionSkeletonNode = {
  readonly boneName: StudioHumanoidBoneName;
  readonly worldPosition: StudioVrmVec3;
  /** 조상 누적 균등 스케일. 의도된 상속(머리·손·발 서브트리) 외에는 항상 1 이어야 한다. */
  readonly worldScale: number;
};

export type StudioVrmProportionSkeleton = ReadonlyMap<
  StudioHumanoidBoneName,
  StudioVrmProportionSkeletonNode
>;

export type StudioVrmProportionMetrics = {
  /** 바닥(모델 루트 y=0)부터 정수리까지. */
  readonly totalHeight: number;
  /** 스케일이 반영된 머리 길이(head 관절→정수리). */
  readonly headLength: number;
  /** 두신 수 = totalHeight / headLength. 8 = 8두신. */
  readonly headUnits: number;
  /** 발목(=발 본) 관절의 지면 높이. */
  readonly footHeight: number;
  readonly hipsHeight: number;
  /** 고관절→발목 직선 길이(골반 폭 제외). */
  readonly legLength: number;
  /** 어깨 관절→손목 직선 길이(쇄골 제외). */
  readonly armLength: number;
  /** 좌우 어깨 관절 간 거리. */
  readonly shoulderSpan: number;
};

export type StudioVrmProportionPlanIssueCode =
  | "unknown-bone"
  | "missing-bone"
  | "non-finite"
  | "non-positive-scale"
  | "scaled-ancestor-of-translated-bone"
  | "missing-required-bone";

export type StudioVrmProportionPlanIssue = {
  readonly code: StudioVrmProportionPlanIssueCode;
  readonly boneName: string;
  /** `scaled-ancestor-of-translated-bone` 전용: 균등 스케일이 걸린 조상 본. 표시 문구는 status-i18n 리졸버가 해석한다. */
  readonly ancestorBoneName?: string;
};

export type StudioVrmProportionPreset = {
  readonly id: string;
  readonly label: string;
  readonly emoji: string;
  readonly hint: string;
  /** 이 프리셋이 겨냥한 두신 수(레퍼런스 스냅샷 기준). */
  readonly targetHeadUnits: number;
  readonly proportions: StudioVrmProportions;
};

/**
 * 이 런타임이 **균등 스케일을 주는** 본들. 그 아래 서브트리는 뿌리의 스케일이 통째로 옮긴다.
 */
export const STUDIO_VRM_UNIFORM_SCALE_SUBTREE_ROOTS: readonly StudioHumanoidBoneName[] = [
  "head",
  "leftHand",
  "rightHand",
  "leftFoot",
  "rightFoot",
];

/**
 * 렌더 레이어(StudioVrmPoser / StudioVrmProportionRig)가 지켜야 하는 통합 계약.
 */
export const STUDIO_VRM_PROPORTION_INTEGRATION_CONTRACT = Object.freeze({
  boneAccess: "raw",
  writeMode: "absolute-from-rest-cache",
  applyOrder: [
    "resetNormalizedPose",
    "writeRawProportionTargets",
    "rebuildNormalizedRig",
    "springBoneSetInitState",
    "reapplyPose",
  ],
} as const);

/* -------------------------------------------------------------------------- */
/* 레퍼런스 rest 스냅샷                                                        */
/* -------------------------------------------------------------------------- */

const BONE_ORDER = new Map<StudioHumanoidBoneName, number>(
  STUDIO_HUMANOID_BONE_NAMES.map((name, index) => [name, index]),
);

type RestEntry = readonly [StudioHumanoidBoneName, StudioHumanoidBoneName | null, StudioVrmVec3];

function mirror(entry: RestEntry): RestEntry {
  const [name, parent, offset] = entry;
  const flipped = name.replace(/^left/u, "right") as StudioHumanoidBoneName;
  const flippedParent = (parent ? parent.replace(/^left/u, "right") : null) as
    | StudioHumanoidBoneName
    | null;
  const x = offset[0] === 0 ? 0 : -offset[0];
  return [flipped, flippedParent, [x, offset[1], offset[2]]];
}

type FingerChain = {
  readonly finger: string;
  readonly segments: readonly string[];
  readonly spread: number;
  readonly lengths: readonly number[];
};

const FINGER_CHAINS: readonly FingerChain[] = [
  { finger: "Thumb", segments: ["Metacarpal", "Proximal", "Distal"], spread: -0.022, lengths: [0.028, 0.032, 0.026] },
  { finger: "Index", segments: ["Proximal", "Intermediate", "Distal"], spread: 0.018, lengths: [0.075, 0.032, 0.022] },
  { finger: "Middle", segments: ["Proximal", "Intermediate", "Distal"], spread: 0.004, lengths: [0.078, 0.035, 0.024] },
  { finger: "Ring", segments: ["Proximal", "Intermediate", "Distal"], spread: -0.012, lengths: [0.072, 0.032, 0.022] },
  { finger: "Little", segments: ["Proximal", "Intermediate", "Distal"], spread: -0.028, lengths: [0.062, 0.026, 0.019] },
];

function buildLeftFingerEntries(): RestEntry[] {
  const entries: RestEntry[] = [];
  for (const chain of FINGER_CHAINS) {
    let parent: StudioHumanoidBoneName = "leftHand";
    chain.segments.forEach((segment, index) => {
      const name = `left${chain.finger}${segment}` as StudioHumanoidBoneName;
      const offset: StudioVrmVec3 =
        index === 0 ? [0.03, 0, chain.spread] : [chain.lengths[index - 1]!, 0, 0];
      entries.push([name, parent, offset]);
      parent = name;
    });
  }
  return entries;
}

const LEFT_REFERENCE_ENTRIES: readonly RestEntry[] = [
  ["leftShoulder", "upperChest", [0.045, 0.05, 0]],
  ["leftUpperArm", "leftShoulder", [0.11, 0, 0]],
  ["leftLowerArm", "leftUpperArm", [0.27, 0, 0]],
  ["leftHand", "leftLowerArm", [0.24, 0, 0]],
  ["leftUpperLeg", "hips", [0.09, 0, 0]],
  ["leftLowerLeg", "leftUpperLeg", [0, -0.45, 0]],
  ["leftFoot", "leftLowerLeg", [0, -0.41, 0]],
  ["leftToes", "leftFoot", [0, -0.05, 0.11]],
  ["leftEye", "head", [0.032, 0.09, 0.07]],
  ...buildLeftFingerEntries(),
];

const CENTER_REFERENCE_ENTRIES: readonly RestEntry[] = [
  ["hips", null, [0, 0.95, 0]],
  ["spine", "hips", [0, 0.11, 0]],
  ["chest", "spine", [0, 0.1, 0]],
  ["upperChest", "chest", [0, 0.1, 0]],
  ["neck", "upperChest", [0, 0.06, 0]],
  ["head", "neck", [0, 0.08, 0]],
  ["jaw", "head", [0, 0.03, 0.04]],
];

/**
 * 기준 rest 골격 — 신장 1.60 m, **정확히 8두신**(정수리 1.60 m, 머리 길이 0.20 m).
 */
export const STUDIO_VRM_REFERENCE_BONE_SNAPSHOT: StudioVrmBoneHierarchySnapshot = Object.freeze({
  headLength: 0.2,
  bones: Object.freeze(
    [
      ...CENTER_REFERENCE_ENTRIES,
      ...LEFT_REFERENCE_ENTRIES,
      ...LEFT_REFERENCE_ENTRIES.map(mirror),
    ]
      .map(([name, parent, restOffset]): StudioVrmBoneRest => ({
        name,
        parent,
        restOffset: Object.freeze([...restOffset]) as StudioVrmVec3,
      }))
      .sort((a, b) => (BONE_ORDER.get(a.name) ?? 0) - (BONE_ORDER.get(b.name) ?? 0)),
  ),
}) as StudioVrmBoneHierarchySnapshot;

/* -------------------------------------------------------------------------- */
/* 정규화 / 직렬화 / 표시 포맷                                                 */
/* -------------------------------------------------------------------------- */

function asRecord(value: unknown): Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

function toNumeric(value: unknown): number {
  if (typeof value === "number") return value;
  if (typeof value === "string" && value.trim()) return Number(value);
  return Number.NaN;
}

export function clampStudioVrmProportionParam(value: unknown, key: StudioVrmProportionKey): number {
  const limit = STUDIO_VRM_PROPORTION_LIMITS[key];
  const numeric = toNumeric(value);
  if (!Number.isFinite(numeric)) return 1;
  if (numeric <= limit.min) return limit.min;
  if (numeric >= limit.max) return limit.max;
  return numeric;
}

/** 어떤 입력이든(널·문자열·손상된 객체·알 수 없는 필드) 던지지 않고 유효한 상태로 정규화한다. */
export function sanitizeStudioVrmProportions(raw: unknown): StudioVrmProportions {
  const source = asRecord(raw);
  const presetId =
    typeof source.presetId === "string" && source.presetId.trim()
      ? source.presetId.trim().slice(0, 64)
      : undefined;
  const bodyShape = sanitizeStudioVrmBodyShape(source.bodyShape);

  return {
    version: STUDIO_VRM_PROPORTION_VERSION,
    ...(presetId ? { presetId } : {}),
    overallHeight: clampStudioVrmProportionParam(source.overallHeight, "overallHeight"),
    headBodyRatio: clampStudioVrmProportionParam(source.headBodyRatio, "headBodyRatio"),
    armLength: clampStudioVrmProportionParam(source.armLength, "armLength"),
    legLength: clampStudioVrmProportionParam(source.legLength, "legLength"),
    torsoLength: clampStudioVrmProportionParam(source.torsoLength, "torsoLength"),
    shoulderWidth: clampStudioVrmProportionParam(source.shoulderWidth, "shoulderWidth"),
    handScale: clampStudioVrmProportionParam(source.handScale, "handScale"),
    footScale: clampStudioVrmProportionParam(source.footScale, "footScale"),
    neckLength: clampStudioVrmProportionParam(source.neckLength, "neckLength"),
    ...(bodyShape ? { bodyShape } : {}),
  };
}

/** JSON 문자열도 받는 읽기 경계. 파싱 실패 시 중립으로 폴백한다(절대 throw 하지 않는다). */
export function parseStudioVrmProportions(raw: unknown): StudioVrmProportions {
  if (typeof raw === "string") {
    try {
      return sanitizeStudioVrmProportions(JSON.parse(raw));
    } catch {
      return sanitizeStudioVrmProportions(undefined);
    }
  }
  return sanitizeStudioVrmProportions(raw);
}

/** 저장 경계 — 정규화된 평범한 객체만 내보낸다(알 수 없는 필드는 소거). */
export function serializeStudioVrmProportions(raw: unknown): StudioVrmProportions {
  return sanitizeStudioVrmProportions(raw);
}

/** 두신 수를 사람이 읽는 라벨로("6.0두신"). */
export function formatStudioVrmHeadUnits(headUnits: number): string {
  if (!Number.isFinite(headUnits) || headUnits <= 0) return "—";
  return `${(Math.round(headUnits * 10) / 10).toFixed(1)}두신`;
}
