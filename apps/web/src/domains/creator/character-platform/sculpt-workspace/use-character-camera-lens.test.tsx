// @vitest-environment jsdom
import { act, renderHook } from "@testing-library/react";
import { Box3, Object3D, PerspectiveCamera, Vector3 } from "three";
import { afterEach, describe, expect, it, vi } from "vitest";

import { characterLensFocalToFovDeg } from "./character-camera-lens";
import { useCharacterCameraLens } from "./use-character-camera-lens";
import type { StudioVrmPoserHost } from "../../vrm/StudioVrmPoserHost";
import type { StudioVrmCameraSettings } from "../../vrm/studio-vrm-scene-document";

const measure = vi.hoisted(() => vi.fn());
vi.mock("./character-sculpt-turnaround-plan", async (importOriginal) => ({
  ...await importOriginal<typeof import("./character-sculpt-turnaround-plan")>(),
  measureCharacterTurnaroundBounds: measure,
}));

const bounds = new Box3(new Vector3(-0.3, 0, -0.15), new Vector3(0.3, 1.6, 0.15));

function setup() {
  let current: StudioVrmCameraSettings = {
    projection: "perspective", position: [0, 1, 3], target: [0, 1, 0], up: [0, 1, 0],
    fovDegrees: characterLensFocalToFovDeg(50), near: 0.1, far: 100,
  };
  const restoreCamera = vi.fn((settings: StudioVrmCameraSettings) => {current = settings;});
  const captureOperationRef: { current: "export" | null } = {current: null};
  const captureRef = { current: {camera: new PerspectiveCamera(current.fovDegrees)} };
  const host = { status: "ready", activeCameraId: "front", viewResetNonce: 0,
    vrm: {scene: new Object3D()}, captureRef, captureOperationRef,
    viewportApiRef: {current: { readCamera: () => current, restoreCamera, zoomBy: vi.fn() }},
  } as unknown as StudioVrmPoserHost;
  let resolve: (box: Box3) => void = () => {};
  const deferred = new Promise<Box3>(finish => {resolve = finish;});
  measure.mockReturnValueOnce(deferred).mockResolvedValue(bounds);
  return {host, captureOperationRef, captureRef, restoreCamera, current: () => current, finish: async () => {resolve(bounds); await deferred;}};
}

afterEach(() => measure.mockReset());

describe("카메라 경계 측정과 캡처 권한", () => {
  it("캡처 잠금 중에는 새 렌즈 요청 자체를 시작하지 않는다", () => {
    const { host, captureOperationRef, restoreCamera } = setup();
    captureOperationRef.current = "export";
    const { result } = renderHook(() => useCharacterCameraLens(host));
    act(() => result.current.setFocal(85, true));
    expect(measure).not.toHaveBeenCalled();
    expect(restoreCamera).not.toHaveBeenCalled();
  });

  it("렌더 없이 캡처 ref가 잠긴 뒤 경계 측정이 끝나도 카메라를 바꾸지 않는다", async () => {
    const { host, captureOperationRef, restoreCamera, finish, current } = setup();
    const { result } = renderHook(() => useCharacterCameraLens(host));
    act(() => result.current.setFocal(85, true));
    expect(measure).toHaveBeenCalledOnce();
    captureOperationRef.current = "export";
    await act(finish);
    expect(restoreCamera).not.toHaveBeenCalled();
    expect(current().fovDegrees).toBeCloseTo(characterLensFocalToFovDeg(50));
    captureOperationRef.current = null;
    await act(async () => { result.current.setFocal(35, true); });
    expect(current().fovDegrees).toBeCloseTo(characterLensFocalToFovDeg(35));
  });

  it("잠금 상태를 거친 뒤 다시 풀려도 이전 세션의 요청을 폐기한다", async () => {
    const {host, restoreCamera, finish} = setup();
    const {result, rerender} = renderHook(({disabled}) => useCharacterCameraLens(host, disabled), {initialProps:{disabled:false}});
    act(() => result.current.setFocal(85, true));
    rerender({disabled:true});
    rerender({disabled:false});
    await act(finish);
    expect(restoreCamera).not.toHaveBeenCalled();
  });

  it("동일 뷰포트에서 실제 캡처 카메라 객체가 교체되면 이전 측정을 적용하지 않는다", async () => {
    const {host, captureRef, restoreCamera, finish} = setup();
    const {result} = renderHook(() => useCharacterCameraLens(host));
    act(() => result.current.setFocal(85, true));
    captureRef.current.camera = new PerspectiveCamera();
    await act(finish);
    expect(restoreCamera).not.toHaveBeenCalled();
  });
});
