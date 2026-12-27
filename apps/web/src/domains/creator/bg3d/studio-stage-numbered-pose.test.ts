import { Bone, Euler, Quaternion, Vector3 } from "three";
import { describe, expect, it } from "vitest";

import {
  buildStageJointAngleOverrides, buildStagePoseJointOverrides, resolveStageHumanoidJointMap,
  STUDIO_STAGE_ACTING_POSE_PRESETS, type StageJointDescriptorLike,
} from "./studio-stage-pose-presets";

type Point = readonly [number, number, number];

function preset(id: string) {
  const found = STUDIO_STAGE_ACTING_POSE_PRESETS.find(item => item.id === id);
  if (!found) throw new Error(`포즈 누락 · ${id}`);
  return found;
}

/** 기준 자세의 위치는 비슷해도 각 마디의 로컬 회전축은 서로 다르다. */
function actor(wide: boolean) {
  const bones: Bone[] = [];
  const joints: StageJointDescriptorLike[] = [];
  const soles = new Map<string, () => number>();
  function bone(parent: Bone | null, name: string, location: Point) {
    const child = new Bone();
    child.name = name;
    const key = `joint-${bones.length}`;
    const position = new Vector3(...location);
    const rest = new Quaternion().setFromEuler(new Euler(0.56 * bones.length, 0.18, wide ? -0.89 : 1.4));
    const parentRest = parent?.getWorldQuaternion(new Quaternion()) ?? new Quaternion();
    child.position.copy(parent ? parent.worldToLocal(position) : position);
    child.quaternion.copy(parentRest.invert().multiply(rest));
    parent?.add(child);
    joints.push({ key, name, restPosition: location, restWorldRotation: rest.toArray(),
      parentKey: parent ? joints[bones.indexOf(parent)].key : null });
    bones.push(child);
    return child;
  }
  const hips = bone(bone(null, "Root", [0, 0, 0]), "Hips", [0, 0.54, 0]);
  const lumbar = bone(hips, "Spine", [0, 0.6, -0.01]);
  const chest = bone(bone(lumbar, "Spine1", [0, 0.67, -0.01]), "Spine2", [0, 0.74, -0.02]);
  bone(bone(chest, "Neck", [0, 0.83, -0.02]), "Head", [0, 0.88, -0.01]);
  for (const side of ["Left", "Right"]) {
    const sign = side === "Left" ? 1 : -1;
    const thigh = bone(hips, side + "UpLeg", [sign * 0.05, 0.51, 0]);
    const knee = bone(thigh, side + "Leg", [sign * 0.06, 0.28, 0.01]);
    const shoe = bone(knee, side + "Foot", [sign * 0.07, 0.06, 0]);
    bone(shoe, side + "ToeBase", [sign * 0.09, 0.008, 0.07]);
    const heel = shoe.worldToLocal(new Vector3(sign * 0.07, 0, -0.03));
    const toe = shoe.worldToLocal(new Vector3(sign * 0.09, 0.003, 0.09));
    soles.set(side, () => Math.min(shoe.localToWorld(heel.clone()).y, shoe.localToWorld(toe.clone()).y));
    const clavicle = bone(chest, side + "Shoulder", [sign * 0.03, 0.8, -0.02]);
    const shoulder = bone(clavicle, side + "Arm", [sign * 0.094, 0.765, -0.02]);
    const elbow = bone(shoulder, side + "ForeArm", [sign * 0.14, wide ? 0.66 : 0.64, -0.015]);
    const x = sign * (wide ? 0.198 : 0.165);
    const wrist = bone(elbow, side + "Hand", [x, 0.535, 0.02]);
    for (let i = 0; i < 5; i++) {
      const prefix = "HandLoRA_Bip01_" + side[0] + "_Finger" + i;
      const root = x + sign * (0.021 + (2 - i) * 0.011);
      const first = bone(wrist, prefix, [root, 0.49, 0.032]);
      const middle = bone(first, prefix + "1", [root, 0.47, 0.034]);
      bone(middle, prefix + "2", [root, 0.45, 0.036]);
    }
  }
  const locals = bones.map(b => b.quaternion.clone());
  function pose(id: string) {
    const turns = buildStagePoseJointOverrides([...joints].reverse(), preset(id));
    expect(turns).toHaveLength(17);
    expect(new Set(turns.map(j => j.jointKey)).size).toBe(17);
    for (const [index, bone] of bones.entries()) {
      bone.quaternion.copy(locals[index]);
      const turn = turns.find(t => t.jointKey === joints[index].key);
      if (turn) {
        expect(Math.hypot(...turn.rotation)).toBeCloseTo(1, 8);
        bone.quaternion.multiply(new Quaternion(...turn.rotation)).normalize();
      }
    }
    const at = (name: string) => {
      const bone = bones.find(item => item.name === name);
      if (!bone) throw new Error(`관절 누락 · ${name}`);
      return bone.getWorldPosition(new Vector3());
    };
    const [left, right] = [...soles.values()].map(height => height());
    expect(Math.abs(left - right)).toBeLessThan(0.003);
    function side(prefix: string) {
      const anchor = "HandLoRA_Bip01_" + prefix[0] + "_Finger";
      const wrist = at(prefix + "Hand");
      const tip = at(anchor + "2").sub(wrist).normalize();
      const palm = tip.clone().cross(at(anchor + "1").sub(at(anchor + "4"))).normalize();
      if (prefix === "Right") palm.negate();
      return {
        arm: at(prefix + "Arm"), elbow: at(prefix + "ForeArm"), wrist, tip, palm, thigh: at(prefix + "UpLeg"),
        knee: at(prefix + "Leg"), ankle: at(prefix + "Foot"), toe: at(prefix + "ToeBase"),
      };
    }
    return { left: side("Left"), right: side("Right"), head: at("Head"), hips: at("Hips") };
  }
  return { joints, pose };
}

