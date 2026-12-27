import { Euler, MathUtils, Quaternion, Vector3, type Object3D } from "three";

import type { StudioMannequinHandState } from "../scene-3d/studio-mannequin-ecorche-anatomy";
import type { StudioMannequinJointId } from "../scene-3d/studio-mannequin-model";
import type { StudioMannequinPose } from "../scene-3d/studio-mannequin-poses";
import { collectStudioBg3dThreeJoints } from "./studio-background-3d-rig";
import { normalizeStudioBg3dPoseLayer, type StudioBg3dPoseLayer } from "./studio-bg3d-scene-document";
import { STAGE_OPEN_HAND } from "./studio-stage-hand-values";
import { prepareIllustratedHand, stagePalmBasis, STAGE_FLAT_HAND, STAGE_VICTORY_HAND } from "./studio-stage-illustrated-hands";
import { aimStageArm, appendStageTurn, reachStageArm, stagePoseFrame } from "./studio-stage-portrait-pose";
import { STAGE_POINTING_HAND, STUDIO_STAGE_HAND_POSE_PRESETS } from "./studio-stage-proportion-ik-rig";

type Side = "left" | "right";
type Turns = Parameters<typeof appendStageTurn>[0];
type Source = { readonly pose: StudioMannequinPose; readonly hands: StudioMannequinHandState };
const digits = ["thumb", "index", "middle", "ring", "little"] as const;
const down = new Vector3(0, -1, 0);
const forward = new Vector3(0, 0, 1);
const fist = STUDIO_STAGE_HAND_POSE_PRESETS.find(item => item.id === "closed-fist")?.spec;
const open = [13, 9, 2, -5, -12] as const;

function validTriple(v: unknown, min = -Infinity, max = Infinity) {
  const valid = (n: unknown) => typeof n === "number" && Number.isFinite(n) && min <= n && n <= max;
  return Array.isArray(v) && v.length === 3 && valid(v[0]) && valid(v[1]) && valid(v[2]);
}

function validSource(source: Source) {
  if (!source) return false;
  const { pose, hands } = source;
  const limit = Math.PI + 1e-6;
  const record = (value: unknown) => !!value && typeof value === "object" && !Array.isArray(value);
  if (!record(pose?.joints) || !record(hands?.fingerPose)
    || Object.keys(hands.fingerPose).some(side => side !== "left" && side !== "right")
    || !validTriple(pose.pelvisOffset)) return false;
  for (const [name, rotation] of Object.entries(pose.joints)) {
    if (!/^(?:pelvis|spine|chest|neck|head|(?:left|right)(?:Shoulder|UpperArm|LowerArm|Hand|UpperLeg|LowerLeg|Foot))$/u.test(name)
      || !validTriple(rotation, -limit, limit)) return false;
  }
  const known = (name: string) => digits.some(digit => digit === name);
  for (const side of ["left", "right"] as const) {
    const curls = hands.fingerPose[side];
    const splay = hands[`${side}SplayDeg`];
    if (curls !== undefined && (!record(curls) || Object.entries(curls).some(([name, v]) =>
      !known(name) || !validTriple(v, 0, 100)))) return false;
    if (!record(splay) || Object.entries(splay).some(([name, v]) =>
      !known(name) || typeof v !== "number" || !Number.isFinite(v) || Math.abs(v) > 90)) return false;
  }
  return true;
}

