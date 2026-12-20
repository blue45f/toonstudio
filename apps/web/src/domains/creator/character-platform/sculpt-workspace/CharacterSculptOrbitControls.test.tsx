// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MOUSE, Object3D, PerspectiveCamera } from "three";
import { OrbitControls as NativeOrbitControls } from "three-stdlib";
import { afterEach, describe, expect, it, vi } from "vitest";

import { vrmPoserHostFixture } from "../runtime/__fixtures__/vrm-poser-host.test-fixture";
import { CharacterShaperCameraStyleSelect, CharacterShaperGazeSelect } from "./CharacterSculptCameraControls";
import { CharacterShaperOrbitControls } from "./CharacterSculptOrbitControls";
import { CharacterShaperSessionSettingsProvider } from "./CharacterSculptSessionSettingsProvider";
import {
  characterShaperOrbitMouseButtons,
  installCharacterShaperGaze,
  resolveCharacterShaperGazeForPosePreset,
  resolveCharacterShaperGazeFromPoseIntent,
} from "./character-sculpt-camera-runtime";

import type { CharacterShaperLookAtPort } from "./character-sculpt-camera-runtime";

type Damping = Pick<NativeOrbitControls, "enableDamping" | "dampingFactor">;
const bridge = vi.hoisted(() => ({
  state: null as unknown,
  controls: { mouseButtons: {} } as Pick<NativeOrbitControls, "mouseButtons">,
  applyDamping: vi.fn<(props: Damping) => void>(),
}));
vi.mock("@react-three/fiber", () => ({ useThree: () => bridge.state }));
vi.mock("@react-three/drei/core/OrbitControls.js", async () => {
  const { forwardRef, useImperativeHandle } = await import("react");
  return { OrbitControls: forwardRef(function TestOrbit(props: Damping, ref) {
    useImperativeHandle(ref, () => {
      bridge.applyDamping(props);
      return bridge.controls;
    });
    return null;
  }) };
});
afterEach(() => { cleanup(); bridge.applyDamping.mockReset(); vi.unstubAllGlobals(); });

function mobileOrbit() {
  let reduced = false;
  const media = new EventTarget();
  vi.stubGlobal("matchMedia", (query: string) => ({
    get matches() { return query === "(prefers-reduced-motion: reduce)" && reduced; },
    addEventListener: media.addEventListener.bind(media), removeEventListener: media.removeEventListener.bind(media),
  }));
  const canvas = document.createElement("canvas");
  document.body.appendChild(canvas);
  Object.defineProperties(canvas, { clientWidth: { value: 357 }, clientHeight: { value: 250 } });
  canvas.releasePointerCapture = vi.fn();
  const camera = new PerspectiveCamera(45, 357 / 250, 0.1, 100);
  camera.position.set(0, 1.5, 0.6);
  const orbit = new NativeOrbitControls(camera, canvas);
  orbit.target.set(0, 1.5, 0);
  orbit.update();
  bridge.controls = orbit;
  bridge.state = { camera, gl: { domElement: canvas }, invalidate: vi.fn() };
  bridge.applyDamping.mockImplementation(({ enableDamping, dampingFactor }) => {
    orbit.enableDamping = enableDamping;
    orbit.dampingFactor = dampingFactor;
  });
  const tree = (presentation: "poser" | "shaper") => <CharacterShaperSessionSettingsProvider>
    <CharacterShaperOrbitControls presentation={presentation} />
  </CharacterShaperSessionSettingsProvider>;
  const view = render(tree("shaper"));
  function pointer(type: string, x: number, id = 1, pointerType = "touch") {
    const event = new MouseEvent(type, { clientX: x, clientY: 125, bubbles: true, button: 0 });
    Object.defineProperties(event, { pointerId: { value: id }, pointerType: { value: pointerType } });
    fireEvent(type === "pointerdown" ? canvas : document, event);
  }
  return {
    orbit, camera, pointer,
    reducedMotion(value: boolean) {
      reduced = value;
      act(() => { media.dispatchEvent(new Event("change")); });
    },
    advanced() { view.rerender(tree("poser")); },
    dispose() { view.unmount(); orbit.dispose(); canvas.remove(); bridge.controls = { mouseButtons: {} }; },
  };
}

