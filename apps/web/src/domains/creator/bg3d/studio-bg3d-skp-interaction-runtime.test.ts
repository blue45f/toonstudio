import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { stepStudioBg3dSkpInteractionState } from "../contracts/studio-bg3d-skp-interaction-state";
import { createStudioBg3dSkpInteractionController, findStudioBg3dSkpInteractionPath,
  settleStudioBg3dSkpInteractions } from "./studio-bg3d-skp-interaction-runtime";
import { STUDIO_BG3D_SKP_NODE_SOURCE_KEY } from "./studio-bg3d-skp-node-source";

function source(object: THREE.Object3D, properties: Record<string, string>, path = "0.1"): void {
  object.userData[STUDIO_BG3D_SKP_NODE_SOURCE_KEY] = {
    version: 1, path, definitionName: "문", guid: "", tag: "", hidden: false, properties,
  };
}
function nativeRotation(x: number, y: number, z: number): THREE.Quaternion {
  const basis = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), -Math.PI / 2);
  const euler = new THREE.Euler(x * Math.PI / 180, y * Math.PI / 180, z * Math.PI / 180, "XYZ");
  return basis.clone().multiply(new THREE.Quaternion().setFromEuler(euler)).multiply(basis.invert());
}

describe("구성요소의 실제 소유 클론 변환", () => {
  it("위치 delta는 자식 회전·배율을 중복 적용하지 않고 부모 좌표에서 움직인다", () => {
    const root = new THREE.Group(), part = new THREE.Group();
    root.rotation.y = 0.4; root.scale.set(2, 1, 3);
    part.position.set(2, 3, 4); part.rotation.z = Math.PI / 2; part.scale.set(2, 3, 4);
    source(part, { onclick: 'ANIMATE("X",0,10)', x: "0" }); root.add(part);
    const controller = createStudioBg3dSkpInteractionController(root);
    controller.setState(stepStudioBg3dSkpInteractionState(undefined, "0.1"));
    expect(part.position.toArray()).toEqual([2.254, 3, 4]);
    root.updateMatrixWorld(true);
    const expected = new THREE.Vector3(2.254, 3, 4).applyMatrix4(root.matrixWorld);
    expect(part.getWorldPosition(new THREE.Vector3()).distanceTo(expected)).toBeLessThan(1e-10);
    expect(part.scale.toArray()).toEqual([2, 3, 4]); controller.dispose();
  });

  it("원본 X 속성이 없으면 실제 부모 기준 위치에서 상태 주기를 시작한다", () => {
    const root = new THREE.Group(), part = new THREE.Group(); part.position.x = 0.254;
    source(part, { onclick: 'SET("X",0,10)' }); root.add(part);
    const controller = createStudioBg3dSkpInteractionController(root);
    controller.setState(stepStudioBg3dSkpInteractionState(undefined, "0.1"));
    expect(part.position.x).toBeCloseTo(0, 10); controller.dispose();
    expect(part.position.x).toBe(0.254);
  });

  it("복합 초기 Euler 각에서도 원본 피벗과 중첩 손잡이를 같은 절대 회전으로 옮긴다", () => {
    const root = new THREE.Group(), door = new THREE.Group(), handle = new THREE.Group();
    const residual = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), 0.17);
    door.quaternion.copy(residual).multiply(nativeRotation(20, 30, 40));
    door.position.set(2, 1, 3); handle.position.set(0.8, 0.3, 0.1); door.add(handle); root.add(door);
    source(door, { onclick: 'ANIMATE("RotZ",40,130)', rotx: "20", roty: "30", rotz: "40" });
    const controller = createStudioBg3dSkpInteractionController(root);
    controller.setState(stepStudioBg3dSkpInteractionState(undefined, "0.1"));
    const expectedRotation = residual.clone().multiply(nativeRotation(20, 30, 130));
    expect(Math.abs(door.quaternion.dot(expectedRotation))).toBeCloseTo(1, 10);
    const expectedHandle = handle.position.clone().applyQuaternion(expectedRotation).add(door.position);
    root.updateMatrixWorld(true);
    expect(handle.getWorldPosition(new THREE.Vector3()).distanceTo(expectedHandle)).toBeLessThan(1e-10);
    controller.dispose();
  });

  it("클릭 애니메이션·출력 확정·실행 취소·정리는 원본 캐시에 영향을 주지 않는다", () => {
    const cached = new THREE.Group(), door = new THREE.Group();
    source(door, { onclick: 'ANIMATESLOW("RotZ",0,90)', rotz: "0" }); cached.add(door);
    const clone = cached.clone(true), ownedDoor = clone.children[0];
    if (!ownedDoor) throw new Error("복제한 문이 없어요.");
    const controller = createStudioBg3dSkpInteractionController(clone);
    const first = stepStudioBg3dSkpInteractionState(undefined, "0.1");
    controller.setState(first, true); expect(controller.tick(0.2)).toBe(true);
    expect(ownedDoor.quaternion.angleTo(new THREE.Quaternion())).toBeGreaterThan(0);
    settleStudioBg3dSkpInteractions(clone);
    expect(ownedDoor.quaternion.angleTo(nativeRotation(0, 0, 90))).toBeLessThan(1e-7);
    expect(controller.tick(0.2)).toBe(false);
    controller.setState(undefined);
    expect(ownedDoor.quaternion.angleTo(new THREE.Quaternion())).toBeLessThan(1e-7);
    controller.setState(first, true); controller.tick(0.1); controller.dispose();
    expect(ownedDoor.quaternion.toArray()).toEqual(door.quaternion.toArray());
    expect(door.quaternion.toArray()).toEqual([0, 0, 0, 1]);
    createStudioBg3dSkpInteractionController(clone).dispose();
  });

  it("중간 애니메이션에서 다음 클릭은 현재 표시값부터 이어지고 재열기는 최종 단계로 복원한다", () => {
    const root = new THREE.Group(), part = new THREE.Group();
    source(part, { onclick: 'ANIMATE("X",0,10,20)', x: "0" }); root.add(part);
    const controller = createStudioBg3dSkpInteractionController(root);
    const first = stepStudioBg3dSkpInteractionState(undefined, "0.1");
    const second = stepStudioBg3dSkpInteractionState(first, "0.1");
    controller.setState(first, true); controller.tick(0.2); const current = part.position.x;
    controller.setState(second, true); expect(part.position.x).toBeCloseTo(current, 10);
    controller.tick(1); expect(part.position.x).toBeCloseTo(0.508, 10);
    controller.dispose();
    const reopened = createStudioBg3dSkpInteractionController(root);
    reopened.setState(second); expect(part.position.x).toBeCloseTo(0.508, 10); reopened.dispose();
  });

  it("없는 경로·지원하지 않는 수식은 변형 전에 거부하며 숨김 조상은 조작하지 않는다", () => {
    const root = new THREE.Group(), part = new THREE.Group(), mesh = new THREE.Group();
    source(part, { onclick: 'ANIMATE("RotZ",0,90)', rotz: "0" }); part.add(mesh); root.add(part);
    const controller = createStudioBg3dSkpInteractionController(root);
    expect(() => controller.setState({ version: 1, components: [{ path: "0.1", clicks: 1 }, { path: "0.9", clicks: 1 }] })).toThrow(/찾지 못했어요/u);
    expect(part.quaternion.toArray()).toEqual([0, 0, 0, 1]);
    expect(findStudioBg3dSkpInteractionPath(mesh)).toBe("0.1"); root.visible = false;
    expect(findStudioBg3dSkpInteractionPath(mesh)).toBeNull(); controller.dispose();
    source(part, { onclick: 'ANIMATE("RotZ",0,parent!angle)' });
    const unsupported = createStudioBg3dSkpInteractionController(root);
    expect(() => unsupported.setState(stepStudioBg3dSkpInteractionState(undefined, "0.1"))).toThrow(/찾지 못했어요/u);
    unsupported.dispose();
  });
});
