import { Quaternion, Vector3 } from "three";

import type { StudioBg3dJointPoseOverride } from "./studio-bg3d-scene-document-types";
import type { StageHumanoidBoneSlot, StageJointDescriptorLike } from "./studio-stage-pose-presets";

type Joint = StageJointDescriptorLike;
type Turn = StudioBg3dJointPoseOverride;
type Link = { source: Joint; target: Joint; motion: Quaternion; targetFrame: Quaternion };

function frame(joint: Joint) {
  const basis = joint.restWorldRotation;
  if (basis?.length !== 4 || !basis.every(Number.isFinite)) return null;
  const rotation = new Quaternion(...basis);
  return Number.isFinite(rotation.lengthSq()) && rotation.lengthSq() > 1e-12 ? rotation.normalize() : null;
}

function direction(from: Joint, to: Joint) {
  if (!from.restPosition || !to.restPosition) return null;
  const delta = new Vector3(...to.restPosition).sub(new Vector3(...from.restPosition));
  return Number.isFinite(delta.lengthSq()) && delta.lengthSq() > 1e-12 ? delta.normalize() : null;
}

/** 반대편 뼈의 기본 방향을 원래 뼈의 거울상에 맞춘다. 길이와 관절 위치는 각자의 것을 쓴다. */
function alignment(a: Link, b: Link) {
  const source = direction(a.source, b.source), target = direction(a.target, b.target);
  if (!source || !target) return null;
  source.x *= -1;
  return target.dot(source) > 0 ? new Quaternion().setFromUnitVectors(target, source) : null;
}

function alignLimb(links: readonly Link[]) {
  if (links.length !== 3) return;
  const [upper, lower, end] = links;
  // 손목·발목까지의 누적 회전은 보정 전후에 같다. 기본 자세에는 좌우 골격의 비대칭을 그대로 둔다.
  const total = upper.motion.clone().multiply(lower.motion).multiply(end.motion);
  if (Math.hypot(total.x, total.y, total.z) < 1e-6) return;
  const a = alignment(upper, lower), b = alignment(lower, end);
  if (!a || !b) return;
  // 위 마디에 더한 보정은 다음 마디에서 상쇄하므로 손목과 신발의 방향에는 영향을 주지 않는다.
  upper.motion.multiply(a);
  lower.motion.premultiply(a.invert()).multiply(b);
  end.motion.premultiply(b.invert());
}

/** 각 관절의 회전 오프셋을 모델 기준으로 옮겨 X축을 반사한 후 반대편의 기준축으로 돌려놓는다. */
export function reflectStageBody(
  slots: ReadonlyMap<StageHumanoidBoneSlot, Joint>, pose: readonly Turn[],
) {
  const saved = new Map(pose.map(turn => [turn.jointKey, turn]));
  const result = new Map<string, Turn>();
  function chain(source: readonly StageHumanoidBoneSlot[], target: readonly StageHumanoidBoneSlot[]) {
    const links: Link[] = [];
    for (const [index, slot] of source.entries()) {
      const from = slots.get(slot), to = slots.get(target[index]);
      if (!from || !to) continue;
      const turn = saved.get(from.key);
      if (!turn) continue;
      const src = frame(from), dst = frame(to);
      if (!src || !dst || !(Math.abs(Math.hypot(...turn.rotationOffset) - 1) < 1e-6)) {
        // 기준축을 제공하지 않는 리그에서는 로컬 회전만 반전한다.
        const [x, y, z, w] = turn.rotationOffset;
        result.set(from.key, { jointKey: to.key, rotationOffset: [x, -y, -z, w] });
        continue;
      }
      const motion = src.clone().multiply(new Quaternion(...turn.rotationOffset)).multiply(src.invert());
      motion.y *= -1;
      motion.z *= -1;
      links.push({ source: from, target: to, motion, targetFrame: dst });
    }
    if (source.length === 3) alignLimb(links);
    for (const { source: from, target: to, motion, targetFrame } of links) {
      const local = targetFrame.clone().invert().multiply(motion).multiply(targetFrame).normalize();
      result.set(from.key, { jointKey: to.key, rotationOffset: local.toArray() });
    }
  }
  const trunk = ["hips", "spine", "chest", "neck", "head"] as const;
  chain(trunk, trunk);
  for (const side of ["left", "right"] as const) {
    const other = side === "left" ? "right" : "left";
    chain([`${side}UpperLeg`, `${side}LowerLeg`, `${side}Foot`], [`${other}UpperLeg`, `${other}LowerLeg`, `${other}Foot`]);
    chain([`${side}UpperArm`, `${side}LowerArm`, `${side}Hand`], [`${other}UpperArm`, `${other}LowerArm`, `${other}Hand`]);
  }
  return pose.map(turn => result.get(turn.jointKey) ?? turn);
}
