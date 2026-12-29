import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { beginStudioBg3dBillboardCapture, registerStudioBg3dBillboard, studioBg3dBillboardWorldMatrix, updateStudioBg3dBillboard } from "./studio-bg3d-billboard";

function camera(position: [number, number, number] = [4, 3, 8]) {
  const result = new THREE.PerspectiveCamera(); result.position.fromArray(position); result.lookAt(0, 1, 0); result.updateMatrixWorld(true); return result;
}
function sameMatrix(left: THREE.Matrix4, right: THREE.Matrix4) {
  left.elements.forEach((value, index) => expect(value).toBeCloseTo(right.elements[index], 10));
}

describe("실제 모델의 카메라 방향과 캡처 복원", () => {
  it("부모 비균일 배율 아래서도 발 기준점·월드 크기를 보존하고 카메라 평면과 나란하다", () => {
    const base = new THREE.Matrix4().compose(new THREE.Vector3(3, 1, -2), new THREE.Quaternion().setFromEuler(new THREE.Euler(0.5, 0.7, 0.2)), new THREE.Vector3(2, 3, 4));
    const pivot = new THREE.Vector3(0, -0.5, 0), view = camera();
    const result = studioBg3dBillboardWorldMatrix(base, pivot, view, "camera");
    expect(pivot.clone().applyMatrix4(result).distanceTo(pivot.clone().applyMatrix4(base))).toBeLessThan(1e-10);
    new THREE.Vector3().setFromMatrixScale(result).toArray().forEach((value, index) => expect(value).toBeCloseTo([2, 3, 4][index], 10));
    expect(new THREE.Vector3().setFromMatrixColumn(result, 2).normalize().dot(new THREE.Vector3().setFromMatrixColumn(view.matrixWorld, 2).normalize())).toBeCloseTo(1, 10);
  });
  it("세운 판은 카메라 높이·roll과 무관하게 월드 Y축을 유지하고 반사 배율도 보존한다", () => {
    const base = new THREE.Matrix4().makeScale(-2, 3, 1), view = camera([0, 10, 0]);
    const result = studioBg3dBillboardWorldMatrix(base, new THREE.Vector3(), view, "upright");
    expect(new THREE.Vector3().setFromMatrixColumn(result, 1).toArray()).toEqual([0, 3, 0]);
    expect(result.determinant()).toBeCloseTo(-6); expect(result.elements.every(Number.isFinite)).toBe(true);
  });
  it("실제 표시 행렬이 변할 때만 그림자 갱신 신호를 반환한다", () => {
    const display = new THREE.Group(), release = registerStudioBg3dBillboard(display, "camera");
    const view = camera(), rotation = display.quaternion.clone();
    expect(updateStudioBg3dBillboard(display, view)).toBe(true);
    expect(updateStudioBg3dBillboard(display, view)).toBe(false);
    expect(updateStudioBg3dBillboard(display, camera([-5, 1, 2]))).toBe(true);
    expect(display.quaternion.equals(rotation)).toBe(true);
    release();
  });
  it("캡처·중첩 캡처가 실제 카메라를 적용한 뒤 이전 뷰포트 행렬·등록 상태를 순서대로 복원한다", () => {
    const scene = new THREE.Scene(), parent = new THREE.Group(), display = new THREE.Group(); scene.add(parent); parent.add(display);
    parent.scale.set(2, 3, 4); parent.rotation.set(0.2, 0.5, 0.3); parent.position.set(1, 0, 2);
    const canonical = parent.matrix.clone(), release = registerStudioBg3dBillboard(display, "camera", new THREE.Vector3(0, -1, 0));
    updateStudioBg3dBillboard(display, camera()); parent.updateMatrix(); const originalParent = parent.matrix.clone(), viewport = display.matrix.clone();
    const restoreOuter = beginStudioBg3dBillboardCapture(scene, camera([-5, 1, 2])), outer = display.matrix.clone();
    expect(outer.equals(viewport)).toBe(false);
    const restoreInner = beginStudioBg3dBillboardCapture(scene, camera([8, 4, -2])); expect(display.matrix.equals(outer)).toBe(false);
    restoreInner(); sameMatrix(display.matrix, outer); restoreOuter(); sameMatrix(display.matrix, viewport);
    sameMatrix(parent.matrix, originalParent); expect(parent.matrix.equals(canonical)).toBe(false);
    release(); expect(display.matrixAutoUpdate).toBe(true); sameMatrix(display.matrix, new THREE.Matrix4());
    const after = display.matrix.clone(); beginStudioBg3dBillboardCapture(scene, camera([-5, 1, 2]))(); sameMatrix(display.matrix, after);
  });
  it("숨긴 부모는 건드리지 않고 뒤쪽 모델의 퇴화 변환이 실패해도 앞쪽 표시를 원복한다", () => {
    const scene = new THREE.Scene(), first = new THREE.Group(), parent = new THREE.Group(), second = new THREE.Group();
    scene.add(first, parent); parent.add(second);
    const release1 = registerStudioBg3dBillboard(first, "upright"), release2 = registerStudioBg3dBillboard(second, "camera");
    parent.visible = false; const restore = beginStudioBg3dBillboardCapture(scene, camera()); expect(second.matrix.equals(new THREE.Matrix4())).toBe(true); restore();
    parent.visible = true; parent.scale.set(0, 1, 1);
    expect(() => beginStudioBg3dBillboardCapture(scene, camera())).toThrow(/부모/); expect(first.matrix.equals(new THREE.Matrix4())).toBe(true);
    release1(); release2();
  });
});
