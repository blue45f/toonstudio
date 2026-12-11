// @vitest-environment jsdom
import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { PerspectiveCamera } from "three";
import { useStudioBg3dDollyZoom } from "./useStudioBg3dDollyZoom";
import { useStudioBg3dCameraNavigation } from "./useStudioBg3dCameraNavigation";
import { createStudioBg3dDollyZoomFixture } from "./studio-bg3d-dolly-zoom.test-fixture";
import { STUDIO_BG3D_CAPTURE_PROFILE_RGBA8_DEPTH_V1, type StudioBg3dCaptureAdapter } from "./studio-bg3d-capture-adapter";
import type { StudioBg3dCameraSettings } from "./studio-bg3d-scene-document";
import type { BgViewportApi } from "./studio-bg3d-camera-application";

afterEach(cleanup);
function fixture() {
  const f = createStudioBg3dDollyZoomFixture();
  const viewportRef: { current: BgViewportApi | null } = { current: f.viewport }, pending: { current: StudioBg3dCameraSettings | null } = { current: null };
  const adapter: StudioBg3dCaptureAdapter = { engineId: "three", backend: "three-webgl", engineVersion: "fixture", implementationRevision: "fixture",
    graphicsApi: "webgl2", profileId: STUDIO_BG3D_CAPTURE_PROFILE_RGBA8_DEPTH_V1, getSourceSize: () => ({ width: 1, height: 1 }),
    capture: async () => { throw new Error("돌리 줌은 캡처를 호출하지 않아야 해요."); } };
  const ready = vi.fn((api: BgViewportApi | null) => { if (api === null) pending.current = viewportRef.current?.readView() ?? null; viewportRef.current = api; });
  const input: Parameters<typeof useStudioBg3dDollyZoom>[0] = {
    open: true, sessionKey: "first", revision: 0, blocked: false, document: f.document(), sessionRef: { current: f.source().session }, sourceRef: { current: f.source() },
    viewportRef, pendingCameraRef: pending, captureRef: { current: { adapter, camera: new PerspectiveCamera() } }, isAvailable: () => true,
    prepare: vi.fn(), readCanonical: f.document, commit: f.commit, onViewportReady: ready,
  };
  return { ...f, input, pending, ready };
}
describe("돌리 줌 hook의 실제 수명과 렌더 전 잠금", () => {
  it("다음 React 렌더 전에도 탐색 이력 복원을 막고 취소 후 다시 허용한다", () => {
    const f = fixture(), setDocument = vi.fn(), token = {};
    const hook = renderHook(() => {
      const dolly = useStudioBg3dDollyZoom(f.input);
      const navigation = useStudioBg3dCameraNavigation({ open: true, sessionKey: "first", busy: false, quadView: false, immersive: false,
        isBlocked: dolly.isActive, viewportRef: f.input.viewportRef, captureRef: f.input.captureRef, captureInFlightRef: { current: false },
        pendingCameraRef: f.pending, scopeRef: { current: null }, viewportHostRef: { current: null }, document: f.document(),
        sourceRef: f.input.sourceRef, sessionRef: f.input.sessionRef, revision: f.input.revision,
        setDocument, commitPan: f.commit, finishLens: vi.fn(), setError: vi.fn() });
      return { dolly, navigation };
    });
    act(() => {
      hook.result.current.navigation.controller.connect(token);
      for (let frame = 0; frame < 4; frame++) hook.result.current.navigation.controller.observe(token, f.read(), frame * 160);
      f.viewport.applyView({ ...f.read(), fovDegrees: 60 });
      for (let frame = 0; frame < 4; frame++) hook.result.current.navigation.controller.observe(token, f.read(), 640 + frame * 160);
    });
    expect(hook.result.current.navigation.state.count).toBe(2);
    act(() => {
      hook.result.current.dolly.controller.arm(); hook.result.current.dolly.controller.begin([0, 1, 0], 0, 500); hook.result.current.dolly.controller.move(-100);
      expect(hook.result.current.navigation.controller.step(-1)).toBe(false); expect(setDocument).not.toHaveBeenCalled();
    });
    act(() => { hook.result.current.dolly.cancel(); expect(hook.result.current.navigation.controller.step(-1)).toBe(true); });
    expect(setDocument).toHaveBeenCalledOnce(); expect(f.read().fovDegrees).toBe(50);
  });
  it("첫 뷰포트가 늦게 연결돼도 사용할 수 있고 해제 전에 미확정 카메라를 복원한다", () => {
    const f = fixture(); f.input.viewportRef.current = null;
    const hook = renderHook(useStudioBg3dDollyZoom, { initialProps: f.input });
    act(() => { expect(hook.result.current.controller.arm()).toBe(false); hook.result.current.onViewportReady(f.viewport); });
    const before = f.read(); act(() => { hook.result.current.controller.arm(); hook.result.current.controller.begin([0, 1, 0], 0, 500); hook.result.current.controller.move(-100); });
    expect(hook.result.current.active).toBe(true); expect(f.read()).not.toEqual(before);
    act(() => hook.result.current.onViewportReady(null)); expect(f.pending.current).toEqual(before); expect(f.read()).toEqual(before); expect(f.commit).not.toHaveBeenCalled();
  });
  it.each(["blocked", "closed", "scope"] as const)("%s 전환은 동일 소유자의 미리보기를 복원한다", reason => {
    const f = fixture(), hook = renderHook(useStudioBg3dDollyZoom, { initialProps: f.input }), before = f.read();
    act(() => { hook.result.current.controller.arm(); hook.result.current.controller.begin([0, 1, 0], 0, 500); hook.result.current.controller.move(-100); });
    hook.rerender({ ...f.input, blocked: reason === "blocked", open: reason !== "closed", sessionKey: reason === "scope" ? "second" : "first" });
    expect(f.read()).toEqual(before); expect(hook.result.current.active).toBe(false); expect(f.commit).not.toHaveBeenCalled();
  });
  it("같은 렌더 이전에도 동기 isActive가 켜지고 새 세션 카메라는 취소가 덮지 않는다", () => {
    const f = fixture(), hook = renderHook(useStudioBg3dDollyZoom, { initialProps: f.input });
    act(() => { hook.result.current.controller.arm(); expect(hook.result.current.isActive()).toBe(true); hook.result.current.controller.begin([0, 1, 0], 0, 500); hook.result.current.controller.move(-100); });
    const newCamera = { ...f.read(), fovDegrees: 81 }; f.viewport.applyView(newCamera);
    hook.rerender({ ...f.input, sessionKey: "second", sessionRef: { current: {} } });
    expect(f.read()).toEqual(newCamera); expect(hook.result.current.active).toBe(false); expect(f.commit).not.toHaveBeenCalled();
  });
});

