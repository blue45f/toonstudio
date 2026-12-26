import { Euler, Quaternion, Vector3, type Object3D } from "three";

import type { DrawingPalmContact } from "../scene-3d/studio-mannequin-stage-descriptor";
import type { BgCustomModelInstance } from "../workspace/background-3d-model";
import { solveTwoBoneTarget } from "../workspace/rig-two-bone-ik";
import { normalizeStudioBg3dPoseLayer, type StudioBg3dPoseLayer } from "./studio-bg3d-scene-document";
import { aimStageBone, stagePalmRig, writeStageArmOffset } from "./studio-stage-paired-palm";
import { palmSurfaceOverlap } from "./studio-stage-palm-overlap";

type Model = BgCustomModelInstance;
type Rig = NonNullable<ReturnType<typeof stagePalmRig>>;
type Side = DrawingPalmContact["side"];

function currentArm(rig: Rig, side: Side) {
  const prefix = side === "left" ? "Left" : "Right";
  const point = (bone: string) => rig.bone(prefix + bone).getWorldPosition(new Vector3()).applyQuaternion(rig.faceFront);
  const turn = (bone: string, rest: Quaternion) => rig.faceFront.clone()
    .multiply(rig.bone(prefix + bone).getWorldQuaternion(new Quaternion())).multiply(rest.clone().invert());
  const arm = rig[side];
  const shoulder = point("Arm"), wrist = point("Hand");
  const hand = turn("Hand", arm.wrist.world);
  const fingers = point("HandMiddle1").sub(wrist);
  return {
    shoulder, wrist, hand, fingers,
    elbow: point("ForeArm"), collar: point("Shoulder"),
    clavicle: turn("Shoulder", arm.clavicle.world),
    upper: turn("Arm", arm.shoulder.world), lower: turn("ForeArm", arm.elbow.world),
  };
}

type Arm = ReturnType<typeof currentArm>;

/** 손가락의 벌림과 굽힘을 유지하며, 손끝만 먼저 닿지 않도록 실제 피부의 지지면을 찾는다. */
function palmProfile(rig: Rig, side: Side, arm: Arm, normal: Vector3) {
  const lift = arm.fingers.length() * 0.68;
  const rise = arm.fingers.clone().addScaledVector(normal, -normal.dot(arm.fingers)).normalize();
  if (rise.lengthSq() < 0.5 || !(lift > 0)) return null;
  const axis = new Vector3().crossVectors(rise, normal);
  const center = arm.wrist.clone().addScaledVector(arm.fingers, 0.68);
  const point = new Vector3();
  const samples = rig.vertices[side].map(i => {
    rig.skin.getVertexPosition(i, point).applyMatrix4(rig.skin.matrixWorld).applyQuaternion(rig.faceFront).sub(center);
    return { along: point.dot(rise), depth: point.dot(normal) };
  });
  let cost = Infinity, tilt = 0, front = 0;
  for (let step = -25; step <= 15; step++) {
    const angle = step * 0.02;
    const s = Math.sin(angle), c = Math.cos(angle);
    let peak = -Infinity;
    for (const { along, depth } of samples) peak = Math.max(peak, along * s + depth * c);
    const penalty = peak + lift * angle * angle * 0.28;
    if (penalty < cost) { cost = penalty; tilt = angle; front = peak; }
  }
  const change = new Quaternion().setFromAxisAngle(axis, tilt);
  const offset = arm.fingers.clone().multiplyScalar(0.68).applyQuaternion(change).addScaledVector(normal, front);
  return { offset, hand: arm.hand.clone().premultiply(change) };
}

export interface DrawingContactActor {
  readonly model: Model;
  readonly root: Object3D;
  readonly point: Vector3;
  readonly normal: Vector3;
  readonly side: Side;
}

