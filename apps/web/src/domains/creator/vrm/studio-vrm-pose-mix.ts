import { Euler, Quaternion } from "three";

import { canAutoOrientStudioVrmWrist, studioVrmPoseControlOrder } from "./studio-vrm-pose-bake";
import { createStudioVrmPoseEvaluationRig } from "./studio-vrm-pose-evaluation-rig";
import { studioVrmPoseHeightOnFloor } from "./studio-vrm-pose-floor";
import { applyPoseToVrm, correctVrmHangingHandPalmTwist } from "./studio-vrm-poser-utils";
import { restingStudioVrmAuthoredFinger } from "./studio-vrm-rendered-fingers";

import type { StudioHumanoidBoneName } from "./humanoid-bones";
import type { planStudioVrmPoseReuse } from "./studio-vrm-pose-reuse";
import type { FullVrmState, Vec3 } from "./studio-vrm-poser-utils";
import type { VRM } from "@pixiv/three-vrm";

type Plan = ReturnType<typeof planStudioVrmPoseReuse>;
type Start = Pick<FullVrmState, "bones" | "fingerOverrides" | "yOffset" | "poseTranslations">;

export function isPoseMixPercent(percent: number): boolean {
  return Number.isInteger(percent) && percent >= 0 && percent <= 100;
}

export function mixPoseValue(from: number, to: number, factor: number): number {
  return from + (to - from) * factor;
}

export function mixPosePosition(from: Vec3, to: Vec3, percent: number): Vec3 {
  if (percent === 100) return to;
  if (!percent) return from;
  const factor = percent / 100;
  return [
    mixPoseValue(from[0], to[0], factor),
    mixPoseValue(from[1], to[1], factor),
    mixPoseValue(from[2], to[2], factor),
  ];
}

/** 저장한 표정에 없는 채널은 현재 값에서 점차 약해진다. */
export function mixPoseExpression(
  from: Readonly<Record<string, number>>, to: Readonly<Record<string, number>>, percent: number,
): Record<string, number> {
  if (percent === 100) return { ...to };
  if (!percent) return { ...from };
  const channels = new Set([...Object.keys(from), ...Object.keys(to)]);
  return Object.fromEntries([...channels].map(name => [
    name, mixPoseValue(from[name] ?? 0, to[name] ?? 0, percent / 100),
  ]));
}

function localRotation(name: StudioHumanoidBoneName, rotation?: Vec3): Quaternion {
  return rotation ? new Quaternion().setFromEuler(new Euler(...rotation, studioVrmPoseControlOrder(name))) : new Quaternion();
}

function mixRotation(name: StudioHumanoidBoneName, from: Quaternion, to: Quaternion, factor: number): Vec3 {
  const euler = new Euler().setFromQuaternion(from.slerp(to, factor), studioVrmPoseControlOrder(name));
  return [euler.x, euler.y, euler.z];
}

/** 팔·다리 방향과 자동 손목은 같은 체형의 격리 뼈대에서 풀어 보이는 회전끼리 섞는다. */
function evaluatedRotations(rig: VRM, pose: Start, names: readonly StudioHumanoidBoneName[]) {
  if (!applyPoseToVrm(rig, pose.bones, pose.yOffset, pose.poseTranslations, { skipPalmCorrect: true })) {
    throw new Error("관절의 방향을 계산하지 못했어요.");
  }
  // 작업 화면과 같이 골반과 척추를 옮긴 뒤 손바닥을 몸 쪽으로 돌린다.
  correctVrmHangingHandPalmTwist(rig, pose.bones);
  const rotations = new Map<StudioHumanoidBoneName, Quaternion>();
  for (const name of names) {
    const node = rig.humanoid.getNormalizedBoneNode(name);
    if (!node) throw new Error("선택한 관절이 없어요.");
    rotations.set(name, node.quaternion.clone());
  }
  return rotations;
}

/**
 * 두 자세의 높이가 아니라 몸과 바닥 사이를 섞은 높이. 다리는 펴지는 각도에 비례해 길어지지 않아서, 높이를 섞으면
 * 앉거나 눕는 중간에 몸이 바닥에 묻힌다.
 */
function mixHeight(vrm: VRM, before: Start, plan: Plan, mixed: Omit<Plan, "yOffset">, factor: number): number {
  const from = before.yOffset - studioVrmPoseHeightOnFloor(vrm, { ...before, fingerEdits: before.fingerOverrides });
  const to = plan.yOffset - studioVrmPoseHeightOnFloor(vrm, plan);
  return studioVrmPoseHeightOnFloor(vrm, mixed, { clearanceM: mixPoseValue(from, to, factor) });
}

/** 적용이 허용된 관절만 최단 경로로 섞는다. 고정점·잠금과 모델별 손가락 축 보정은 기존 적용 경로가 맡는다. */
export function mixStudioVrmPosePlan(vrm: VRM, before: Start, plan: Plan, percent: number): Plan {
  if (percent === 100) return plan;
  if (!isPoseMixPercent(percent)) throw new RangeError("섞을 포즈 비율은 0~100%로 정해 주세요.");
  if (!percent) return {
    ...plan, bones: before.bones, fingerEdits: before.fingerOverrides ?? {},
    appliedBodyBones: [], appliedFingerBones: [], yOffset: before.yOffset, poseTranslations: before.poseTranslations,
  };
  const factor = percent / 100;
  const bones = { ...plan.bones };
  const fingerEdits = { ...plan.fingerEdits };
  const body = plan.appliedBodyBones;
  const evaluated = body.filter(name => {
    if (before.bones[name]?.direction || bones[name]?.direction) return true;
    if (name !== "leftHand" && name !== "rightHand") return false;
    const side = name === "leftHand" ? "left" : "right";
    const auto = canAutoOrientStudioVrmWrist(bones, side);
    // 방향으로 둔 팔은 손만 섞으면 그릴 때 손목을 돌린다. 미리 돌리면 같은 보정이 두 번 들어간다.
    if (auto && !body.includes(`${side}UpperArm`) && !body.includes(`${side}LowerArm`)) return false;
    return auto || canAutoOrientStudioVrmWrist(before.bones, side);
  });
  const rig = evaluated.length ? createStudioVrmPoseEvaluationRig(vrm) : null;
  const start = rig && evaluatedRotations(rig, before, evaluated);
  const end = rig && evaluatedRotations(rig, plan, evaluated);
  for (const name of body) {
    const from = start?.get(name) ?? localRotation(name, before.bones[name]?.rotation);
    const to = end?.get(name) ?? localRotation(name, bones[name]?.rotation);
    bones[name] = { rotation: mixRotation(name, from, to, factor) };
  }
  for (const name of plan.appliedFingerBones) {
    const from = localRotation(name, before.fingerOverrides?.[name] ?? restingStudioVrmAuthoredFinger(vrm, name));
    fingerEdits[name] = mixRotation(name, from, localRotation(name, fingerEdits[name]), factor);
  }
  const { poseTranslations: a } = before;
  const { poseTranslations: b } = plan;
  const mixed = {
    ...plan, bones, fingerEdits,
    poseTranslations: {
      version: 1,
      root: mixPosePosition(a.root, b.root, percent),
      hips: mixPosePosition(a.hips, b.hips, percent),
      spine: mixPosePosition(a.spine, b.spine, percent),
    },
  } satisfies Plan;
  return plan.movesRoot ? { ...mixed, yOffset: mixHeight(vrm, before, plan, mixed, factor) } : mixed;
}
