import { Quaternion, Vector3 } from "three";
import { describe, expect, it } from "vitest";

import { STUDIO_HUMANOID_BONE_NAMES } from "../vrm/humanoid-bones";
import { createBgCustomModelInstance } from "../workspace/background-3d-model";
import { createStudioBg3dThreePoseController } from "./studio-background-3d-rig";
import type { StudioBg3dQuaternion as Rotation } from "./studio-bg3d-scene-document";
import { loadStageActor, reopenStageActors } from "./studio-stage-actor.test-fixture";
import { buildStageMotionPose } from "./studio-stage-motion-pose";
import { stageEulerDegreesToQuaternion as rotate, type StageJointDescriptorLike } from "./studio-stage-pose-presets";

const identity: Rotation = [0, 0, 0, 1];
function joint(
  id: number, name: string, restPosition: readonly [number, number, number] = [0, 0, 0],
  restWorldRotation: Rotation = identity,
): StageJointDescriptorLike {
  return { key: "skin-0:joint-" + id, name, restPosition, restWorldRotation };
}

describe("장면 배역으로 모션 회전 옮기기", () => {
  it("옆을 바라보는 리그의 정면과 머리 자체의 기준축을 따로 계산한다", () => {
    const head = joint(2, "J_Bip_C_Head", [0, 2, 0], rotate(0, 0, 90));
    const rig = [joint(0, "J_Bip_L_UpperArm", [0, 1, -1]), joint(1, "J_Bip_R_UpperArm", [0, 1, 1]), head];
    const result = buildStageMotionPose(rig, new Map([["head", rotate(90, 0, 0)]]));
    expect(result.map(item => item.jointKey)).toEqual([head.key]);
    const basis = new Quaternion(...rotate(0, 0, 90));
    const change = basis.clone().multiply(new Quaternion(...result[0].rotationOffset)).multiply(basis.invert());
    // 모션에서 위쪽을 정면으로 돌리면 이 리그에서는 +X를 바라본다.
    expect(new Vector3(0, 1, 0).applyQuaternion(change).distanceTo(new Vector3(1, 0, 0))).toBeLessThan(1e-6);
  });

  it("엄지 첫째·둘째 마디와 소지를 구별하고 손끝 표식, 보조 본과 공유 스킨의 별칭은 건드리지 않는다", () => {
    const thumb = joint(0, "J_Bip_L_Thumb1");
    const alias = { ...thumb, key: "skin-1:joint-0", canonicalKey: thumb.key };
    const rig = [
      alias, thumb, joint(1, "J_Bip_L_Thumb2"), joint(2, "mixamorig:RightHandPinky3"),
      joint(3, "mixamorig:RightHandPinky4"), joint(4, "J_Roll_R_Hand"), joint(5, "leftRingIntermediate"),
    ];
    const sample = new Map<string, Rotation>([
      ["leftThumbMetacarpal", rotate(10, 0, 0)], ["leftThumbProximal", rotate(20, 0, 0)],
      ["rightLittleDistal", rotate(0, 30, 0)], ["leftRingIntermediate", rotate(0, 0, 40)],
      ["rightHand", rotate(0, 50, 0)], ["mixamorig:RightHandPinky4", rotate(60, 0, 0)],
    ]);
    const result = buildStageMotionPose(rig, sample);
    expect(result).toHaveLength(4);
    for (const [id, slot] of [[0, "leftThumbMetacarpal"], [1, "leftThumbProximal"],
      [2, "rightLittleDistal"], [5, "leftRingIntermediate"]] as const) {
      const turn = result.find(item => item.jointKey === "skin-0:joint-" + id);
      const expected = sample.get(slot);
      if (!turn || !expected) throw new Error(slot);
      expect(new Quaternion(...turn.rotationOffset).angleTo(new Quaternion(...expected)), slot).toBeLessThan(1e-6);
    }
  });

  it("없는 트랙, 모호하거나 기준축이 손상된 관절과 잘못된 회전을 건너뛴다", () => {
    const rig = [
      joint(0, "hips"), joint(1, "neck"), joint(2, "head"), joint(3, "J_Bip_C_Head"),
      joint(4, "leftHand", [1, 0, 0], [0, 0, 0, 0]), joint(5, "spine"), joint(6, "chest"), joint(7, "root"),
    ];
    const sample = new Map<string, Rotation>([
      ["hips", rotate(0, 30, 0)], ["head", identity], ["leftHand", identity],
      ["spine", [0, NaN, 0, 1]], ["chest", [0, 0, 0, 0]], ["root", identity], ["rightFoot", identity],
    ]);
    expect(buildStageMotionPose(rig, sample).map(item => item.jointKey)).toEqual([rig[0].key]);
    expect(buildStageMotionPose([], sample)).toEqual([]);
    expect(buildStageMotionPose(rig, new Map())).toEqual([]);
  });
});

