// @vitest-environment jsdom
import { act, cleanup, render } from "@testing-library/react";
import { BoxGeometry, Mesh, MeshBasicMaterial, PerspectiveCamera, Scene } from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  dispatchRemoteStudioSpatialPose,
  registerSpatialPoseTscrPublisher,
  resetStudioSpatialPoseBridgeForTests,
  setStudioSpatialCameraFollowEnabled,
  type StudioSpatialPosePublishInput,
} from "../live/studio-live-spatial-pose-bridge";
import { StudioBg3dCameraNavigationBridge } from "./StudioBg3dCameraNavigationBridge";
import { createCameraNavigationFixture } from "./studio-bg3d-camera-navigation.test-fixture";

interface Portal { camera: PerspectiveCamera; controls: OrbitControls; scene: Scene; invalidate: () => void; }
const portal = vi.hoisted(() => ({ read: (): Portal => { throw new Error("실제 포털 fixture 필요"); }, beforeOrbit: () => {}, frame: () => {} }));
vi.mock("@react-three/fiber", () => ({ useThree: (select: (state: Portal) => unknown) => select(portal.read()), useFrame: (callback: () => void, priority = 0) => { if (priority < -1) portal.beforeOrbit = callback; else portal.frame = callback; } }));
afterEach(() => {
  cleanup();
  resetStudioSpatialPoseBridgeForTests();
});

