import { describe, expect, it } from "vitest";
import { createStudioBg3dAtmospherePorts } from "./studio-bg3d-atmosphere-ports";
import { createCameraNavigationFixture } from "./studio-bg3d-camera-navigation.test-fixture";
import { createAtmosphereFixture } from "./studio-bg3d-atmosphere.test-fixture";
import { createStudioBg3dWorkbenchHostPorts } from "./studio-bg3d-workbench-host-ports";
import { captureStudioBg3dShot, createDefaultStudioBg3dSceneDocument } from "./studio-bg3d-scene-document";

const PRESET = { kind: "preset", id: "golden-hour" } as const;

describe("기상 명령의 장면·세션 소유권", () => {
  it("실제 작업대 포트에서 정본·history를 한 번 변경하고 undo/redo로 복원한다", () => {
    const f = createAtmosphereFixture(), before = f.read();
    const ports = createStudioBg3dWorkbenchHostPorts(f.host).atmospherePorts;
    expect(ports?.available).toBe(true);
    expect(ports?.apply(PRESET)).toEqual({ ok: true, changed: true });
    const applied = f.read();
    expect(f.commit).toHaveBeenCalledOnce();
    expect(f.commit).toHaveBeenCalledWith(before, applied, { preserveEditingState: true });
    expect(f.history.historyIndexRef.current).toBe(1);
    expect(applied.lighting.key.color).toBe("#ffb703");
    expect(applied.camera).toEqual(before.camera);
    expect(f.restore("undo")?.status).toBe("applied");
    expect(f.read()).toEqual(before);
    expect(f.restore("redo")?.status).toBe("applied");
    expect(f.read()).toEqual(applied);
  });

  it("일반 Orbit 이동이 확정된 뒤에만 새 구도에서 기상을 저장하고 이동 전 입력은 거부한다", () => {
    const orbit = createCameraNavigationFixture(), f = createAtmosphereFixture();
    const disconnect = orbit.controller.connect(orbit.owner);
    try {
      orbit.frames();
      f.state.camera = orbit.read();
      const host = Object.assign(f.host, { cameraNavigation: orbit.navigation });
      const ports = () => createStudioBg3dAtmospherePorts(host);
      const previous = ports();
      expect(previous.available).toBe(true);
      expect(orbit.controller.beginGesture()).toBe(true);
      expect(ports().blockedReason).toBe("camera-preview");
      orbit.controls.rotateLeft(0.65); orbit.frames(100, 2); orbit.controller.endGesture();
      f.state.camera = orbit.read();
      expect(ports().apply(PRESET)).toEqual({ ok: false, reason: "camera-preview" });
      orbit.frames(132, 300);
      const moved = orbit.read();
      f.state.camera = moved;
      expect(moved.position).not.toEqual(f.read().camera.position);
      expect(previous.apply(PRESET)).toEqual({ ok: false, reason: "camera-preview" });
      // 뷰포트와 저장 직전 장면의 구도가 서로 다르면 현재 명령도 거절한다.
      expect(ports().apply(PRESET)).toEqual({ ok: false, reason: "camera-preview" });
      expect(f.commit).not.toHaveBeenCalled();
      host.readCurrentCanonicalSceneForShot = () => ({ ...f.read(), camera: moved });
      expect(ports().apply(PRESET)).toEqual({ ok: true, changed: true });
      expect(f.commit).toHaveBeenCalledOnce();
      expect(f.commit.mock.calls[0]?.[0].camera).toEqual(moved);
      expect(f.read().camera).toEqual(moved);
      expect(f.restore("undo")?.status).toBe("applied");
      expect(f.read().camera).toEqual(moved);
      expect(f.restore("redo")?.status).toBe("applied");
      expect(f.read().camera).toEqual(moved);
    } finally { disconnect(); orbit.dispose(); }
  });

  it("같은 프리셋은 새 undo 항목을 추가하지 않는다", () => {
    const f = createAtmosphereFixture();
    expect(f.ports().apply(PRESET).ok).toBe(true);
    expect(f.ports().apply(PRESET)).toEqual({ ok: true, changed: false });
    expect(f.commit).toHaveBeenCalledOnce();
  });

  it("미세한 카메라 readback 차이를 undo 전후 문서에 끼워 넣지 않는다", () => {
    const f = createAtmosphereFixture(), before = f.read();
    f.state.camera = { ...before.camera, fovDegrees: before.camera.fovDegrees + 1e-9 };
    f.host.readCurrentCanonicalSceneForShot = () => ({ ...f.read(), camera: f.state.camera ?? before.camera });
    expect(f.ports().apply(PRESET).ok).toBe(true);
    expect(f.commit.mock.calls[0]?.[0].camera).toEqual(before.camera);
    expect(f.read().camera).toEqual(before.camera);
    f.restore("undo");
    expect(f.read().camera).toEqual(before.camera);
  });

  it.each(["api", "ref", "revision", "readback"] as const)("카메라 %s가 달라지면 이전 기상 입력은 저장하지 않는다", (kind) => {
    const f = createAtmosphereFixture(), ports = f.ports();
    if (kind === "api") f.host.viewportApiRef.current = { ...f.viewport.api };
    if (kind === "ref") f.host.viewportApiRef = { current: f.viewport.api };
    if (kind === "revision") f.viewport.markInteraction();
    if (kind === "readback") f.state.camera = { ...f.read().camera, fovDegrees: f.read().camera.fovDegrees + 1e-9 };
    expect(ports.apply(PRESET)).toEqual({ ok: false, reason: "camera-preview" });
    expect(f.commit).not.toHaveBeenCalled();
  });

  it("큰 세계 좌표의 실제 카메라 이동을 상대 오차로 허용하지 않는다", () => {
    const base = createDefaultStudioBg3dSceneDocument();
    const f = createAtmosphereFixture({ ...base, camera: { ...base.camera, position: [9_000, 4, 6], target: [8_990, 0, 0] } });
    f.state.camera = { ...f.read().camera, position: [9_000.005, 4, 6] };
    expect(f.ports().blockedReason).toBe("camera-preview");
    expect(f.ports().apply(PRESET)).toEqual({ ok: false, reason: "camera-preview" });
    expect(f.commit).not.toHaveBeenCalled();
  });

  it.each(["document", "objects", "session", "source-ref", "session-ref"] as const)("%s 교체 후 이전 포트는 변경하지 못한다", (change) => {
    const f = createAtmosphereFixture(), ports = f.ports();
    if (change === "document") f.replace(createDefaultStudioBg3dSceneDocument());
    if (change === "objects") f.source.current = { ...f.source.current, revision: f.source.current.revision + 1, primitives: [] };
    if (change === "session") f.session.current = {};
    if (change === "source-ref") f.host.physicsRuntimeSourceRef = { current: f.source.current };
    if (change === "session-ref") f.host.modalAssetSessionRef = { current: f.session.current };
    const before = f.read();
    expect(ports.apply(PRESET)).toEqual({ ok: false, reason: "scene-changed" });
    expect(f.read()).toBe(before);
    expect(f.commit).not.toHaveBeenCalled();
  });

  it.each(["locked", "placement", "restoring", "transforming"] as const)("%s 잠금은 포트 생성 뒤에도 다시 확인한다", (flag) => {
    const f = createAtmosphereFixture(), ports = f.ports();
    f.state[flag] = true;
    expect(ports.apply(PRESET)).toEqual({ ok: false, reason: "busy" });
    expect(f.ports().available).toBe(false);
    expect(f.commit).not.toHaveBeenCalled();
  });

  it("캡처가 시작되거나 문서 읽기 중 세션이 바뀌면 쓰지 않는다", () => {
    const f = createAtmosphereFixture(), ports = f.ports();
    f.capture.current = true;
    expect(ports.apply(PRESET)).toEqual({ ok: false, reason: "busy" });
    f.capture.current = false;
    f.host.readCurrentCanonicalSceneForShot = () => { f.session.current = {}; return f.read(); };
    expect(ports.apply(PRESET)).toEqual({ ok: false, reason: "scene-changed" });
    expect(f.commit).not.toHaveBeenCalled();
  });

  it("실제 문서를 읽은 뒤 생긴 잠금도 최종 커밋 전에 거절한다", () => {
    const f = createAtmosphereFixture(), ports = f.ports();
    f.host.readCurrentCanonicalSceneForShot = () => { f.capture.current = true; return f.read(); };
    expect(ports.apply(PRESET)).toEqual({ ok: false, reason: "busy" });
    expect(f.commit).not.toHaveBeenCalled();
  });

  it.each(["dolly", "lens", "orbit"] as const)("%s의 임시 카메라를 기상 명령으로 확정하지 않는다", (kind) => {
    const f = createAtmosphereFixture(), before = f.read(), ports = f.ports();
    if (kind === "dolly") f.state.dolly = true;
    if (kind === "lens") f.cameraGesture.current = before.camera;
    if (kind === "orbit") f.state.camera = { ...before.camera, fovDegrees: before.camera.fovDegrees + 10 };
    expect(ports.apply(PRESET)).toEqual({ ok: false, reason: "camera-preview" });
    expect(f.ports().blockedReason).toBe("camera-preview");
    expect(f.read()).toBe(before);
    expect(f.commit).not.toHaveBeenCalled();
  });

  it("불완전한 문서·연결·세션은 비활성이고 커밋 실패를 성공으로 바꾸지 않는다", () => {
    const f = createAtmosphereFixture();
    f.replace({ ...f.read(), render: { ...f.read().render, exposure: Number.NaN } });
    expect(f.ports().blockedReason).toBe("invalid-document");
    expect(f.ports().document).toBeNull();
    expect(f.ports().apply(PRESET)).toEqual({ ok: false, reason: "invalid-document" });
    expect(createStudioBg3dAtmospherePorts({}).available).toBe(false);
    f.replace(createDefaultStudioBg3dSceneDocument());
    f.state.accept = false;
    expect(f.ports().apply(PRESET)).toEqual({ ok: false, reason: "commit-rejected" });
    expect(f.history.historyIndexRef.current).toBe(0);
    f.session.current = null;
    expect(f.ports().available).toBe(false);
  });

  it("직접 읽은 정본의 누락·다른 컷·다른 카메라도 거절한다", () => {
    const f = createAtmosphereFixture(), ports = f.ports();
    f.host.readCurrentCanonicalSceneForShot = () => null;
    expect(ports.apply(PRESET)).toEqual({ ok: false, reason: "invalid-document" });
    f.host.readCurrentCanonicalSceneForShot = () => captureStudioBg3dShot(f.read(), { id: "another-shot", name: "다른 컷" });
    expect(ports.apply(PRESET)).toEqual({ ok: false, reason: "scene-changed" });
    f.host.readCurrentCanonicalSceneForShot = () => ({ ...f.read(), camera: { ...f.read().camera, fovDegrees: 70 } });
    expect(ports.apply(PRESET)).toEqual({ ok: false, reason: "camera-preview" });
    expect(f.commit).not.toHaveBeenCalled();
  });
});
