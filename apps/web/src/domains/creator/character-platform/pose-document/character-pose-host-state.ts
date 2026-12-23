import { Quaternion } from "three";

import { isStudioHumanoidBoneName } from "../../vrm/humanoid-bones";
import { canAutoOrientStudioVrmWrist, isSameStudioVrmRotation, studioVrmControlQuaternion } from "../../vrm/studio-vrm-pose-bake";
import { characterPoseEulerBones, isCharacterPoseBodyBone, type CharacterPoseRuntimeSource } from "./character-pose-runtime-adapter";

import type { PoseBoneMap, Vec3 } from "../../vrm/studio-vrm-poser-utils";
import type { CharacterPoseDocumentV3 } from "./character-pose";

/** 0.001mm, 약 0.00006°. 표기를 오가며 생기는 끝자리 차이만 같은 값으로 본다. */
const SAME_VALUE = 1e-6;

export interface CharacterPoseScreenState {
  readonly bones: PoseBoneMap;
  readonly poseId: string;
  readonly yOffset: number;
  readonly root: readonly number[];
  readonly bodyRotation: number;
}

export interface CharacterPoseScreenPlan extends CharacterPoseScreenState {
  /** 화면에 적을 몸통 관절 각도. 반영됐는지 확인할 때 이 값과 비교한다. */
  readonly rotations: Readonly<Record<string, Vec3>>;
  /** 화면이 이미 이 자세다. 조준 방향으로 적힌 관절을 각도로 바꿔 적을 뿐이므로 편집으로 세지 않는다. */
  readonly samePose: boolean;
}

function keepNumber(current: number, next: number): number {
  return Math.abs(current - next) <= SAME_VALUE ? current : next;
}

/** 한 바퀴를 더 돈 각도는 같은 방향이다. */
function keepTurn(current: number, next: number): number {
  return 2 * Math.abs(Math.sin((current - next) / 2)) <= SAME_VALUE ? current : next;
}

/**
 * 원고의 포즈를 화면에 적을 값으로 바꾼다. 화면의 값이 이미 같은 자세를 뜻하면 그 숫자를 그대로 쓴다.
 * 다시 계산한 숫자는 끝자리가 달라서, 그대로 적으면 고정점 보정과 자동 기록이 새 편집으로 오해하고 실행 취소가 맴돈다.
 * `runtime`은 원고를 입히기 전의 모델이어야 한다.
 */
export function planCharacterPoseScreenState(
  runtime: CharacterPoseRuntimeSource,
  pose: CharacterPoseDocumentV3,
  screen: CharacterPoseScreenState,
  next: Pick<CharacterPoseScreenState, "poseId" | "bodyRotation">,
): CharacterPoseScreenPlan {
  // 조준한 팔의 손목은 입힐 때 저절로 돌아간다. 적힌 각도가 아니라 모델에 보이는 손과 견준다.
  const turnedHands = (["left", "right"] as const).filter((side) => canAutoOrientStudioVrmWrist(screen.bones, side)).map((side) => `${side}Hand`);
  const rotations: Partial<Record<string, Vec3>> = {};
  let samePose = screen.poseId === next.poseId;
  for (const [name, rotation] of Object.entries(characterPoseEulerBones(pose))) {
    const target = pose.bones[name];
    if (!target || !isStudioHumanoidBoneName(name) || !isCharacterPoseBodyBone(name)) continue;
    const goal = new Quaternion(...target);
    const entry = screen.bones[name];
    const authored = entry?.direction || turnedHands.includes(name) ? undefined : entry?.rotation;
    const shown = authored ? studioVrmControlQuaternion(name, authored) : runtime.humanoid.getNormalizedBoneNode(name)?.quaternion;
    const same = Boolean(shown && isSameStudioVrmRotation(shown, goal));
    rotations[name] = authored && same ? authored : rotation;
    if (!same) samePose = false;
  }
  // 자동 기록은 항목 순서까지 비교한다. 화면의 순서를 지키고, recipe가 소유하는 손가락은 보존하며, 원고에 없는 몸통 관절은 남기지 않는다.
  const names = new Set([...Object.keys(screen.bones), ...Object.keys(rotations)]);
  const bones = Object.fromEntries([...names].flatMap((name) => {
    if (!isCharacterPoseBodyBone(name)) return [[name, screen.bones[name as keyof PoseBoneMap]]];
    return rotations[name] ? [[name, { rotation: rotations[name] }]] : [];
  })) as PoseBoneMap;
  const yOffset = keepNumber(screen.yOffset, pose.root.position[1]);
  const root = [keepNumber(screen.root[0] ?? 0, pose.root.position[0]), 0, keepNumber(screen.root[2] ?? 0, pose.root.position[2])];
  const bodyRotation = keepTurn(screen.bodyRotation, next.bodyRotation);
  return {
    bones, rotations: rotations as Record<string, Vec3>, poseId: next.poseId, yOffset, root, bodyRotation,
    samePose: samePose && yOffset === screen.yOffset && root.every((value, axis) => value === screen.root[axis]) && bodyRotation === screen.bodyRotation,
  };
}
