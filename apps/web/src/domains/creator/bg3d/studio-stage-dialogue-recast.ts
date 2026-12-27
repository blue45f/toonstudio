import { MathUtils, Quaternion, Vector3 } from "three";

import type { StudioBg3dQuaternion as Rotation } from "./studio-bg3d-scene-document";
import { reflectStageBody } from "./studio-stage-body-reflection";
import { readStageDialogueStance, stageDialogueMirror } from "./studio-stage-dialogue-acting";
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
type Body = ReadonlyMap<string, Rotation>;
type Stance = { body: Body; mirror: boolean; flipped?: boolean };
const standing = STUDIO_STAGE_ACTING_POSE_PRESETS.find(p => p.id === "relaxed-stand");

function named(joints: Joints) {
  return new Map(joints.map(j => [j.name.toLowerCase().replace(/^mixamorig:/u, "mixamorig"), j] as const));
}

function motion(parent: Quaternion, joint: Frame, body: Body) {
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

function solve(source: Joints, from: Slots, target: Joints, to: Slots, body: Body, mirror: boolean) {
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
    if (!a || !b || !turn) return null;
    // 이전 배역의 소매 때문에 벌린 팔만 원위치로 돌린다. 손바닥 방향은 옷을 맞출 때도 바뀌지 않는다.
    const clearance = from.get("hips")?.armClearance?.dialogue;
    if (clearance && side === (mirror ? "right" : "left")) {
      const angle = MathUtils.degToRad(mirror ? clearance : -clearance);
      const undo = new Quaternion().setFromAxisAngle(new Vector3(0, 0, 1), angle);
      a.premultiply(undo);
      b.premultiply(undo);
    }
    if (!aimStageArm(changes, arm, elbow, hand, chest, basis, [
      lower.origin.clone().sub(upper.origin).applyQuaternion(a).toArray(),
      wrist.origin.clone().sub(lower.origin).applyQuaternion(b).toArray(),
      palm.forward.applyQuaternion(turn).toArray(), palm.palm.applyQuaternion(turn).toArray(),
    ])) return null;
  }

  // 양손을 바꾼 장면에서도 내린 팔 쪽에만 옷 두께를 반영한다.
  const fit = fitStageArms(target, to, "dialogue-explain", mirror ? reflected(to, changes) : changes);
  return mirror ? reflected(to, fit) : fit;
}

function matches(actual: Body, expected: Turns) {
  return expected.every(({ jointKey, rotation }) => {
    const turn = actual.get(jointKey);
    return turn && new Quaternion(...rotation).angleTo(new Quaternion(...turn)) < 1e-6;
  });
}

/** 교체 전 VRM을 다시 불러오지 않는다. 현재 팔과 손바닥 방향에서 8개 회전이 모두 재현돼야 한다. */
function restoredStance(source: Joints, from: Slots, saved: Body): Stance | null | undefined {
  const spine = stagePoseFrame(from.get("spine")), chest = stagePoseFrame(from.get("chest"));
  if (!spine || !chest) return;
  const waist = motion(new Quaternion(), spine, saved), torso = motion(new Quaternion(), chest, saved);
  if (!waist || !torso) return;
  const mirror = stageDialogueMirror(waist.toArray(), torso.toArray());
  if (mirror === undefined) return;

  const turns: Turns[number][] = [];
  for (const [slot, joint] of from) {
    if (slot !== "spine" && slot !== "chest" && !/(?:Arm|Hand)$/u.test(slot)) continue;
    const rotation = saved.get(joint.key);
    if (!rotation) return null;
    turns.push({ jointKey: joint.key, rotation });
  }
  if (turns.length !== 8) return null;
  // 편집기에서 반전했다면 비대칭 골격의 좌우 보정도 먼저 되돌리고 새 배역에서 다시 반전한다.
  for (const flipped of [false, true]) {
    const original = flipped ? reflected(from, turns) : turns;
    const body = new Map(original.map(({ jointKey, rotation }) => [jointKey, rotation]));
    const direction = flipped ? !mirror : mirror;
    const attempt = solve(source, from, source, from, body, direction);
    if (attempt && matches(body, attempt)) return { body, mirror: direction, flipped };
  }
  return null;
}

/** 두 사람의 대화에서 정한 팔꿈치·손목·손바닥 방향을 새 골격으로 옮긴다.
 * 시선과 손가락은 일반 교체 경로에 남긴다. 대화가 아니면 undefined, 관절을 잃을 위험이 있으면 null이다. */
export function recastStageDialoguePose(
  source: Joints, target: Joints, saved: Body,
): { before: Turns; after: Turns } | undefined | null {
  if (saved.size < 8) return;
  const from = resolveStageHumanoidJointMap(source);
  const stance: Stance | null | undefined = source.length === 65
    ? restoredStance(source, from, saved) : readStageDialogueStance(from, saved);
  if (!stance) return stance;
  const { body, mirror, flipped } = stance;
  const to = resolveStageHumanoidJointMap(target);
  const next = solve(source, from, target, to, body, mirror);
  if (!next) return null;
  const before = [...body].map(([jointKey, rotation]) => ({ jointKey, rotation }));
  const after = [...next];
  // 대화는 빈 자세 또는 서기에서 시작한다. 배역에 따라 허벅지만 저장하거나 무릎과 발목도 저장한다.
  const count = [...from].filter(([slot, joint]) => /(?:Leg|Foot)$/u.test(slot) && saved.has(joint.key)).length;
  if (count) {
    const base = legs(from, source);
    if (count !== base.length || !matches(saved, flipped ? reflected(from, base) : base)) return null;
    before.push(...base);
    after.push(...legs(to, target));
  }
  return flipped ? { before: reflected(from, before), after: reflected(to, after) } : { before, after };
}
