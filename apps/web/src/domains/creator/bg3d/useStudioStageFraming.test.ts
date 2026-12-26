// @vitest-environment jsdom
import { act, cleanup, fireEvent, renderHook } from "@testing-library/react";
import { BoxGeometry, Mesh } from "three";
import { afterEach, describe, expect, it, vi } from "vitest";

import { createHost, geometryPort } from "./studio-bg3d-assistant-test-host";
import { DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT } from "./studio-bg3d-scene-document";
import type { StageCameraLensState } from "./studio-unified-stage-inspector-types";
import { fitVisibleStage, useStudioStageFraming } from "./useStudioStageFraming";

const camera = DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT.camera;

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("장면 전체 구도", () => {
  it("선택하지 않은 잠금 물체를 포함하고 부모나 태그로 가린 물체를 제외해 최종 시점만 적용한다", () => {
    const port = geometryPort("door", "desk", "hidden", "wall");
    port.primitiveObjectsRef.current.get("desk")?.position.set(4, 0, 0);
    port.primitiveObjectsRef.current.get("hidden")?.position.set(500, 0, 0);
    port.primitiveObjectsRef.current.get("wall")?.position.set(-500, 0, 0);
    const commit = vi.fn<(patch: (view: StageCameraLensState) => StageCameraLensState) => boolean>(() => true);
    const h = createHost({
      ...port,
      primitives: [{ id: "door" }, { id: "wall", visible: false }],
      customModels: [{ id: "desk", locked: true }, { id: "hidden" }],
      selectedIds: new Set(["door"]),
      effectivelyVisibleLayerIds: new Set(["door", "desk", "wall"]),
      readyCloneIds: new Set(["desk"]), updateCameraLens: commit,
    });
    expect(fitVisibleStage(h, "high")).toBe("applied");
    expect(commit).toHaveBeenCalledOnce();
    const applied = commit.mock.calls[0]?.[0]({ ...camera });
    expect(applied?.target).toEqual([2, 0, 0]);
    expect(applied?.position).not.toEqual(camera.position);
    expect(h.selectedIds).toEqual(new Set(["door"]));
    expect(h.setSelectedIds).not.toHaveBeenCalled();
    expect(h.focusSelectedEntity).not.toHaveBeenCalled();
    expect(h.applyCameraPreset).not.toHaveBeenCalled();
  });

  it("빈 장면, 로딩, 실패, 잠긴 편집, 잘못된 각도에서 일부만 담거나 선택을 바꾸지 않는다", () => {
    const h = createHost({ ...geometryPort("actor"), customModels: [{ id: "actor" }] });
    expect(fitVisibleStage({ ...h, effectivelyVisibleLayerIds: new Set() })).toBe("unavailable");
    expect(fitVisibleStage({ ...h, readyCloneIds: new Set() })).toBe("waiting");
    expect(fitVisibleStage({ ...h, failedCloneIds: new Set(["actor"]) })).toBe("unavailable");
    expect(fitVisibleStage({ ...h, cameraFrameLocked: true })).toBe("unavailable");
    expect(fitVisibleStage({ ...h, frozenCut: true })).toBe("unavailable");
    expect(fitVisibleStage({ ...h, isTransforming: true })).toBe("unavailable");
    expect(fitVisibleStage(h, "__proto__")).toBe("unavailable");
    expect(h.updateCameraLens).not.toHaveBeenCalled();
    expect(h.setSelectedIds).not.toHaveBeenCalled();
  });

  it("배치가 끝나기 전 카메라가 바뀌면 기다리던 명령을 버린다", () => {
    vi.useFakeTimers();
    const port = geometryPort();
    let distance = 3;
    const h = createHost({
      ...port, primitives: [{ id: "door" }],
      viewportApiRef: { current: { readFramingState: () => ({
        view: { ...camera, position: [0, 1, distance] }, viewportAspect: 1,
      }) } },
    });
    const done = vi.fn();
    const { result } = renderHook(() => useStudioStageFraming(h, false, done));
    act(() => result.current.chooseAngle("low"));
    act(() => vi.advanceTimersByTime(32));
    expect(result.current.status).toBe("waiting");
    distance = 5;
    port.primitiveObjectsRef.current.set("door", new Mesh(new BoxGeometry(1, 1, 1)));
    act(() => vi.advanceTimersByTime(250));
    expect(result.current.status).toBe("idle");
    expect(done).not.toHaveBeenCalled();
    expect(h.updateCameraLens).not.toHaveBeenCalled();
  });

  it("새 조작이 시작되면 예약된 시점을 버리고 다음 명령이 거절되면 활성 표시를 바꾸지 않는다", () => {
    vi.useFakeTimers();
    const h = createHost({ ...geometryPort("desk"), primitives: [{ id: "desk" }], updateCameraLens: vi.fn(() => false) });
    const done = vi.fn();
    const { result } = renderHook(() => useStudioStageFraming(h, false, done));
    act(() => result.current.chooseAngle("low"));
    fireEvent.pointerDown(document.body);
    act(() => vi.advanceTimersByTime(50));
    expect(h.updateCameraLens).not.toHaveBeenCalled();
    act(() => result.current.chooseAngle("high"));
    act(() => vi.advanceTimersByTime(50));
    expect(h.updateCameraLens).toHaveBeenCalledOnce();
    expect(result.current.status).toBe("unavailable");
    expect(done).not.toHaveBeenCalled();
  });
});
