import { Matrix4, Quaternion, Vector3 } from "three";

import {
  normalizeStudioBg3dPoseLayer, type StudioBg3dJointPoseOverride, type StudioBg3dQuaternion,
} from "./studio-bg3d-scene-document";
import { prepareNumberedHand, stagePalmBasis } from "./studio-stage-illustrated-hands";
import { appendStageTurn, stagePoseFrame } from "./studio-stage-portrait-pose";
import { resolveStageHumanoidJointMap, type StageJointDescriptorLike } from "./studio-stage-pose-presets";

type Joint = StageJointDescriptorLike;
type Side = "left" | "right";
type Slots = ReadonlyMap<string, Joint>;
const sides = ["left", "right"] as const;
const digits = ["Thumb", "Index", "Middle", "Ring", "Little"] as const;

function jointName(joint: Joint) {
  return joint.name.trim().toLowerCase().replace(/^mixamorig[:_.-]*/u, "")
    .replace(/^j_bip_c_/u, "").replace(/^j_bip_l_/u, "left").replace(/^j_bip_r_/u, "right");
}

// 같은 본을 여러 스킨이 쓸 때는 원고에 대표 키 하나만 남긴다. 서로 다른 동명 본은 추측하지 않는다.
function motionSlots(joints: readonly Joint[]) {
  const named = new Map<string, Joint | null>();
  for (const joint of joints) {
    if (!joint.key || ("canonicalKey" in joint && joint.canonicalKey !== joint.key)) continue;
    const name = jointName(joint);
    if (/(?:twist|helper|_end$|^j_(?:sec|roll|aim|adj)_)/u.test(name)) continue;
    named.set(name, named.has(name) ? null : joint);
  }
  const primary = [...named.values()].filter((joint): joint is Joint => !!joint);
  const slots = new Map<string, Joint>(resolveStageHumanoidJointMap(primary));
  const put = (id: string, joint?: Joint | null) => {
    if (joint) slots.set(id, joint);
  };
  const spine = named.get("spine"), middle = named.get("spine1"), upper = named.get("spine2");
  if (spine && middle && upper && middle.parentKey === spine.key && upper.parentKey === middle.key) {
    slots.set("spine", spine).set("chest", middle).set("upperChest", upper);
  } else {
    if (slots.get("chest") === named.get("upperchest")) slots.delete("chest");
    put("chest", named.get("chest"));
    put("upperChest", named.get("upperchest"));
  }
  for (const side of sides) {
    put(side + "Shoulder", named.get(side + "shoulder"));
    put(side + "Toes", named.get(side + "toes") ?? named.get(side + "toebase"));
    const numbered = prepareNumberedHand(primary, side);
    for (const [index, digit] of digits.entries()) {
      const parts = digit === "Thumb" ? ["Metacarpal", "Proximal", "Distal"] : ["Proximal", "Intermediate", "Distal"];
      for (const [i, part] of parts.entries()) {
        const id = side + digit + part;
        const suffix = (digit === "Little" ? "pinky" : digit.toLowerCase()) + (i + 1);
        const number = "handlora_bip01_" + side[0] + "_finger" + index + (i || "");
        put(id, named.get(id.toLowerCase()) ?? named.get(side + "hand" + suffix) ?? named.get(side + suffix)
          ?? named.get(side + digit.toLowerCase() + (i + 1)) ?? (numbered ? named.get(number) : null));
      }
    }
  }
  return slots;
}

function direction(start?: Joint, end?: Joint) {
  if (!start?.restPosition || !end?.restPosition) return null;
  const axis = new Vector3(...end.restPosition).sub(new Vector3(...start.restPosition));
  return Number.isFinite(axis.lengthSq()) && axis.lengthSq() > 1e-12 ? axis.normalize() : null;
}

// VRMA는 정면이 +Z, 왼팔이 +X다. 장면에서 돌려 둔 배역 전체의 회전은 이미 기준 좌표에서 빠져 있다.
function modelToHumanoid(slots: Slots) {
  for (const part of ["UpperArm", "UpperLeg"]) {
    const across = direction(slots.get("right" + part), slots.get("left" + part));
    if (across && Math.hypot(across.x, across.z) > 1e-6) {
      return new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), Math.atan2(across.z, across.x));
    }
  }
  return new Quaternion();
}

