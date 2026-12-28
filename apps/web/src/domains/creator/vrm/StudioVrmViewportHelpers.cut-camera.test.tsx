// @vitest-environment jsdom
import { cleanup, render } from "@testing-library/react";
import { PerspectiveCamera, Vector3 } from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { afterEach, describe, expect, it, vi } from "vitest";

import { ViewportController } from "./StudioVrmViewportHelpers";

import type { StudioVrmCameraSettings } from "./studio-vrm-scene-document";
import type { StudioVrmCutCamera, ViewportApi } from "./StudioVrmPoserTypes";
import type { VRM } from "@pixiv/three-vrm";

const fiber = vi.hoisted(() => ({ current: {} }));
vi.mock("@react-three/fiber", () => ({
  useThree: (select: (state: unknown) => unknown) => select(fiber.current),
}));
afterEach(cleanup);

const source: StudioVrmCameraSettings = {
  projection: "perspective", position: [0.028008, 0.903105, 3.350402], target: [0.028008, 0.825793, -0.051317],
  up: [0, 1, 0], fovDegrees: 34, near: 0.017013, far: 20,
};

function viewport() {
  const camera = new PerspectiveCamera(30, 718 / 1040, 0.1, 20);
  camera.position.set(0, 1.42, 3.15);
  const controls = new OrbitControls(camera);
  controls.minDistance = 1.3;
  controls.maxDistance = 5.2;
  return { camera, controls, invalidate: vi.fn() };
}

describe("원고 재편집 시점", () => {
  it.each([true, false])("Orbit이 늦어도 저장 화각과 직접 조절한 시점을 새 편집기에 전달한다 (이전 화면 먼저 해제 %s)", (detachFirst) => {
    const vrm = {} as VRM;
    const cutCameraRef = { current: { vrm, settings: source } };
    let api: ViewportApi | null = null;
    const ready = (next: ViewportApi | null) => { api = next; };
    const read = () => api?.readCamera();
    const view = () => <ViewportController vrm={vrm} presetId="custom" resetNonce={0} cutCameraRef={cutCameraRef} onReady={ready} />;
    const previous = viewport();
    fiber.current = { ...previous, controls: null };
    const shaper = render(view());
    expect(previous.camera.fov).toBe(30);
    expect(read()).toBeNull();
    fiber.current = previous;
    shaper.rerender(view());
    expect(previous.camera.position.distanceTo(new Vector3(...source.position))).toBeLessThan(1e-8);
    expect(previous.camera.fov).toBe(source.fovDegrees);
    expect(previous.controls.target.toArray()).toEqual(source.target);
    expect(previous.camera.near).toBe(source.near);
    previous.camera.position.set(0.22, 1.05, 4.2);
    previous.controls.target.set(0.02, 0.5, 0.15);
    previous.controls.update();
    const edited = read();
    expect(edited).toBeTruthy();
    if (detachFirst) shaper.unmount();

    const advanced = viewport();
    advanced.camera.aspect = 1.5;
    fiber.current = advanced;
    render(view());
    if (!detachFirst) shaper.unmount();
    expect(advanced.camera.aspect).toBe(1.5);
    expect(advanced.controls.target.toArray()).toEqual(edited?.target);
    expect(advanced.camera.position.toArray().map(x => x.toFixed(7))).toEqual(edited?.position.map(x => x.toFixed(7)));
    expect(advanced.camera.fov).toBe(34);
  });

  it("다른 캐릭터나 일반 카메라 프리셋을 이전 컷으로 덮지 않고 근접 촬영 시점의 거리를 보존한다", () => {
    const owner = {} as VRM;
    const cutCameraRef: { current: StudioVrmCutCamera | null } = { current: { vrm: owner,
      settings: { ...source, position: [0, 1.5, 0.35], target: [0, 1.5, 0] } } };
    const live = viewport();
    fiber.current = live;
    const ready = vi.fn();
    const view = (vrm: VRM, presetId: string) => <ViewportController vrm={vrm} presetId={presetId} resetNonce={0} onReady={ready} cutCameraRef={cutCameraRef} />;
    const panel = render(view({} as VRM, "custom"));
    expect(live.camera.fov).toBe(30);
    panel.rerender(view(owner, "custom"));
    expect(live.camera.position.z).toBeCloseTo(0.35, 7);
    panel.rerender(view(owner, "fullBody"));
    expect(cutCameraRef.current).toBeNull();
    live.camera.fov = 40;
    panel.rerender(view(owner, "custom"));
    expect(live.camera.fov).toBe(40);
  });
});
