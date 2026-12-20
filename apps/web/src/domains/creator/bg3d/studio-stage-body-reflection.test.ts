import { Quaternion, Vector3, type Object3D } from "three";
import { expect, it } from "vitest";

import { createStudioBg3dThreePoseController } from "./studio-background-3d-rig";
import { loadStageActor } from "./studio-stage-actor.test-fixture";
import { mirrorStageBodyPose } from "./studio-stage-character-controls";
import { buildStagePoseJointOverrides, STUDIO_STAGE_ACTING_POSE_PRESETS } from "./studio-stage-pose-presets";
import { measureStageSeatSupport } from "./studio-stage-seat-support";
import { WEBTOON_STAGE_CAST } from "./studio-stage-webtoon-scenes";

function bone(root: Object3D, name: string) {
  const joint = root.getObjectByName("mixamorig" + name) ?? root.getObjectByName("mixamorig:" + name);
  if (!joint) throw new Error("관절이 없습니다. " + name);
  return joint;
}

function direction(from: Object3D, to: Object3D) {
  return to.getWorldPosition(new Vector3()).sub(from.getWorldPosition(new Vector3())).normalize();
}

const rotation = (joint: Object3D) => joint.getWorldQuaternion(new Quaternion()).normalize();

function capture(root: Object3D) {
  const probes = [
    ["Hips", "Hips"], ["Spine", "Spine"], ["Spine2", "Spine2"], ["Neck", "Neck"], ["Head", "Head"],
    ["LeftHand", "RightHand"], ["RightHand", "LeftHand"], ["LeftFoot", "RightFoot"], ["RightFoot", "LeftFoot"],
  ].map(([name, other]) => {
    const from = bone(root, name), to = bone(root, other);
    const initial = rotation(from).invert(), target = rotation(to).invert();
    return { motion: () => rotation(from).multiply(initial), opposite: () => rotation(to).multiply(target) };
  });
  const limbs = ["Left", "Right"].flatMap(side => [
    ["UpLeg", "Leg"], ["Leg", "Foot"], ["Arm", "ForeArm"], ["ForeArm", "Hand"],
  ].map(([start, end]) => {
    const measure = (prefix: string) => direction(bone(root, prefix + start), bone(root, prefix + end));
    return { motion: () => measure(side), opposite: () => measure(side === "Left" ? "Right" : "Left") };
  }));
  return { probes, limbs };
}

it.each(WEBTOON_STAGE_CAST)("%s의 실제 양쪽 팔다리와 몸통을 반전하고 모든 연기를 복원한다", async name => {
  for (const profile of ["desktop", "mobile"] as const) {
    const { root } = await loadStageActor(name, profile);
    const controller = createStudioBg3dThreePoseController(root);
    const { probes, limbs } = capture(root);
    for (const preset of STUDIO_STAGE_ACTING_POSE_PRESETS) {
      const joints = buildStagePoseJointOverrides(controller.joints, preset)
        .map(({ jointKey, rotation }) => ({ jointKey, rotationOffset: rotation }));
      const mirrored = mirrorStageBodyPose(controller.joints, joints);
      const back = mirrorStageBodyPose(controller.joints, mirrored);
      expect(back.map(joint => joint.jointKey)).toEqual(joints.map(joint => joint.jointKey));
      for (const [index, joint] of back.entries()) {
        const original = new Quaternion(...joints[index].rotationOffset).normalize();
        expect(original.angleTo(new Quaternion(...joint.rotationOffset))).toBeLessThan(1e-6);
      }

      controller.applyFromRestPose({ enabled: true, weight: 1, joints });
      const rotations = probes.map(probe => probe.motion());
      const seated = preset.id === "chair-seated";
      const directions = seated ? limbs.map(probe => probe.motion()) : [];
      const seat = seated && measureStageSeatSupport(root);
      controller.applyFromRestPose({ enabled: true, weight: 1, joints: mirrored });
      for (const [index, { x, y, z, w }] of rotations.entries()) {
        const other = probes[index].opposite();
        expect(other.angleTo(new Quaternion(x, -y, -z, w)), profile + " " + preset.id).toBeLessThan(1e-5);
      }
      if (!seated) continue;
      const reflected = measureStageSeatSupport(root);
      if (!seat || !reflected) throw new Error("반전 전후에 양쪽 무릎과 발끝이 앞을 향해야 합니다.");
      const before = seat.center[1] - seat.floorY;
      expect(Math.abs(reflected.center[1] - reflected.floorY - before)).toBeLessThan(0.008);
      for (const [index, { x, y, z }] of directions.entries()) {
        expect(limbs[index].opposite().angleTo(new Vector3(-x, y, z))).toBeLessThan(1e-5);
      }
    }
  }
});

it("한쪽 팔꿈치의 수동 회전은 실제 축을 바꾸고 손가락과 짝이 없는 관절은 그대로 둔다", () => {
  const twist = new Quaternion().setFromAxisAngle(new Vector3(0, 0, 1), Math.PI / 2);
  const left = { name: "mixamorig:LeftForeArm", key: "a", restWorldRotation: twist.toArray() };
  const right = { name: "mixamorigRightForeArm", key: "b", restWorldRotation: [0, 0, 0, 1] as const };
  const index = { name: "mixamorigLeftHandIndex1", key: "finger" };
  const joints = [left, right, index];
  const turn = { jointKey: "a", rotationOffset: [Math.sin(0.3), 0, 0, Math.cos(0.3)] as const };
  const finger = { ...turn, jointKey: index.key };
  const mirrored = mirrorStageBodyPose(joints, [turn, finger]);
  expect(mirrored[0].jointKey).toBe("b");
  const expected = new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), -0.6);
  expect(expected.angleTo(new Quaternion(...mirrored[0].rotationOffset))).toBeLessThan(1e-6);
  expect(mirrored[1]).toBe(finger);
  const restored = mirrorStageBodyPose(joints, mirrored);
  expect(restored[0].jointKey).toBe("a");
  expect(new Quaternion(...restored[0].rotationOffset).angleTo(new Quaternion(...turn.rotationOffset))).toBeLessThan(1e-6);
  expect(mirrorStageBodyPose([left, index], [turn, finger])).toEqual([turn, finger]);
  const broken = { ...right, restWorldRotation: [0, 0, 0, 0] as const };
  const fallback = { jointKey: "a", rotationOffset: [0.5, 0.5, 0.5, 0.5] as const };
  expect(mirrorStageBodyPose([left, broken], [fallback])[0].rotationOffset).toEqual([0.5, -0.5, -0.5, 0.5]);
});
