import { PerspectiveCamera, Vector3 } from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { vi } from "vitest";
import { applyStudioBg3dViewToThreeCamera, withoutStudioBg3dOrbitMomentum } from "./studio-bg3d-camera-application";
import { StudioBg3dCameraNavigationController, type StudioBg3dCameraNavigationShotScope } from "./studio-bg3d-camera-navigation-controller";
import type { StudioBg3dCameraSettings } from "./studio-bg3d-scene-document";
import type { StudioBg3dCameraNavigation } from "./useStudioBg3dCameraNavigation";

export function createCameraNavigationFixture() {
  const camera = new PerspectiveCamera(48, 16 / 9, 0.1, 200);
  camera.position.set(2, 3, 10);
  const controls = new OrbitControls(camera, typeof document === "undefined" ? null : document.createElement("div")); controls.target.set(0, 1, 0); controls.enableDamping = true; controls.dampingFactor = 0.08; controls.update();
  let blocked = false;
  let shotScope: StudioBg3dCameraNavigationShotScope = {};
  const read = (): StudioBg3dCameraSettings => ({
    projection: "perspective", position: [camera.position.x, camera.position.y, camera.position.z],
    target: [controls.target.x, controls.target.y, controls.target.z], fovDegrees: camera.fov, zoom: camera.zoom,
    nearClip: camera.near, up: [camera.up.x, camera.up.y, camera.up.z],
    ...(camera.view?.enabled ? { lensShift: [camera.view.offsetX / camera.view.fullWidth, camera.view.offsetY / camera.view.fullHeight] as const } : {}),
  });
  const error = vi.fn(), finish = vi.fn(), owner = {};
  const controller = new StudioBg3dCameraNavigationController({
    blocked: () => blocked, readView: read, readShotScope: () => shotScope,
    apply: view => applyStudioBg3dViewToThreeCamera(camera, controls, view),
    preview: view => { applyStudioBg3dViewToThreeCamera(camera, controls, view); }, finishPreview: finish, reportError: error,
  });
  const navigation: StudioBg3dCameraNavigation = { controller, state: controller.getSnapshot(), busy: false, unavailableReason: null,
    readViewFor: candidate => candidate === camera ? read() : null, blocked: () => blocked, readLiveView: read };
  const settle = () => { withoutStudioBg3dOrbitMomentum(controls, () => true); return read(); };
  const frames = (start = 0, count = 4) => { for (let i = 0; i < count; i += 1) { controls.update(); controller.observe(owner, read(), start + i * 16, settle); } };
  return { camera, controls, controller, navigation, owner, read, settle, frames, error, finish, dispose: () => { if (controls.domElement) controls.dispose(); }, setBlocked: (value: boolean) => { blocked = value; },
    setShotScope: (scope: StudioBg3dCameraNavigationShotScope) => { shotScope = scope; },
    apply: (view: StudioBg3dCameraSettings) => applyStudioBg3dViewToThreeCamera(camera, controls, view),
    projection: () => { camera.updateMatrixWorld(true); return new Vector3(0.3, 1.5, -2).project(camera).toArray(); } };
}
