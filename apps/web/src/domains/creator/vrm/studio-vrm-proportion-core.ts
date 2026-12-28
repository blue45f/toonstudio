/**
 * 체형 비율(프로포션) 편집 코어 — VRM 휴머노이드 본 세트 위에서 캐릭터의 키·두신비·사지 길이를
 * 결정적으로 계산하는 순수 모듈.
 *
 * 관절을 이동시키고 본을 늘리지 않으므로(translate joints, never stretch) 스킨 메시 전단(shear)이
 * 설계상 발생하지 않는다. 스키마·상수·레퍼런스 스냅샷·정규화는 `./studio-vrm-proportion-schema`에서
 * 명시적 이름으로 재수출한다.
 */

import { STUDIO_HUMANOID_BONE_NAMES, type StudioHumanoidBoneName } from "./humanoid-bones";
import {
  MAX_BONE_DEPTH,
  hipsTargetOffset,
  scaleVec,
  shoulderSpanOffset,
} from "./studio-vrm-proportion-joint-offsets";
import {
  NEUTRAL_STUDIO_VRM_PROPORTIONS,
  STUDIO_VRM_PROPORTION_INTEGRATION_CONTRACT,
  STUDIO_VRM_PROPORTION_KEYS,
  STUDIO_VRM_PROPORTION_LIMITS,
  STUDIO_VRM_PROPORTION_VERSION,
  STUDIO_VRM_REFERENCE_BONE_SNAPSHOT,
  STUDIO_VRM_REQUIRED_HUMANOID_BONES,
  STUDIO_VRM_UNIFORM_SCALE_SUBTREE_ROOTS,
  clampStudioVrmProportionParam,
  formatStudioVrmHeadUnits,
  parseStudioVrmProportions,
  sanitizeStudioVrmProportions,
  serializeStudioVrmProportions,
  type StudioVrmBoneHierarchySnapshot,
  type StudioVrmBoneRest,
  type StudioVrmProportionBoneTarget,
  type StudioVrmProportionKey,
  type StudioVrmProportionLimit,
  type StudioVrmProportionMetrics,
  type StudioVrmProportionOp,
  type StudioVrmProportionPlan,
  type StudioVrmProportionPlanIssue,
  type StudioVrmProportionPlanIssueCode,
  type StudioVrmProportionPreset,
  type StudioVrmProportionSkeleton,
  type StudioVrmProportionSkeletonNode,
  type StudioVrmProportions,
  type StudioVrmVec3,
} from "./studio-vrm-proportion-schema";

export {
  NEUTRAL_STUDIO_VRM_PROPORTIONS,
  STUDIO_VRM_PROPORTION_INTEGRATION_CONTRACT,
  STUDIO_VRM_PROPORTION_KEYS,
  STUDIO_VRM_PROPORTION_LIMITS,
  STUDIO_VRM_PROPORTION_VERSION,
  STUDIO_VRM_REFERENCE_BONE_SNAPSHOT,
  STUDIO_VRM_REQUIRED_HUMANOID_BONES,
  STUDIO_VRM_UNIFORM_SCALE_SUBTREE_ROOTS,
  formatStudioVrmHeadUnits,
  parseStudioVrmProportions,
  sanitizeStudioVrmProportions,
  serializeStudioVrmProportions,
  type StudioVrmBoneHierarchySnapshot,
  type StudioVrmBoneRest,
  type StudioVrmProportionBoneTarget,
  type StudioVrmProportionKey,
  type StudioVrmProportionLimit,
  type StudioVrmProportionMetrics,
  type StudioVrmProportionOp,
  type StudioVrmProportionPlan,
  type StudioVrmProportionPlanIssue,
  type StudioVrmProportionPlanIssueCode,
  type StudioVrmProportionPreset,
  type StudioVrmProportionSkeleton,
  type StudioVrmProportionSkeletonNode,
  type StudioVrmProportions,
  type StudioVrmVec3,
};

/* -------------------------------------------------------------------------- */
/* 파라미터 → 본 매핑 및 동결 스냅샷 인덱스 캐시                                */
/* -------------------------------------------------------------------------- */

