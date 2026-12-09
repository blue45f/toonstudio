import { Bone, Float32BufferAttribute, Uint16BufferAttribute, Vector3, type Intersection } from "three";
import { afterEach, describe, expect, it } from "vitest";

import { importedRigSkinFixture } from "./studio-mannequin-imported-rig-test-fixture";
import { registerStudioMannequinImportedSkinPicking, resolveStudioMannequinImportedSkinPickedJoint } from "./studio-mannequin-imported-skin-picking";

const cleanups: (() => void)[] = [];
afterEach(() => { for (const cleanup of cleanups.splice(0).reverse()) cleanup(); });
function fixture() {
  const skin = importedRigSkinFixture(); cleanups.push(skin.dispose);
  const hit: Intersection = { distance: 1, point: new Vector3(), object: skin.mesh,
    face: { a: 0, b: 1, c: 2, normal: new Vector3(0, 0, 1), materialIndex: 0 }, barycoord: new Vector3(0.2, 0.3, 0.5) };
  return { skin, hit };
}
describe("검증한 외부 스킨의 실제 bone index로 관절 선택", () => {
  it("등록 전 파일 userData는 사용하지 않고 등록 후 손 skin의 실제 가중치를 읽는다", () => {
    const { skin, hit } = fixture(); skin.mesh.userData.studioMannequinJointId = "head";
    expect(resolveStudioMannequinImportedSkinPickedJoint(hit)).toBeUndefined();
    const unregister = registerStudioMannequinImportedSkinPicking(skin.mesh, skin.mapping); cleanups.push(unregister);
    expect(resolveStudioMannequinImportedSkinPickedJoint(hit)).toBe("leftHand");
    unregister(); expect(resolveStudioMannequinImportedSkinPickedJoint(hit)).toBeUndefined();
  });
  it("매핑하지 않은 손가락의 정상 가중치는 실제 상위 손 관절로 연결한다", () => {
    const { skin, hit } = fixture(), hand = skin.bones.get("leftHand");
    if (!hand) throw new Error("Missing hand");
    const finger = new Bone(); hand.add(finger); skin.mesh.skeleton.bones.push(finger);
    const index = skin.mesh.skeleton.bones.length - 1;
    skin.mesh.geometry.setAttribute("skinIndex", new Uint16BufferAttribute([index, 0, 0, 0, index, 0, 0, 0, index, 0, 0, 0], 4));
    cleanups.push(registerStudioMannequinImportedSkinPicking(skin.mesh, skin.mapping));
    expect(resolveStudioMannequinImportedSkinPickedJoint(hit)).toBe("leftHand");
  });
  it("범위를 벗어난 우세 index를 버리고 작은 정상 가중치만 선택하지 않는다", () => {
    const { skin, hit } = fixture(), index = skin.mesh.skeleton.bones.findIndex(bone => bone === skin.bones.get("leftHand"));
    skin.mesh.geometry.setAttribute("skinIndex", new Uint16BufferAttribute([999, index, 0, 0, 999, index, 0, 0, 999, index, 0, 0], 4));
    skin.mesh.geometry.setAttribute("skinWeight", new Float32BufferAttribute([0.99, 0.01, 0, 0, 0.99, 0.01, 0, 0, 0.99, 0.01, 0, 0], 4));
    cleanups.push(registerStudioMannequinImportedSkinPicking(skin.mesh, skin.mapping));
    expect(resolveStudioMannequinImportedSkinPickedJoint(hit)).toBeNull();
  });
  it("잘못된 삼각형 좌표나 비정상 가중치는 선택을 만들지 않는다", () => {
    const { skin, hit } = fixture(); cleanups.push(registerStudioMannequinImportedSkinPicking(skin.mesh, skin.mapping));
    expect(resolveStudioMannequinImportedSkinPickedJoint({ ...hit, barycoord: new Vector3(0.5, 0.5, 0.5) })).toBeNull();
    const weights = skin.mesh.geometry.getAttribute("skinWeight"); weights.setX(1, NaN);
    expect(resolveStudioMannequinImportedSkinPickedJoint(hit)).toBeNull();
  });
});
