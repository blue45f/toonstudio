import * as THREE from "three";
import { describe, expect, it, vi } from "vitest";

import { createStudioVrmTempleContact, measureStudioVrmTempleContact } from "./studio-vrm-temple-contact";

function surface(height: (x: number) => number, name = "Hair") {
  const geometry = new THREE.PlaneGeometry(0.1, 0.1);
  const vertices = geometry.getAttribute("position");
  for (let i = 0; i < vertices.count; i++) vertices.setZ(i, height(vertices.getX(i)));
  const material = new THREE.MeshStandardMaterial();
  material.name = name;
  return new THREE.Mesh(geometry, material);
}

const origin = new THREE.Vector3();
const identity = new THREE.Quaternion();
const petal = new THREE.Vector3(0.02, -0.012, 0.005);

describe("머리핀 뒷면과 현재 헤어의 접촉", () => {
  it("삼각형 내부를 보간해 집게와 닿는 곳을 찾고 꽃잎 아래로 올라온 가닥에 여유를 준다", () => {
    const scene = new THREE.Group();
    scene.add(surface((x) => 0.2 * x + 0.004));
    // 집게 중앙 4mm, 꽃잎 위치 모발 8mm, 꽃잎 뒷면 5mm.
    const fitted = measureStudioVrmTempleContact(scene, origin, identity, 1, [petal]);
    expect(fitted.distance).toBeCloseTo(0.0035, 6);
    scene.clear().add(surface(() => -0.005));
    expect(measureStudioVrmTempleContact(scene, origin, identity, 1, [petal]).distance).toBeCloseTo(-0.0056, 6);
  });

  it("핀 한쪽의 모발이 솟으면 꽃 전체를 띄우기 전에 모발의 경사로 기울인다", () => {
    const scene = new THREE.Group().add(surface((x) => 0.4 * x + 0.004));
    const edge = new THREE.Vector3(0.02, 0, 0.002);
    const fit = measureStudioVrmTempleContact(scene, origin, identity, 1, [edge]);
    const tilted = edge.clone().applyQuaternion(fit.tilt);
    expect(fit.tilt.angleTo(identity)).toBeGreaterThan(0.1);
    expect(fit.tilt.angleTo(identity)).toBeLessThan(0.34);
    expect(fit.distance).toBeLessThan(0.008);
    expect(tilted.z + fit.distance).toBeGreaterThan(0.012);
  });

  it("보이지 않는 원본 모발과 윤곽선을 제외하고 회전된 착용면의 법선 방향을 유지한다", () => {
    const scene = new THREE.Group();
    const native = surface(() => 0.02);
    native.visible = false;
    const outline = surface(() => 0.026);
    outline.userData.studioVrmCustomPartOutline = true;
    const head = new THREE.Group();
    head.add(native, outline, surface(() => 0.003));
    head.quaternion.setFromEuler(new THREE.Euler(0.1, -Math.PI / 4, -0.2));
    head.position.set(0.1, 1.5, -0.13);
    scene.add(head);
    expect(measureStudioVrmTempleContact(scene, head.position, head.quaternion, 1, [petal]).distance).toBeCloseTo(0.0024, 6);
    expect(measureStudioVrmTempleContact(scene, origin, identity, 1, [petal]).distance).toBe(0);
  });

  it("깨진 정점 인덱스나 탐침 예산 초과는 원래 소켓으로 돌아간다", () => {
    const mesh = surface(() => 0.004);
    mesh.geometry.setIndex([0, 1, 100]);
    const scene = new THREE.Group().add(mesh);
    expect(measureStudioVrmTempleContact(scene, origin, identity, 1, [petal]).distance).toBe(0);
    expect(measureStudioVrmTempleContact(scene, origin, identity, 1, Array(121).fill(petal)).distance).toBe(0);
  });

  it("두 본 가중치와 활성 모프의 접촉 결과가 Three.js와 같고 각 본 행렬을 한 번만 곱한다", () => {
    const template = surface((x) => 0.003 + x * 0.15);
    const geometry = template.geometry;
    const vertices = geometry.getAttribute("position");
    const joints: number[] = [], weights: number[] = [], offsets: number[] = [];
    for (let i = 0; i < vertices.count; i++) {
      const w = vertices.getX(i) > 0 ? 0.75 : 0.35;
      joints.push(0, 1, 0, 0); weights.push(w, 1 - w, 0, 0); offsets.push(0, 0, 0.004);
    }
    geometry.setAttribute("skinIndex", new THREE.Uint16BufferAttribute(joints, 4));
    geometry.setAttribute("skinWeight", new THREE.Float32BufferAttribute(weights, 4));
    geometry.morphTargetsRelative = true;
    geometry.morphAttributes.position = [new THREE.Float32BufferAttribute(offsets, 3)];
    const mesh = new THREE.SkinnedMesh(geometry, template.material);
    if (!mesh.morphTargetInfluences) throw new Error("모프를 초기화할 수 없습니다.");
    mesh.morphTargetInfluences[0] = 0.6;
    const a = new THREE.Bone(), b = new THREE.Bone();
    mesh.add(a, b);
    mesh.bind(new THREE.Skeleton([a, b]));
    a.position.z = 0.002;
    b.rotation.y = 0.09;
    mesh.position.x = 0.006;
    const scene = new THREE.Group().add(mesh);
    scene.updateMatrixWorld(true);

    const baked = surface(() => 0);
    const bakedVertices = baked.geometry.getAttribute("position");
    const point = new THREE.Vector3();
    for (let i = 0; i < vertices.count; i++) {
      mesh.getVertexPosition(i, point).applyMatrix4(mesh.matrixWorld);
      bakedVertices.setXYZ(i, point.x, point.y, point.z);
    }
    const expected = measureStudioVrmTempleContact(baked, origin, identity, 1, [petal]);
    const multiply = vi.spyOn(THREE.Matrix4.prototype, "multiplyMatrices");
    const actual = measureStudioVrmTempleContact(scene, origin, identity, 1, [petal]);
    const skinProducts = multiply.mock.calls.filter(([left, right]) =>
      mesh.skeleton.bones.some((bone, i) => left === bone.matrixWorld && right === mesh.skeleton.boneInverses[i]));
    multiply.mockRestore();
    expect(expected.distance).toBeGreaterThan(0);
    expect(actual.distance).toBeCloseTo(expected.distance, 7);
    expect(actual.tilt.angleTo(expected.tilt)).toBeLessThan(1e-6);
    expect(skinProducts).toHaveLength(2);

    geometry.getAttribute("skinIndex").setY(0, 9);
    expect(measureStudioVrmTempleContact(scene, origin, identity, 1, [petal]).distance).toBe(0);
  });

  it("서로 다른 메시가 정점 번호를 공유해도 현재 메시의 안팎 판정을 따로 계산한다", () => {
    const outside = surface(() => 0.02);
    outside.position.x = 0.5;
    const crossing = surface(() => 0.004);
    // 평면의 네 꼭짓점은 모두 측정 범위 밖이지만 두 삼각형 내부가 집게를 받친다.
    const scene = new THREE.Group().add(outside, crossing);
    expect(measureStudioVrmTempleContact(scene, origin, identity, 1, [petal]).distance).toBeCloseTo(0.0034, 6);
  });

  it("매 프레임 정점을 다시 읽지 않고 실제 헤어가 교체될 때 접점을 갱신한다", () => {
    const scene = new THREE.Group(), head = new THREE.Group(), asset = new THREE.Group();
    const native = surface(() => 0.002);
    head.add(native); scene.add(head);
    const petals = surface(() => 0.008, "Camellia Petals");
    petals.material.userData.toonspectrum_tintable = true;
    asset.add(petals);
    const read = vi.spyOn(native, "getVertexPosition");
    const apply = createStudioVrmTempleContact(scene, head, asset);
    const first = new THREE.Vector3(), second = new THREE.Vector3();
    const neutral = { position: origin, rotation: identity };
    apply(first, identity.clone(), 1, neutral);
    const initialReads = read.mock.calls.length;
    const manual = new THREE.Quaternion().setFromEuler(new THREE.Euler(0.03, 0, -0.2));
    const ornamentTurn = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), THREE.MathUtils.degToRad(-8));
    const edited = manual.clone(), fitted = manual.clone();
    apply(new THREE.Vector3(), edited, 1, neutral);
    apply(new THREE.Vector3(), fitted, 1, { ...neutral, ornamentTurn });
    expect(fitted.angleTo(edited.multiply(ornamentTurn))).toBeLessThan(1e-6);
    expect(initialReads).toBeGreaterThan(0);
    // 꽃잎 네 귀퉁이 모두 삼각형에 닿는다.
    expect(first.z).toBeCloseTo(0.0014, 6);
    apply(second, identity.clone(), 1, neutral);
    expect(second.toArray()).toEqual(first.toArray());
    expect(read.mock.calls).toHaveLength(initialReads);
    const moved = new THREE.Vector3(0.015, 0.002, -0.006);
    apply(moved, identity.clone(), 1, neutral);
    expect(moved.x).toBeCloseTo(0.015);
    expect(moved.z).toBeCloseTo(-0.006 + first.z);
    expect(read.mock.calls).toHaveLength(initialReads);
    const forge = new THREE.Group(), replacement = surface(() => 0.009);
    forge.userData.toonSpectrumAvatarForge = true;
    replacement.userData.toonstudioComponent = "hair";
    native.visible = false;
    forge.add(replacement); head.add(forge);
    const updated = new THREE.Vector3();
    apply(updated, identity.clone(), 1, neutral);
    expect(updated.z).toBeCloseTo(0.0084, 6);
  });
});
