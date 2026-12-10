import { PerspectiveCamera, Vector3 } from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { describe, expect, it } from "vitest";
import { applyStudioBg3dViewToThreeCamera } from "./studio-bg3d-camera-application";
import { composeStudioBg3dDollyZoom, studioBg3dDollyDragFov } from "./studio-bg3d-dolly-zoom";
import type { StudioBg3dCameraSettings } from "./studio-bg3d-scene-document";

const BASE: StudioBg3dCameraSettings = { position: [0, 1, 8], target: [0, 1, 0], fovDegrees: 50, zoom: 1.4,
  lensShift: [0.17, -0.21], up: [Math.sin(Math.PI / 12), Math.cos(Math.PI / 12), 0], nearClip: 0.01 };

describe("클릭한 깊이의 돌리 줌", () => {
  it.each([20, 35, 65, 90, 120])("화각 %s에서 비중앙 고정점과 같은 깊이 평면의 실제 투영 크기를 보존한다", fov => {
    const anchor = [1.2, 1.7, -3] as const, camera = new PerspectiveCamera(50, 9 / 16, 0.01, 1000), orbit = new OrbitControls(camera);
    expect(applyStudioBg3dViewToThreeCamera(camera, orbit, BASE)).toBe(true); camera.updateMatrixWorld(true);
    const points = [new Vector3(...anchor), new Vector3(-0.4, 0.2, -3), new Vector3(2.1, 3, -3)];
    const before = points.map(point => point.clone().project(camera));
    const next = composeStudioBg3dDollyZoom(BASE, anchor, fov); if (!next) throw new Error("유효한 돌리 줌 계산 실패");
    expect(applyStudioBg3dViewToThreeCamera(camera, orbit, next)).toBe(true);
    for (let frame = 0; frame < 20; frame += 1) orbit.update(); camera.updateMatrixWorld(true);
    points.forEach((point, index) => { const after = point.clone().project(camera); expect(after.x).toBeCloseTo(before[index].x, 10); expect(after.y).toBeCloseTo(before[index].y, 10); });
    expect(next.up).toEqual(BASE.up); expect(next.zoom).toBe(BASE.zoom); expect(next.lensShift).toEqual(BASE.lensShift);
    expect(next.position[0]).toBe(BASE.position[0]); expect(next.position[1]).toBe(BASE.position[1]);
  });
  it("수평 2점 투시 잠금·렌즈 시프트를 보존하고 고정점보다 뒤의 배경 원근은 바꾼다", () => {
    const before: StudioBg3dCameraSettings = { ...BASE, up: [0, 1, 0], twoPointLocked: true };
    const next = composeStudioBg3dDollyZoom(before, [1, 2, 0], 90); if (!next) throw new Error("돌리 줌 없음");
    expect(next.twoPointLocked).toBe(true); expect(next.position[1]).toBe(next.target[1]); expect(next.lensShift).toEqual(BASE.lensShift);
    const camera = new PerspectiveCamera(50, 1, 0.01, 1000), orbit = new OrbitControls(camera), background = new Vector3(1, 2, -12);
    applyStudioBg3dViewToThreeCamera(camera, orbit, before); camera.updateMatrixWorld(true); const oldX = background.clone().project(camera).x;
    applyStudioBg3dViewToThreeCamera(camera, orbit, next); camera.updateMatrixWorld(true); expect(background.clone().project(camera).x).not.toBeCloseTo(oldX, 4);
  });
  it("평행 투영·카메라 뒤·near 내부·월드 예산 초과는 원본을 변경하지 않고 거부한다", () => {
    const bytes = JSON.stringify(BASE);
    expect(composeStudioBg3dDollyZoom({ ...BASE, projection: "orthographic" }, [0, 1, 0], 35)).toBeNull();
    expect(composeStudioBg3dDollyZoom(BASE, [0, 1, 9], 35)).toBeNull();
    expect(composeStudioBg3dDollyZoom(BASE, [0, 1, 7.999], 90)).toBeNull();
    expect(composeStudioBg3dDollyZoom(BASE, [0, 1, -9999], 10)).toBeNull();
    expect(composeStudioBg3dDollyZoom(BASE, [NaN, 1, 0], 35)).toBeNull();
    expect(composeStudioBg3dDollyZoom(BASE, [0, 1, 0], 121)).toBeNull(); expect(JSON.stringify(BASE)).toBe(bytes);
  });
  it("픽셀 드래그는 화면 높이로 정규화되고 화각 범위를 넘지 않는다", () => {
    expect(studioBg3dDollyDragFov(50, -100, 500)).toBe(studioBg3dDollyDragFov(50, -200, 1000));
    expect(studioBg3dDollyDragFov(50, -100, 500)).toBeGreaterThan(50);
    expect(studioBg3dDollyDragFov(50, 100000, 500)).toBe(10); expect(studioBg3dDollyDragFov(50, -100000, 500)).toBe(120);
    expect(studioBg3dDollyDragFov(50, 0, 0)).toBeNull(); expect(studioBg3dDollyDragFov(50, Infinity, 500)).toBeNull();
    expect(composeStudioBg3dDollyZoom(BASE, [1, 2, 0], BASE.fovDegrees)).toBe(BASE);
  });
});
