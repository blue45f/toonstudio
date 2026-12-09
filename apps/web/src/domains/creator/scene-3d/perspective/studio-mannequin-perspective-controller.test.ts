import { PerspectiveCamera, SkinnedMesh, Vector3 } from "three";
import { afterEach, describe, expect, it } from "vitest";

import { importedRigSkinVertex } from "../imported-rig/studio-mannequin-imported-rig-test-fixture";
import { normalizeStudioMannequinPose } from "../studio-mannequin-poses";
import { createStudioMannequinPerspectiveController } from "./studio-mannequin-perspective-controller";
import { importedPerspectiveFixture, proceduralPerspectiveFixture } from "./studio-mannequin-perspective-test-fixture";

const cleanups: (() => void)[] = [];
afterEach(() => { for (const cleanup of cleanups.splice(0).reverse()) cleanup(); });
function camera() {
  const result = new PerspectiveCamera(45, 1, 0.01, 30);
  result.position.set(2.5, 1.7, 3); result.lookAt(0, 0.9, 0); result.updateMatrixWorld(true);
  return result;
}

describe("카메라 깊이 기반 실제 포저 관절·skin 투영", () => {
  it("절차 인형의 표시 관절과 연속 몸통을 바꾸되 원래 포즈와 0% geometry를 복원한다", () => {
    const f = proceduralPerspectiveFixture(); cleanups.push(f.dispose);
    const pose = normalizeStudioMannequinPose({ joints: { chest: [0.1, 0.2, 0], leftUpperArm: [-0.8, 0, 0.4] }, pelvisOffset: [0, 0.05, 0] });
    f.figure.applyPose(pose);
    const c = camera(), controller = createStudioMannequinPerspectiveController({ getFigures: () => [f.figure], getCamera: () => c });
    cleanups.push(controller.dispose);
    const joints = f.figure.joints(), hand = joints.get("leftHand");
    if (!hand) throw new Error("Missing actual hand joint");
    f.figure.root.updateMatrixWorld(true);
    const before = hand.getWorldPosition(new Vector3()), originalScales = [...joints].map(([id, node]) => [id, node.scale.toArray()]);
    const torso = f.figure.bodyMeshes().find(mesh => mesh instanceof SkinnedMesh);
    if (!(torso instanceof SkinnedMesh)) throw new Error("Missing continuous torso skin");
    const torsoBefore = Array.from({ length: torso.geometry.getAttribute("position").count }, (_, index) => torso.getVertexPosition(index, new Vector3()).clone());
    controller.set({ profile: "comic", strength: 200 });
    expect(hand.getWorldPosition(new Vector3()).distanceTo(before)).toBeGreaterThan(0.001);
    expect(f.figure.readPose()).toEqual(pose);
    const projected = hand.getWorldPosition(new Vector3());
    controller.sync(); expect(hand.getWorldPosition(new Vector3()).distanceTo(projected)).toBeLessThan(1e-10);
    const torsoIds = ["pelvis", "spine", "chest"] as const;
    expect(torso.skeleton.bones).toHaveLength(torsoIds.length);
    for (const [index, id] of torsoIds.entries()) {
      const bone = torso.skeleton.bones[index], joint = joints.get(id);
      if (!bone || !joint) throw new Error("Missing torso bone or controller");
      expect(bone.scale.toArray()).toEqual(joint.scale.toArray());
    }
    expect(torsoBefore.some((point, index) => torso.getVertexPosition(index, new Vector3()).distanceTo(point) > 1e-5)).toBe(true);
    controller.set({ profile: "comic", strength: 0 });
    expect(hand.getWorldPosition(new Vector3()).distanceTo(before)).toBeLessThan(1e-10);
    expect([...joints].map(([id, node]) => [id, node.scale.toArray()])).toEqual(originalScales);
    expect(torsoBefore.every((point, index) => torso.getVertexPosition(index, new Vector3()).distanceTo(point) < 1e-9)).toBe(true);
    expect(f.figure.readPose()).toEqual(pose);
  });

  for (const shoulders of [true, false]) {
    it("실제 가져온 skin과 제어 관절의 비례를 함께 바꾸고 0%로 복원한다: shoulders=" + shoulders, () => {
      const f = importedPerspectiveFixture(shoulders); cleanups.push(f.dispose);
      const pose = normalizeStudioMannequinPose({ joints: { leftUpperArm: [-0.5, 0, 0.6], leftLowerArm: [-0.3, 0, 0] }, pelvisOffset: [0, 0, 0] });
      f.figure.applyPose(pose); f.figure.setPlacement([0.2, 0, -0.1], 0.25);
      const c = camera(), controller = createStudioMannequinPerspectiveController({ getFigures: () => [f.figure], getCamera: () => c });
      cleanups.push(controller.dispose);
      const hand = f.figure.joints().get("leftHand");
      if (!hand) throw new Error("Missing imported hand controller");
      const before = importedRigSkinVertex(f.skin.mesh, 1), originalMaterial = f.skin.mesh.material;
      const sourcePosition = Array.from(f.skin.mesh.geometry.getAttribute("position").array);
      controller.set({ profile: "comic", strength: 160 });
      expect(importedRigSkinVertex(f.skin.mesh).distanceTo(hand.getWorldPosition(new Vector3()))).toBeLessThan(1e-5);
      expect(importedRigSkinVertex(f.skin.mesh, 1).distanceTo(before)).toBeGreaterThan(0.001);
      expect(f.figure.readPose()).toEqual(pose); expect(f.skin.mesh.material).toBe(originalMaterial);
      const projected = importedRigSkinVertex(f.skin.mesh, 1);
      controller.sync(); expect(importedRigSkinVertex(f.skin.mesh, 1).distanceTo(projected)).toBeLessThan(1e-9);
      controller.set({ profile: "simple", strength: 0 });
      expect(importedRigSkinVertex(f.skin.mesh, 1).distanceTo(before)).toBeLessThan(1e-6);
      expect(Array.from(f.skin.mesh.geometry.getAttribute("position").array)).toEqual(sourcePosition);
      expect(f.figure.readPose()).toEqual(pose);
    });
  }

  it("카메라를 반대편으로 옮기면 표시 투영을 다시 계산하고 dispose는 원본 scale을 돌려놓는다", () => {
    const f = proceduralPerspectiveFixture(); cleanups.push(f.dispose);
    const c = camera(), controller = createStudioMannequinPerspectiveController({ getFigures: () => [f.figure], getCamera: () => c });
    const hand = f.figure.joints().get("leftHand"); if (!hand) throw new Error("Missing hand");
    controller.set({ profile: "simple", strength: 100 });
    const before = hand.getWorldScale(new Vector3()).x;
    c.position.x *= -1; c.lookAt(0, 0.9, 0); controller.sync();
    expect(Math.abs(hand.getWorldScale(new Vector3()).x - before)).toBeGreaterThan(0.001);
    controller.dispose();
    expect([...f.figure.joints().values()].every(joint => joint.scale.equals(new Vector3(1, 1, 1)))).toBe(true);
  });
});