function palmToHumanoid(slots: Slots, side: Side, outward: Vector3) {
  const named = new Map<string, Joint>();
  for (const [suffix, slot] of [
    ["", "Hand"], ["index1", "IndexProximal"], ["middle1", "MiddleProximal"], ["pinky1", "LittleProximal"],
  ]) {
    const joint = slots.get(side + slot);
    if (joint) named.set("mixamorig" + side + "hand" + suffix, joint);
  }
  const palm = stagePalmBasis(named, side, true);
  if (!palm) return null;
  const frame = (x: Vector3, y: Vector3) =>
    new Quaternion().setFromRotationMatrix(new Matrix4().makeBasis(x, y, new Vector3().crossVectors(x, y)));
  return frame(outward, new Vector3(0, -1, 0)).multiply(frame(palm.forward, palm.palm).invert()).normalize();
}

/** 선택한 순간의 회전만 옮긴다. 해당 시점에 트랙이 없거나 기준축을 알 수 없는 관절은 편집하지 않는다. */
export function buildStageMotionPose(
  joints: readonly StageJointDescriptorLike[], sample: ReadonlyMap<string, StudioBg3dQuaternion>,
): StudioBg3dJointPoseOverride[] {
  const slots = motionSlots(joints);
  const basis = modelToHumanoid(slots);
  const turns: Parameters<typeof appendStageTurn>[0] = [];
  const seen = new Set<string>();
  function turn(id: string, parent = basis, current = basis) {
    const joint = slots.get(id), value = sample.get(id);
    if (!joint || seen.has(joint.key) || !value || value.length !== 4 || !value.every(Number.isFinite)) return;
    const frame = stagePoseFrame(joint);
    const rotation = new Quaternion(...value);
    if (!frame || !Number.isFinite(rotation.lengthSq()) || rotation.lengthSq() < 1e-12) return;
    // 기준 자세에서 모델 축을 T자 축으로 맞춘 뒤, 부모의 보정을 빼야 각 마디가 한 번씩만 회전한다.
    appendStageTurn(turns, frame, parent, rotation.normalize().multiply(current));
    seen.add(frame.key);
  }
  function align(start: string, end: string, goal: Vector3, fallback: Quaternion) {
    const axis = direction(slots.get(start), slots.get(end));
    if (!axis) return fallback;
    return new Quaternion().setFromUnitVectors(axis.applyQuaternion(basis), goal).multiply(basis);
  }
  for (const id of ["hips", "spine", "chest", "upperChest", "neck", "head"]) turn(id);
  for (const side of sides) {
    const outward = new Vector3(side === "left" ? 1 : -1, 0, 0);
    const down = new Vector3(0, -1, 0);
    const arm = align(side + "UpperArm", side + "LowerArm", outward, basis);
    const forearm = align(side + "LowerArm", side + "Hand", outward, arm);
    const hand = palmToHumanoid(slots, side, outward) ?? forearm;
    turn(side + "Shoulder");
    turn(side + "UpperArm", basis, arm);
    turn(side + "LowerArm", arm, forearm);
    turn(side + "Hand", forearm, hand);
    for (const digit of digits) {
      for (const part of ["Metacarpal", "Proximal", "Intermediate", "Distal"]) turn(side + digit + part, hand, hand);
    }
    const thigh = align(side + "UpperLeg", side + "LowerLeg", down, basis);
    const shin = align(side + "LowerLeg", side + "Foot", down, thigh);
    turn(side + "UpperLeg", basis, thigh);
    turn(side + "LowerLeg", thigh, shin);
    turn(side + "Foot", shin, basis);
    turn(side + "Toes");
  }
  const offsets = turns.map(({ jointKey, rotation }) => ({ jointKey, rotationOffset: rotation }));
  const pose = normalizeStudioBg3dPoseLayer({ enabled: true, weight: 1, joints: offsets });
  return pose?.joints.length === offsets.length ? [...pose.joints] : [];
}