const TORSO_SEGMENT_BONES = new Set<StudioHumanoidBoneName>(["spine", "chest", "upperChest", "neck"]);
const NECK_SEGMENT_BONES = new Set<StudioHumanoidBoneName>(["head"]);
const ARM_SEGMENT_BONES = new Set<StudioHumanoidBoneName>([
  "leftLowerArm",
  "rightLowerArm",
  "leftHand",
  "rightHand",
]);
const SHOULDER_SPAN_BONES = new Set<StudioHumanoidBoneName>([
  "leftShoulder",
  "rightShoulder",
  "leftUpperArm",
  "rightUpperArm",
]);
const LEG_SEGMENT_BONES = new Set<StudioHumanoidBoneName>([
  "leftLowerLeg",
  "rightLowerLeg",
  "leftFoot",
  "rightFoot",
]);
const HAND_BONES = new Set<StudioHumanoidBoneName>(["leftHand", "rightHand"]);
const FOOT_BONES = new Set<StudioHumanoidBoneName>(["leftFoot", "rightFoot"]);
const UNIFORM_SCALE_ROOT_SET = new Set<StudioHumanoidBoneName>(STUDIO_VRM_UNIFORM_SCALE_SUBTREE_ROOTS);
const BONE_NAME_SET = new Set<string>(STUDIO_HUMANOID_BONE_NAMES);
const ZERO_VEC3: StudioVrmVec3 = Object.freeze([0, 0, 0]) as StudioVrmVec3;

/** 동결(frozen) 스냅샷의 본 인덱스 맵을 재사용해 슬라이더 연속 조작 시 Map 재생성을 없앤다. */
const frozenSnapshotIndexCache = new WeakMap<
  StudioVrmBoneHierarchySnapshot,
  ReadonlyMap<StudioHumanoidBoneName, StudioVrmBoneRest>
>();

/** 슬라이더 연속 조작 시 임시 본 연산 맵을 재사용하는 스크래치 맵. */
const _scratchOpByBone = new Map<StudioHumanoidBoneName, StudioVrmProportionOp>();
const _scratchScaledBones = new Set<StudioHumanoidBoneName>();

function isFiniteVec3(value: StudioVrmVec3 | undefined): value is StudioVrmVec3 {
  return (
    Array.isArray(value) &&
    value.length === 3 &&
    typeof value[0] === "number" && Number.isFinite(value[0]) &&
    typeof value[1] === "number" && Number.isFinite(value[1]) &&
    typeof value[2] === "number" && Number.isFinite(value[2])
  );
}

function indexSnapshot(
  snapshot: StudioVrmBoneHierarchySnapshot,
): ReadonlyMap<StudioHumanoidBoneName, StudioVrmBoneRest> {
  const canCache =
    snapshot !== null &&
    typeof snapshot === "object" &&
    Object.isFrozen(snapshot) &&
    Array.isArray(snapshot.bones) &&
    Object.isFrozen(snapshot.bones);
  if (canCache) {
    const cached = frozenSnapshotIndexCache.get(snapshot);
    if (cached) return cached;
  }
  const byName = new Map<StudioHumanoidBoneName, StudioVrmBoneRest>();
  for (const bone of snapshot.bones ?? []) {
    if (!bone || !BONE_NAME_SET.has(bone.name)) continue;
    if (!isFiniteVec3(bone.restOffset)) continue;
    if (byName.has(bone.name)) continue;
    byName.set(bone.name, bone);
  }
  if (canCache) frozenSnapshotIndexCache.set(snapshot, byName);
  return byName;
}

/** 이 본의 rest 오프셋에 적용될 길이 배수(=자식 관절 이동량). */
function segmentFactor(name: StudioHumanoidBoneName, p: StudioVrmProportions): number {
  if (TORSO_SEGMENT_BONES.has(name)) return p.torsoLength;
  if (NECK_SEGMENT_BONES.has(name)) return p.neckLength;
  if (ARM_SEGMENT_BONES.has(name)) return p.armLength;
  if (SHOULDER_SPAN_BONES.has(name)) return p.shoulderWidth;
  if (LEG_SEGMENT_BONES.has(name)) return p.legLength;
  return 1;
}