describe.each([true, false])("번호형 손을 갖춘 53관절 인물 · 넓은 팔 벌림 %s", wide => {
  it("서기와 대화는 팔을 내리고 지목할 때만 오른팔과 손끝이 정면으로 뻗는다", () => {
    const { pose } = actor(wide);
    const stand = pose("relaxed-stand");
    for (const arm of [stand.left, stand.right]) {
      expect(arm.elbow.y).toBeLessThan(arm.arm.y - 0.095);
      expect(arm.wrist.y).toBeLessThan(arm.elbow.y - 0.09);
      expect(Math.abs(arm.wrist.x)).toBeGreaterThan(0.14);
      expect(arm.wrist.x * arm.palm.x).toBeLessThan(-0.1);
    }
    const dialogue = pose("dialogue-explain");
    expect(dialogue.right.wrist.y).toBeGreaterThan(dialogue.right.elbow.y + 0.04);
    expect(dialogue.right.palm.y).toBeGreaterThan(0.7);
    expect(dialogue.left.wrist.y).toBeLessThan(dialogue.hips.y);
    const point = pose("dramatic-point").right;
    expect(point.wrist.z - point.arm.z).toBeGreaterThan(0.22);
    expect(point.tip.z).toBeGreaterThan(0.9);
    expect(Math.abs(point.wrist.y - point.arm.y)).toBeLessThan(0.03);
  });

  it("팔짱은 양 손목이 가슴 앞에서 교차하고 짝다리는 오른팔을 허리에 댄다", () => {
    const { pose } = actor(wide);
    const { left, right } = pose("confident-crossed");
    expect(left.wrist.x).toBeLessThan(0);
    expect(right.wrist.x).toBeGreaterThan(0);
    expect(left.wrist.y - right.wrist.y).toBeGreaterThan(0.025);
    expect(Math.min(left.wrist.z, right.wrist.z)).toBeGreaterThan(0.085);
    const shift = pose("contrapposto-idle");
    expect(shift.right.elbow.x).toBeLessThan(shift.right.wrist.x - 0.04);
    expect(shift.right.wrist.y).toBeGreaterThan(shift.hips.y);
    expect(shift.right.knee.z).toBeGreaterThan(shift.left.knee.z + 0.05);
  });

  it("착석 시 허벅지는 앞쪽, 정강이와 손바닥은 아래쪽을 향한다", () => {
    const { left, right } = actor(wide).pose("chair-seated");
    for (const side of [left, right]) {
      expect(side.knee.z - side.thigh.z).toBeGreaterThan(0.22);
      expect(side.knee.y - side.ankle.y).toBeGreaterThan(0.21);
      expect(side.wrist.z).toBeGreaterThan(side.thigh.z + 0.08);
      expect(side.wrist.z).toBeLessThan(side.knee.z);
      expect(side.wrist.y - side.knee.y).toBeGreaterThan(0.075);
      expect(side.wrist.y - side.knee.y).toBeLessThan(0.12);
      expect(side.palm.y).toBeLessThan(-0.9);
    }
  });

  it("걸을 때 반대쪽 팔과 다리를 내밀고 놀라면 상체를 빼고 양손을 세운다", () => {
    const { pose } = actor(wide);
    const walk = pose("walk-forward");
    expect(walk.right.wrist.z - walk.left.wrist.z).toBeGreaterThan(0.16);
    expect(walk.left.ankle.z - walk.right.ankle.z).toBeGreaterThan(0.22);
    expect(walk.right.toe.y).toBeLessThan(walk.right.ankle.y - 0.06);
    const back = pose("surprised-step-back");
    expect(back.head.z).toBeLessThan(back.hips.z - 0.07);
    expect(back.right.ankle.z).toBeLessThan(back.left.ankle.z - 0.12);
    for (const side of [back.left, back.right]) {
      expect(side.wrist.y - side.elbow.y).toBeGreaterThan(0.06);
      expect(side.palm.z).toBeGreaterThan(0.8);
    }
  });
});

it("오인하기 쉬운 유사 이름·불완전한 체인·기준축 누락·다른 관절 수·직접 입력은 일반 계산을 유지한다", () => {
  const { joints } = actor(false);
  const stand = preset("relaxed-stand");
  const custom = { ...stand, id: "manual", rotationsDeg: { rightHand: [6, 8, 10] as const } };
  const amended = (name: string, patch: Partial<StageJointDescriptorLike>) =>
    joints.map(j => j.name === name ? { ...j, ...patch } : j);
  for (const source of [
    amended("HandLoRA_Bip01_R_Finger41", { name: "Glove_HandLoRA_Bip01_R_Finger41" }),
    amended("LeftForeArm", { parentKey: null }),
    amended("RightToeBase", { restWorldRotation: undefined }),
    amended("LeftHand", { restWorldRotation: [0, 0, 0, 0] }),
    amended("RightArm", { restPosition: [0, Number.NaN, 0] }),
    [...joints, ...Array.from({ length: 12 }, (_, i) => ({ name: "extra-" + i, key: "extra-" + i }))],
  ]) {
    const generic = buildStageJointAngleOverrides(resolveStageHumanoidJointMap(source), stand.rotationsDeg);
    expect(buildStagePoseJointOverrides(source, stand)).toEqual(generic);
  }
  expect(buildStagePoseJointOverrides(joints, custom))
    .toEqual(buildStageJointAngleOverrides(resolveStageHumanoidJointMap(joints), custom.rotationsDeg));
});
