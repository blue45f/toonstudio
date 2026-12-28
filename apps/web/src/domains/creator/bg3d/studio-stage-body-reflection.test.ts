import { Quaternion, Vector3, type Object3D } from "three";
import { expect, it } from "vitest";

import { createStudioBg3dThreePoseController } from "./studio-background-3d-rig";
import { loadStageActor } from "./studio-stage-actor.test-fixture";
import { mirrorStageBodyPose } from "./studio-stage-character-controls";
import { buildStagePoseJointOverrides, STUDIO_STAGE_ACTING_POSE_PRESETS } from "./studio-stage-pose-presets";
import { findStageWebtoonSkin, measureStageSeatSupport } from "./studio-stage-seat-support";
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

// 한쪽 밑창만 바닥에 닿아도 전체 최저점은 같다. 발목·발끝에 실린 정점을 양발로 나눠 잰다.
function measureSteps(root: Object3D) {
  const skin = findStageWebtoonSkin(root);
  if (!skin) throw new Error("검사할 인물의 신발이 없습니다.");
  const { body, left, right } = skin;
  const { skinIndex, skinWeight } = body.geometry.attributes;
  const sides = body.skeleton.bones.map(joint => {
    if (joint === left.ankle || joint === left.toe) return 1;
    if (joint === right.ankle || joint === right.toe) return -1;
    return 0;
  });
  const soles: [number[], number[]] = [[], []];
  for (let i = 0; i < skinIndex.count; i++) {
    let weight = 0;
    for (let j = 0; j < 4; j++) weight += sides[skinIndex.getComponent(i, j)] * skinWeight.getComponent(i, j);
    if (Math.abs(weight) >= 0.5) soles[weight > 0 ? 0 : 1].push(i);
  }
  const vertex = new Vector3();
  // 발을 돌리기 전에 발목 뒤와 발가락 관절 앞의 정점을 구분해 둔다.
  const shoes = body.skeleton.bones.some(joint => joint.name === "TS_HeadCrown")
    ? [left, right].map(({ ankle, toe }, side) => {
      const origin = ankle.getWorldPosition(new Vector3());
      const axis = toe.getWorldPosition(new Vector3()).sub(origin).setY(0);
      const heel: number[] = [], forefoot: number[] = [];
      for (const i of soles[side]) {
        const depth = body.getVertexPosition(i, vertex).applyMatrix4(body.matrixWorld).sub(origin).dot(axis);
        if (depth <= 0) heel.push(i);
        if (depth >= axis.lengthSq()) forefoot.push(i);
      }
      return { heel, forefoot };
    }) : null;
  const y = (indices: readonly number[]) => {
    let height = Infinity;
    for (const i of indices) {
      body.getVertexPosition(i, vertex).applyMatrix4(body.matrixWorld);
      height = Math.min(height, vertex.y);
    }
    return height;
  };
  const z = (name: string) => bone(root, name).getWorldPosition(new Vector3()).z;
  return (pose: string, mirrored: boolean) => {
    if (pose !== "walk-forward" && pose !== "surprised-step-back") return;
    root.updateMatrixWorld(true);
    const walking = pose === "walk-forward";
    const front = mirrored ? "Right" : "Left";
    const back = mirrored ? "Left" : "Right";
    const label = pose + (mirrored ? " 반전" : " 정방향");
    const leftY = y(soles[0]), rightY = y(soles[1]);
    expect(Math.abs(leftY - rightY), label + " 밑창 높이 차이(m)").toBeLessThan(shoes && !walking ? 0.015 : 0.03);
    if (shoes && !walking) {
      const lead = shoes[mirrored ? 1 : 0], rear = shoes[mirrored ? 0 : 1];
      const floor = Math.min(leftY, rightY), pivot = y(rear.forefoot);
      expect(Math.max(y(lead.heel), y(lead.forefoot), pivot) - floor, label + " 세 지지점(m)").toBeLessThan(0.02);
      expect(y(rear.heel) - pivot, label + " 든 뒷발 뒤꿈치(m)").toBeGreaterThan(0.01);
    }
    expect(z(front + "Foot") - z(back + "Foot"), label + " 보폭(m)").toBeGreaterThan(walking ? 0.3 : 0.08);
    for (const side of [front, back]) {
      const wrist = bone(root, side + "Hand");
      const arm = direction(bone(root, side + "ForeArm"), wrist);
      const hand = direction(wrist, bone(root, side + "HandMiddle1"));
      expect(arm.angleTo(hand) * 180 / Math.PI, label + " 손목 굽힘").toBeLessThan(walking ? 30 : 52);
      if (walking) {
        const swing = (z(side + "Hand") - z("Hips")) * (side === front ? -1 : 1);
        expect(swing, label + " 발과 반대 방향으로 흔든 손(m)").toBeGreaterThan(0.1);
      } else {
        expect(hand.y, label + " 위로 세운 손").toBeGreaterThan(0.8);
      }
    }
  };
}

it.each(WEBTOON_STAGE_CAST)("%s의 실제 양쪽 팔다리와 몸통을 반전하고 모든 연기를 복원한다", async name => {
  for (const profile of ["desktop", "mobile"] as const) {
    const { root } = await loadStageActor(name, profile);
    const controller = createStudioBg3dThreePoseController(root);
    const { probes, limbs } = capture(root);
    const checkStep = measureSteps(root);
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
      checkStep(preset.id, false);
      const rotations = probes.map(probe => probe.motion());
      const seated = preset.id === "chair-seated";
      const directions = seated ? limbs.map(probe => probe.motion()) : [];
      const seat = seated && measureStageSeatSupport(root);
      controller.applyFromRestPose({ enabled: true, weight: 1, joints: mirrored });
      checkStep(preset.id, true);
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