/** 균등 스케일이 붙는 말단 서브트리(머리·손·발)만 1 이 아닌 값을 돌려준다. */
function uniformScaleFactor(name: StudioHumanoidBoneName, p: StudioVrmProportions): number {
  if (name === "head") return p.headBodyRatio * p.overallHeight;
  if (HAND_BONES.has(name)) return p.handScale * p.overallHeight;
  if (FOOT_BONES.has(name)) return p.footScale * p.overallHeight;
  return 1;
}

/** 이 본이 균등 스케일 서브트리(머리·손·발) **내부**에 있는지. 뿌리 자신은 포함하지 않는다. */
function isInsideUniformScaleSubtree(
  byName: ReadonlyMap<StudioHumanoidBoneName, StudioVrmBoneRest>,
  name: StudioHumanoidBoneName,
): boolean {
  let cursor = byName.get(name)?.parent ?? null;
  for (let depth = 0; depth < MAX_BONE_DEPTH && cursor; depth += 1) {
    if (UNIFORM_SCALE_ROOT_SET.has(cursor)) return true;
    cursor = byName.get(cursor)?.parent ?? null;
  }
  return false;
}

/* -------------------------------------------------------------------------- */
/* 플랜 · 타깃 · 골격 전개 · 지표                                              */
/* -------------------------------------------------------------------------- */

/**
 * 비율 → 본별 연산 플랜. 스냅샷에 실제 존재하는 본에 대해서만
 * {@link STUDIO_HUMANOID_BONE_NAMES} 순서로 결정적으로 연산을 만든다.
 * 항등(스케일 1 + 이동 0) 연산은 제거되므로 중립 비율의 플랜은 빈 배열이다.
 */
export function resolveVrmProportionPlan(
  proportions: unknown,
  snapshot: StudioVrmBoneHierarchySnapshot = STUDIO_VRM_REFERENCE_BONE_SNAPSHOT,
): StudioVrmProportionPlan {
  const p = sanitizeStudioVrmProportions(proportions);
  const byName = indexSnapshot(snapshot);
  const ops: StudioVrmProportionOp[] = [];

  for (const name of STUDIO_HUMANOID_BONE_NAMES) {
    const bone = byName.get(name);
    if (!bone) continue;
    if (isInsideUniformScaleSubtree(byName, name)) continue;

    const scale = uniformScaleFactor(name, p);
    const translateLocal =
      name === "hips"
        ? hipsTargetOffset(byName, bone, p)
        : SHOULDER_SPAN_BONES.has(name)
          ? shoulderSpanOffset(bone.restOffset, p)
          : scaleVec(bone.restOffset, segmentFactor(name, p) * p.overallHeight - 1);

    if (scale === 1 && translateLocal[0] === 0 && translateLocal[1] === 0 && translateLocal[2] === 0) {
      continue;
    }
    ops.push({ boneName: name, scale, translateLocal });
  }

  return Object.freeze(ops);
}

/**
 * 플랜을 rest 에 합성한 **로컬 절대 트랜스폼**. 통합 레이어는 이 값을 그대로 대입하면 되고,
 * 그래서 중립 복귀가 정확히 rest 로 돌아온다(누적 오차 없음).
 */