describe("OrbitControls와 카메라 이력의 실제 이벤트 연결", () => {
  it("첫 관측과 변동 후 세 프레임을 확인하고 구도 확정만으로는 다섯 번째 화면을 요청하지 않는다", () => {
    const f = createCameraNavigationFixture(), scene = new Scene(), invalidate = vi.fn();
    portal.read = () => ({ camera: f.camera, controls: f.controls, scene, invalidate });
    const mounted = render(<StudioBg3dCameraNavigationBridge navigation={f.navigation} />);
    const observe = () => {
      for (let i = 0; i < 3; i++) {
        invalidate.mockClear();
        act(() => portal.frame());
        expect(invalidate).toHaveBeenCalledOnce();
      }
      invalidate.mockClear();
      act(() => portal.frame());
      expect(f.controller.isSettledView(f.read())).toBe(true);
      expect(invalidate).not.toHaveBeenCalled();
    };
    try {
      expect(invalidate).toHaveBeenCalled();
      observe();
      expect(f.controller.getSnapshot().count).toBe(1);
      f.camera.position.x += 1;
      act(() => { f.controls.dispatchEvent({ type: "change" }); });
      expect(invalidate).toHaveBeenCalledOnce();
      observe();
      expect(f.controller.getSnapshot().count).toBe(2);
      act(() => { f.controller.setMapOpen(true); });
      expect(invalidate).toHaveBeenCalledOnce();
      act(() => { f.controller.setMapOpen(false); });
      invalidate.mockClear();
      act(() => { expect(f.controller.step(-1)).toBe(true); });
      expect(invalidate).toHaveBeenCalled();
      expect(f.controller.getSnapshot().restoring).toBe(true);
      act(() => { for (let i = 0; i < 4; i++) portal.frame(); });
      expect(f.controller.getSnapshot()).toMatchObject({ restoring: false, index: 0, canForward: true });
      expect(f.controller.isSettledView(f.read())).toBe(true);
    } finally {
      mounted.unmount(); f.dispose();
    }
  });

  it.each(["카메라 이동", "지도 열고 닫기"] as const)("확정 알림을 받는 중 발생한 %s도 다음 프레임에 반영한다", change => {
    const f = createCameraNavigationFixture(), scene = new Scene(), invalidate = vi.fn();
    portal.read = () => ({ camera: f.camera, controls: f.controls, scene, invalidate });
    const mounted = render(<StudioBg3dCameraNavigationBridge navigation={f.navigation} />);
    let changed = false;
    const unsubscribe = f.controller.subscribe(() => {
      if (changed || !f.controller.getSnapshot().ready) return;
      changed = true;
      if (change === "카메라 이동") f.camera.position.x += 1;
      else {
        f.controller.setMapOpen(true);
        f.controller.setMapOpen(false);
      }
    });
    try {
      act(() => { for (let i = 0; i < 3; i++) portal.frame(); });
      invalidate.mockClear();
      act(() => portal.frame());
      expect(changed).toBe(true);
      expect(invalidate).toHaveBeenCalledOnce();
      invalidate.mockClear();
      act(() => { for (let i = 0; i < 4; i++) portal.frame(); });
      expect(f.controller.isSettledView(f.read())).toBe(true);
      expect(f.controller.getSnapshot().count).toBe(change === "카메라 이동" ? 2 : 1);
      expect(invalidate).toHaveBeenCalledTimes(change === "카메라 이동" ? 3 : 0);
    } finally {
      unsubscribe(); mounted.unmount(); f.dispose();
    }
  });

  it("관측 도중 구독자 오류가 나도 이후 외부 요청을 다시 받는다", () => {
    const f = createCameraNavigationFixture(), scene = new Scene(), invalidate = vi.fn();
    portal.read = () => ({ camera: f.camera, controls: f.controls, scene, invalidate });
    const mounted = render(<StudioBg3dCameraNavigationBridge navigation={f.navigation} />);
    const unsubscribe = f.controller.subscribe(() => { throw new Error("카메라 알림 중단"); });
    try {
      invalidate.mockClear();
      expect(() => portal.frame()).toThrow("카메라 알림 중단");
      expect(invalidate).toHaveBeenCalledOnce();
      unsubscribe();
      invalidate.mockClear();
      act(() => { f.controller.reset(); });
      expect(invalidate).toHaveBeenCalledOnce();
    } finally {
      unsubscribe(); mounted.unmount(); f.dispose();
    }
  });

  it.each(["perspective", "orthographic"] as const)("%s에서 손을 대거나 터치를 취소해도 상세 구도를 유지하고 실제로 끌면 해제한다", projection => {
    const f = createCameraNavigationFixture(), scene = new Scene(), invalidate = vi.fn();
    const viewport = f.controls.domElement;
    if (!(viewport instanceof HTMLElement)) throw new Error("터치할 뷰포트가 없습니다.");
    document.body.append(viewport);
    Object.defineProperty(viewport, "clientHeight", { value: 320 });
    viewport.setPointerCapture = vi.fn();
    viewport.releasePointerCapture = vi.fn();
    portal.read = () => ({ camera: f.camera, controls: f.controls, scene, invalidate });
    const captureInFlightRef = { current: false };
    const setActorDetailPreview = vi.fn();
    const detailHost = {
      actorDetailPreview: { shot: "leftHand" as const, target: "actor", view: { ...f.read(), projection } },
      setActorDetailPreview,
    };
    const navigation = projection === "perspective" ? f.navigation : {
      ...f.navigation, readViewFor: () => ({ ...f.read(), projection, orthographicHeight: 320 }),
    };
    const mounted = render(<StudioBg3dCameraNavigationBridge navigation={navigation} simplified
      detailHost={detailHost} captureInFlightRef={captureInFlightRef} />);
    const touch = (type: string, x = 100) => viewport.dispatchEvent(new PointerEvent(type, {
      pointerId: 1, pointerType: "touch", clientX: x, clientY: 80, bubbles: true,
    }));
    try {
      act(() => {
        touch("pointerdown");
        portal.frame();
        touch("pointercancel");
        portal.frame();
        touch("pointerdown");
        touch("pointerup");
        portal.frame();
      });
      expect(setActorDetailPreview).not.toHaveBeenCalled();
      act(() => {
        const before = f.camera.position.clone();
        captureInFlightRef.current = true;
        f.camera.position.x += 1;
        portal.frame();
        f.camera.position.copy(before);
        captureInFlightRef.current = false;
        portal.frame();
      });
      expect(setActorDetailPreview).not.toHaveBeenCalled();
      act(() => {
        touch("pointerdown");
        touch("pointermove", 140);
        touch("pointerup", 140);
        portal.frame();
      });
      expect(setActorDetailPreview).toHaveBeenCalledExactlyOnceWith(null);
    } finally {
      mounted.unmount();
      f.dispose();
      viewport.remove();
    }
  });

  it("촬영이 시작된 프레임부터 자동 갱신을 막고 기존 잠금과 촬영 후 조작을 보존한다", () => {
    const f = createCameraNavigationFixture(), scene = new Scene(), invalidate = vi.fn();
    portal.read = () => ({ camera: f.camera, controls: f.controls, scene, invalidate });
    const captureInFlightRef = { current: false };
    const mounted = render(<StudioBg3dCameraNavigationBridge navigation={f.navigation} captureInFlightRef={captureInFlightRef} />);
    const update = vi.spyOn(f.controls, "update");
    const frame = () => act(() => {
      portal.beforeOrbit();
      if (f.controls.enabled) f.controls.update();
      portal.frame();
    });
    try {
      f.camera.position.set(0.03822782212081915, 1.1495078962144214, 1.6653232478276492);
      f.controls.target.set(0.03807759891573419, 1.1495078962144214, -0.0044425639810243);
      const before = f.read();
      captureInFlightRef.current = true;
      for (let count = 0; count < 4; count++) frame();
      expect(f.read()).toEqual(before);
      expect(update).not.toHaveBeenCalled();
      expect(f.controls.enabled).toBe(true);
      f.controls.enabled = false;
      frame();
      expect(f.controls.enabled).toBe(false);
      captureInFlightRef.current = false;
      frame();
      expect(f.controls.enabled).toBe(false);
      f.controls.enabled = true;
      frame();
      expect(update).toHaveBeenCalled();
    } finally {
      mounted.unmount();
      f.controls.dispose();
    }
  });

  it("간편 편집에만 회전 제한을 적용하고 정밀 편집으로 전환하면 즉시 해제한다", () => {
    const f = createCameraNavigationFixture(), scene = new Scene(), invalidate = vi.fn();
    portal.read = () => ({ camera: f.camera, controls: f.controls, scene, invalidate });
    const mounted = render(<StudioBg3dCameraNavigationBridge navigation={f.navigation} simplified />);
    try {
      act(() => { f.controls.dispatchEvent({ type: "start" }); });
      expect(f.controls.enableDamping).toBe(false);
      expect(f.controls.maxPolarAngle).toBeLessThan(Math.PI);
      mounted.rerender(<StudioBg3dCameraNavigationBridge navigation={f.navigation} />);
      expect(f.controls.enableDamping).toBe(true);
      expect(f.controls.maxPolarAngle).toBe(Math.PI);
      act(() => { f.controls.dispatchEvent({ type: "start" }); });
      expect(f.controls.rotateSpeed).toBe(1);
    } finally {
      mounted.unmount(); f.controls.dispose();
    }
  });

  it("회전 도중 구도를 고정하면 남은 관성만 비우고 직접 고른 카메라와 촬영 준비 상태를 유지한다", () => {
    const f = createCameraNavigationFixture(), scene = new Scene(), invalidate = vi.fn();
    portal.read = () => ({ camera: f.camera, controls: f.controls, scene, invalidate });
    const mounted = render(<StudioBg3dCameraNavigationBridge navigation={f.navigation} />);
    act(() => { for (let i = 0; i < 4; i++) portal.frame(); });
    act(() => {
      f.controls.dispatchEvent({ type: "start" });
      f.controls.rotateLeft(0.6);
      f.controls.update();
      portal.frame();
    });
    const position = f.camera.position.clone(), target = f.controls.target.clone();
    mounted.rerender(<StudioBg3dCameraNavigationBridge navigation={f.navigation} frameLocked />);
    act(() => { for (let i = 0; i < 12; i++) { f.controls.update(); portal.frame(); } });
    expect(f.camera.position.distanceTo(position)).toBeLessThan(1e-7);
    expect(f.controls.target.distanceTo(target)).toBeLessThan(1e-7);
    expect(f.controls.enableDamping).toBe(true);
    expect(f.controller.isSettledView(f.read())).toBe(true);
    act(() => {
      expect(f.apply({ ...f.read(), position: [5, 4, 10] })).toBe(true);
      for (let i = 0; i < 6; i++) portal.frame();
    });
    expect(f.camera.position.x).toBeCloseTo(5);
    expect(f.controller.isSettledView(f.read())).toBe(true);
    mounted.unmount();
    f.dispose();
  });

  it("start/end와 damping 종료를 연결하고 실제 메쉬 경계를 읽으며 capture 중 갱신을 멈춘다", () => {
    const f = createCameraNavigationFixture(), scene = new Scene(), geometry = new BoxGeometry(), material = new MeshBasicMaterial(); scene.add(new Mesh(geometry, material));
    portal.read = () => ({ camera: f.camera, controls: f.controls, scene, invalidate: vi.fn() });
    const mounted = render(<StudioBg3dCameraNavigationBridge navigation={f.navigation} />);
    act(() => { for (let i = 0; i < 4; i++) portal.frame(); }); expect(f.controller.getSnapshot().count).toBe(1);
    act(() => { f.controls.dispatchEvent({ type: "start" }); f.controls.rotateLeft(0.5); portal.frame(); f.controls.dispatchEvent({ type: "end" }); });
    expect(f.controller.getSnapshot().count).toBe(1);
    act(() => { for (let i = 0; i < 300; i++) { f.controls.update(); portal.frame(); } });
    expect(f.controller.getSnapshot().count).toBe(2);
    act(() => { f.controller.setMapOpen(true); portal.frame(); }); expect(f.controller.getSnapshot().map?.footprints).toHaveLength(1);
    f.setBlocked(true); f.camera.position.set(50, 50, 50);
    act(() => { for (let i = 0; i < 5; i++) portal.frame(); }); expect(f.controller.getSnapshot().count).toBe(2);
    mounted.unmount(); f.controls.dispose(); geometry.dispose(); material.dispose();
  });

  it("교체 중인 다른 카메라의 controls를 최초 스냅샷으로 채택하지 않는다", () => {
    const f = createCameraNavigationFixture(), other = new OrbitControls(new PerspectiveCamera(), document.createElement("div")), scene = new Scene();
    portal.read = () => ({ camera: f.camera, controls: other, scene, invalidate: vi.fn() });
    const mounted = render(<StudioBg3dCameraNavigationBridge navigation={f.navigation} />);
    act(() => { for (let i = 0; i < 8; i++) portal.frame(); }); expect(f.controller.getSnapshot().ready).toBe(false);
    portal.read = () => ({ camera: f.camera, controls: f.controls, scene, invalidate: vi.fn() });
    mounted.rerender(<StudioBg3dCameraNavigationBridge navigation={f.navigation} />);
    act(() => { for (let i = 0; i < 4; i++) portal.frame(); }); expect(f.controller.getSnapshot().ready).toBe(true);
    mounted.unmount(); f.controls.dispose(); other.dispose();
  });

  it("캡처 소유자가 준비되지 않으면 5초 뒤 추가 렌더를 멈추고 다음 실제 프레임에서 회복한다", () => {
    const f = createCameraNavigationFixture(), scene = new Scene(), invalidate = vi.fn();
    let ready = false;
    const clock = vi.spyOn(performance, "now").mockReturnValue(0);
    portal.read = () => ({ camera: f.camera, controls: f.controls, scene, invalidate });
    const navigation = { ...f.navigation, readViewFor: () => ready ? f.read() : null };
    const mounted = render(<StudioBg3dCameraNavigationBridge navigation={navigation} />);
    invalidate.mockClear(); act(() => portal.frame()); expect(invalidate).toHaveBeenCalledOnce();
    clock.mockReturnValue(5_001); invalidate.mockClear();
    act(() => { for (let i = 0; i < 10; i++) portal.frame(); });
    expect(invalidate).not.toHaveBeenCalled(); expect(f.controller.getSnapshot().ready).toBe(false);
    ready = true; act(() => { for (let i = 0; i < 4; i++) portal.frame(); });
    expect(f.controller.getSnapshot().ready).toBe(true);
    mounted.unmount(); f.controls.dispose(); clock.mockRestore();
  });

  it("활성 실시간 전송에서 카메라 포즈를 발행하고, 따라가기 허용 시 원격 카메라를 에코·제스처 충돌 없이 반영한다", () => {
    const f = createCameraNavigationFixture(), scene = new Scene(), invalidate = vi.fn();
    let nowMs = 1_000;
    const clock = vi.spyOn(performance, "now").mockImplementation(() => nowMs);
    portal.read = () => ({ camera: f.camera, controls: f.controls, scene, invalidate });

    const published: StudioSpatialPosePublishInput[] = [];
    registerSpatialPoseTscrPublisher((input) => {
      published.push({
        kind: input.kind,
        position: { ...input.position },
        quaternion: { ...input.quaternion },
        scalarParam: input.scalarParam,
      });
      return true;
    });

    const mounted = render(
      <StudioBg3dCameraNavigationBridge
        navigation={f.navigation}
        liveSpatialPoseSync={{ enabled: true, applyRemoteCamera: true }}
      />,
    );
    try {
      // 초기 안정화 프레임에서 최초 camera-orbit 포즈 1회 발행, 정지 유휴 프레임은 추가 invalidate·발행 없음
      act(() => {
        for (let i = 0; i < 4; i += 1) {
          nowMs += 40;
          portal.frame();
        }
      });
      expect(published).toHaveLength(1);
      invalidate.mockClear();
      act(() => {
        nowMs += 100;
        portal.frame();
      });
      expect(invalidate).not.toHaveBeenCalled();
      expect(published).toHaveLength(1);

      // 로컬 제스처 도중에는 원격 포즈가 사용자 조작을 탈취하지 않는다
      act(() => {
        f.controls.dispatchEvent({ type: "start" });
        dispatchRemoteStudioSpatialPose({
          kind: "camera-orbit",
          actorId: 808,
          sequence: 1,
          position: { x: 12, y: 7, z: -5 },
          quaternion: { x: 0, y: 0, z: 0, w: 1 },
          scalarParam: 6_000,
        });
      });
      expect(f.camera.position.x).toBeCloseTo(2, 4);

      // 제스처 종료 후 원격 포즈를 수신하면 카메라에 반영하고 invalidate 1회 호출, 직후 프레임에서 에코 발행 0건
      act(() => {
        f.controls.dispatchEvent({ type: "end" });
      });
      invalidate.mockClear();
      act(() => {
        dispatchRemoteStudioSpatialPose({
          kind: "camera-orbit",
          actorId: 808,
          sequence: 2,
          position: { x: 12, y: 7, z: -5 },
          quaternion: { x: 0, y: 0, z: 0, w: 1 },
          scalarParam: 6_000,
        });
      });
      expect(f.camera.position.x).toBeCloseTo(12, 4);
      expect(f.camera.fov).toBeCloseTo(60, 4);
      expect(invalidate).toHaveBeenCalledTimes(1);

      act(() => {
        nowMs += 40;
        portal.frame();
      });
      expect(published).toHaveLength(1);

      // applyRemoteCamera 생략 시 전역 follow 플래그로 제어된다
      mounted.rerender(<StudioBg3dCameraNavigationBridge navigation={f.navigation} />);
      act(() => {
        dispatchRemoteStudioSpatialPose({
          kind: "camera-orbit",
          actorId: 808,
          sequence: 3,
          position: { x: -4, y: 2, z: 9 },
          quaternion: { x: 0, y: 0, z: 0, w: 1 },
          scalarParam: 4_200,
        });
      });
      expect(f.camera.position.x).toBeCloseTo(12, 4);

      setStudioSpatialCameraFollowEnabled(true);
      act(() => {
        dispatchRemoteStudioSpatialPose({
          kind: "camera-orbit",
          actorId: 808,
          sequence: 4,
          position: { x: -4, y: 2, z: 9 },
          quaternion: { x: 0, y: 0, z: 0, w: 1 },
          scalarParam: 4_200,
        });
      });
      expect(f.camera.position.x).toBeCloseTo(-4, 4);
      expect(f.camera.fov).toBeCloseTo(42, 4);
    } finally {
      mounted.unmount();
      f.controls.dispose();
      clock.mockRestore();
    }
  });
});
