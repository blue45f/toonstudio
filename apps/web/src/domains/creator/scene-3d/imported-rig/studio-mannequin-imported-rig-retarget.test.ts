import { Quaternion, Vector3 } from "three";
import { afterEach, describe, expect, it } from "vitest";

import { admitStudioMannequinImportedRig } from "./studio-mannequin-imported-rig-map";
import { createStudioMannequinImportedRigRetargeter } from "./studio-mannequin-imported-rig-retarget";
import { importedRigControlFixture, importedRigSkinFixture, importedRigSkinVertex } from "./studio-mannequin-imported-rig-test-fixture";

const dispose: (() => void)[] = [];
function fixture(options: Parameters<typeof importedRigSkinFixture>[0] = {}) {
  const value = importedRigSkinFixture(options); dispose.push(value.dispose); return value;
}
afterEach(() => { for (const cleanup of dispose.splice(0)) cleanup(); });

describe("서로 다른 bind 축과 중립 자세를 실제 Bone에 보정하는 포저 연결", () => {
  it.each(["down", "a", "t"] as const)("%s 자세의 임의 bind 축을 보정하고 실제 스키닝 vertex까지 포즈를 반영한다", (rest) => {
    const s = fixture({ rest, axes: true, scale: 2.3 });
    const canonical = importedRigControlFixture();
    const rig = admitStudioMannequinImportedRig(s.root, s.mapping);
    const retarget = createStudioMannequinImportedRigRetargeter(rig, canonical);
    expect(retarget.translationScale).toBeCloseTo(2.3, 5);
    const controls = importedRigControlFixture(retarget.controlPositions), apply = retarget.bindControls(controls);
    const arm = controls.joints.get("leftUpperArm"), elbow = controls.joints.get("leftLowerArm"), pelvis = controls.joints.get("pelvis");
    if (!arm || !elbow || !pelvis) throw new Error("Missing canonical controller");
    const before = importedRigSkinVertex(s.mesh);
    arm.rotation.z = 0.9; elbow.rotation.x = -0.6; pelvis.position.x += 0.12; pelvis.position.y += 0.18;
    apply();
    const inverse = s.root.matrixWorld.clone().invert();
    for (const [id, bone] of rig.bones) {
      const control = controls.joints.get(id); if (!control) throw new Error("Missing control joint");
      const actual = bone.getWorldPosition(new Vector3()).applyMatrix4(inverse).applyMatrix4(retarget.normalization);
      expect(actual.distanceTo(control.getWorldPosition(new Vector3()))).toBeLessThan(1e-6);
    }
    const after = importedRigSkinVertex(s.mesh), hand = s.bones.get("leftHand");
    if (!hand) throw new Error("Missing real skinned hand");
    expect(after.distanceTo(before)).toBeGreaterThan(0.1);
    expect(after.distanceTo(hand.getWorldPosition(new Vector3()))).toBeLessThan(1e-5);
    // 제어 quaternion을 직접 복사하면 대상의 서로 다른 bind 축을 보존할 수 없다.
    const targetArm = s.bones.get("leftUpperArm"); if (!targetArm) throw new Error("Missing target arm");
    expect(targetArm.quaternion.angleTo(arm.quaternion)).toBeGreaterThan(0.01);
  });

  it("손목 원점 밖의 실제 skin vertex가 손목의 회전과 twist를 따른다", () => {
    const s = fixture({ rest: "t", axes: true });
    const retarget = createStudioMannequinImportedRigRetargeter(admitStudioMannequinImportedRig(s.root, s.mapping), importedRigControlFixture());
    const controls = importedRigControlFixture(retarget.controlPositions), apply = retarget.bindControls(controls);
    const control = controls.joints.get("leftHand"), target = s.bones.get("leftHand");
    if (!control || !target) throw new Error("Missing hand");
    apply();
    const origin = importedRigSkinVertex(s.mesh), before = importedRigSkinVertex(s.mesh, 1);
    const relative = target.worldToLocal(before.clone());
    control.rotation.set(0.3, 0.6, -0.25);
    apply();
    const after = importedRigSkinVertex(s.mesh, 1), expected = target.localToWorld(relative);
    expect(importedRigSkinVertex(s.mesh).distanceTo(origin)).toBeLessThan(1e-6);
    expect(after.distanceTo(before)).toBeGreaterThan(0.005);
    expect(after.distanceTo(expected)).toBeLessThan(1e-6);
    expect(importedRigSkinVertex(s.mesh, 2).distanceTo(after)).toBeGreaterThan(0.02);
  });

  it("인물 배치·회전·균일 크기와 분리하여 같은 local 포즈를 유지하고 원래 bind pose를 복원한다", () => {
    const s = fixture({ rest: "t" });
    const original = importedRigSkinVertex(s.mesh);
    const canonical = importedRigControlFixture();
    const retarget = createStudioMannequinImportedRigRetargeter(admitStudioMannequinImportedRig(s.root, s.mapping), canonical);
    const controls = importedRigControlFixture(retarget.controlPositions), apply = retarget.bindControls(controls);
    const head = controls.joints.get("head"); if (!head) throw new Error("Missing head");
    head.rotation.y = 0.7;
    apply();
    const targetHead = s.bones.get("head"); if (!targetHead) throw new Error("Missing target head");
    const expectedRotation = targetHead.getWorldQuaternion(new Quaternion());
    const expectedVertex = importedRigSkinVertex(s.mesh);
    s.root.position.set(2, 0.4, -1); s.root.rotation.y = 0.8; s.root.scale.setScalar(1.2);
    controls.root.position.set(-3, 1, 2); controls.root.rotation.y = -0.4;
    apply();
    const actual = s.root.getWorldQuaternion(new Quaternion()).invert().multiply(targetHead.getWorldQuaternion(new Quaternion()));
    expect(actual.angleTo(expectedRotation)).toBeLessThan(1e-7);
    expect(importedRigSkinVertex(s.mesh).applyMatrix4(s.root.matrixWorld.clone().invert()).distanceTo(expectedVertex)).toBeLessThan(1e-6);
    s.root.position.set(0, 0, 0); s.root.quaternion.identity(); s.root.scale.setScalar(1);
    retarget.restoreBindPose();
    expect(importedRigSkinVertex(s.mesh).distanceTo(original)).toBeLessThan(1e-6);
  });

  it("매핑 없는 쇄골 조작과 비정상 제어 좌표는 현재 Bone을 바꾸기 전에 거절한다", () => {
    const s = fixture({ shoulders: false });
    const controls = importedRigControlFixture();
    const retarget = createStudioMannequinImportedRigRetargeter(admitStudioMannequinImportedRig(s.root, s.mapping), controls);
    const apply = retarget.bindControls(controls), before = importedRigSkinVertex(s.mesh);
    const shoulder = controls.joints.get("leftShoulder"); if (!shoulder) throw new Error("Missing shoulder");
    shoulder.rotation.z = 0.3;
    expect(apply).toThrowError(/unsupported-joint: leftShoulder/u);
    expect(importedRigSkinVertex(s.mesh).distanceTo(before)).toBeLessThan(1e-8);
    shoulder.rotation.set(0, 0, 0);
    const pelvis = controls.joints.get("pelvis"); if (!pelvis) throw new Error("Missing pelvis");
    pelvis.position.x = NaN;
    expect(apply).toThrowError(/unsupported-transform/u);
    expect(importedRigSkinVertex(s.mesh).distanceTo(before)).toBeLessThan(1e-8);
  });

  it("보정 축이 결정되지 않는 전방 rest pose는 임의 twist로 처리하지 않고 원래 뼈를 보존한다", () => {
    const s = fixture({ rest: "forward", axes: false });
    const original = [...s.bones.values()].map(bone => bone.matrix.toArray());
    const rig = admitStudioMannequinImportedRig(s.root, s.mapping);
    expect(() => createStudioMannequinImportedRigRetargeter(rig, importedRigControlFixture())).toThrowError(/degenerate-rest/u);
    expect([...s.bones.values()].map(bone => bone.matrix.toArray())).toEqual(original);
  });

  it("이미 포즈가 적용된 제어 그래프를 중립 보정 기준으로 오인하지 않는다", () => {
    const s = fixture(), controls = importedRigControlFixture();
    const arm = controls.joints.get("rightUpperArm"); if (!arm) throw new Error("Missing arm");
    arm.rotation.z = -0.8;
    expect(() => createStudioMannequinImportedRigRetargeter(admitStudioMannequinImportedRig(s.root, s.mapping), controls))
      .toThrowError(/non-neutral-control/u);
  });
});