describe.each(["sian", "eunha"] as const)("실제 배역의 A자·T자 기준 자세 · %s", name => {
  it("저장 후 다시 연 관절 52개의 회전으로 팔·다리·손가락을 움직이고 장면 배치는 유지한다", async () => {
    const { root, entry } = await loadStageActor(name, name === "sian" ? "desktop" : "mobile");
    root.position.set(3, 2, -4);
    root.rotation.y = 0.7;
    const controls = createStudioBg3dThreePoseController(root);
    const placement = root.matrix.clone();
    function point(id: string) {
      const node = root.getObjectByName("mixamorig" + id);
      if (!node) throw new Error(id);
      return root.worldToLocal(node.getWorldPosition(new Vector3()));
    }
    const axis = (start: string, end: string) => point(end).sub(point(start)).normalize();
    const origin = point("Hips");
    const left = axis("RightArm", "LeftArm").setY(0).normalize();
    const up = new Vector3(0, 1, 0), front = left.clone().cross(up);
    const sample = new Map<string, Rotation>(STUDIO_HUMANOID_BONE_NAMES.map(id => [id, identity]));
    sample.set("hips", rotate(0, 25, 0)).set("chest", rotate(4, 0, 8)).set("upperChest", rotate(0, 12, 0))
      .set("leftShoulder", rotate(0, -10, 0)).set("leftUpperArm", rotate(22, 0, -53))
      .set("leftLowerArm", rotate(0, -70, 0)).set("leftHand", rotate(-30, 0, 0))
      .set("rightUpperLeg", rotate(-48, 0, 4)).set("rightLowerLeg", rotate(80, 0, 0));
    const pose = () => ({ enabled: true, weight: 1, joints: buildStageMotionPose(controls.joints, sample) });
    controls.applyFromRestPose(pose());
    root.updateMatrixWorld(true);
    const fingers = axis("LeftHand", "LeftHandMiddle1");
    const palm = fingers.clone().cross(axis("LeftHandPinky1", "LeftHandIndex1")).normalize();
    const bend = fingers.clone().cross(palm).normalize();
    const curled = axis("LeftHandIndex1", "LeftHandIndex2").applyAxisAngle(bend, Math.PI / 3);

    sample.set("leftIndexProximal", rotate(0, 0, -60));
    const selected = pose();
    expect(selected.joints).toHaveLength(52);
    expect(new Set(selected.joints.map(item => item.jointKey)).size).toBe(52);
    const [saved] = reopenStageActors([{ ...createBgCustomModelInstance(entry.id, 0), pose: selected }], [entry]);
    controls.applyFromRestPose(saved.pose);
    root.updateMatrixWorld(true);
    expect(root.matrix.toArray()).toEqual(placement.toArray());
    expect(point("Hips").distanceTo(origin)).toBeLessThan(1e-6);
    const torso = ["hips", "chest", "upperChest", "leftShoulder", "leftUpperArm"];
    const leg = ["hips", "rightUpperLeg"];
    for (const [start, end, chain, rest] of [
      ["LeftArm", "LeftForeArm", torso, new Vector3(1, 0, 0)],
      ["LeftForeArm", "LeftHand", [...torso, "leftLowerArm"], new Vector3(1, 0, 0)],
      ["LeftHand", "LeftHandMiddle1", [...torso, "leftLowerArm", "leftHand"], new Vector3(1, 0, 0)],
      ["RightUpLeg", "RightLeg", leg, new Vector3(0, -1, 0)],
      ["RightLeg", "RightFoot", [...leg, "rightLowerLeg"], new Vector3(0, -1, 0)],
    ] as const) {
      const rotation = new Quaternion();
      for (const id of chain) rotation.multiply(new Quaternion(...(sample.get(id) ?? identity)));
      const { x, y, z } = rest.applyQuaternion(rotation);
      const expected = left.clone().multiplyScalar(x).addScaledVector(up, y).addScaledVector(front, z);
      expect(axis(start, end).distanceTo(expected), start).toBeLessThan(1e-5);
    }
    expect(axis("LeftHandIndex1", "LeftHandIndex2").distanceTo(curled)).toBeLessThan(1e-5);
  });
});
