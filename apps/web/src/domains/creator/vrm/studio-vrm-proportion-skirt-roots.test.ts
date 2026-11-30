import { Object3D } from "three";
import { describe, expect, it } from "vitest";

import { isStudioVrmSkirtRootName, studioVrmSkirtJointName } from "./studio-vrm-generate-outfit";
import { captureStudioVrmSkirtRootFollows, followStudioVrmSkirtRoots } from "./studio-vrm-proportion-skirt-roots";

function node(name: string, parent: Object3D | null, x: number, y = 0, z = 0): Object3D {
  const object = new Object3D();
  object.name = name;
  object.position.set(x, y, z);
  parent?.add(object);
  return object;
}

/** hips 아래 좌우 고관절과 치마 뿌리 넷(좌·우·가운데·첫 마디가 아닌 조인트)을 둔 작은 리그. */
function rig() {
  const hips = node("hips", null, 0, 1);
  const left = node("leftUpperLeg", hips, 0.09, -0.02);
  const right = node("rightUpperLeg", hips, -0.09, -0.02);
  const leftRoot = node(studioVrmSkirtJointName("L_front", 0), hips, 0.074, -0.05, 0.11);
  const rightRoot = node(studioVrmSkirtJointName("R_back", 0), hips, -0.074, -0.05, -0.0);
  const centre = node(studioVrmSkirtJointName("C_back", 0), hips, 0, -0.05, -0.1);
  const lower = node(studioVrmSkirtJointName("L_front", 1), leftRoot, 0.01, -0.06, 0.01);
  return { hips, left, right, leftRoot, rightRoot, centre, lower };
}

describe("generated skirt root names", () => {
  it("names joints the way the generator does and recognises only the chain roots", () => {
    expect(studioVrmSkirtJointName("L_side", 0)).toBe("SkirtJoint_L_side_0");
    expect(isStudioVrmSkirtRootName("SkirtJoint_L_side_0")).toBe(true);
    expect(isStudioVrmSkirtRootName("SkirtJoint_L_side_1")).toBe(false);
    expect(isStudioVrmSkirtRootName("SkirtJoint_L_side_10")).toBe(false);
    expect(isStudioVrmSkirtRootName("J_Sec_L_SkirtBack0_01")).toBe(false);
    expect(isStudioVrmSkirtRootName("SkirtJoint__0")).toBe(false);
  });
});

describe("running body resize: generated skirt roots follow the hip joints", () => {
  it("pairs each side root with the hip joint on its side and leaves centred or foreign nodes alone", () => {
    const { hips, left, right } = rig();
    node("HairJoint_0", hips, 0.1);
    const follows = captureStudioVrmSkirtRootFollows(hips, [left, right]);
    expect(follows.map((follow) => [follow.node.name, follow.hipJoint.name])).toEqual([
      ["SkirtJoint_L_front_0", "leftUpperLeg"],
      ["SkirtJoint_R_back_0", "rightUpperLeg"],
    ]);
    expect(captureStudioVrmSkirtRootFollows(null, [left, right])).toEqual([]);
    // 고관절이 hips 의 직계 자식이 아니면 틀이 달라 짝짓지 않는다.
    const detached = rig();
    const pelvis = node("pelvis", detached.hips, 0);
    pelvis.add(detached.left);
    expect(captureStudioVrmSkirtRootFollows(detached.hips, [detached.left, detached.right]).map((follow) => follow.node.name)).toEqual([
      "SkirtJoint_R_back_0",
    ]);
  });

  it("moves each root by its hip joint's displacement, carries the chain along, and lands exactly on rest again", () => {
    const { hips, left, right, leftRoot, rightRoot, centre, lower } = rig();
    const follows = captureStudioVrmSkirtRootFollows(hips, [left, right]);
    const authored = [leftRoot, rightRoot, centre, lower].map((object) => object.position.toArray());
    expect(Object.is(rightRoot.position.z, -0)).toBe(true);

    left.position.set(0.144, -0.032, 0);
    right.position.set(-0.144, -0.032, 0);
    expect(followStudioVrmSkirtRoots(follows)).toBe(true);
    expect(leftRoot.position.x).toBeCloseTo(0.074 + 0.054, 12);
    expect(leftRoot.position.y).toBeCloseTo(-0.05 - 0.012, 12);
    expect(leftRoot.position.z).toBe(0.11);
    expect(rightRoot.position.x).toBeCloseTo(-0.074 - 0.054, 12);
    expect(centre.position.toArray()).toEqual(authored[2]);
    // 아래 마디는 로컬 위치를 지키고 뿌리를 따라 움직인다. 행렬도 바로 맞춰진다.
    expect(lower.position.toArray()).toEqual(authored[3]);
    expect(leftRoot.matrix.elements[12]).toBeCloseTo(leftRoot.position.x, 15);

    left.position.set(0.09, -0.02, 0);
    right.position.set(-0.09, -0.02, 0);
    expect(followStudioVrmSkirtRoots(follows)).toBe(true);
    expect([leftRoot, rightRoot, centre, lower].map((object) => object.position.toArray())).toEqual(authored);
    expect(Object.is(rightRoot.position.z, -0)).toBe(true);
  });

  it("writes nothing when a hip joint is not finite", () => {
    const { hips, left, right, leftRoot, rightRoot } = rig();
    const follows = captureStudioVrmSkirtRootFollows(hips, [left, right]);
    const authored = [leftRoot, rightRoot].map((object) => object.position.toArray());
    left.position.x = 0.12;
    right.position.x = Number.NaN;
    expect(followStudioVrmSkirtRoots(follows)).toBe(false);
    expect([leftRoot, rightRoot].map((object) => object.position.toArray())).toEqual(authored);
  });
});
