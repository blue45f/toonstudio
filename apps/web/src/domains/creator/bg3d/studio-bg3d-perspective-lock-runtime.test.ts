// @vitest-environment jsdom
import { Group, OrthographicCamera, PerspectiveCamera, Vector3 } from "three";
import { OrbitControls } from "three-stdlib";
import { describe, expect, it } from "vitest";
import { applyStudioBg3dProjectionAwareZoom, applyStudioBg3dViewToThreeCamera } from "./studio-bg3d-camera-application";
import { createStudioBg3dCameraMountUpdater } from "./studio-bg3d-camera-mount";
import { StudioBg3dCameraNavigationController } from "./studio-bg3d-camera-navigation-controller";
import { fitStudioBg3dCameraToBounds } from "./studio-bg3d-camera-framing";
import { composeStudioBg3dLens } from "./studio-bg3d-lens-composition";
import { computeStudioBg3dTwoPointPerspective } from "./studio-bg3d-lens";
import { frameStudioBg3dEnvironmentCamera } from "./studio-bg3d-environment-camera";
import { studioBg3dSectionFrontView } from "./studio-bg3d-section-transform";
import { createStudioBg3dSectionPlane } from "../contracts/studio-bg3d-section-planes";
import { readStudioBg3dPerspectiveLock, recordStudioBg3dPerspectiveLock, releaseStudioBg3dPerspectiveOrbit, synchronizeStudioBg3dPerspectiveOrbit } from "./studio-bg3d-perspective-lock";
import { createDefaultStudioBg3dSceneDocument, serializeStudioBg3dSceneDocument, type StudioBg3dCameraSettings } from "./studio-bg3d-scene-document";

const LOCKED: StudioBg3dCameraSettings = { position: [0, 2, 10], target: [0, 2, 0], fovDegrees: 50, projection: "perspective", zoom: 1.4, lensShift: [0.1, -0.2], up: [0, 1, 0], nearClip: 0.1, twoPointLocked: true };

function fixture() {
  const camera = new PerspectiveCamera(50, 16 / 9, 0.1, 1000);
  const controls = new OrbitControls(camera, document.createElement("div"));
  controls.minPolarAngle = 0.2; controls.maxPolarAngle = 2.8;
  controls.enableDamping = true;
  const read = (): StudioBg3dCameraSettings => ({ ...LOCKED,
    position: [camera.position.x, camera.position.y, camera.position.z], target: [controls.target.x, controls.target.y, controls.target.z],
    fovDegrees: camera.fov, zoom: camera.zoom, up: [camera.up.x, camera.up.y, camera.up.z],
    twoPointLocked: readStudioBg3dPerspectiveLock(camera) ?? false });
  const frame = () => { synchronizeStudioBg3dPerspectiveOrbit(camera, controls); controls.update(); camera.updateMatrixWorld(true); };
  const dispose = () => { releaseStudioBg3dPerspectiveOrbit(camera, controls); controls.dispose(); };
  return { camera, controls, read, frame, dispose };
}

