import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { createStudioBg3dSectionPlane } from "../contracts/studio-bg3d-section-planes";
import { pickStudioBg3dSectionPoint } from "./StudioBg3dSectionPointer";
import { registerStudioBg3dCaptureExcludedObject } from "./studio-bg3d-capture-exclusion";

const rect = { left: 20, top: 30, width: 200, height: 100 };
function camera(position = new THREE.Vector3(0, 0, 5), target = new THREE.Vector3()) { const camera = new THREE.PerspectiveCamera(50, 2, 0.1, 100); camera.position.copy(position); camera.lookAt(target); camera.updateMatrixWorld(true); return camera; }
describe("면·세 점 선택의 실제 카메라 raycast", () => {
  it("부모 비균등 변환 아래 면의 월드 점과 inverse-transpose 법선을 사용한다", () => {
    const parent = new THREE.Group(), mesh = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.MeshStandardMaterial());
    parent.position.set(3, 1, -2); parent.rotation.y = Math.PI / 6; parent.scale.set(2, 3, 0.5); parent.add(mesh); parent.updateMatrixWorld(true);
    const normal = new THREE.Vector3(0, 0, 1).applyNormalMatrix(new THREE.Matrix3().getNormalMatrix(mesh.matrixWorld));
    const center = mesh.getWorldPosition(new THREE.Vector3());
    const hit = pickStudioBg3dSectionPoint({ camera: camera(center.clone().addScaledVector(normal, 5), center), objects: new Map([["model", parent]]), planes: [], rect, x: 120, y: 80, floor: false });
    expect(hit?.point[0]).toBeCloseTo(3); expect(hit?.point[1]).toBeCloseTo(1); expect(hit?.point[2]).toBeCloseTo(-2);
    expect(hit?.normal?.[0]).toBeCloseTo(normal.x); expect(hit?.normal?.[2]).toBeCloseTo(normal.z);
  });
  it("실제로 잘려 보이지 않는 앞 면을 건너뛰고 뒤의 남은 면을 고른다", () => {
    const near = new THREE.Mesh(new THREE.BoxGeometry(2, 2, 2), new THREE.MeshStandardMaterial()), far = near.clone(); far.position.z = -4;
    const objects = new Map<string, THREE.Object3D>([["near", near], ["far", far]]);
    const plane = createStudioBg3dSectionPlane("s", "단면", [0, 0, 0], [0, 0, -1]);
    const hit = pickStudioBg3dSectionPoint({ camera: camera(), objects, planes: [plane], rect, x: 120, y: 80, floor: false }); expect(hit?.point[2]).toBeCloseTo(-3);
    near.visible = false; registerStudioBg3dCaptureExcludedObject(far);
    expect(pickStudioBg3dSectionPoint({ camera: camera(), objects, planes: [], rect, x: 120, y: 80, floor: false })).toBeNull();
  });
  it("세 점 모드에만 바닥을 제공하며 뷰포트 밖 좌표와 0 크기는 거부한다", () => {
    const input = { camera: camera(new THREE.Vector3(0, 5, 5)), objects: new Map<string, THREE.Object3D>(), planes: [], rect, x: 120, y: 80, floor: true };
    expect(pickStudioBg3dSectionPoint(input)?.normal).toBeNull(); expect(pickStudioBg3dSectionPoint(input)?.point[1]).toBe(0);
    expect(pickStudioBg3dSectionPoint({ ...input, floor: false })).toBeNull(); expect(pickStudioBg3dSectionPoint({ ...input, x: 0 })).toBeNull();
    expect(pickStudioBg3dSectionPoint({ ...input, rect: { ...rect, width: 0 } })).toBeNull();
  });
  it("인스턴스의 면을 실제 인스턴스 월드 좌표에서 읽고 업로드된 ignore 표식은 신뢰하지 않는다", () => {
    const mesh = new THREE.InstancedMesh(new THREE.BoxGeometry(2, 2, 2), new THREE.MeshStandardMaterial(), 1);
    mesh.setMatrixAt(0, new THREE.Matrix4().makeTranslation(4, 0, 0)); mesh.userData.studioBg3dPlacementRaycastIgnore = true;
    const hit = pickStudioBg3dSectionPoint({ camera: camera(new THREE.Vector3(4, 0, 5), new THREE.Vector3(4, 0, 0)), objects: new Map([["instance", mesh]]), planes: [], rect, x: 120, y: 80, floor: false });
    expect(hit?.point[0]).toBeCloseTo(4); expect(hit?.point[2]).toBeCloseTo(1); expect(hit?.normal).toEqual([0, 0, 1]);
  });
});