function drawingRig(target: Object3D) {
  if (!target?.isObject3D) return null;
  const joints = collectStudioBg3dThreeJoints(target);
  const named = new Map(joints.map(j => [j.name.toLowerCase().replace(/^mixamorig:/u, "mixamorig"), j]));
  const crown = named.get("ts_headcrown") ?? named.get("ts_portraitcrown");
  if (joints.length !== 65 || named.size !== 65 || !crown || crown.parentKey !== named.get("mixamorighead")?.key
    || joints.some(j => j.skinIndex !== 0 || j.key !== j.canonicalKey || !j.restWorldRotation
      || !j.restWorldRotation.every(Number.isFinite) || !j.restPosition.every(Number.isFinite))) return null;
  function bone(name: string) {
    return named.get("mixamorig" + name);
  }
  function chain(...names: string[]) {
    return names.every((name, i) => {
      const joint = bone(name);
      if (!i || !joint) return !!joint;
      const parent = bone(names[i - 1]);
      return parent && joint.parentKey === parent.key
        && new Vector3(...joint.restPosition).distanceToSquared(new Vector3(...parent.restPosition)) > 1e-12;
    });
  }
  if (!chain("hips", "spine", "spine1", "spine2", "neck", "head")) return null;
  for (const side of ["left", "right"] as const) {
    if (!chain("spine2", side + "shoulder", side + "arm", side + "forearm", side + "hand")
      || !chain("hips", side + "upleg", side + "leg", side + "foot", side + "toebase", side + "toe_end")) return null;
    for (const digit of digits) {
      const prefix = side + "hand" + (digit === "little" ? "pinky" : digit);
      if (!chain(side + "hand", prefix + 1, prefix + 2, prefix + 3, prefix + 4)) return null;
    }
  }
  return { joints, named, bone, frame: (name: string) => stagePoseFrame(bone(name)) };
}
type Rig = NonNullable<ReturnType<typeof drawingRig>>;

function rotate(pose: StudioMannequinPose, id: StudioMannequinJointId, parent: Quaternion) {
  const [x, y, z] = pose.joints[id] ?? [0, 0, 0];
  return parent.clone().multiply(new Quaternion().setFromEuler(new Euler(x, y, z)));
}

// 좁은 인형의 옆선을 그대로 따라가면 손이 치마나 소매 안에 묻힌다.
// 늘어뜨린 팔에만 의상별 여유를 주고, 팔을 들거나 몸 앞으로 가져갈수록 보정을 줄인다.
function relaxArm(upper: Vector3, lower: Vector3, hand: Quaternion, sign: number, clearance: number) {
  const { smoothstep, degToRad } = MathUtils;
  const reach = upper.clone().add(lower);
  const outward = sign * reach.x;
  const hang = smoothstep(-upper.y, 0.55, 0.95) * smoothstep(-lower.y, 0, 0.76)
    * smoothstep(outward, -0.4, -0.04);
  if (!hang) return;
  const opening = Math.atan2(outward, -reach.y);
  const swing = hang * Math.max(0, degToRad(clearance + 6) - opening);
  const loose = hang * (1 - smoothstep(upper.angleTo(lower), 0, 0.3));
  // 팔꿈치를 조금 뒤로 빼고 손바닥은 허벅지 쪽을 향한다. 손목을 돌린 각도는 남긴다.
  upper.applyEuler(new Euler(0.05 * loose, 0, sign * (swing + 0.1 * loose)));
  lower.applyEuler(new Euler(-0.18 * loose, 0, sign * (swing - 0.1 * loose)));
  const inward = hang * (1 - smoothstep(hand.angleTo(new Quaternion()), 0.4, 1));
  hand.multiply(new Quaternion().setFromEuler(new Euler(-0.17 * loose, -sign * 1.31 * inward, 0)));
}

