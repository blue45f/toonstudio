import type { Object3D } from "three";

import type { BgCustomModelInstance } from "../workspace/background-3d-model";
import { isWithinWorldBounds } from "./studio-bg3d-inference-math";
import { highFiveShoulder } from "./studio-stage-high-five-shoulder";
import { planStagePairedPalms, stagePalmRig, type StagePalmActor } from "./studio-stage-paired-palm";
import { recastStageActor } from "./studio-stage-recast-anchor";

type Model = BgCustomModelInstance;

function participant(model: Model, root: Object3D) {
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
  return { model, root, hand, yaw: model.rotation[1] - rig.yaw, freePose: joints.length ? { ...model.pose, joints } : undefined };
}

// 어깨의 방향만으로 손끝이나 시선의 수동 편집을 알 수 없다. 저장된 두 사람을 같은 조건으로 다시 풀어 대조한다.
function matches(before: Model, solved: Model) {
  if (!before.pose || !solved.pose || before.pose.joints.length !== solved.pose.joints.length
    || !before.position.every((value, i) => Math.abs(value - solved.position[i]) < 1e-7)) return false;
  const difference = before.rotation[1] - solved.rotation[1];
  if (!(Math.abs(Math.atan2(Math.sin(difference), Math.cos(difference))) < 1e-7)) return false;
  const saved = new Map(before.pose.joints.map(joint => [joint.jointKey, joint.rotationOffset]));
  return solved.pose.joints.every(({ jointKey, rotationOffset }) => {
    const turn = saved.get(jointKey);
    return turn && (turn.every((value, i) => Math.abs(value - rotationOffset[i]) < 1e-7)
      || turn.every((value, i) => Math.abs(value + rotationOffset[i]) < 1e-7));
  });
}

/** 두 사람의 간격과 팔을 함께 맞춘다고 안내한 교체만 받는다. 맞대지 않은 손의 손가락은 일반 교체와 똑같이 옮긴다. */
export function recastStageHighFive(
  actor: Model, incoming: Model, from: Object3D, to: Object3D, fromName: string, toName: string,
  partner: Model, partnerRoot: Object3D,
) {
  try {
    const a = participant(actor, from), b = participant(partner, partnerRoot);
    if (!a || !b || actor.id === partner.id) return null;
    const center = [(actor.position[0] + partner.position[0]) / 2, (actor.position[2] + partner.position[2]) / 2] as const;
    const solve = (first: StagePalmActor) => planStagePairedPalms([first, b], center, a.yaw);
    const previous = solve(a);
    if (!previous || !matches(actor, previous[0]) || !matches(partner, previous[1])) return null;
    const model = recastStageActor({ ...actor, pose: a.freePose }, incoming, from, to, fromName, toName);
    if (!model) return null;
    const pair = solve({ model, root: to, hand: a.hand });
    return pair?.every(item => isWithinWorldBounds(item.position)) ? pair : null;
  } catch {
    // 잘못된 원본이나 리그가 섞이면 두 사람을 한꺼번에 보존한다.
    return null;
  }
}