describe("셰이퍼 설정과 실제 카메라 포트 연결", () => {
  it.each([false, true])("손으로 90px 회전하면 약 91도 돌고 짧게 정착한다 (동작 줄이기 %s)", (reduced) => {
    const mobile = mobileOrbit();
    const { orbit, camera, pointer } = mobile;
    try {
      mobile.reducedMotion(reduced);
      const changes = vi.fn();
      orbit.addEventListener("change", changes);
      pointer("pointerdown", 80);
      for (let step = 1; step <= 36; step++) {
        pointer("pointermove", 80 + Math.round(90 * step / 36));
        orbit.update();
      }
      pointer("pointerup", 170);
      const atRelease = changes.mock.calls.length;
      for (let frame = 0; frame < 100; frame++) {
        const before = changes.mock.calls.length;
        orbit.update();
        if (changes.mock.calls.length === before) break;
      }
      const coast = changes.mock.calls.length - atRelease;
      if (reduced) {
        expect(atRelease).toBe(36);
        expect(coast).toBe(0);
      } else {
        expect(coast).toBeGreaterThan(0);
        expect(coast).toBeLessThanOrEqual(12);
      }
      expect(orbit.getAzimuthalAngle()).toBeCloseTo(-2 * Math.PI * 90 / 357, 2);
      expect(orbit.target.toArray()).toEqual([0, 1.5, 0]);
      expect(camera.position.distanceTo(orbit.target)).toBeCloseTo(0.6, 8);
    } finally { mobile.dispose(); }
  });

  it("두 손가락 줌과 마우스 속도를 유지하고 동작 줄이기 전환은 기본 작업실에만 반영한다", () => {
    const mobile = mobileOrbit();
    const { orbit, camera, pointer } = mobile;
    try {
      mobile.reducedMotion(true);
      expect(orbit.enableDamping).toBe(false);
      pointer("pointerdown", 100);
      pointer("pointerdown", 200, 2);
      pointer("pointermove", 250, 2);
      pointer("pointerup", 250, 2);
      pointer("pointerup", 100);
      expect(camera.position.distanceTo(orbit.target)).toBeCloseTo(0.4, 8);
      expect(orbit.getAzimuthalAngle()).toBeCloseTo(0, 8);
      pointer("pointerdown", 110, 3, "mouse");
      expect(orbit.rotateSpeed).toBe(1);
      pointer("pointerup", 110, 3, "mouse");
      mobile.reducedMotion(false);
      expect(orbit.enableDamping).toBe(true);
      mobile.reducedMotion(true);
      mobile.advanced();
      expect(orbit.enableDamping).toBe(true);
      expect(orbit.dampingFactor).toBe(0.08);
      pointer("pointerdown", 110);
      expect(orbit.rotateSpeed).toBe(1);
      pointer("pointerup", 110);
    } finally { mobile.dispose(); }
  });

  it("UI 변경 뒤 pointerdown의 modifier가 OrbitControls mouseButtons에 반영된다", () => {
    const canvas = document.createElement("canvas");
    bridge.state = { camera: new PerspectiveCamera(), gl: { domElement: canvas }, invalidate: vi.fn() };
    render(<CharacterShaperSessionSettingsProvider>
      <CharacterShaperCameraStyleSelect /><CharacterShaperOrbitControls />
    </CharacterShaperSessionSettingsProvider>);
    expect(bridge.controls.mouseButtons.RIGHT).toBe(MOUSE.ROTATE);
    fireEvent.change(screen.getByLabelText("카메라 조작 방식"), { target: { value: "blender" } });
    expect(bridge.controls.mouseButtons.MIDDLE).toBe(MOUSE.ROTATE);
    fireEvent(canvas, new MouseEvent("pointerdown", { button: 1, shiftKey: true }));
    expect(bridge.controls.mouseButtons.MIDDLE).toBe(MOUSE.ROTATE);
    fireEvent(canvas, new MouseEvent("pointerdown", { button: 1, ctrlKey: true }));
    expect(bridge.controls.mouseButtons.MIDDLE).toBe(MOUSE.DOLLY);
    expect(characterShaperOrbitMouseButtons("max", { altKey: true, ctrlKey: true }).MIDDLE).toBe(MOUSE.DOLLY);
  });

  it("실제 pointer 이벤트의 Blender Shift+MMB는 카메라와 target을 같이 이동하고 MMB는 target 주위로 회전한다", () => {
    const canvas = document.createElement("canvas"); document.body.appendChild(canvas);
    Object.defineProperties(canvas, { clientWidth: { value: 800 }, clientHeight: { value: 600 } });
    canvas.releasePointerCapture = vi.fn();
    const camera = new PerspectiveCamera(45, 4 / 3, 0.1, 100); camera.position.set(0, 2, 5);
    const native = new NativeOrbitControls(camera, canvas); native.target.set(0, 1, 0); native.update();
    bridge.controls = native;
    bridge.state = { camera, gl: { domElement: canvas }, invalidate: vi.fn() };
    const view = render(<CharacterShaperSessionSettingsProvider>
      <CharacterShaperCameraStyleSelect /><CharacterShaperOrbitControls />
    </CharacterShaperSessionSettingsProvider>);
    const pointer = (type: string, clientX: number, shiftKey: boolean) => {
      const event = new MouseEvent(type, { button: 1, clientX, clientY: 200, shiftKey, bubbles: true });
      Object.defineProperties(event, { pointerId: { value: 1 }, pointerType: { value: "mouse" } });
      return event;
    };
    const drag = (shiftKey: boolean) => {
      fireEvent(canvas, pointer("pointerdown", 200, shiftKey));
      fireEvent(document, pointer("pointermove", 280, shiftKey));
      fireEvent(document, pointer("pointerup", 280, shiftKey));
    };
    try {
      fireEvent.change(screen.getByLabelText("카메라 조작 방식"), { target: { value: "blender" } });
      const cameraBefore = camera.position.clone(); const targetBefore = native.target.clone();
      const offsetBefore = camera.position.clone().sub(native.target);
      drag(true);
      expect(camera.position.distanceTo(cameraBefore)).toBeGreaterThan(0.1);
      expect(native.target.distanceTo(targetBefore)).toBeGreaterThan(0.1);
      expect(camera.position.clone().sub(cameraBefore).distanceTo(native.target.clone().sub(targetBefore))).toBeLessThan(1e-8);
      expect(camera.position.clone().sub(native.target).distanceTo(offsetBefore)).toBeLessThan(1e-8);
      const orbitTarget = native.target.clone(); const orbitOffset = camera.position.clone().sub(native.target);
      drag(false);
      expect(native.target.distanceTo(orbitTarget)).toBeLessThan(1e-8);
      expect(camera.position.clone().sub(native.target).distanceTo(orbitOffset)).toBeGreaterThan(0.1);
      expect(camera.position.distanceTo(native.target)).toBeCloseTo(orbitOffset.length());
    } finally {
      view.unmount(); native.dispose(); canvas.remove(); bridge.controls = { mouseButtons: {} };
    }
  });

  it("시선 선택과 F10이 LookAt을 바꾸며 웹캠 재개·unmount가 이전 소유권을 복원한다", () => {
    const camera = new PerspectiveCamera(); const previousTarget = new Object3D();
    const lookAt: CharacterShaperLookAtPort = { target: previousTarget, autoUpdate: false, yaw: 12, pitch: -8, update: vi.fn() };
    bridge.state = { camera, gl: { domElement: document.createElement("canvas") }, invalidate: vi.fn() };
    function App({ paused = false }: { readonly paused?: boolean }) {
      return <CharacterShaperSessionSettingsProvider gazeAvailable={!paused}>
        <CharacterShaperGazeSelect h={vrmPoserHostFixture({ status: "ready", vrm: { lookAt }, webcamActive: paused })} />
        <CharacterShaperOrbitControls lookAt={lookAt} gazePaused={paused} />
      </CharacterShaperSessionSettingsProvider>;
    }
    const view = render(<App />);
    expect(lookAt.target).toBe(camera); expect(lookAt.autoUpdate).toBe(true);
    fireEvent.change(screen.getByLabelText("시선 추적 모드"), { target: { value: "fix" } });
    expect(lookAt.target).toBeUndefined(); expect(lookAt.autoUpdate).toBe(false);
    expect(lookAt.yaw).toBe(0); expect(lookAt.pitch).toBe(0);
    fireEvent.keyDown(window, { key: "F10" });
    expect(lookAt.target).toBe(camera);
    view.rerender(<App paused />);
    expect(lookAt.target).toBe(previousTarget); expect(lookAt.yaw).toBe(12); expect(lookAt.pitch).toBe(-8);
    expect((screen.getByLabelText("시선 추적 모드") as HTMLSelectElement).disabled).toBe(true);
    view.rerender(<App />);
    expect(lookAt.target).toBe(camera);
    act(() => view.unmount());
    expect(lookAt.target).toBe(previousTarget); expect(lookAt.autoUpdate).toBe(false);
  });

  it("포즈 프리셋의 gazeIntent를 시선 모드·오프셋으로 변환하고 xp_phone_look은 아래(world), xp_wave_greeting은 카메라(cam)로 매핑한다", () => {
    const phoneGaze = resolveCharacterShaperGazeForPosePreset("xp_phone_look");
    expect(phoneGaze).not.toBeNull();
    expect(phoneGaze?.gazeMode).toBe("world");
    expect(phoneGaze?.gazeOffset.pitchDeg).toBe(-22);
    expect(phoneGaze?.gazeOffset.pitchDeg).toBeLessThan(0);
    expect(phoneGaze?.gazeOffset.yawDeg).toBe(0);

    const waveGaze = resolveCharacterShaperGazeForPosePreset("xp_wave_greeting");
    expect(waveGaze).not.toBeNull();
    expect(waveGaze?.gazeMode).toBe("cam");
    expect(Math.abs(waveGaze!.gazeOffset.yawDeg)).toBeLessThanOrEqual(8);
    expect(Math.abs(waveGaze!.gazeOffset.pitchDeg)).toBeLessThanOrEqual(6);

    // gazeIntent가 없는 포즈나 빈 입력은 null을 반환해 기존 시선을 유지한다.
    expect(resolveCharacterShaperGazeFromPoseIntent(undefined)).toBeNull();
    expect(resolveCharacterShaperGazeForPosePreset("default")).toBeNull();
    expect(resolveCharacterShaperGazeForPosePreset(null)).toBeNull();

    // 각도 클램프 및 방향 타깃(ground/down/up/left/right/forward) 검증
    expect(resolveCharacterShaperGazeFromPoseIntent({ target: "ground", pitchDeg: -90, yawDeg: 80 })).toEqual({
      gazeMode: "world",
      gazeOffset: { yawDeg: 30, pitchDeg: -24 },
    });
    expect(resolveCharacterShaperGazeFromPoseIntent({ target: "down" })?.gazeOffset.pitchDeg).toBeLessThan(0);
    expect(resolveCharacterShaperGazeFromPoseIntent({ target: "up" })?.gazeOffset.pitchDeg).toBeGreaterThan(0);
    expect(resolveCharacterShaperGazeFromPoseIntent({ target: "left" })?.gazeOffset.yawDeg).toBeLessThan(0);
    expect(resolveCharacterShaperGazeFromPoseIntent({ target: "right" })?.gazeOffset.yawDeg).toBeGreaterThan(0);
    expect(resolveCharacterShaperGazeFromPoseIntent({ target: "forward", pitchDeg: 0, yawDeg: 0 })).toEqual({
      gazeMode: "world",
      gazeOffset: { yawDeg: 0, pitchDeg: 0 },
    });

    // 실제 LookAt 리스에 적용하면 xp_phone_look은 카메라 추종을 끄고 pitch=-22로 내려다본다.
    const camera = new PerspectiveCamera();
    const lookAt: CharacterShaperLookAtPort = { target: camera, autoUpdate: true, yaw: 0, pitch: 0, update: vi.fn() };
    const lease = installCharacterShaperGaze(lookAt, camera);
    lease.update(phoneGaze!.gazeMode, false, phoneGaze!.gazeOffset);
    expect(lookAt.autoUpdate).toBe(false);
    expect(lookAt.target).toBeUndefined();
    expect(lookAt.pitch).toBe(-22);
    expect(lookAt.yaw).toBe(0);
    lease.update(waveGaze!.gazeMode, false, waveGaze!.gazeOffset);
    expect(lookAt.autoUpdate).toBe(true);
    expect(lookAt.target).toBe(camera);
    lease.release();
  });
});
