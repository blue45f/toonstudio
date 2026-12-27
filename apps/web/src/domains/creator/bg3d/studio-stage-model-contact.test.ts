import { Bone, Box3, Group, InstancedMesh, Matrix4, MeshBasicMaterial, PlaneGeometry, Skeleton, SkinnedMesh, Vector3 } from "three";
import { describe, expect, it, vi } from "vitest";

import {
  createStageContactBatch, forgetStageModelFootprint, rememberStageModelFootprint,
  writeStageContactMatrix, writeStageFootContactMatrix,
} from "./studio-stage-model-contact";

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

function rig(style: "stage" | "mixamorig" | "bip" = "stage") {
  const group = new Group(), root = new Group(), skin = new SkinnedMesh();
  group.add(root);
  root.add(skin);
  const bones: Bone[] = [];
  const joint = (name: string, parent: Group | Bone, x = 0, y = 0, z = 0) => {
    const bone = new Bone();
    bone.name = name;
    bone.position.set(x, y, z);
    bones.push(bone);
    parent.add(bone);
    return bone;
  };
  const prefix = style === "stage" ? "" : style === "bip" ? "J_Bip_C_" : "mixamorig";
  const hips = joint(prefix + "Hips", root, 0, 0.94);
  joint(prefix + (style === "bip" ? "Spine" : style === "stage" ? "Spine02" : "Spine2"), hips);
  const leg = (side: "Left" | "Right", x: number) => {
    const name = style === "bip" ? "J_Bip_" + side[0] + "_" : prefix + side;
    const thigh = joint(name + (style === "bip" ? "UpperLeg" : "UpLeg"), hips, x);
    const shin = joint(name + (style === "bip" ? "LowerLeg" : "Leg"), thigh, 0, -0.43);
    const ankle = joint(name + "Foot", shin, 0, -0.41);
    const toe = joint(name + "ToeBase", ankle, 0, -0.06, 0.12);
    return { thigh, shin, ankle, toe };
  };
  const left = leg("Left", 0.12), right = leg("Right", -0.12);
  if (style === "stage") {
    joint("headfront", hips);
    while (bones.length < 24) joint("joint-" + bones.length, hips);
  }
  group.updateMatrixWorld(true);
  skin.bind(new Skeleton(bones));
  // 팔을 뻗어 전신 경계의 중심은 두 발 사이에서 크게 벗어나 있다.
  const bounds = new Box3(new Vector3(-0.2, 0, -0.2), new Vector3(1.4, 1.7, 0.6));
  const measure = () => {
    group.updateMatrixWorld(true);
    rememberStageModelFootprint(group, bounds, root);
  };
  measure();
  return { group, root, skin, left, right, measure };
}

