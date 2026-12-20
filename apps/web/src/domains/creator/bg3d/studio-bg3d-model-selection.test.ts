import * as THREE from "three";
import { describe, expect, it, vi } from "vitest";
import { hideStudioBg3dCaptureExcludedObjects, isStudioBg3dCaptureExcludedObject } from "./studio-bg3d-capture-exclusion";
import { createStudioBg3dModelSelection, invalidateStudioBg3dSkinnedBounds } from "./studio-bg3d-model-selection";
import { computeStudioBg3dAutoFitScale } from "./studio-bg3d-model-scale-contract";

function selectionFixture(mesh: THREE.Mesh) {
  const scene = new THREE.Scene();
  const placement = new THREE.Group(), facing = new THREE.Group(), root = new THREE.Group();
  scene.add(placement);
  placement.add(facing);
  facing.add(root);
  root.add(mesh);
  const selection = createStudioBg3dModelSelection(scene, root, "actor");
  const line = scene.getObjectByProperty("isLineSegments", true);
  if (!(line instanceof THREE.LineSegments) || !line.parent) throw new Error("선택선이 없습니다.");
  const frame = line.parent;
  const sync = () => {
    selection.sync(false);
    scene.updateMatrixWorld(true);
    return new THREE.Box3().setFromObject(line, true);
  };
  return { scene, placement, facing, root, selection, line, frame, sync };
}

function actorMesh() {
  const geometry = new THREE.BoxGeometry(0.4, 1, 0.4);
  const count = geometry.getAttribute("position").count;
  const weights = new Float32Array(count * 4);
  for (let i = 0; i < count; i++) weights[i * 4] = 1;
  geometry.setAttribute("skinIndex", new THREE.Uint16BufferAttribute(new Uint16Array(count * 4), 4));
  geometry.setAttribute("skinWeight", new THREE.Float32BufferAttribute(weights, 4));
  const mesh = new THREE.SkinnedMesh(geometry, new THREE.MeshBasicMaterial());
  const bone = new THREE.Bone();
  mesh.add(bone);
  mesh.bind(new THREE.Skeleton([bone]));
  return { mesh, geometry, bone };
}

function expectSameBounds(actual: THREE.Box3, expected: THREE.Box3) {
  expect(actual.min.distanceTo(expected.min)).toBeLessThan(1e-5);
  expect(actual.max.distanceTo(expected.max)).toBeLessThan(1e-5);
}