function navigationFixture() {
  const f = fixture(), setDocument = vi.fn(), finishLens = vi.fn(), setError = vi.fn(), token = {};
  const input: Parameters<typeof useStudioBg3dCameraNavigation>[0] = {
    open: true, sessionKey: "first", busy: false, quadView: false, immersive: false,
    viewportRef: f.input.viewportRef, captureRef: f.input.captureRef, captureInFlightRef: { current: false },
    pendingCameraRef: f.pending, scopeRef: { current: null }, viewportHostRef: { current: null },
    document: f.document(), revision: 0, sourceRef: f.input.sourceRef, sessionRef: f.input.sessionRef,
    commitPan: f.commit, finishLens, setDocument, setError,
  };
  const hook = renderHook(useStudioBg3dCameraNavigation, { initialProps: input });
  const controller = hook.result.current.controller;
  const frames = () => { for (let i = 0; i < 5; i++) controller.observe(token, f.read(), i * 100); };
  act(() => { controller.connect(token); frames(); });
  return { ...f, controller, hook, input, setDocument, finishLens, setError, frames };
}

describe("지도 미리보기와 실제 카메라 이력의 소유권", () => {
  it("드래그 중에는 정본을 쓰지 않고 놓을 때만 한 단계 확정한다", () => {
    const f = navigationFixture(), before = f.document();
    act(() => {
      expect(f.controller.beginPan()).toBe(true);
      expect(f.controller.previewPan({ ...f.read(), position: [3, 1, 8] })).toBe(true);
      f.frames();
      expect(f.controller.previewPan({ ...f.read(), position: [5, 1, 8] })).toBe(true);
      f.frames();
    });
    expect(f.document()).toBe(before); expect(f.timeline.canUndo).toBe(false);
    expect(f.setDocument).not.toHaveBeenCalled(); expect(f.finishLens).not.toHaveBeenCalled();
    const final = f.read();
    act(() => { f.controller.endPan(); f.controller.endPan(); });
    expect(f.commit).toHaveBeenCalledOnce();
    expect(f.timeline.undo().state.document.camera).toEqual(before.camera);
    expect(f.timeline.canUndo).toBe(false);
    expect(f.timeline.redo().state.document.camera).toEqual(final);
  });

  it.each(["cancel", "reject"] as const)("%s에서도 미확정 카메라를 복원하고 이력을 남기지 않는다", reason => {
    const f = navigationFixture(), before = f.read();
    f.rejectCommit(reason === "reject");
    act(() => {
      f.controller.beginPan(); f.controller.previewPan({ ...before, position: [4, 1, 8] });
      f.controller.endPan(reason === "cancel");
    });
    expect(f.read()).toEqual(before); expect(f.timeline.canUndo).toBe(false);
    expect(f.setError).toHaveBeenCalledTimes(reason === "reject" ? 1 : 0);
  });

  it.each(["source", "camera", "viewport", "session", "view"] as const)("%s 교체 뒤에는 취소나 확정이 새 소유자를 덮지 않는다", reason => {
    const f = navigationFixture();
    act(() => {
      expect(f.controller.beginPan()).toBe(true);
      expect(f.controller.previewPan({ ...f.read(), position: [4, 1, 8] })).toBe(true);
    });
    if (reason === "source") f.input.sourceRef.current = { ...f.input.sourceRef.current, revision: 1 };
    if (reason === "session") f.input.sessionRef.current = {};
    if (reason === "camera") f.input.captureRef.current = { ...f.input.captureRef.current, camera: new PerspectiveCamera() };
    if (reason === "viewport") f.input.viewportRef.current = { ...f.viewport };
    if (reason === "view") f.viewport.applyView({ ...f.read(), fovDegrees: 70 });
    const current = f.read();
    act(() => { f.controller.endPan(false); f.controller.endPan(true); });
    expect(f.read()).toEqual(current); expect(f.commit).not.toHaveBeenCalled();
  });

  it.each(["before", "finishing"] as const)("정본 revision이 %s 시점에 바뀌면 이동과 이력 덮어쓰기를 거절한다", timing => {
    const f = navigationFixture();
    act(() => { f.viewport.applyView({ ...f.read(), fovDegrees: 65 }); f.frames(); });
    expect(f.controller.getSnapshot().canBack).toBe(true);
    const change = () => { f.input.sourceRef.current = { ...f.input.sourceRef.current, revision: 1 }; };
    if (timing === "before") change(); else f.finishLens.mockImplementationOnce(change);
    act(() => {
      expect(f.controller.step(-1)).toBe(false);
      expect(f.controller.beginPan()).toBe(false);
      expect(f.controller.step(1)).toBe(false);
    });
    expect(f.setDocument).not.toHaveBeenCalled(); expect(f.read().fovDegrees).toBe(65);
  });
});
