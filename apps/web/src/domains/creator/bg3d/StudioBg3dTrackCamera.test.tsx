// @vitest-environment jsdom
import { OrbitControls } from "@react-three/drei/core/OrbitControls.js";
import { createPortal, createRoot, extend, useStore } from "@react-three/fiber";
import { useLayoutEffect } from "react";
import { act } from "@testing-library/react";
import { Group, OrthographicCamera, PerspectiveCamera, Scene } from "three";
import { describe, expect, it, vi } from "vitest";

import { BgViewportController } from "./StudioBg3dSceneNodes";
import { StudioBg3dTrackCamera } from "./StudioBg3dTrackCamera";
import type { BgViewportApi } from "./studio-bg3d-camera-application";
import { resolveStudioBg3dCameraNearClip } from "./studio-bg3d-camera-orientation";
import { createStudioBg3dCameraMountUpdater } from "./studio-bg3d-camera-mount";
import { resolveStudioBg3dCaptureFrame } from "./studio-bg3d-capture-frame-geometry";
import { applyStudioBg3dCaptureFrameViewOffset } from "./studio-bg3d-capture-frame-view-offset";
import { studioBg3dModalOperationCoordinator } from "./studio-bg3d-modal-operation-coordinator";
import { DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT } from "./studio-bg3d-scene-document";
import { createStudioBg3dShotBatchSceneOwner } from "./studio-bg3d-shot-batch-scene-owner";
import { syncStudioBg3dViewCamera } from "./studio-bg3d-view-track-render";
import type { StudioBg3dCameraSettings } from "./studio-bg3d-scene-document-types";

extend({ Group, OrthographicCamera, PerspectiveCamera });
const track = { width: 341, height: 257.953125, top: 0, left: 0 };
const pixels = { width: 339, height: 255 };
const portrait: StudioBg3dCameraSettings = {
  position: [1, 2, 3], target: [0, 1, 0], fovDegrees: 40, zoom: 1.2, projection: "perspective",
};
const orthographic: StudioBg3dCameraSettings = { ...portrait, projection: "orthographic", lensShift: [0.12, -0.08] };
const page = { ...orthographic, orthographicHeight: 4 };

async function createTrack(onReady?: (api: BgViewportApi | null) => void) {
  const canvas = document.createElement("canvas"), scene = new Scene(), root = createRoot(canvas);
  const noop = () => undefined;
  const gl = {
    domElement: canvas, render: vi.fn(), setSize: noop, setPixelRatio: noop, dispose: noop, forceContextLoss: noop,
    xr: { addEventListener: noop, removeEventListener: noop, isPresenting: false },
  };
  await root.configure({ gl, size: { ...track, ...pixels }, frameloop: "never", dpr: 1 });
  let store: ReturnType<typeof root.render>, portal: ReturnType<typeof useStore>;
  function ReadPortal() {
    const current = useStore();
    useLayoutEffect(() => { portal = current; }, [current]);
    return null;
  }
  let state = { view: portrait, viewport: track };
  const camera = () => {
    const found = scene.children.find(node => node instanceof PerspectiveCamera || node instanceof OrthographicCamera);
    if (!(found instanceof PerspectiveCamera || found instanceof OrthographicCamera)) throw new Error("주 카메라가 없어요.");
    return found;
  };
  const draw = async (view = state.view, size = state.viewport, showCamera = true) => {
    state = { view, viewport: size };
    await act(async () => {
      store = root.render(createPortal(
        <>
          <ReadPortal />
          {showCamera && <StudioBg3dTrackCamera {...state} orthographic={view.projection === "orthographic"} near={resolveStudioBg3dCameraNearClip(view.nearClip)} far={100}
            onUpdate={createStudioBg3dCameraMountUpdater(() => state)} />}
          {onReady && <BgViewportController onReady={onReady} />}
          {onReady && <OrbitControls makeDefault enabled={false} />}
        </>,
        scene, { size },
      ));
    });
  };
  const render = async (view = state.view, size = state.viewport) => {
    await draw(view, size);
    return camera();
  };
  // 포털은 바깥 캔버스의 상태가 바뀌어도 크기와 투영을 갱신한다.
  const publish = () => act(async () => { store.setState(current => ({ performance: { ...current.performance } })); });
  return {
    render, publish, camera, gl, portal: () => portal, rootCamera: () => store.getState().camera,
    removeCamera: () => draw(state.view, state.viewport, false), dispose: () => act(async () => { root.unmount(); }),
  };
}