function readContact({ root, model, side, point, normal }: DrawingContactActor) {
  if (!model.pose?.enabled || model.pose.weight !== 1 || model.scale.some(n => n !== model.scale[0] || !(n > 0))
    || model.rotation[0] || model.rotation[2] || Math.abs(normal.y) > 0.65) return null;
  const rig = stagePalmRig(root);
  if (!rig) return null;
  const pose = model.pose;
  rig.apply(pose);
  const arm = currentArm(rig, side);
  const scale = model.scale[0];
  const position = new Vector3(...model.position);
  const local = rig.faceFront.clone().multiply(new Quaternion().setFromEuler(new Euler(...model.rotation)).invert());
  const toLocal = (world: Vector3) => world.clone().sub(position).applyQuaternion(local).divideScalar(scale);
  if (arm.fingers.y <= 0 || toLocal(point).distanceTo(arm.wrist) > rig[side].reach * 1.45) return null;
  const front = normal.clone().applyQuaternion(local);
  const surface = palmProfile(rig, side, arm, front);
  if (!surface) return null;
  return { model, pose, rig, arm, scale, side, surface, front, local, toLocal };
}

type Contact = NonNullable<ReturnType<typeof readContact>>;

function solveReach(actor: Contact, point: Vector3, spacing: number) {
  const { arm, scale, rig, side } = actor;
  const bones = rig[side];
  const wrist = actor.toLocal(point).sub(actor.surface.offset).addScaledVector(actor.front, -spacing / scale);
  const from = arm.shoulder.clone().sub(arm.collar);
  const towards = wrist.clone().sub(arm.collar);
  const next = arm.shoulder.clone();
  const change = new Quaternion();
  const swing = new Quaternion().setFromUnitVectors(from.clone().normalize(), towards.normalize());
  // 손이 닿지 않을 때만 쇄골을 자연스러운 범위 안에서 먼저 들어 준다.
  for (let i = 0; i < 29 && next.distanceTo(wrist) > bones.reach * 0.978; i++) {
    change.rotateTowards(swing, 0.022);
    next.copy(from).applyQuaternion(change).add(arm.collar);
  }
  if (next.distanceTo(wrist) > bones.reach * 0.986 || wrist.y < next.y - bones.reach * 0.06) return null;
  return { next, wrist, change };
}

type Reach = NonNullable<ReturnType<typeof solveReach>>;

function aimContact({ rig, side, pose, arm, surface }: Contact, { next, wrist, change }: Reach) {
  const bones = rig[side];
  const joint = solveTwoBoneTarget(next, arm.elbow, arm.wrist, wrist, arm.elbow, [bones.upper.length(), bones.lower.length()]);
  if (!joint?.reachable || joint.clamped) return null;
  const upper = aimStageBone(arm.upper, bones.upper, joint.elbow.clone().sub(next));
  const lower = aimStageBone(arm.lower, bones.lower, wrist.clone().sub(joint.elbow));
  const offsets: StudioBg3dPoseLayer["joints"][number][] = [];
  const chest = arm.clavicle.clone();
  const collar = pose.joints.find(entry => entry.jointKey === bones.clavicle.key);
  if (!collar) return null;
  chest.multiply(bones.clavicle.world).multiply(new Quaternion(...collar.rotationOffset).invert())
    .multiply(bones.clavicle.world.clone().invert());
  const clavicle = arm.clavicle.clone().premultiply(change);
  writeStageArmOffset(offsets, bones.clavicle, chest, clavicle);
  writeStageArmOffset(offsets, bones.shoulder, clavicle, upper);
  writeStageArmOffset(offsets, bones.elbow, upper, lower);
  writeStageArmOffset(offsets, bones.wrist, lower, surface.hand);
  const joints = pose.joints.map(entry => offsets.find(offset => offset.jointKey === entry.jointKey) ?? entry);
  return normalizeStudioBg3dPoseLayer({ ...pose, joints });
}

