import { describe, expect, it, vi } from "vitest";
import { StudioBg3dCameraNavigationHistory } from "./studio-bg3d-camera-navigation-history";
import { StudioBg3dCameraNavigationController } from "./studio-bg3d-camera-navigation-controller";
import { createCameraNavigationFixture } from "./studio-bg3d-camera-navigation.test-fixture";
import { DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT, type StudioBg3dCameraSettings } from "./studio-bg3d-scene-document";

describe("실제 카메라 이동 이력", () => {
  it("누른 채 멈추면 그리기를 쉬고 다시 움직여 놓은 마지막 구도만 기록한다", () => {
    const f = createCameraNavigationFixture();
    const disconnect = f.controller.connect(f.owner);
    f.frames();
    const observe = (now: number) => f.controller.observe(f.owner, f.read(), now, f.settle);
    expect(f.controller.beginGesture()).toBe(true);
    expect([observe(70), observe(86), observe(102), observe(118)]).toEqual([true, true, false, false]);
    expect(f.controller.getSnapshot().count).toBe(1);
    expect(f.controller.isSettledView(f.read(), null)).toBe(false);
    f.controls.rotateLeft(0.45);
    f.controls.update();
    expect(observe(200)).toBe(true);
    f.frames(216, 200);
    expect(observe(3500)).toBe(false);
    expect(f.controller.getSnapshot().count).toBe(1);
    f.controller.endGesture();
    expect([observe(3520), observe(3536), observe(3552)]).toEqual([true, true, false]);
    expect(f.controller.getSnapshot()).toMatchObject({ count: 2, ready: true, view: f.read() });
    disconnect();
    f.dispose();
  });

  it("실제 첫 안정 시점 뒤에 시작하고 Orbit damping 최종 구도를 정확히 한 단계로 기록한다", () => {
    const f = createCameraNavigationFixture(); f.controller.connect(f.owner);
    f.frames(0, 3); expect(f.controller.getSnapshot().ready).toBe(false);
    f.frames(48, 1); expect(f.controller.getSnapshot().count).toBe(1);
    const initial = f.read(), projection = f.projection();
    expect(f.controller.beginGesture()).toBe(true);
    f.controls.rotateLeft(0.65); f.frames(80, 2);
    const pointerUp = f.read(); f.controller.endGesture();
    f.frames(112, 300);
    const state = f.controller.getSnapshot();
    expect(state.count).toBe(2); expect(state.view?.position).not.toEqual(pointerUp.position);
    state.view?.position.forEach((value, i) => expect(value).toBeCloseTo(f.read().position[i], 10));
    expect(f.controls.enableDamping).toBe(true);
    expect(f.controller.step(-1, 5000)).toBe(true);
    expect(f.controller.isSettledView(f.read())).toBe(false);
    expect(f.controller.getSnapshot().index).toBe(1); // 실제 복원을 확인하기 전에는 이동하지 않는다.
    f.frames(5016, 4); expect(f.controller.getSnapshot().index).toBe(0);
    f.read().position.forEach((value, i) => expect(value).toBeCloseTo(initial.position[i], 10));
    f.projection().forEach((value, i) => expect(value).toBeCloseTo(projection[i], 10));
    expect(f.controller.step(1, 5200)).toBe(true); f.frames(5216, 4);
    expect(f.controller.getSnapshot().index).toBe(1); expect(f.controller.getSnapshot().count).toBe(2);
    f.dispose();
  });

  it("같은 구도에서 끝난 제스처도 감속 종료를 알리고 지도·연결·컷의 임시 상태는 확정하지 않는다", () => {
    const f = createCameraNavigationFixture(), disconnect = f.controller.connect(f.owner);
    const settled = () => f.controller.isSettledView(f.read());
    expect(settled()).toBe(false);
    f.frames(); expect(settled()).toBe(true);
    expect(f.controller.isSettledView(f.read(), "other-shot")).toBe(false);
    expect(f.controller.beginGesture()).toBe(true);
    expect(settled()).toBe(false);
    f.controller.endGesture();
    const onChange = vi.fn(), unsubscribe = f.controller.subscribe(onChange);
    f.frames(100, 2); expect(settled()).toBe(false);
    f.frames(132, 2); expect(settled()).toBe(true);
    expect(onChange).toHaveBeenCalledOnce();
    expect(f.controller.getSnapshot().count).toBe(1);
    expect(f.controller.beginPan()).toBe(true);
    f.frames(200, 6); expect(settled()).toBe(false);
    f.controller.endPan(true); f.frames(320); expect(settled()).toBe(true);
    f.setBlocked(true); expect(settled()).toBe(false);
    f.setBlocked(false); unsubscribe(); disconnect(); expect(settled()).toBe(false);
    f.dispose();
  });

  it("캡처 임시 viewOffset과 busy 입력을 이력에 기록하지 않고 재개한다", () => {
    const f = createCameraNavigationFixture(); f.controller.connect(f.owner); f.frames();
    const count = f.controller.getSnapshot().count;
    f.setBlocked(true); f.camera.setViewOffset(1600, 900, 300, 0, 1000, 900); f.frames(100, 20);
    expect(f.controller.getSnapshot().count).toBe(count); expect(f.controller.beginGesture()).toBe(false); expect(f.controller.step(-1)).toBe(false);
    f.camera.clearViewOffset(); f.setBlocked(false); f.frames(500, 8);
    expect(f.controller.getSnapshot().count).toBe(count); f.dispose();
  });

  it("투영 교체를 기다리고 새 카메라의 실제 렌즈 readback이 일치해야 복원을 확정한다", () => {
    const perspective = DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT.camera;
    const orthographic: StudioBg3dCameraSettings = { ...perspective, projection: "orthographic", orthographicHeight: 8, zoom: 2, lensShift: [0.1, -0.2] };
    let live = perspective; const apply = vi.fn(() => true);
    const controller = new StudioBg3dCameraNavigationController({ readView: () => live, blocked: () => false, apply, preview: vi.fn(), finishPreview: vi.fn(), reportError: vi.fn() });
    const oldOwner = {}, release = controller.connect(oldOwner);
    for (let i = 0; i < 4; i++) controller.observe(oldOwner, live, i * 16);
    live = orthographic; for (let i = 0; i < 4; i++) controller.observe(oldOwner, live, 100 + i * 16);
    expect(controller.step(-1, 200)).toBe(true); release();
    const newOwner = {}; controller.connect(newOwner);
    for (let i = 0; i < 8; i++) controller.observe(newOwner, live, 250 + i * 16);
    expect(controller.getSnapshot().index).toBe(1); expect(controller.getSnapshot().restoring).toBe(true);
    live = perspective; for (let i = 0; i < 4; i++) controller.observe(newOwner, live, 450 + i * 16);
    expect(controller.getSnapshot().index).toBe(0); expect(controller.getSnapshot().restoring).toBe(false);
    expect(apply).toHaveBeenCalledWith(perspective);
  });

  it("복원 중 위치나 시선 좌표가 불완전한 프레임은 기존 구도를 덮지 않는다", () => {
    const history = new StudioBg3dCameraNavigationHistory();
    const base = DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT.camera;
    expect(history.record(base)).toBe(true);
    for (const partial of [{ position: undefined }, { target: [0] }, { up: null }, { lensShift: [0] }]) {
      const incomplete = Object.assign({ ...base }, partial);
      expect(history.record(incomplete)).toBe(false);
      expect(history.acknowledge(0, incomplete)).toBe(false);
    }
    expect(history.current).toEqual(base);
    expect(history.count).toBe(1);
  });

  it("최대 64개를 유지하고 이전 위치에서 새 이동을 만들면 앞으로 이력을 교체한다", () => {
    const history = new StudioBg3dCameraNavigationHistory(), base = DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT.camera;
    for (let i = 0; i < 80; i++) history.record({ ...base, position: [i + 2, 5, 10] });
    expect(history.count).toBe(64); expect(history.index).toBe(63);
    const previous = history.read(60); if (!previous) throw new Error("이전 시점 누락");
    expect(history.acknowledge(60, previous)).toBe(true); expect(history.canForward).toBe(true);
    history.record({ ...base, position: [-5, 4, 3] }); expect(history.count).toBe(62); expect(history.canForward).toBe(false);
    const current = history.current; expect(current && Object.isFrozen(current.position)).toBe(true);
  });

  it("미니맵 드래그 취소는 원래 카메라로 돌아오고 세션 교체는 과거 이력을 버린다", () => {
    const f = createCameraNavigationFixture(); f.controller.connect(f.owner); f.frames(); const before = f.read();
    expect(f.controller.beginPan()).toBe(true);
    f.controller.previewPan({ ...before, position: [10, 3, 10], target: [8, 1, 0] }); f.frames(100, 8);
    expect(f.controller.getSnapshot().count).toBe(1);
    f.controller.endPan(true); f.frames(250, 8);
    expect(f.controller.getSnapshot().count).toBe(1); f.read().position.forEach((value, i) => expect(value).toBeCloseTo(before.position[i], 10)); expect(f.finish).not.toHaveBeenCalled();
    f.controller.reset(); expect(f.controller.getSnapshot().count).toBe(0); expect(f.controller.getSnapshot().ready).toBe(false); f.dispose();
  });

  it("새 컷은 이전 높이와 윤곽을 버리며 이전 드래그의 취소가 다음 카메라를 복원하지 않는다", () => {
    const f = createCameraNavigationFixture(), shots = [{ id: "a" }, { id: "b" }];
    f.setShotScope({ activeShotId: "a", shots }); f.controller.connect(f.owner); f.frames();
    f.controller.setMapHeight(3); f.controller.setMap({ footprints: [], truncated: false });
    expect(f.controller.beginPan()).toBe(true);
    f.controller.previewPan({ ...f.read(), position: [9, 3, 10] });
    f.setShotScope({ activeShotId: "b", shots });
    f.controller.endPan(true);
    expect(f.read().position[0]).toBeCloseTo(9);
    f.apply({ ...f.read(), position: [-3, 2, 5] }); f.frames(500);
    expect(f.controller.getSnapshot()).toMatchObject({ mapHeight: null, map: null, activeShotId: "b", count: 1 });
    f.dispose();
  });
});