export function resolveVrmProportionBoneTargets(
  proportions: unknown,
  snapshot: StudioVrmBoneHierarchySnapshot = STUDIO_VRM_REFERENCE_BONE_SNAPSHOT,
): readonly StudioVrmProportionBoneTarget[] {
  const byName = indexSnapshot(snapshot);
  const plan = resolveVrmProportionPlan(proportions, snapshot);
  _scratchOpByBone.clear();
  for (let i = 0; i < plan.length; i += 1) {
    const op = plan[i]!;
    _scratchOpByBone.set(op.boneName, op);
  }

  const targets: StudioVrmProportionBoneTarget[] = [];
  for (const name of STUDIO_HUMANOID_BONE_NAMES) {
    const bone = byName.get(name);
    if (!bone) continue;
    const op = _scratchOpByBone.get(name);
    const delta = op?.translateLocal ?? ZERO_VEC3;
    targets.push({
      boneName: name,
      position: [
        delta[0] === 0 ? bone.restOffset[0] : bone.restOffset[0] + delta[0],
        delta[1] === 0 ? bone.restOffset[1] : bone.restOffset[1] + delta[1],
        delta[2] === 0 ? bone.restOffset[2] : bone.restOffset[2] + delta[2],
      ],
      scale: op?.scale ?? 1,
    });
  }
  _scratchOpByBone.clear();
  return Object.freeze(targets);
}

/**
 * 플랜을 전개해 모델 루트 기준 관절 위치와 **누적 월드 스케일**을 구한다.
 */
export function resolveVrmProportionSkeleton(
  proportions: unknown,
  snapshot: StudioVrmBoneHierarchySnapshot = STUDIO_VRM_REFERENCE_BONE_SNAPSHOT,
): StudioVrmProportionSkeleton {
  const targetList = resolveVrmProportionBoneTargets(proportions, snapshot);
  const targets = new Map<StudioHumanoidBoneName, StudioVrmProportionBoneTarget>();
  for (let i = 0; i < targetList.length; i += 1) {
    const t = targetList[i]!;
    targets.set(t.boneName, t);
  }
  const byName = indexSnapshot(snapshot);
  const resolved = new Map<StudioHumanoidBoneName, StudioVrmProportionSkeletonNode>();

  const resolve = (
    name: StudioHumanoidBoneName,
    depth: number,
  ): StudioVrmProportionSkeletonNode | null => {
    const cached = resolved.get(name);
    if (cached) return cached;
    if (depth > MAX_BONE_DEPTH) return null;
    const bone = byName.get(name);
    const target = targets.get(name);
    if (!bone || !target) return null;

    const parent = bone.parent ? resolve(bone.parent, depth + 1) : null;
    const parentScale = parent?.worldScale ?? 1;
    const parentPosition = parent?.worldPosition ?? ZERO_VEC3;

    const node: StudioVrmProportionSkeletonNode = {
      boneName: name,
      worldPosition: [
        parentPosition[0] + target.position[0] * parentScale,
        parentPosition[1] + target.position[1] * parentScale,
        parentPosition[2] + target.position[2] * parentScale,
      ],
      worldScale: parentScale * target.scale,
    };
    resolved.set(name, node);
    return node;
  };

  for (const name of STUDIO_HUMANOID_BONE_NAMES) {
    if (byName.has(name)) resolve(name, 0);
  }
  return resolved;
}

function distance(a: StudioVrmVec3, b: StudioVrmVec3): number {
  return Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
}

/** rest 오프셋의 길이(=이 본이 부모로부터 떨어진 거리). */
export function studioVrmRestBoneLength(bone: StudioVrmBoneRest): number {
  return Math.hypot(bone.restOffset[0], bone.restOffset[1], bone.restOffset[2]);
}

/**
 * 플랜을 전개한 골격에서 실측 지표(신장·두신 수 등)를 계산한다.
 */