function skinDepth(actor: Contact, pose: StudioBg3dPoseLayer, point: Vector3, across: Vector3, rise: Vector3) {
  const { rig, side, scale, front, local } = actor;
  rig.apply(pose);
  const x = across.clone().applyQuaternion(local);
  const y = rise.clone().applyQuaternion(local);
  const origin = actor.toLocal(point);
  const vertices = rig.vertices[side];
  const points: Vector3[] = [];
  const p = new Vector3();
  for (let i = 0; i < vertices.length; i++) {
    rig.skin.getVertexPosition(vertices[i], p).applyMatrix4(rig.skin.matrixWorld)
      .applyQuaternion(rig.faceFront).sub(origin).multiplyScalar(scale);
    points.push(new Vector3(p.dot(x), p.dot(y), p.dot(front)));
  }
  return { points, faces: rig.vertices.faces[side] };
}

function meetingPoses(a: Contact, b: Contact, point: Vector3, spacing: number) {
  const first = solveReach(a, point, spacing);
  if (!first) return null;
  const second = solveReach(b, point, spacing);
  if (!second) return null;
  const left = aimContact(a, first), right = aimContact(b, second);
  if (!left || !right || left.joints.length !== a.pose.joints.length || right.joints.length !== b.pose.joints.length) return null;
  return { left, right };
}

/** 양쪽이 닿는 가장 높은 위치를 찾는다. 두 인물의 키와 발 위치, 반대편 팔과 표정은 건드리지 않는다. */
export function matchDrawingPalms(first: DrawingContactActor, second: DrawingContactActor) {
  if (first.side === second.side || first.point.distanceTo(second.point) > 0.002
    || first.normal.dot(second.normal) > -0.999) return null;
  const a = readContact(first), b = readContact(second);
  if (!a || !b) return null;
  const point = first.point.clone().lerp(second.point, 0.5);
  const across = new Vector3(0, 1, 0).cross(first.normal).normalize();
  const rise = first.normal.clone().cross(across).normalize();
  const clearance = 0.015 * Math.max(a.arm.fingers.length() * a.scale, b.arm.fingers.length() * b.scale);
  const reach = Math.max(a.rig[a.side].reach * a.scale, b.rig[b.side].reach * b.scale);
  // 원래 두 인형의 팔 길이에 맞춘 바깥쪽 오프셋도 두 배역의 실제 어깨와 짧은 팔을 기준으로 다시 잡는다.
  const shoulder = (actor: Contact) => actor.arm.shoulder.clone().applyQuaternion(actor.local.clone().invert())
    .multiplyScalar(actor.scale).add(new Vector3(...actor.model.position));
  const outside = shoulder(a).lerp(shoulder(b), 0.5).sub(point).dot(across);
  const shortArm = Math.min(a.rig[a.side].reach * a.scale, b.rig[b.side].reach * b.scale);
  point.addScaledVector(across, Math.sign(outside) * Math.max(0, Math.abs(outside) - shortArm * 0.31));
  let spacing = 0;
  for (let step = 0; step <= 110; step++, point.y -= 0.012 * reach) {
    const result = meetingPoses(a, b, point, spacing);
    if (!result) continue;
    let poses = result;
    for (let pass = 0; pass < 3; pass++) {
      const left = skinDepth(a, poses.left, point, across, rise);
      const right = skinDepth(b, poses.right, point, across, rise);
      const overlap = palmSurfaceOverlap(left, right);
      if (!Number.isFinite(overlap) || Math.abs(overlap) > reach * 0.18) return null;
      if (overlap >= -1.3 * clearance && overlap <= -0.7 * clearance) {
        return [{ ...a.model, pose: poses.left }, { ...b.model, pose: poses.right }] as const;
      }
      spacing += (overlap + clearance) / 2;
      const adjusted = meetingPoses(a, b, point, spacing);
      if (!adjusted) break;
      poses = adjusted;
    }
  }
  return null;
}
