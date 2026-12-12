import { Box3, Group, Matrix4, Vector3 } from "three";
import { describe, expect, it } from "vitest";

import { rememberStageModelFootprint, writeStageContactMatrix } from "./studio-stage-model-contact";

function sample() {
  const group = new Group();
  group.position.set(4, 0, -1);
  group.updateMatrixWorld();
  const bounds = new Box3(new Vector3(3, 0, -1.5), new Vector3(6, 1.8, -0.5));
  rememberStageModelFootprint(group, bounds);
  const matrix = new Matrix4(), point = new Vector3();
  const sampleContact = (actor = false) => writeStageContactMatrix(group, actor, matrix, point);
  return { group, sampleContact, matrix };
}

describe("웹툰 장면의 접지 그림자", () => {
  it("원점과 실제 바닥 중심이 다른 모델도 끄는 동안 위치, 방향, 크기를 따라간다", () => {
    const { group, sampleContact, matrix } = sample();
    expect(sampleContact()).toBe(true);
    expect(new Vector3().setFromMatrixPosition(matrix).toArray()).toEqual([4.5, -0.001, -1]);
    group.position.x += 1.25;
    group.rotation.y = Math.PI / 2;
    group.scale.setScalar(2);
    expect(sampleContact()).toBe(true);
    const center = new Vector3().setFromMatrixPosition(matrix);
    expect(center.x).toBeCloseTo(5.25);
    expect(center.z).toBeCloseTo(-2);
    expect(matrix.determinant()).toBeGreaterThan(0);
    expect(new Vector3().setFromMatrixScale(matrix).x).toBeCloseTo(9.3);
  });

  it("팔을 벌린 인물은 전체 폭을 쓰지 않고 키에 맞게 발밑만 어둡게 한다", () => {
    const { sampleContact, matrix } = sample();
    expect(sampleContact(true)).toBe(true);
    expect(new Vector3().setFromMatrixScale(matrix).x).toBeCloseTo(0.936);
  });

  it("공중에 뜨거나 숨긴 모델과 비정상 경계에는 그리지 않는다", () => {
    const { group, sampleContact } = sample();
    group.position.y = 0.2;
    expect(sampleContact()).toBe(false);
    group.position.y = 0;
    group.visible = false;
    expect(sampleContact()).toBe(false);
    group.visible = true;
    group.rotation.z = Math.PI / 3;
    expect(sampleContact()).toBe(false);
    group.rotation.z = 0;
    rememberStageModelFootprint(group, new Box3());
    expect(sampleContact()).toBe(false);
  });
});