// 앉아서 손을 무릎 쪽으로 내렸을 때만, 치마 위로 손목이 나올 만큼 팔꿈치를 접는다.
// 높이는 골반 기준으로 재고 팔의 길이와 손목의 방향은 그대로 둔다.
function clearLap(rig: Rig, pose: StudioMannequinPose, side: Side, upper: Vector3, lower: Vector3) {
  const rise = rig.bone(side + "hand")?.lapContact?.[0];
  if (!rise || lower.z <= 0.6 || upper.z <= 0.1) return;
  const leg = rotate(pose, `${side}UpperLeg`, new Quaternion());
  const calf = rotate(pose, `${side}LowerLeg`, leg);
  const { smoothstep } = MathUtils;
  const seated = smoothstep(down.clone().applyQuaternion(leg).z, 0.7, 0.95)
    * smoothstep(-down.clone().applyQuaternion(calf).y, 0.65, 0.95)
    * smoothstep(upper.z, 0.1, 0.4) * smoothstep(lower.z, 0.6, 0.9);
  if (!seated) return;
  const thigh = rig.frame(side + "upleg"), knee = rig.frame(side + "leg");
  const waist = rig.frame("spine"), torso = rig.frame("spine2"), shoulder = rig.frame(side + "shoulder");
  const arm = rig.frame(side + "arm"), elbow = rig.frame(side + "forearm"), hand = rig.frame(side + "hand");
  if (!thigh || !knee || !waist || !torso || !shoulder || !arm || !elbow || !hand) return;
  const spine = rotate(pose, "spine", new Quaternion());
  const chest = rotate(pose, "chest", spine);
  const clavicle = rotate(pose, `${side}Shoulder`, chest);
  const base = waist.origin.clone().sub(thigh.origin)
    .add(torso.origin.clone().sub(waist.origin).applyQuaternion(spine))
    .add(shoulder.origin.clone().sub(torso.origin).applyQuaternion(chest))
    .add(arm.origin.clone().sub(shoulder.origin).applyQuaternion(clavicle));
  const a = arm.origin.distanceTo(elbow.origin), b = elbow.origin.distanceTo(hand.origin);
  const wrist = upper.clone().multiplyScalar(a).addScaledVector(lower, b).applyQuaternion(clavicle);
  const lift = rise * thigh.origin.distanceTo(knee.origin) - base.y - wrist.y;
  if (lift <= 0) return;
  wrist.y += lift * seated;
  const pole = upper.clone();
  pole.x += (side === "left" ? 1 : -1) * Math.min(0.12, lift * seated / (a + b));
  const result = reachStageArm(new Vector3(), wrist.applyQuaternion(clavicle.invert()), a, b, pole);
  if (result) {
    upper.fromArray(result[0]).normalize();
    lower.fromArray(result[1]).normalize();
  }
}

// 인형은 팔과 손끝이 -Y, 손바닥은 +Z다. 배역의 A자·T자 기준에서 같은 방향을 다시 푼다.
function arm(changes: Turns, rig: Rig, pose: StudioMannequinPose, side: Side, chest: Quaternion) {
  const shoulder = rig.frame(side + "shoulder"), upper = rig.frame(side + "arm");
  const lower = rig.frame(side + "forearm"), wrist = rig.frame(side + "hand");
  const basis = stagePalmBasis(rig.named, side);
  if (!shoulder || !upper || !lower || !wrist || !basis) return false;
  const clavicle = rotate(pose, `${side}Shoulder`, chest);
  const arm = rotate(pose, `${side}UpperArm`, new Quaternion());
  const forearm = rotate(pose, `${side}LowerArm`, arm);
  const hand = rotate(pose, `${side}Hand`, forearm);
  const elbowGoal = down.clone().applyQuaternion(arm);
  const wristGoal = down.clone().applyQuaternion(forearm);
  const fit = rig.bone("hips")?.armClearance?.stand ?? [6, 6];
  // T자 기준에서는 양팔의 초기 각도가 달라도 같은 폭의 옷자락을 피한다.
  const clearance = rig.named.has("ts_headcrown") ? Math.max(...fit) + 1 : fit[side === "left" ? 0 : 1];
  relaxArm(elbowGoal, wristGoal, hand, side === "left" ? 1 : -1, clearance);
  clearLap(rig, pose, side, elbowGoal, wristGoal);
  appendStageTurn(changes, shoulder, chest, clavicle);
  hand.premultiply(clavicle);
  return aimStageArm(changes, upper, lower, wrist, clavicle, basis, [
    elbowGoal.applyQuaternion(clavicle).toArray(), wristGoal.applyQuaternion(clavicle).toArray(),
    down.clone().applyQuaternion(hand).toArray(), forward.clone().applyQuaternion(hand).toArray(),
  ]);
}

function leg(changes: Turns, rig: Rig, pose: StudioMannequinPose, side: Side, hips: Quaternion) {
  const thigh = rig.frame(side + "upleg"), knee = rig.frame(side + "leg"), foot = rig.frame(side + "foot");
  if (!thigh || !knee || !foot) return false;
  const upper = rotate(pose, `${side}UpperLeg`, hips);
  const lower = rotate(pose, `${side}LowerLeg`, upper);
  const ankle = rotate(pose, `${side}Foot`, lower);
  const align = (v: Vector3) => new Quaternion().setFromUnitVectors(v.normalize(), down);
  const femur = upper.multiply(align(knee.origin.clone().sub(thigh.origin)));
  const shin = lower.multiply(align(foot.origin.clone().sub(knee.origin)));
  appendStageTurn(changes, thigh, hips, femur);
  appendStageTurn(changes, knee, femur, shin);
  appendStageTurn(changes, foot, shin, ankle);
  return true;
}