describe("실제 Three 카메라의 지속되는 2점 투시", () => {
  it("수직 드래그를 제한하고 수평 회전·이동·줌 뒤에도 수직 모서리를 화면에 수직으로 투영한다", () => {
    const f = fixture();
    try {
      expect(applyStudioBg3dViewToThreeCamera(f.camera, f.controls, LOCKED)).toBe(true);
      expect([f.controls.minPolarAngle, f.controls.maxPolarAngle]).toEqual([Math.PI / 2, Math.PI / 2]);
      f.controls.setPolarAngle(0.25); f.controls.setAzimuthalAngle(0.5);
      const shift = new Vector3(1, 3, -2); f.camera.position.add(shift); f.controls.target.add(shift);
      expect(applyStudioBg3dProjectionAwareZoom(f.camera, f.controls, 1.25, [0, 2, 0])).toBe(true);
      for (let i = 0; i < 30; i++) f.frame();
      expect(f.camera.position.y).toBeCloseTo(f.controls.target.y, 10);
      expect(f.camera.position.x).not.toBeCloseTo(shift.x);
      expect(f.read().twoPointLocked).toBe(true);
      const low = new Vector3(0, 0, -4).project(f.camera), high = new Vector3(0, 8, -4).project(f.camera);
      expect(high.x).toBeCloseTo(low.x, 10); expect(high.y).toBeGreaterThan(low.y);
      expect(serializeStudioBg3dSceneDocument({ ...createDefaultStudioBg3dSceneDocument(), camera: f.read() })).not.toBeNull();
    } finally { f.dispose(); }
  });

  it("잠금을 끄면 원래 polar 한도를 복원하고 같은 구도에서 수직 회전을 재개한다", () => {
    const f = fixture();
    try {
      applyStudioBg3dViewToThreeCamera(f.camera, f.controls, LOCKED);
      const before = f.camera.position.clone();
      expect(applyStudioBg3dViewToThreeCamera(f.camera, f.controls, { ...LOCKED, twoPointLocked: false })).toBe(true);
      expect(f.camera.position.distanceTo(before)).toBeLessThan(1e-10);
      expect([f.controls.minPolarAngle, f.controls.maxPolarAngle]).toEqual([0.2, 2.8]);
      f.controls.setPolarAngle(0.6); for (let i = 0; i < 30; i++) f.frame();
      expect(Math.abs(f.camera.position.y - f.controls.target.y)).toBeGreaterThan(1);
      expect(readStudioBg3dPerspectiveLock(f.camera)).toBe(false);
    } finally { f.dispose(); }
  });

  it("카메라를 교체할 때 이전 소유자가 새 잠금을 해제하지 않고 자유 카메라는 제한을 물려받지 않는다", () => {
    const old = new PerspectiveCamera(), next = new PerspectiveCamera(), parallel = new OrthographicCamera();
    const controls = { minPolarAngle: 0.1, maxPolarAngle: 3 };
    recordStudioBg3dPerspectiveLock(old, true); synchronizeStudioBg3dPerspectiveOrbit(old, controls);
    recordStudioBg3dPerspectiveLock(next, true); synchronizeStudioBg3dPerspectiveOrbit(next, controls);
    releaseStudioBg3dPerspectiveOrbit(old, controls);
    expect(controls.minPolarAngle).toBe(Math.PI / 2);
    synchronizeStudioBg3dPerspectiveOrbit(parallel, controls);
    expect(controls).toEqual({ minPolarAngle: 0.1, maxPolarAngle: 3 });
    const absent = {}; synchronizeStudioBg3dPerspectiveOrbit(next, absent); releaseStudioBg3dPerspectiveOrbit(next, absent);
    expect(absent).toEqual({});
  });

  it("새 카메라 mount는 최신 정본의 켜짐·끄기·기존 부재를 구분한다", () => {
    let view: StudioBg3dCameraSettings = LOCKED;
    const camera = new PerspectiveCamera(), controls = { minPolarAngle: 0, maxPolarAngle: Math.PI };
    const mount = createStudioBg3dCameraMountUpdater(() => ({ view, viewport: { width: 800, height: 600 } }));
    mount(camera); synchronizeStudioBg3dPerspectiveOrbit(camera, controls);
    expect(readStudioBg3dPerspectiveLock(camera)).toBe(true); expect(controls.minPolarAngle).toBe(Math.PI / 2);
    view = { ...LOCKED, twoPointLocked: false }; mount(camera); synchronizeStudioBg3dPerspectiveOrbit(camera, controls);
    expect(readStudioBg3dPerspectiveLock(camera)).toBe(false); expect(controls.minPolarAngle).toBe(0);
    view = createDefaultStudioBg3dSceneDocument().camera; mount(camera);
    expect(readStudioBg3dPerspectiveLock(camera)).toBeUndefined();
  });

  it("카메라 이전·다음은 실제 적용·readback 뒤 잠금과 회전 제한을 함께 복원한다", () => {
    const f = fixture(), owner = {};
    const controller = new StudioBg3dCameraNavigationController({ blocked: () => false, readView: f.read,
      apply: view => applyStudioBg3dViewToThreeCamera(f.camera, f.controls, view),
      preview: view => { applyStudioBg3dViewToThreeCamera(f.camera, f.controls, view); },
      finishPreview: () => undefined, reportError: message => { throw new Error(message); } });
    const observe = (start: number) => { for (let i = 0; i < 6; i++) { f.frame(); controller.observe(owner, f.read(), start + 16 * i); } };
    try {
      applyStudioBg3dViewToThreeCamera(f.camera, f.controls, { ...LOCKED, twoPointLocked: false });
      controller.connect(owner); observe(0);
      applyStudioBg3dViewToThreeCamera(f.camera, f.controls, LOCKED); observe(120);
      expect(controller.getSnapshot().count).toBe(2);
      expect(controller.step(-1, 250)).toBe(true); observe(270);
      expect(controller.getSnapshot().index).toBe(0); expect(readStudioBg3dPerspectiveLock(f.camera)).toBe(false);
      expect(f.controls.minPolarAngle).toBe(0.2);
      expect(controller.step(1, 400)).toBe(true); observe(420);
      expect(controller.getSnapshot().index).toBe(1); expect(readStudioBg3dPerspectiveLock(f.camera)).toBe(true);
      expect(f.controls.minPolarAngle).toBe(Math.PI / 2);
    } finally { controller.reset(); f.dispose(); }
  });

  it("렌즈 구도와 선택 영역 맞춤이 잠금 상태 및 수평 시선을 보존한다", () => {
    const lens = composeStudioBg3dLens(LOCKED, 35, true);
    expect(lens?.twoPointLocked).toBe(true); expect(lens?.position[1]).toBe(lens?.target[1]);
    const fit = fitStudioBg3dCameraToBounds({ camera: LOCKED, bounds: { min: [-2, -1, -2], max: [3, 5, 2] }, viewportAspect: 16 / 9 });
    expect(fit?.twoPointLocked).toBe(true); expect(fit?.position[1]).toBe(fit?.target[1]);
    const f = fixture();
    try {
      if (!fit || !lens) throw new Error("구도 결과가 필요합니다.");
      expect(applyStudioBg3dViewToThreeCamera(f.camera, f.controls, lens)).toBe(true);
      expect(applyStudioBg3dViewToThreeCamera(f.camera, f.controls, fit)).toBe(true);
    } finally { f.dispose(); }
  });

  it("배경 추천 구도와 단면 정면 명령은 잠금을 풀어 요청한 기울기를 보존한다", () => {
    const preset = { position: [2, 5, 10] as const, target: [0, 1, 0] as const, fovDegrees: 35 };
    const recommended = frameStudioBg3dEnvironmentCamera(preset, LOCKED, new Group(), new Group());
    expect(recommended?.twoPointLocked).toBe(false); expect(recommended?.target).toEqual(preset.target);
    const plane = createStudioBg3dSectionPlane("horizontal", "수평", [0, 0, 0], [0, 1, 0]);
    const front = { ...LOCKED, ...studioBg3dSectionFrontView(LOCKED, plane) };
    expect(front.twoPointLocked).toBe(false);
    expect(applyStudioBg3dViewToThreeCamera(new PerspectiveCamera(50, 2, 0.1, 1000), null, front)).toBe(true);
  });

  it.each([{ dy: 2, zoom: 1.7, shift: -0.15 }, { dy: -1.5, zoom: 0.8, shift: 0.2 }])("보정 시 기존 줌과 수동 시프트를 포함해 원래 목표점의 화면 위치를 유지한다: %j", ({ dy, zoom, shift }) => {
    const before: StudioBg3dCameraSettings = { ...LOCKED, twoPointLocked: false, target: [0, 2 + dy, 0], lensShift: [0.13, shift], zoom };
    const camera = new PerspectiveCamera(50, 16 / 9, 0.1, 1000);
    expect(applyStudioBg3dViewToThreeCamera(camera, null, before)).toBe(true);
    camera.updateMatrixWorld(true);
    const original = new Vector3(...before.target).project(camera);
    const correction = computeStudioBg3dTwoPointPerspective(before);
    if (!correction) throw new Error("보정값이 필요합니다.");
    expect(applyStudioBg3dViewToThreeCamera(camera, null, { ...before, twoPointLocked: true, target: correction.target, lensShift: [0.13, correction.lensShiftY] })).toBe(true);
    camera.updateMatrixWorld(true);
    const corrected = new Vector3(...before.target).project(camera);
    expect(corrected.x).toBeCloseTo(original.x, 10); expect(corrected.y).toBeCloseTo(original.y, 10);
  });

  it("유효하지 않은 잠금 시점을 실제 카메라에 적용하기 전에 거부한다", () => {
    const f = fixture();
    try {
      applyStudioBg3dViewToThreeCamera(f.camera, f.controls, LOCKED); const before = f.camera.position.clone();
      expect(applyStudioBg3dViewToThreeCamera(f.camera, f.controls, { ...LOCKED, target: [0, 5, 0], position: [3, 2, 10] })).toBe(false);
      expect(f.camera.position.equals(before)).toBe(true); expect(readStudioBg3dPerspectiveLock(f.camera)).toBe(true);
    } finally { f.dispose(); }
  });
});