export function resolveStudioVrmProportionMetrics(
  proportions: unknown,
  snapshot: StudioVrmBoneHierarchySnapshot = STUDIO_VRM_REFERENCE_BONE_SNAPSHOT,
): StudioVrmProportionMetrics {
  const skeleton = resolveVrmProportionSkeleton(proportions, snapshot);
  const head = skeleton.get("head");
  const hips = skeleton.get("hips");
  const foot = skeleton.get("leftFoot") ?? skeleton.get("rightFoot");
  const shoulder = skeleton.get("leftShoulder") ?? skeleton.get("leftUpperArm");
  const otherShoulder = skeleton.get("rightShoulder") ?? skeleton.get("rightUpperArm");
  const upperArm = skeleton.get("leftUpperArm");
  const upperLeg = skeleton.get("leftUpperLeg") ?? skeleton.get("rightUpperLeg");
  const hand = skeleton.get("leftHand");

  const restHeadLength = Number.isFinite(snapshot.headLength) ? Math.max(0, snapshot.headLength) : 0;
  const headLength = restHeadLength * (head?.worldScale ?? 1);
  const totalHeight = (head?.worldPosition[1] ?? 0) + headLength;

  return {
    totalHeight,
    headLength,
    headUnits: headLength > 0 ? totalHeight / headLength : 0,
    footHeight: foot?.worldPosition[1] ?? 0,
    hipsHeight: hips?.worldPosition[1] ?? 0,
    legLength: upperLeg && foot ? distance(upperLeg.worldPosition, foot.worldPosition) : 0,
    armLength: upperArm && hand ? distance(upperArm.worldPosition, hand.worldPosition) : 0,
    shoulderSpan:
      shoulder && otherShoulder ? distance(shoulder.worldPosition, otherShoulder.worldPosition) : 0,
  };
}

/**
 * 목표 두신 수(예: 3두신 SD)를 만드는 `headBodyRatio` 를 닫힌 형태로 역산한다.
 */
export function solveStudioVrmHeadBodyRatioForHeadUnits(
  targetHeadUnits: number,
  base: unknown = NEUTRAL_STUDIO_VRM_PROPORTIONS,
  snapshot: StudioVrmBoneHierarchySnapshot = STUDIO_VRM_REFERENCE_BONE_SNAPSHOT,
): number {
  const p = sanitizeStudioVrmProportions(base);
  const units = Number.isFinite(targetHeadUnits) ? Math.min(14, Math.max(1.6, targetHeadUnits)) : 8;
  const probe = resolveStudioVrmProportionMetrics({ ...p, headBodyRatio: 1 }, snapshot);
  const unitHeadLength = probe.headLength;
  if (!(unitHeadLength > 0)) return 1;
  const bodyHeight = probe.totalHeight - unitHeadLength;
  return clampStudioVrmProportionParam(bodyHeight / (unitHeadLength * (units - 1)), "headBodyRatio");
}

/* -------------------------------------------------------------------------- */
/* 검증                                                                        */
/* -------------------------------------------------------------------------- */

/**
 * 플랜의 안전 불변식을 검사한다. 특히 `scaled-ancestor-of-translated-bone` 은
 * 균등 스케일이 말단 서브트리에만 적용된다는 핵심 설계를 지키는 방어선이다.
 */
export function validateStudioVrmProportionPlan(
  plan: StudioVrmProportionPlan,
  snapshot: StudioVrmBoneHierarchySnapshot = STUDIO_VRM_REFERENCE_BONE_SNAPSHOT,
): readonly StudioVrmProportionPlanIssue[] {
  const byName = indexSnapshot(snapshot);
  const issues: StudioVrmProportionPlanIssue[] = [];
  _scratchScaledBones.clear();

  for (const bone of STUDIO_VRM_REQUIRED_HUMANOID_BONES) {
    if (!byName.has(bone)) {
      issues.push({ code: "missing-required-bone", boneName: bone });
    }
  }

  for (const op of plan) {
    if (!BONE_NAME_SET.has(op.boneName)) {
      issues.push({ code: "unknown-bone", boneName: String(op.boneName) });
      continue;
    }
    if (!byName.has(op.boneName)) {
      issues.push({ code: "missing-bone", boneName: op.boneName });
    }
    if (!Number.isFinite(op.scale) || !isFiniteVec3(op.translateLocal)) {
      issues.push({ code: "non-finite", boneName: op.boneName });
      continue;
    }
    if (op.scale <= 0) {
      issues.push({ code: "non-positive-scale", boneName: op.boneName });
    }
    if (op.scale !== 1) _scratchScaledBones.add(op.boneName);
  }

  for (const op of plan) {
    if (op.translateLocal[0] === 0 && op.translateLocal[1] === 0 && op.translateLocal[2] === 0) {
      continue;
    }
    const bone = byName.get(op.boneName);
    let cursor = bone?.parent ?? null;
    for (let depth = 0; depth < MAX_BONE_DEPTH && cursor; depth += 1) {
      if (_scratchScaledBones.has(cursor)) {
        issues.push({
          code: "scaled-ancestor-of-translated-bone",
          boneName: op.boneName,
          ancestorBoneName: cursor,
        });
        break;
      }
      cursor = byName.get(cursor)?.parent ?? null;
    }
  }

  _scratchScaledBones.clear();
  return Object.freeze(issues);
}

