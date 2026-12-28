import { Euler, MathUtils, Quaternion, Vector3 } from "three";

import type { StudioBg3dThreeJointDescriptor as Joint } from "./studio-background-3d-rig";
import type { StudioBg3dQuaternion as Rotation } from "./studio-bg3d-scene-document";

type Rig = ReadonlyMap<string, Joint>;
type Pose = ReadonlyMap<string, Rotation>;

const neckShare = 0.35;
const torso = ["Hips", "Spine", "Spine1", "Spine2"];

/** 저장된 회전을 장면에서 보이는 각도로 환산한다. 모델마다 관절의 기준축이 다르다. */
function readRotation(joint: Joint, turns: Pose, weight: number) {
  const saved = turns.get(joint.key);
  if (!saved) return new Quaternion();
  const frame = joint.restWorldRotation && new Quaternion(...joint.restWorldRotation).normalize();
  if (!frame) return null;
  const visible = new Quaternion().slerp(new Quaternion(...saved), weight);
  return frame.clone().multiply(visible).multiply(frame.invert()).normalize();
}

function bodyRotation(rig: Rig, turns: Pose, weight: number) {
  const total = new Quaternion();
  for (const name of torso) {
    const joint = rig.get(name);
    const rotation = joint && readRotation(joint, turns, weight);
    if (!rotation) return null;
    total.multiply(rotation);
  }
  return total;
}

// 두 사람의 시선은 회전 전체를 나눈다. 카메라와 개별 시선은 좌우·상하를 각각 0.1도 단위로 나눈다.
function directed(neck: Quaternion, full: Quaternion) {
  const look = new Euler().setFromQuaternion(full, "YXZ");
  if (Math.abs(look.z) > 1e-6) return false;
  if (neck.angleTo(new Quaternion().slerp(full, neckShare)) < 1e-6) return true;
  const part = new Euler().setFromQuaternion(neck, "YXZ");
  const split = (a: number, b: number) => {
    const n = MathUtils.radToDeg(a) * 10, total = MathUtils.radToDeg(b) * 10;
    return Math.abs(n - Math.round(n)) < 1e-5 && Math.abs(total - Math.round(total)) < 1e-5
      && Math.abs(n - total * neckShare) <= 0.55;
  };
  return Math.abs(part.z) < 1e-6 && split(part.x, look.x) && split(part.y, look.y);
}

/** 새 몸통의 회전을 뺀 뒤 시선만 맞춘다. 고개를 따로 편집한 경우에는 배역의 기준 자세와 수동 보정량을 유지한다. */
export function preserveStageRecastGaze(
  source: Rig, before: Pose, target: Rig, after: Map<string, Rotation>, weight: number,
) {
  const neck = source.get("Neck"), head = source.get("Head");
  if (!weight || !neck || !head || !before.has(neck.key) || !before.has(head.key)) return;
  const n = readRotation(neck, before, weight), h = readRotation(head, before, weight);
  if (!n || !h) return;
  const full = n.clone().multiply(h);
  if (!directed(n, full)) return;
  const prior = bodyRotation(source, before, weight), next = bodyRotation(target, after, weight);
  if (!prior || !next) return;
  const aim = new Vector3(0, 0, 1).applyQuaternion(next.invert().multiply(prior).multiply(full));
  const pitch = -Math.atan2(aim.y, Math.hypot(aim.x, aim.z)), yaw = Math.atan2(aim.x, aim.z);
  if (Math.abs(yaw) > MathUtils.degToRad(82) || Math.abs(pitch) > MathUtils.degToRad(42)) return;
  const look = new Quaternion().setFromEuler(new Euler(pitch, yaw, 0, "YXZ"));
  if (look.angleTo(new Quaternion()) * (1 - neckShare) >= Math.PI * weight) return;
  const updates: [string, Rotation][] = [];
  for (const [name, share] of [["Neck", neckShare], ["Head", 1 - neckShare]] as const) {
    const joint = target.get(name);
    if (!joint?.restWorldRotation) return;
    const rest = new Quaternion(...joint.restWorldRotation).normalize();
    const turn = new Quaternion().slerp(look, share / weight);
    updates.push([joint.key, rest.clone().invert().multiply(turn).multiply(rest).normalize().toArray()]);
  }
  for (const [key, rotation] of updates) after.set(key, rotation);
}
