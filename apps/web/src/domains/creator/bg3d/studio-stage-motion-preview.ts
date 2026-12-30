import { Quaternion, Vector3 } from "three";
import type { StudioBg3dJointPoseOverride } from "./studio-bg3d-scene-document-types";
import { resolveStageHumanoidJointMap, type StageHumanoidBoneSlot as Slot, type StageJointDescriptorLike as Joint } from "./studio-stage-pose-presets";
import { stagePoseFrame } from "./studio-stage-portrait-pose";

type Frame = NonNullable<ReturnType<typeof stagePoseFrame>>;
type Projected = { readonly x: number; readonly y: number; readonly z: number };

const chains: readonly (readonly Slot[])[] = [
  ["hips", "spine", "chest", "neck", "head"],
  ["neck", "leftUpperArm", "leftLowerArm", "leftHand"],
  ["neck", "rightUpperArm", "rightLowerArm", "rightHand"],
  ["hips", "leftUpperLeg", "leftLowerLeg", "leftFoot"],
  ["hips", "rightUpperLeg", "rightLowerLeg", "rightFoot"],
];

/** 원본 골격과 회전값만 사용한다. 프레임을 탐색하는 동안 뷰포트와 원고는 건드리지 않는다. */
export function sketchStageMotion(
  joints: readonly Joint[], rotations: readonly StudioBg3dJointPoseOverride[], yaw: number,
) {
  const slots = resolveStageHumanoidJointMap(joints);
  const byKey = new Map(joints.map(joint => [joint.key, joint]));
  const overrides = new Map(rotations.map(turn => [turn.jointKey, turn.rotationOffset]));
  const frames = new Map<string, Frame>();
  const resolving = new Set<string>();
  function locate(joint?: Joint): Frame | null {
    if (!joint || resolving.has(joint.key) || resolving.size > 64) return null;
    const cached = frames.get(joint.key);
    if (cached) return cached;
    const base = stagePoseFrame(joint);
    if (!base) return null;
    let turn = new Quaternion();
    if (joint.parentKey) {
      const ancestor = byKey.get(joint.parentKey);
      const rest = stagePoseFrame(ancestor);
      resolving.add(joint.key);
      const parent = locate(ancestor);
      resolving.delete(joint.key);
      if (!rest || !parent) return null;
      base.origin.sub(rest.origin).applyQuaternion(parent.rotation).add(parent.origin);
      turn = parent.rotation.clone();
    }
    const offset = overrides.get(joint.key);
    if (offset) {
      turn.multiply(base.rotation).multiply(new Quaternion(...offset)).multiply(base.rotation.invert()).normalize();
    }
    const current = { ...base, rotation: turn };
    frames.set(joint.key, current);
    return current;
  }
  const left = stagePoseFrame(slots.get("leftUpperArm"));
  const right = stagePoseFrame(slots.get("rightUpperArm"));
  if (!left || !right) return null;
  const axis = left.origin.clone().sub(right.origin);
  if (Math.hypot(axis.x, axis.z) < 1e-7) return null;
  const rotate = new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), Math.atan2(axis.z, axis.x) + yaw);
  const points = new Map<Slot, Projected>();
  for (const key of slots.keys()) {
    const frame = locate(slots.get(key));
    if (!frame) continue;
    const { x, y, z } = frame.origin.clone().applyQuaternion(rotate);
    if ([x, y, z].every(Number.isFinite)) points.set(key, { x, y: -y, z });
  }
  const focus = points.get("head");
  if (!focus || !points.has("hips") || points.size < 7) return null;
  const all = [...points.values()];
  const xs = all.map(p => p.x), ys = all.map(p => p.y);
  const x = Math.min(...xs), y = Math.min(...ys);
  const wide = Math.max(...xs) - x, high = Math.max(...ys) - y;
  const size = Math.max(wide, high, axis.length());
  if (!Number.isFinite(size) || size < 1e-7) return null;
  const head = Math.min(size * 0.11, axis.length() * 0.27);
  const pad = head * 1.5;
  const parts = chains.flatMap((chain, part) => {
    const path = chain.flatMap(key => {
      const point = points.get(key);
      return point ? [point] : [];
    });
    return path.slice(1).map((to, index) => {
      const from = path[index];
      return { from, to, depth: from.z + to.z, part, index };
    });
  }).sort((a, b) => a.depth - b.depth);
  return { parts, focus, head, viewBox: [x - pad, y - pad, wide + 2 * pad, high + 2 * pad].join(" ") };
}
