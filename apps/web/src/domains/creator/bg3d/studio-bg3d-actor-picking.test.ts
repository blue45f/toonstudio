import { Group, Mesh, MeshBasicMaterial, Raycaster, SphereGeometry, Vector3, type Object3D } from "three";
import { describe, expect, it } from "vitest";

import { createStageActorRaycast } from "./studio-bg3d-actor-picking";

function actorFixture() {
  const root = new Group();
  const selection = new Group();
  const bone = (x: number, y: number, z = 0) => {
    const node = new Group();
    node.position.set(x, y, z);
    root.add(node);
    return node;
  };
  const wrist = bone(0.32, 0.85);
  const bones = new Map<string, Object3D>([
    ["hips", bone(0, 0.87)], ["spine", bone(0, 1.02)], ["chest", bone(0, 1.23)], ["head", bone(0, 1.52)],
    ["leftUpperArm", bone(0.17, 1.29)], ["leftLowerArm", bone(0.24, 1.06)], ["leftHand", wrist],
    ["rightUpperLeg", bone(-0.07, 0.8)], ["rightLowerLeg", bone(-0.08, 0.41)], ["rightFoot", bone(-0.09, 0.06)],
  ]);
  root.add(selection);
  selection.raycast = createStageActorRaycast(name => bones.get(name) ?? null);
  root.updateMatrixWorld(true);
  return { root, selection, wrist };
}

function forward(x: number, y: number) {
  return new Raycaster(new Vector3(x, y, 3), new Vector3(0, 0, -1));
}

describe("3D 배경에서 원고 인물 선택", () => {
  it("몸통 옆으로 보이는 소품과 앞에 놓인 소품이 인물의 선택 영역에 가리지 않는다", () => {
    const { selection } = actorFixture();
    const prop = new Mesh(new SphereGeometry(0.05), new MeshBasicMaterial());
    const objects = [selection, prop];
    const point = (x: number, z: number) => {
      prop.position.set(x, 1, z);
      prop.updateMatrixWorld();
      return forward(x, 1).intersectObjects(objects)[0]?.object;
    };
    expect(point(0.55, 0.2)).toBe(prop);
    expect(point(0, 0.26)).toBe(prop);
    expect(point(0, -0.2)).toBe(selection);
    expect(forward(0.55, 1).intersectObject(selection)).toHaveLength(0);
    prop.geometry.dispose();
    prop.material.dispose();
  });

  it("팔을 들면 손의 선택 범위도 이동하고 얼굴·정강이도 누를 수 있다", () => {
    const { root, selection, wrist } = actorFixture();
    const selected = (x: number, y: number) => forward(x, y).intersectObject(selection);
    expect(selected(0, 1.67)).toHaveLength(1);
    expect(selected(-0.08, 0.3)).toHaveLength(1);
    expect(selected(0.32, 0.85)).toHaveLength(1);
    expect(selected(0.8, 1.28)).toHaveLength(0);
    wrist.position.set(0.8, 1.28, 0.2);
    root.updateMatrixWorld();
    expect(selected(0.8, 1.28)).toHaveLength(1);
    expect(selected(0.32, 0.85)).toHaveLength(0);
  });

  it("크기·방향이 바뀐 인물의 실제 위치로 판정하고 카메라 범위를 지킨다", () => {
    const { root, selection } = actorFixture();
    root.position.set(-2, 1, 1);
    root.rotation.y = Math.PI;
    root.scale.setScalar(2);
    root.updateMatrixWorld();
    expect(forward(0, 1).intersectObject(selection)).toHaveLength(0);
    const ray = forward(-2, 3);
    const [before] = ray.intersectObject(selection);
    expect(before?.distance).toBeCloseTo(2 - 0.163 * 2, 5);
    expect(before?.point.z).toBeCloseTo(1 + 0.163 * 2, 5);
    ray.far = 1;
    expect(ray.intersectObject(selection)).toHaveLength(0);
    ray.far = 10;
    ray.near = 4;
    expect(ray.intersectObject(selection)).toHaveLength(0);
  });
});
