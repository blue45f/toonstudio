import { Quaternion, Vector3 } from "three";

import type { StudioBg3dJointPoseOverride } from "./studio-bg3d-scene-document-types";
import type { StageJointDescriptorLike } from "./studio-stage-pose-presets";

const up = new Vector3(0, 1, 0);
const forward = new Vector3(0, 0, 1);
const epsilon = 1e-6;

export const highFiveClavicleYaw = (side: number) => -side * 0.28;
export const highFivePalmYaw = (side: number) => -side * 0.065;
export const loweredHandDirection = (side: number) => new Vector3(0.09 * side, -1, 0.2);

type Joint = StageJointDescriptorLike & { readonly parentKey?: string | null };
type Side = "Left" | "Right";

function reflect(q: Quaternion) {
  return new Quaternion(q.x, -q.y, -q.z, q.w);
}

/** 손가락을 바꾸거나 원고를 다시 열어도 쇄골과 양손의 방향으로 자동 자세를 확인한다.
 * 이름만 같은 리그나 직접 고친 어깨에는 전신 포즈와 반전을 적용하지 않는다. */
export function highFiveShoulder(joints: readonly Joint[], turns: readonly StudioBg3dJointPoseOverride[]) {
  if (turns.length < 7) return null;
  const saved = new Map(turns.map(t => [t.jointKey, t.rotationOffset]));
  const named = new Map(joints.map(j => [j.name.replace(/^mixamorig:?/u, ""), j]));
  if (saved.size !== turns.length || named.size !== joints.length) return null;
  const left = named.get("LeftShoulder"), right = named.get("RightShoulder");
  if (!left || !right || saved.has(left.key) === saved.has(right.key)) return null;
  const active = saved.has(left.key) ? "Left" : "Right";
  const other = active === "Left" ? "Right" : "Left";
  const from = active === "Left" ? left : right, to = active === "Left" ? right : left;
  const a = named.get("LeftArm")?.restPosition, b = named.get("RightArm")?.restPosition;
  if (!a || !b || !(Math.hypot(a[0] - b[0], a[2] - b[2]) > epsilon)) return null;
  const front = new Quaternion().setFromAxisAngle(up, Math.atan2(a[2] - b[2], a[0] - b[0]));

  function motion(bone: Joint) {
    const rest = bone.restWorldRotation, offset = saved.get(bone.key);
    if (!rest || !offset || !(Math.abs(Math.hypot(...rest) - 1) < epsilon && Math.abs(Math.hypot(...offset) - 1) < epsilon)) return null;
    const frame = new Quaternion(...rest);
    return frame.clone().multiply(new Quaternion(...offset)).multiply(frame.invert());
  }
  function arm(side: Side) {
    let parent = named.get(side + "Shoulder");
    const rotation = new Quaternion();
    for (const part of ["Arm", "ForeArm", "Hand"]) {
      const joint = named.get(side + part);
      if (!joint || joint.parentKey !== parent?.key) return null;
      const delta = motion(joint);
      if (!delta) return null;
      rotation.multiply(delta);
      parent = joint;
    }
    return rotation;
  }
  const pivot = motion(from), raised = arm(active), down = arm(other);
  const destination = to.restWorldRotation;
  if (!pivot || !raised || !down || !destination || !(Math.abs(Math.hypot(...destination) - 1) < epsilon)) return null;
  raised.premultiply(pivot);
  function middle(side: Side, rotation: Quaternion) {
    const wrist = named.get(side + "Hand"), joint = named.get(side + "HandMiddle1");
    if (!wrist?.restPosition || !joint?.restPosition || joint.parentKey !== wrist.key) return null;
    return new Vector3(...joint.restPosition).sub(new Vector3(...wrist.restPosition))
      .normalize().applyQuaternion(rotation).applyQuaternion(front);
  }
  function matches(side: Side, lift: Quaternion, hand: Quaternion, rest: Quaternion) {
    const sign = side === "Left" ? 1 : -1;
    // 하이파이브에서 쇄골은 몸 앞쪽으로 일정하게 돌고, 키 차이에 따라 위아래로만 움직인다.
    const roll = front.clone().multiply(lift).multiply(front.clone().invert())
      .premultiply(new Quaternion().setFromAxisAngle(up, -highFiveClavicleYaw(sign)));
    if (Math.hypot(roll.x, roll.y) > epsilon) return false;
    const rise = 2 * Math.atan(roll.z / roll.w) * sign;
    if (!(rise >= -0.12 - epsilon && rise <= 0.32 + epsilon)) return false;
    const lowered = middle(side === "Left" ? "Right" : "Left", rest);
    const vertical = middle(side, hand);
    if (!lowered || !vertical || lowered.distanceTo(loweredHandDirection(-sign).normalize()) > epsilon
      || Math.abs(vertical.x) > epsilon || vertical.y < 0.9) return false;
    const index = named.get(side + "HandIndex1")?.restPosition, pinky = named.get(side + "HandPinky1")?.restPosition;
    if (!index || !pinky) return false;
    const across = new Vector3(...index).sub(new Vector3(...pinky)).applyQuaternion(hand).applyQuaternion(front);
    const normal = vertical.clone().cross(across).normalize().multiplyScalar(sign);
    return normal.dot(forward) > 0.9 && (Math.abs(normal.x) < epsilon || Math.abs(normal.x - Math.sin(highFivePalmYaw(sign))) < epsilon);
  }
  // 반전은 각 마디의 축을 보정해도 손목까지의 누적 회전을 그대로 반사한다.
  const mirrored = reflect(pivot);
  if (!matches(active, pivot, raised, down) && !matches(other, mirrored, reflect(raised), reflect(down))) return null;
  const frame = new Quaternion(...destination);
  const rotationOffset = frame.clone().invert().multiply(mirrored).multiply(frame).normalize().toArray();
  return { key: from.key, opposite: { jointKey: to.key, rotationOffset } };
}
