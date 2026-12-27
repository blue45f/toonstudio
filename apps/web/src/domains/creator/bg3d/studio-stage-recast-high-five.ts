import type { Object3D } from "three";

import type { BgCustomModelInstance } from "../workspace/background-3d-model";
import { isWithinWorldBounds } from "./studio-bg3d-inference-math";
import { groundBgCustomModelPose } from "./studio-bg3d-pose-grounding";
import { highFiveShoulder } from "./studio-stage-high-five-shoulder";
import { planStagePairedPalms, stageHighFiveFingers, stagePalmRig, type StagePalmActor } from "./studio-stage-paired-palm";
import { recastStageActor } from "./studio-stage-recast-anchor";

type Model = BgCustomModelInstance;
type Turns = NonNullable<Model["pose"]>["joints"];

type Participant = { model: Model; root: Object3D; contentHash: string };

function participant({ model, root, contentHash }: Participant) {
  if (root.parent || model.locked || model.visible === false || model.parentId || model.linkedSourceId
    || model.animation || model.constraints || model.billboard || model.handGrip
    || model.rotation[0] !== 0 || model.rotation[2] !== 0 || !isWithinWorldBounds(model.position)
    || !model.pose?.enabled || model.pose.weight !== 1) return null;
  const rig = stagePalmRig(root);
  if (!rig) return null;
  const shoulder = highFiveShoulder(rig.joints, model.pose.joints);
  const hand = (["left", "right"] as const).find(side => rig[side].clavicle.key === shoulder?.key);
  if (!hand) return null;
  const free = rig[hand === "left" ? "right" : "left"];
  const keys = new Set(free.fingers.flat().map(joint => joint.key));
  const joints = model.pose.joints.filter(joint => keys.has(joint.jointKey));
  const freePose = joints.length ? { enabled: true, weight: 1, joints } : undefined;
  return { model, root, hand, free, contentHash, yaw: model.rotation[1] - rig.yaw, freePose };
}

function sameTurns(before: Turns, solved: Turns, epsilon: number) {
  if (before.length !== solved.length) return false;
  const saved = new Map(before.map(joint => [joint.jointKey, joint.rotationOffset]));
  return saved.size === before.length && solved.every(({ jointKey, rotationOffset }) => {
    const turn = saved.get(jointKey);
    return turn?.length === 4 && turn.every(Number.isFinite)
      && (rotationOffset.every((value, i) => Math.abs(value - turn[i]) < epsilon)
        || rotationOffset.every((value, i) => Math.abs(value + turn[i]) < epsilon));
  });
}

// 어깨의 방향만으로 손끝이나 시선의 수동 편집을 알 수 없다. 저장된 두 사람을 같은 조건으로 다시 풀어 대조한다.
function matches(before: Model, solved: Model) {
  if (!before.pose || !solved.pose
    || !before.position.every((value, i) => Math.abs(value - solved.position[i]) < 1e-7)) return false;
  const lift = before.pose.soleLift, expected = solved.pose.soleLift;
  const sameLift = lift === undefined ? expected === undefined
    : Number.isFinite(lift) && lift > 0 && expected !== undefined && Math.abs(lift - expected) < 1e-9;
  const difference = before.rotation[1] - solved.rotation[1];
  return sameLift && Math.abs(Math.atan2(Math.sin(difference), Math.cos(difference))) < 1e-7
    && sameTurns(before.pose.joints, solved.pose.joints, 1e-7);
}

/** 두 사람의 간격과 팔을 함께 맞춘다고 안내한 교체만 받는다. 맞대지 않은 손의 손가락은 일반 교체와 똑같이 옮긴다. */
export function recastStageHighFive(
  before: Participant & { name: string }, after: Participant & { name: string }, other: Participant,
) {
  try {
    const actor = before.model, partner = other.model;
    const a = participant(before), b = participant(other);
    if (!a || !b || actor.id === partner.id) return null;
    const center = [(actor.position[0] + partner.position[0]) / 2, (actor.position[2] + partner.position[2]) / 2] as const;
    const motion = actor.pose?.soleLift !== undefined || partner.pose?.soleLift !== undefined ? "jump" : undefined;
    const solve = (first: StagePalmActor, preferred?: "jump") => planStagePairedPalms([first, b], center, a.yaw, preferred);
    const previous = solve(a, motion);
    if (!previous || !matches(actor, previous[0]) || !matches(partner, previous[1])) return null;
    // 맞댈 손을 바꾸면 먼저 맞댄 손에 자동 벌림이 남는다. 15마디가 모두 일치할 때만 새 손뼈에서 다시 만든다.
    const spread = a.freePose && sameTurns(a.freePose.joints, stageHighFiveFingers(a.free), 1e-12);
    // 무릎을 꿇거나 뛰어오른 높이를 새 배역의 바닥으로 쓰지 않도록 다리를 편 뒤 같은 밑창 기준으로 교체한다.
    const standing = groundBgCustomModelPose(actor, { ...actor, pose: spread ? undefined : a.freePose }, before.root);
    const model = recastStageActor(standing, after.model, before.root, after.root, before.name, after.name);
    if (!model) return null;
    if (spread) {
      const rig = stagePalmRig(after.root);
      if (!rig) return null;
      const joints = stageHighFiveFingers(rig[a.hand === "left" ? "right" : "left"]);
      model.pose = { enabled: true, weight: 1, joints };
    }
    const next = { model, root: after.root, contentHash: after.contentHash, hand: a.hand };
    const pair = solve(next, motion) ?? (motion ? solve(next) : null);
    return pair?.every(item => isWithinWorldBounds(item.position)) ? pair : null;
  } catch {
    // 잘못된 원본이나 리그가 섞이면 두 사람을 한꺼번에 보존한다.
    return null;
  }
}