/* -------------------------------------------------------------------------- */
/* 프리셋                                                                      */
/* -------------------------------------------------------------------------- */

type PresetSeed = Partial<Omit<StudioVrmProportions, "version" | "presetId" | "headBodyRatio">>;

function makePreset(
  id: string,
  label: string,
  emoji: string,
  hint: string,
  targetHeadUnits: number,
  seed: PresetSeed = {},
): StudioVrmProportionPreset {
  const base = sanitizeStudioVrmProportions({ ...NEUTRAL_STUDIO_VRM_PROPORTIONS, ...seed });
  const headBodyRatio = Math.round(solveStudioVrmHeadBodyRatioForHeadUnits(targetHeadUnits, base) * 1e6) / 1e6;
  return Object.freeze({
    id,
    label,
    emoji,
    hint,
    targetHeadUnits,
    proportions: sanitizeStudioVrmProportions({ ...base, headBodyRatio, presetId: id }),
  });
}

/**
 * 만화 작화용 두신 프리셋. `headBodyRatio` 는 레퍼런스 스냅샷(8두신/1.60 m) 기준으로 목표 두신
 * 수에서 정확히 역산한 값이다.
 */
export const STUDIO_VRM_PROPORTION_PRESETS: readonly StudioVrmProportionPreset[] = Object.freeze([
  makePreset("realistic-8", "8두신 리얼", "🧍", "실사 비율. 극화·성인극에 쓰는 기준선", 8),
  makePreset("webtoon-7", "7두신 웹툰", "📱", "세로 스크롤 웹툰 주인공의 표준 비율", 7),
  makePreset("shonen-6", "6두신 소년만화", "⚡", "액션이 잘 읽히는 단단한 비율", 6, {
    legLength: 0.99,
    shoulderWidth: 1.03,
  }),
  makePreset("cartoon-5", "5두신 카툰", "🎈", "코믹·개그 톤의 둥근 비율", 5, {
    legLength: 0.92,
    torsoLength: 0.97,
    neckLength: 0.85,
    armLength: 0.93,
    shoulderWidth: 0.96,
    handScale: 1.06,
    footScale: 1.05,
  }),
  makePreset("mini-4", "4두신 미니", "🧸", "미니 캐릭터·굿즈 컷", 4, {
    legLength: 0.8,
    torsoLength: 0.94,
    neckLength: 0.7,
    armLength: 0.84,
    shoulderWidth: 0.92,
    handScale: 1.14,
    footScale: 1.12,
  }),
  makePreset("sd-chibi-3", "3두신 SD 치비", "🍡", "SD 치비. 개그 컷·이모티콘", 3, {
    legLength: 0.62,
    torsoLength: 0.88,
    neckLength: 0.45,
    armLength: 0.7,
    shoulderWidth: 0.88,
    handScale: 1.2,
    footScale: 1.2,
  }),
  makePreset("runway-9", "9두신 런웨이", "👗", "패션·판타지용 과장된 장신 비율", 9, {
    legLength: 1.06,
    neckLength: 1.05,
    armLength: 1.03,
  }),
]);

/** 프리셋 id 로 상태를 만든다. 없는 id 는 중립으로 폴백한다. */
export function createStudioVrmProportions(presetId?: string): StudioVrmProportions {
  if (!presetId) return sanitizeStudioVrmProportions(NEUTRAL_STUDIO_VRM_PROPORTIONS);
  const preset = STUDIO_VRM_PROPORTION_PRESETS.find((entry) => entry.id === presetId);
  return sanitizeStudioVrmProportions(preset?.proportions ?? NEUTRAL_STUDIO_VRM_PROPORTIONS);
}