describe("웹툰 장면의 접지 그림자", () => {
  it("같은 자세는 다시 올리지 않고 바뀐 발의 행렬과 그림자 농도만 갱신한다", () => {
    const { group, left, right } = rig();
    const batch = createStageContactBatch(1);
    const mesh = new InstancedMesh(new PlaneGeometry(), new MeshBasicMaterial(), batch.capacity);
    const update = (softOnly = false) => batch.finish(mesh, batch.append(mesh, 0, group, true, softOnly));
    update();
    const version = mesh.instanceMatrix.version, colorVersion = batch.colors.version;
    expect(version).toBeGreaterThan(0);
    const write = vi.spyOn(mesh, "setMatrixAt");
    update();
    expect(write).not.toHaveBeenCalled();
    expect(mesh.instanceMatrix.version).toBe(version);
    expect(batch.colors.version).toBe(colorVersion);

    right.thigh.position.z += 0.32;
    update();
    expect(write).toHaveBeenCalledExactlyOnceWith(1, expect.any(Matrix4));
    expect(mesh.instanceMatrix.version).toBe(version + 1);
    expect(batch.colors.version).toBe(colorVersion);
    update(true);
    expect(mesh.instanceMatrix.version).toBe(version + 1);
    expect(batch.colors.version).toBe(colorVersion + 1);

    // 앞 발이 사라지면 뒤 발을 첫 칸으로 옮긴다. 끝에서만 줄어들면 그릴 개수만 바뀐다.
    left.ankle.visible = false;
    update(true);
    expect(mesh.count).toBe(1);
    expect(mesh.instanceMatrix.version).toBe(version + 2);
    const matrix = new Matrix4();
    mesh.getMatrixAt(0, matrix);
    expect(matrix.elements[14]).toBeCloseTo(0.38);
    right.ankle.visible = false;
    update(true);
    expect(mesh.count).toBe(0);
    right.ankle.visible = true;
    update(true);
    expect(mesh.count).toBe(1);
    expect(mesh.instanceMatrix.version).toBe(version + 2);
  });

  it("단상이 다른 두 발에 각각 그림자를 놓고 발을 들면 해당 발만 흐려진다", () => {
    const { group, left } = rig("mixamorig");
    const matrix = new Matrix4();
    group.position.y = 0.28;
    left.thigh.position.y = 0.14;
    const floor = (x: number) => x > 0 ? 0.42 : 0.28;
    const batch = createStageContactBatch(1);
    const mesh = new InstancedMesh(new PlaneGeometry(), new MeshBasicMaterial(), batch.capacity);
    const update = () => batch.finish(mesh, batch.append(mesh, 0, group, true, true, floor));
    update();
    expect(mesh.count).toBe(2);
    mesh.getMatrixAt(0, matrix);
    expect(matrix.elements[13]).toBeCloseTo(0.422);
    mesh.getMatrixAt(1, matrix);
    expect(matrix.elements[13]).toBeCloseTo(0.282);
    left.thigh.position.y += 0.06;
    update();
    expect(batch.colors.getW(0)).toBeLessThan(batch.colors.getW(1));
    left.thigh.position.y += 0.14;
    update();
    expect(mesh.count).toBe(1);
    group.position.y += 0.18;
    update();
    expect(mesh.count).toBe(0);
  });

  it("발판 끝에 걸친 발은 닿는 쪽에만 놓고 빈 공간에는 투영하지 않는다", () => {
    const { group } = rig();
    const matrix = new Matrix4();
    group.position.y = 0.28;
    const end = (_x: number, _y: number, z: number) => z > 0.05 ? null : 0.28;
    expect(writeStageFootContactMatrix(group, "left", matrix, end)).toBeCloseTo(0.5);
    expect(matrix.elements[13]).toBeCloseTo(0.282);
    expect(matrix.elements[14]).toBeCloseTo(0);
    expect(writeStageFootContactMatrix(group, "right", matrix, () => null)).toBe(0);
  });

  it("리그가 없는 인물과 소품도 현재 바닥과의 거리만큼 그림자를 옅게 한다", () => {
    const { group, matrix } = sample();
    const batch = createStageContactBatch(1);
    const mesh = new InstancedMesh(new PlaneGeometry(), new MeshBasicMaterial(), batch.capacity);
    const append = (actor: boolean) => batch.append(mesh, 0, group, actor, false, () => 1.72);
    group.position.y = 1.72;
    expect(append(true)).toBe(1);
    mesh.getMatrixAt(0, matrix);
    expect(matrix.elements[13]).toBeCloseTo(1.722);
    const grounded = batch.colors.getW(0);
    group.position.y += 0.06;
    expect(append(false)).toBe(1);
    expect(batch.colors.getW(0)).toBeGreaterThan(0);
    expect(batch.colors.getW(0)).toBeLessThan(grounded);
    group.position.y += 0.1;
    expect(append(true)).toBe(0);
    expect(append(false)).toBe(0);
  });

  it.each(["stage", "mixamorig", "bip"] as const)("%s 인물은 전신 경계 대신 발목에서 발끝으로 각각 놓는다", style => {
    const { group, root, skin, left } = rig(style);
    const vertex = vi.spyOn(skin, "getVertexPosition");
    const traverse = vi.spyOn(root, "traverseVisible");
    const matrix = new Matrix4();
    const original = skin.skeleton.boneInverses.map(inverse => inverse.clone());
    expect(writeStageFootContactMatrix(group, "left", matrix)).toBe(1);
    const center = new Vector3().setFromMatrixPosition(matrix);
    expect(center.x).toBeCloseTo(0.12);
    expect(center.z).toBeCloseTo(0.06);
    expect(center.y).toBe(-0.001);
    const width = new Vector3().setFromMatrixScale(matrix).x;
    expect(matrix.determinant()).toBeGreaterThan(0);
    left.thigh.position.z += 0.32;
    group.position.set(3, 0, -2);
    group.rotation.y = Math.PI / 2;
    group.scale.setScalar(1.5);
    expect(writeStageFootContactMatrix(group, "left", matrix)).toBe(1);
    center.setFromMatrixPosition(matrix);
    expect(center.x).toBeCloseTo(3 + (0.32 + 0.06) * 1.5);
    expect(center.z).toBeCloseTo(-2 - 0.12 * 1.5);
    expect(new Vector3().setFromMatrixScale(matrix).x).toBeCloseTo(width * 1.5);
    expect(matrix.elements[0]).toBeCloseTo(0);
    expect(writeStageFootContactMatrix(group, "right", matrix)).toBe(1);
    expect(matrix.elements[14]).toBeCloseTo(-2 + 0.12 * 1.5);
    expect(vertex).not.toHaveBeenCalled();
    expect(traverse).not.toHaveBeenCalled();
    expect(skin.skeleton.boneInverses).toEqual(original);
  });

  it("발끝만 들면 뒤꿈치로 좁아지고 두 발을 들면 가운데 그림자도 남기지 않는다", () => {
    const { group, left, right } = rig();
    const matrix = new Matrix4();
    left.ankle.rotation.x = -0.55;
    const partial = writeStageFootContactMatrix(group, "left", matrix);
    expect(partial).toBeGreaterThan(0);
    expect(partial).toBeLessThan(1);
    expect(matrix.elements[14]).toBeLessThan(0.06);
    left.ankle.rotation.x = 0;
    left.thigh.position.y = 0.06;
    const batch = createStageContactBatch(2);
    const mesh = new InstancedMesh(new PlaneGeometry(), new MeshBasicMaterial(), batch.capacity);
    batch.finish(mesh, batch.append(mesh, 0, group, true, false));
    expect(mesh.count).toBe(2);
    expect(batch.colors.getW(0)).toBeGreaterThan(0);
    expect(batch.colors.getW(0)).toBeLessThan(batch.colors.getW(1));
    expect(batch.colors.getW(1)).toBeCloseTo(0.4);
    const version = batch.colors.version;
    batch.finish(mesh, batch.append(mesh, 0, group, true, false));
    expect(batch.colors.version).toBe(version);
    left.thigh.position.y = 0.2;
    expect(batch.append(mesh, 0, group, true, true)).toBe(1);
    expect(batch.colors.getW(0)).toBeCloseTo(0.53);
    mesh.getMatrixAt(0, matrix);
    expect(matrix.elements[12]).toBeCloseTo(-0.12);
    right.thigh.position.y = 0.2;
    batch.finish(mesh, batch.append(mesh, 0, group, true, true));
    expect(mesh.count).toBe(0);
    expect(batch.append(mesh, 0, group, false, true)).toBe(1);
    expect(batch.colors.getW(0)).toBeCloseTo(0.31);
  });

  it("다른 인물의 발이나 끊어진 관절은 추측하지 않고 숨김·교체 뒤에는 접점을 버린다", () => {
    const { group, root, right, measure } = rig();
    const matrix = new Matrix4();
    group.visible = false;
    expect(writeStageFootContactMatrix(group, "right", matrix)).toBe(0);
    group.visible = true;
    root.visible = false;
    expect(writeStageFootContactMatrix(group, "left", matrix)).toBe(0);
    expect(writeStageContactMatrix(group, false, matrix, new Vector3())).toBe(false);
    root.visible = true;
    const other = rig("bip");
    root.add(other.root);
    measure();
    expect(writeStageFootContactMatrix(group, "left", matrix)).toBeNull();
    root.remove(other.root);
    right.shin.add(right.toe);
    measure();
    expect(writeStageFootContactMatrix(group, "left", matrix)).toBeNull();
    expect(writeStageContactMatrix(group, true, matrix, new Vector3())).toBe(true);
    forgetStageModelFootprint(group);
    expect(writeStageContactMatrix(group, true, matrix, new Vector3())).toBe(false);
  });

  it("복제본 밖의 스킨 본은 그림자를 위해 갱신하지 않는다", () => {
    const { group, skin, measure } = rig();
    const source = rig();
    skin.skeleton = source.skin.skeleton;
    measure();
    const update = vi.spyOn(source.left.toe, "updateWorldMatrix");
    expect(writeStageFootContactMatrix(group, "left", new Matrix4())).toBeNull();
    expect(update).not.toHaveBeenCalled();
  });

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