describe("장면에서 선택한 인물과 소품의 외곽선", () => {
  it.each([
    { name: "서윤", width: 1.511, height: 1.65, depth: 0.381, yaw: 0.9 },
    { name: "정류장", width: 4.479, height: 2.7, depth: 1.475, yaw: -0.044 },
  ])("$name 원본의 정규화와 배치 배율을 한 번씩만 반영한다", ({ width, height, depth, yaw }) => {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(width, height, depth), new THREE.MeshBasicMaterial());
    mesh.position.set(0.12, height / 2, -0.17);
    const { placement, facing, root, selection, sync } = selectionFixture(mesh);
    root.scale.setScalar(computeStudioBg3dAutoFitScale([width, height, depth]));
    placement.scale.setScalar(1 / root.scale.x);
    placement.rotation.y = yaw;
    placement.position.set(-0.57, 0, 0.42);
    const bounds = sync();
    expect(bounds.min.y).toBeCloseTo(0, 5);
    expect(bounds.max.y).toBeCloseTo(height, 5);
    expectSameBounds(bounds, new THREE.Box3().setFromObject(root, true));
    placement.position.x += 2;
    placement.rotation.set(-0.17, 0.4, 0);
    placement.scale.multiply(new THREE.Vector3(-1, 1.4, 2));
    facing.rotation.y = -0.6;
    root.position.set(-0.3, 0.5, 0);
    expectSameBounds(sync(), new THREE.Box3().setFromObject(root, true));
    selection.dispose();
    mesh.geometry.dispose();
    mesh.material.dispose();
  });

  it("얼굴과 손을 살펴볼 때 선택선만 숨기고 전신으로 돌아오면 여덟 모서리를 복원한다", () => {
    const { mesh } = actorMesh();
    const { scene, selection, frame, line } = selectionFixture(mesh);
    const perspective = new THREE.PerspectiveCamera(35, 4 / 3, 0.01, 100);
    const orthographic = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.01, 100);
    for (const camera of [perspective, orthographic]) {
      camera.position.set(0, 0, 4);
      camera.updateMatrixWorld();
      selection.sync(false, camera);
      expect(frame.visible).toBe(true);
      camera.zoom = 4;
      camera.updateProjectionMatrix();
      selection.sync(false, camera);
      expect(frame.visible).toBe(false);
      expect(mesh.visible).toBe(true);
      camera.zoom = 1;
      camera.updateProjectionMatrix();
      selection.sync(false, camera);
      expect(frame.visible).toBe(true);
    }
    const positions = line.geometry.getAttribute("position");
    expect(positions.count).toBe(48);
    for (let i = 0; i < positions.count; i += 2) {
      const corner = new THREE.Vector3().fromBufferAttribute(positions, i);
      const end = new THREE.Vector3().fromBufferAttribute(positions, i + 1);
      expect(corner.distanceTo(end)).toBeLessThanOrEqual(0.15);
    }
    scene.updateMatrixWorld(true);
    expectSameBounds(new THREE.Box3().setFromObject(line, true), new THREE.Box3().setFromObject(mesh, true));
    selection.dispose();
    mesh.skeleton.dispose();
    mesh.geometry.dispose();
    mesh.material.dispose();
  });

  it("포즈를 바꾼 뒤 실제 정점과 레이 경계를 갱신하고 이동·회전만 할 때는 정점을 다시 읽지 않는다", () => {
    const { mesh, geometry, bone } = actorMesh();
    const { placement, root, selection, sync } = selectionFixture(mesh);
    root.scale.setScalar(1.25);
    placement.scale.setScalar(0.8);
    expect(sync().max.y).toBeCloseTo(0.5);
    const ray = new THREE.Raycaster(new THREE.Vector3(0, 2, 2), new THREE.Vector3(0, 0, -1));
    expect(ray.intersectObject(placement)).toHaveLength(0);
    bone.position.y = 2;
    invalidateStudioBg3dSkinnedBounds(root);
    selection.invalidate();
    expect(sync().max.y).toBeCloseTo(2.5);
    expect(ray.intersectObject(placement)[0]?.object).toBe(mesh);
    const readVertex = vi.spyOn(mesh, "getVertexPosition");
    placement.rotation.y = 1.2;
    placement.position.set(2, 1, 0);
    expect(sync().max.y).toBeCloseTo(3.5);
    sync();
    expect(readVertex).not.toHaveBeenCalled();
    readVertex.mockRestore();
    // 선택 해제 후에도 이전 포즈의 상자·구가 새로운 위치의 레이 교차를 막지 않는다.
    selection.dispose();
    bone.position.y = 4;
    invalidateStudioBg3dSkinnedBounds(root);
    placement.updateMatrixWorld(true);
    ray.ray.origin.set(2, 5, 2);
    expect(ray.intersectObject(placement)[0]?.object).toBe(mesh);
    mesh.skeleton.dispose();
    geometry.dispose();
    mesh.material.dispose();
  });

  it("형태 변형의 현재 가중치와 보이는 복수 배치만 경계에 포함한다", () => {
    const geometry = new THREE.BoxGeometry();
    const target = geometry.getAttribute("position").clone();
    for (let index = 0; index < target.count; index++) target.setY(index, target.getY(index) + 2);
    geometry.morphAttributes.position = [target];
    const mesh = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial());
    if (!mesh.morphTargetInfluences) throw new Error("형태 변형이 없습니다.");
    mesh.morphTargetInfluences[0] = 0.25;
    const { root, selection, sync } = selectionFixture(mesh);
    const copies = new THREE.InstancedMesh(new THREE.BoxGeometry(), mesh.material, 2);
    copies.setMatrixAt(0, new THREE.Matrix4().makeTranslation(2, 0, 0));
    copies.setMatrixAt(1, new THREE.Matrix4().makeTranslation(-3, 0, 0));
    root.add(copies);
    const full = sync();
    expect(full.min.x).toBeCloseTo(-3.5);
    expect(full.max.x).toBeCloseTo(2.5);
    expect(full.max.y).toBeCloseTo(1);
    copies.visible = false;
    mesh.morphTargetInfluences[0] = 0.5;
    selection.invalidate();
    const changed = sync();
    expect(changed.max.x).toBeCloseTo(0.5);
    expect(changed.max.y).toBeCloseTo(1.5);
    selection.dispose();
    copies.dispose();
    copies.geometry.dispose();
    geometry.dispose();
    mesh.material.dispose();
  });

  it("원고 출력과 히트 검사에서 제외하고 부모 숨김과 연결 해제에 따라 선만 정리한다", () => {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial());
    const { scene, placement, root, selection, line, frame, sync } = selectionFixture(mesh);
    sync();
    expect(frame.visible).toBe(true);
    expect(placement.getObjectById(line.id)).toBeUndefined();
    expect(line.userData.studioBg3dSelectionHighlightFor).toBe("actor");
    expect(isStudioBg3dCaptureExcludedObject(line)).toBe(true);
    const ray = new THREE.Raycaster(new THREE.Vector3(0.5, 0.5, 2), new THREE.Vector3(0, 0, -1));
    expect(ray.intersectObject(frame)).toHaveLength(0);
    const restore = hideStudioBg3dCaptureExcludedObjects(scene);
    sync();
    expect(line.visible).toBe(false);
    expect(mesh.visible).toBe(true);
    restore();
    expect(line.visible).toBe(true);
    placement.visible = false;
    sync();
    expect(frame.visible).toBe(false);
    placement.visible = true;
    sync();
    expect(frame.visible).toBe(true);
    root.removeFromParent();
    sync();
    expect(frame.visible).toBe(false);
    const releaseGeometry = vi.fn(), releaseMaterial = vi.fn(), releaseSource = vi.fn();
    line.geometry.addEventListener("dispose", releaseGeometry);
    if (Array.isArray(line.material)) throw new Error("선택선에 단일 재질이 필요합니다.");
    line.material.addEventListener("dispose", releaseMaterial);
    mesh.geometry.addEventListener("dispose", releaseSource);
    selection.dispose();
    expect(scene.getObjectById(line.id)).toBeUndefined();
    expect(releaseGeometry).toHaveBeenCalledOnce();
    expect(releaseMaterial).toHaveBeenCalledOnce();
    expect(releaseSource).not.toHaveBeenCalled();
    mesh.geometry.dispose();
    mesh.material.dispose();
  });
});
