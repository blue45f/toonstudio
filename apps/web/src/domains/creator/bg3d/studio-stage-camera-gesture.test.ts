// @vitest-environment jsdom
import { PerspectiveCamera } from "three";
import { OrbitControls } from "three-stdlib";
import { describe, expect, it, vi } from "vitest";

import { bindStudioStageCameraGesture } from "./studio-stage-camera-gesture";

function fixture(height = 256) {
  const viewport = document.createElement("div");
  document.body.append(viewport);
  Object.defineProperty(viewport, "clientHeight", { value: height });
  viewport.setPointerCapture = vi.fn();
  viewport.releasePointerCapture = vi.fn();
  const camera = new PerspectiveCamera(35);
  camera.position.set(0, 1.3, 5);
  const controls = new OrbitControls(camera, viewport);
  controls.target.set(0, 1.1, 0);
  controls.enableDamping = true;
  controls.dampingFactor = 0.08;
  controls.update();
  const detach = bindStudioStageCameraGesture(controls);
  function touch(type: string, y: number) {
    viewport.dispatchEvent(new PointerEvent(type, { pointerId: 1, pointerType: "touch", clientX: 140, clientY: y, bubbles: true }));
  }
  function dispose() {
    detach?.();
    controls.dispose();
    viewport.remove();
  }
  return { camera, controls, touch, detach, viewport, dispose };
}

describe("장면 도우미의 직접 카메라 조작", () => {
  it.each([256, 480, 740])("높이 %ipx에서 40px만큼 밀면 10도 돌고 손을 놓는 즉시 멈춘다", height => {
    const { camera, controls, touch, dispose } = fixture(height);
    try {
      const start = controls.getPolarAngle();
      const radius = controls.target.distanceTo(camera.position);
      touch("pointerdown", 164);
      touch("pointermove", 124);
      touch("pointerup", 124);
      const end = camera.position.clone();
      for (let i = 0; i < 20; i++) controls.update();
      expect(end.distanceTo(camera.position)).toBeLessThan(1e-8);
      expect((controls.getPolarAngle() - start) * 180 / Math.PI).toBeCloseTo(10, 6);
      expect(camera.position.y).toBeGreaterThan(0.08);
      expect(controls.target.distanceTo(camera.position)).toBeCloseTo(radius, 7);
      expect(controls.enableDamping).toBe(true);
      expect(controls.rotateSpeed).toBe(1);
    } finally { dispose(); }
  });

  it("길게 끌어도 바닥 위에서 멈추고 같은 동작 중 반대로 끌면 다시 올라간다", () => {
    const { camera, controls, touch, dispose } = fixture();
    try {
      const radius = controls.target.distanceTo(camera.position);
      const target = controls.target.clone();
      touch("pointerdown", 220);
      touch("pointermove", 40);
      expect(camera.position.y).toBeCloseTo(0.08, 6);
      expect(controls.target.distanceTo(target)).toBeLessThan(1e-8);
      expect(controls.target.distanceTo(camera.position)).toBeCloseTo(radius, 6);
      touch("pointermove", 84);
      touch("pointerup", 84);
      expect(camera.position.y).toBeGreaterThan(0.8);
      expect(controls.maxPolarAngle).toBe(Math.PI);
    } finally { dispose(); }
  });

  it("이동으로 시점이 지면 아래에 닿아도 배율과 시선 방향은 보존한다", () => {
    const { camera, controls, dispose } = fixture();
    try {
      controls.dispatchEvent({ type: "start", target: controls });
      const delta = camera.position.clone().sub(controls.target);
      camera.position.y -= 2;
      controls.target.y -= 2;
      controls.update();
      expect(camera.position.y).toBeCloseTo(0.08, 7);
      expect(camera.position.clone().sub(controls.target).distanceTo(delta)).toBeLessThan(1e-8);
    } finally { dispose(); }
  });

  it("포인터 취소와 화면 전환 때 원래 속도와 제한을 돌려주며 저장한 지하 시점은 건드리지 않는다", () => {
    const { viewport, controls, camera, detach, dispose } = fixture();
    try {
      controls.rotateSpeed = 0.72;
      controls.maxPolarAngle = 2.9;
      controls.dispatchEvent({ type: "start", target: controls });
      expect(controls.enableDamping).toBe(false);
      viewport.dispatchEvent(new Event("pointercancel"));
      expect(controls.enableDamping).toBe(true);
      expect(controls.rotateSpeed).toBe(0.72);
      camera.position.y = -1;
      controls.update();
      expect(camera.position.y).toBeCloseTo(-1, 7);
      controls.dispatchEvent({ type: "start", target: controls });
      camera.position.y = -1.5;
      controls.update();
      expect(camera.position.y).toBeCloseTo(-1.5, 7);
      detach?.();
      expect(controls.maxPolarAngle).toBe(2.9);
      controls.dispatchEvent({ type: "start", target: controls });
      expect(controls.enableDamping).toBe(true);
      expect(controls.rotateSpeed).toBe(0.72);
    } finally { dispose(); }
  });
});
