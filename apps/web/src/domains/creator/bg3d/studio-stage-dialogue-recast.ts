import { Quaternion } from "three";

import type { StudioBg3dQuaternion as Rotation } from "./studio-bg3d-scene-document";
import { reflectStageBody } from "./studio-stage-body-reflection";
import { readStageDialogueStance } from "./studio-stage-dialogue-acting";
import { stagePalmBasis } from "./studio-stage-illustrated-hands";
import { aimStageArm, appendStageTurn, fitStageArms, stagePoseFrame } from "./studio-stage-portrait-pose";
import {
  buildStagePoseJointOverrides, resolveStageHumanoidJointMap, STUDIO_STAGE_ACTING_POSE_PRESETS,
  type StageJointDescriptorLike,
} from "./studio-stage-pose-presets";

type Joints = readonly StageJointDescriptorLike[];
type Turns = ReturnType<typeof buildStagePoseJointOverrides>;
type Frame = NonNullable<ReturnType<typeof stagePoseFrame>>;
type Slots = ReturnType<typeof resolveStageHumanoidJointMap>;
const standing = STUDIO_STAGE_ACTING_POSE_PRESETS.find(p => p.id === "relaxed-stand");

function named(joints: Joints) {
  return new Map(joints.map(j => [j.name.toLowerCase().replace(/^mixamorig:/u, "mixamorig"), j] as const));
}

function motion(parent: Quaternion, joint: Frame, body: ReadonlyMap<string, Rotation>) {
  const turn = body.get(joint.key);
  return turn && parent.clone().multiply(joint.rotation).multiply(new Quaternion(...turn))
    .multiply(joint.rotation.clone().invert()).normalize();
}

function legs(slots: Slots, joints: Joints) {
  const keys = new Set([...slots].filter(([slot]) => /(?:Leg|Foot)$/u.test(slot)).map(([, joint]) => joint.key));
  return standing ? buildStagePoseJointOverrides(joints, standing).filter(turn => keys.has(turn.jointKey)) : [];
}

function reflected(slots: Slots, turns: Turns): Turns {
  return reflectStageBody(slots, turns.map(({ jointKey, rotation }) => ({ jointKey, rotationOffset: rotation })))
    .map(({ jointKey, rotationOffset }) => ({ jointKey, rotation: rotationOffset }));
}

/** 두 사람의 대화에서 정한 팔꿈치·손목·손바닥 방향을 새 골격으로 옮긴다.
 * 시선과 손가락은 일반 교체 경로에 남긴다. 대화가 아니면 undefined, 관절을 잃을 위험이 있으면 null이다. */
export function recastStageDialoguePose(
  source: Joints, target: Joints, saved: ReadonlyMap<string, Rotation>,
): { before: Turns; after: Turns } | undefined | null {
  const from = resolveStageHumanoidJointMap(source);
  const stance = readStageDialogueStance(from, saved);
  if (!stance) return stance;
  const { body, mirror } = stance;
  const to = resolveStageHumanoidJointMap(target);
  const original = named(source), next = named(target);
  const changes: Parameters<typeof appendStageTurn>[0] = [];
  let chest = new Quaternion();
  for (const slot of ["spine", "chest"] as const) {
    const joint = stagePoseFrame(from.get(slot)), mapped = stagePoseFrame(to.get(slot));
    if (!joint || !mapped) return null;
    const world = motion(chest, joint, body);
    if (!world) return null;
    appendStageTurn(changes, mapped, chest, world);
    chest = world;
  }

  for (const side of ["left", "right"] as const) {
    const upper = stagePoseFrame(from.get(`${side}UpperArm`)), lower = stagePoseFrame(from.get(`${side}LowerArm`));
    const wrist = stagePoseFrame(from.get(`${side}Hand`)), palm = stagePalmBasis(original, side, true);
    const arm = stagePoseFrame(to.get(`${side}UpperArm`)), elbow = stagePoseFrame(to.get(`${side}LowerArm`));
    const hand = stagePoseFrame(to.get(`${side}Hand`)), basis = stagePalmBasis(next, side, true);
    if (!upper || !lower || !wrist || !palm || !arm || !elbow || !hand || !basis) return null;
    if (upper.origin.distanceToSquared(lower.origin) < 1e-10 || lower.origin.distanceToSquared(wrist.origin) < 1e-10) return null;
    const a = motion(chest, upper, body), b = a && motion(a, lower, body), turn = b && motion(b, wrist, body);
    if (!a || !b || !turn || !aimStageArm(changes, arm, elbow, hand, chest, basis, [
      lower.origin.clone().sub(upper.origin).applyQuaternion(a).toArray(),
      wrist.origin.clone().sub(lower.origin).applyQuaternion(b).toArray(),
      palm.forward.applyQuaternion(turn).toArray(), palm.palm.applyQuaternion(turn).toArray(),
    ])) return null;
  }

  // 양손을 바꾼 장면에서도 내린 팔 쪽에만 옷 두께를 반영한다.
  const fit = fitStageArms(target, to, "dialogue-explain", mirror ? reflected(to, changes) : changes);
  const before = [...body].map(([jointKey, rotation]) => ({ jointKey, rotation }));
  const after = [...(mirror ? reflected(to, fit) : fit)];
  // 대화 연기는 서기에서 시작하거나 비어 있는 자세에 적용한다. 손대지 않은 기본 다리만 교체한다.
  const base = legs(from, source);
  if (base.some(({ jointKey }) => saved.has(jointKey))) {
    if (base.length !== 6 || !base.every(({ jointKey, rotation }) => {
      const actual = saved.get(jointKey);
      return actual && new Quaternion(...rotation).angleTo(new Quaternion(...actual)) < 1e-6;
    })) return null;
    before.push(...base);
    after.push(...legs(to, target));
  }
  return { before, after };
}