function fingers(rig: Rig, hands: StudioMannequinHandState, side: Side) {
  const pose = prepareIllustratedHand(rig.joints, side, true);
  const basis = stagePalmBasis(rig.named, side);
  if (!pose || !basis || !fist) return null;
  const splay = hands[`${side}SplayDeg`];
  const curls = hands.fingerPose[side];
  const finger = (digit: typeof digits[number]) => curls?.[digit] ?? [0, 0, 0] as const;
  const matches = (values: readonly number[], spread?: readonly number[]) => digits.every((digit, i) =>
    finger(digit).every(v => v === values[i]) && (splay[digit] ?? 0) === (spread?.[i] ?? 0));
  if (matches([100, 0, 0, 100, 100], [0, 15, -6, 0, 0])) return pose(STAGE_VICTORY_HAND);
  if (matches([100, 0, 100, 100, 100])) return pose(STAGE_POINTING_HAND);
  if (matches([0, 0, 0, 0, 0], [4, 9, 2, -5, -12])) return pose(STAGE_FLAT_HAND);
  if (matches([0, 0, 0, 0, 0], open)) return pose(STAGE_OPEN_HAND);
  // 임의로 편집한 손가락은 주먹까지의 각 마디 회전을 독립적으로 보간한다.
  const closed = new Map(pose(fist).map(turn => [turn.jointKey, turn.rotation]));
  const turns: Turns = [];
  for (const digit of digits) {
    const prefix = side + "hand" + (digit === "little" ? "pinky" : digit);
    for (const [index, bend] of finger(digit).entries()) {
      const joint = rig.frame(prefix + (index + 1));
      const rotation = joint && closed.get(joint.key);
      if (!joint || !rotation) return null;
      const offset = new Quaternion().slerp(new Quaternion(...rotation), bend / 100);
      const spread = splay[digit] ?? 0;
      if (index === 0 && spread) {
        const axis = basis.splayAxis.clone().applyQuaternion(joint.rotation.clone().invert());
        offset.premultiply(new Quaternion().setFromAxisAngle(axis, MathUtils.degToRad(spread)));
      }
      turns.push({ jointKey: joint.key, rotation: offset.normalize().toArray() });
    }
  }
  return turns;
}

/** 검증된 내장 배역의 기준 관절만 읽는다. 신장, 골반 이동과 두 인물의 배치는 장면에서 한 번 적용한다. */
export function transferDrawingPose(source: Source, target: Object3D): StudioBg3dPoseLayer | null {
  if (!validSource(source)) return null;
  const rig = drawingRig(target);
  if (!rig) return null;
  const { pose, hands } = source;
  const turns: Turns = [];
  let parent = new Quaternion(), hips = parent, chest = parent;
  for (const id of ["pelvis", "spine", "chest", "neck", "head"] as const) {
    const frame = rig.frame(id === "pelvis" ? "hips" : id === "chest" ? "spine2" : id);
    if (!frame) return null;
    const next = rotate(pose, id, parent);
    appendStageTurn(turns, frame, parent, next);
    if (id === "pelvis") hips = next;
    if (id === "chest") chest = next;
    parent = next;
  }
  const joints: StudioBg3dPoseLayer["joints"][number][] = [];
  for (const side of ["left", "right"] as const) {
    if (!arm(turns, rig, pose, side, chest) || !leg(turns, rig, pose, side, hips)) return null;
    const fingerTurns = fingers(rig, hands, side);
    if (fingerTurns?.length !== 15) return null;
    for (const { jointKey, rotation } of fingerTurns) joints.push({ jointKey, rotationOffset: rotation });
  }
  for (const { jointKey, rotation } of turns) joints.push({ jointKey, rotationOffset: rotation });
  const result = normalizeStudioBg3dPoseLayer({ enabled: true, weight: 1, joints });
  return result?.joints.length === joints.length ? result : null;
}