function capture(camera: OrthographicCamera | PerspectiveCamera, aspectRatio: number | null) {
  const frame = resolveStudioBg3dCaptureFrame({ viewportWidth: pixels.width, viewportHeight: pixels.height, aspectRatio });
  const release = frame && applyStudioBg3dCaptureFrameViewOffset(camera, frame, pixels);
  if (!release) throw new Error("촬영 범위를 적용하지 못했어요.");
  return release;
}

describe("주 화면과 촬영 프레임의 투영 분리", () => {
  it.each([
    ["원근", portrait], ["픽셀 직교", orthographic], ["높이 지정 직교", page],
  ] as const)("%s 촬영 도중 화면을 다시 그려도 저장 비율과 기존 렌즈를 보존한다", async (_, view) => {
    const ui = await createTrack();
    try {
      const camera = await ui.render(view);
      const original = camera.projectionMatrix.clone(), lens = camera.view && { ...camera.view };
      const placement = { ...track, bottom: 0, isOffscreen: false };
      for (const aspect of [9 / 16, null, 16 / 9]) {
        const release = capture(camera, aspect);
        const crop = camera.projectionMatrix.clone();
        expect(crop.elements[5] / crop.elements[0]).toBeCloseTo(aspect ?? pixels.width / pixels.height, 12);
        expect(await ui.render()).toBe(camera);
        expect(camera.projectionMatrix.equals(crop)).toBe(true);
        await ui.publish();
        expect(ui.camera()).toBe(camera);
        expect(camera.projectionMatrix.equals(crop)).toBe(true);
        const display = syncStudioBg3dViewCamera(camera, placement);
        expect(display.projectionMatrix.equals(original)).toBe(true);
        expect(syncStudioBg3dViewCamera(camera, placement)).toBe(display);
        release();
        expect(camera.projectionMatrix.equals(original)).toBe(true);
        expect(camera.view?.enabled ? camera.view : null).toEqual(lens);
      }
      expect(ui.gl.render).not.toHaveBeenCalled();
    } finally { await ui.dispose(); }
  });

  it.each([
    ["원근", portrait], ["픽셀 직교", orthographic], ["높이 지정 직교", page],
  ] as const)("%s에서 근평면을 조절한 뒤 촬영하고 복귀해도 바뀐 거리를 유지한다", async (_, view) => {
    const ui = await createTrack();
    try {
      const camera = await ui.render({ ...view, nearClip: 0.18 });
      expect(camera.near).toBe(0.18);
      const previous = camera.projectionMatrix.clone();
      expect(await ui.render({ ...view, nearClip: 0.032 })).toBe(camera);
      expect(camera.near).toBe(0.032);
      expect(camera.projectionMatrix.equals(previous)).toBe(false);
      const updated = camera.projectionMatrix.clone();
      const release = capture(camera, 9 / 16);
      await ui.publish();
      release();
      expect(camera.near).toBe(0.032);
      expect(camera.projectionMatrix.equals(updated)).toBe(true);
    } finally { await ui.dispose(); }
  });

  it("원근·직교 전환 뒤 명시 높이를 제거해도 다음 트랙 크기로 즉시 갱신한다", async () => {
    const ui = await createTrack();
    try {
      const perspective = await ui.render(portrait);
      const camera = await ui.render(page);
      expect(camera).not.toBe(perspective);
      if (!(camera instanceof OrthographicCamera)) throw new Error("직교 투영이 필요해요.");
      expect(camera.top - camera.bottom).toBe(4);
      expect(await ui.render(orthographic)).toBe(camera);
      const release = capture(camera, 9 / 16), crop = camera.projectionMatrix.clone();
      await ui.publish();
      expect(camera.projectionMatrix.equals(crop)).toBe(true);
      release();
      syncStudioBg3dViewCamera(camera, { left: 0, bottom: 0, width: 272, height: 514, isOffscreen: false });
      expect([camera.left, camera.right, camera.top, camera.bottom]).toEqual([-136, 136, 257, -257]);
      expect(await ui.render(portrait)).toBeInstanceOf(PerspectiveCamera);
    } finally { await ui.dispose(); }
  });

  it("투영 전환 뒤 주 카메라를 해제하면 이전 카메라로 돌아가고 외부에서 선택한 카메라는 그대로 둔다", async () => {
    const ui = await createTrack();
    try {
      const first = await ui.render();
      const portal = ui.portal(), original = ui.rootCamera();
      expect(portal.getState().camera).toBe(first);
      const second = await ui.render(page);
      expect(portal.getState().camera).toBe(second);
      await ui.removeCamera();
      expect(portal.getState().camera).toBe(original);
      const next = await ui.render(portrait);
      expect(portal.getState().camera).toBe(next);
      const selected = new PerspectiveCamera(38);
      await act(async () => { portal.setState({ camera: selected }); });
      await ui.removeCamera();
      expect(portal.getState().camera).toBe(selected);
    } finally { await ui.dispose(); }
  });

  it("실제 화면 크기와 사용자가 바꾼 미세한 투영 값은 이전 렌즈로 되돌리지 않는다", async () => {
    const ui = await createTrack();
    try {
      const camera = await ui.render();
      const release = capture(camera, 9 / 16);
      expect(await ui.render(portrait, { ...track, width: 720, height: 405 })).toBe(camera);
      release();
      expect(camera).toMatchObject({ aspect: 16 / 9, view: { enabled: false } });
      const restore = capture(camera, 9 / 16);
      const changed = camera.projectionMatrix.elements[0] + 1e-12;
      camera.projectionMatrix.elements[0] = changed;
      restore();
      expect(camera.projectionMatrix.elements[0]).toBe(changed);
    } finally { await ui.dispose(); }
  });

  it.each([
    ["원근 위치", portrait, "camera-changed"],
    ["원근 투영", portrait, "projection-changed"],
    ["직교 투영", orthographic, "projection-changed"],
    ["높이 고정 직교 투영", page, "projection-changed"],
  ] as const)("마지막 컷 복원 뒤 %s 값이 1e-12라도 달라지면 다시 그려도 새 구도와 원고를 지킨다", async (_, project, reason) => {
    const viewportApiRef: { current: BgViewportApi | null } = { current: null };
    const ui = await createTrack(api => { viewportApiRef.current = api; });
    const session = studioBg3dModalOperationCoordinator.beginSession();
    try {
      const camera = await ui.render(project), api = viewportApiRef.current;
      if (!api || !api.applyView(project)) throw new Error("실제 카메라와 컨트롤이 필요해요.");
      const controller = new AbortController(), onChange = vi.fn(), writeScene = vi.fn(), publish = vi.fn();
      const view = api.readView();
      const owner = createStudioBg3dShotBatchSceneOwner({
        physicsRuntimeSourceRef: { current: { revision: 1, document: DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT, primitives: [], customModels: [] } },
        modalAssetSessionRef: { current: session }, componentActiveRef: { current: true },
        shotBatchAbortRef: { current: controller }, shotBatchAuthorizationEpochRef: { current: 1 },
        pendingInitialCameraRef: { current: null }, captureInFlightRef: { current: true },
        viewportApiRef, captureRef: { current: { camera } }, onShotBatchViewChange: onChange,
      }, controller, 1);
      if (!owner) throw new Error("촬영 세션이 필요해요.");
      const release = capture(camera, 9 / 16);
      expect(api.readView().lensShift).not.toEqual(view.lensShift);
      await ui.render();
      await ui.publish();
      release();
      expect(api.readView()).toEqual(view);
      expect(owner.isCurrent()).toBe(true);

      if (reason === "camera-changed") camera.position.x += 1e-12;
      else camera.projectionMatrix.elements[0] += 1e-12;
      const projected = camera.projectionMatrix.clone(), moved = api.readView();
      await ui.publish();
      await ui.render();
      syncStudioBg3dViewCamera(camera, { ...track, bottom: 0, isOffscreen: false });
      expect(camera.projectionMatrix.equals(projected)).toBe(true);
      expect(owner.isCurrent()).toBe(false);
      await owner.restore({ writeScene, view, waitForPaintFrame: async () => undefined });
      owner.releaseControls(publish);
      expect(onChange).toHaveBeenCalledExactlyOnceWith(reason);
      expect(publish).toHaveBeenCalledExactlyOnceWith(false);
      expect(writeScene).not.toHaveBeenCalled();
      expect(camera.projectionMatrix.equals(projected)).toBe(true);
      expect(api.readView()).toEqual(moved);
    } finally {
      studioBg3dModalOperationCoordinator.endSession(session);
      await ui.dispose();
    }
  });
});
