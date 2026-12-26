// @vitest-environment jsdom
import { act, cleanup, renderHook } from "@testing-library/react";
import { useState } from "react";
import { afterEach, describe, expect, it } from "vitest";
import {
  canUseStudioBg3dOrbit,
  useStudioBg3dCameraFrameLock,
  useStudioBg3dViewportMode,
} from "./useStudioBg3dCameraFrameLock";

afterEach(cleanup);

function useViewport(simplified: boolean, isCapturing = false, isBatchRenderingShots = false) {
  const current = useStudioBg3dCameraFrameLock("work:1");
  const [isQuadView, setIsQuadView] = useState(false);
  const host = { ...current, isQuadView, setIsQuadView, isCapturing, isBatchRenderingShots };
  const mode = useStudioBg3dViewportMode(simplified, host);
  return { ...host, ...mode };
}

describe("구도 보호와 안내선", () => {
  it("같은 캔버스에서 정밀 도구를 열면 안내선은 유지하고 카메라는 바로 편집할 수 있다", () => {
    const frame = renderHook((simplified: boolean) => useViewport(simplified), { initialProps: true });
    expect(canUseStudioBg3dOrbit(frame.result.current)).toBe(true);
    act(() => {
      frame.result.current.setCompositionGuideMode("ruleOfThirds");
      frame.result.current.setCameraFrameLocked(true);
    });
    expect(canUseStudioBg3dOrbit(frame.result.current)).toBe(false);
    frame.rerender(false);
    expect(frame.result.current.compositionGuideMode).toBe("ruleOfThirds");
    expect(canUseStudioBg3dOrbit(frame.result.current)).toBe(true);
    frame.rerender(true);
    expect(frame.result.current.cameraFrameLocked).toBe(false);
  });

  it("도우미로 돌아오면 4분할과 자동 회전을 끝내고 고정을 풀거나 정밀 화면을 다시 열어도 재생하지 않는다", () => {
    const frame = renderHook((simplified: boolean) => useViewport(simplified), { initialProps: false });
    act(() => {
      frame.result.current.setCompositionGuideMode("ruleOfThirds");
      frame.result.current.setIsQuadView(true);
      frame.result.current.setTurntableRunning(true);
    });
    expect(frame.result.current).toMatchObject({ isQuadView: true, turntableRunning: true });
    frame.rerender(true);
    expect(frame.result.current).toMatchObject({
      isQuadView: false, turntableRunning: false, compositionGuideMode: "ruleOfThirds",
    });
    act(() => frame.result.current.setCameraFrameLocked(true));
    expect(frame.result.current.cameraFrameLocked).toBe(true);
    act(() => frame.result.current.setCameraFrameLocked(false));
    expect(frame.result.current.turntableRunning).toBe(false);
    frame.rerender(false);
    expect(frame.result.current).toMatchObject({ isQuadView: false, turntableRunning: false });
    act(() => frame.result.current.setTurntableRunning(true));
    expect(frame.result.current.turntableRunning).toBe(true);
  });

  it.each(["한 컷", "여러 컷"])("%s 촬영은 주 카메라의 영역을 유지하고 끝나면 도우미를 단일 뷰로 복원한다", kind => {
    const initialProps = { simplified: false, busy: false };
    const frame = renderHook(({ simplified, busy }: typeof initialProps) =>
      useViewport(simplified, busy && kind === "한 컷", busy && kind === "여러 컷"), { initialProps });
    act(() => {
      frame.result.current.setIsQuadView(true);
      frame.result.current.setTurntableRunning(true);
    });
    frame.rerender({ simplified: false, busy: true });
    expect(frame.result.current.turntableRunning).toBe(true);
    frame.rerender({ simplified: true, busy: true });
    expect(frame.result.current).toMatchObject({ isQuadView: true, turntableRunning: false });
    frame.rerender({ simplified: true, busy: false });
    expect(frame.result.current).toMatchObject({ isQuadView: false, turntableRunning: false });
  });

  it("원고를 바꾸거나 모달을 닫으면 임시 상태를 비우고 이전 원고의 지연된 변경을 거절한다", () => {
    const initialProps: { key: string | null } = { key: "work:1" };
    const frame = renderHook(({ key }: typeof initialProps) => useStudioBg3dCameraFrameLock(key), { initialProps });
    const first = frame.result.current;
    act(() => {
      first.setCompositionGuideMode("verticalWebtoon");
      first.setCameraFrameLocked(true);
    });
    expect(frame.result.current.cameraFrameLocked).toBe(true);
    frame.rerender({ key: "work:2" });
    act(() => {
      first.setCompositionGuideMode("crosshair");
      first.setCameraFrameLocked(true);
    });
    expect(frame.result.current).toMatchObject({ cameraFrameLocked: false, compositionGuideMode: "none" });
    act(() => {
      frame.result.current.setCompositionGuideMode("goldenSpiral");
      frame.result.current.setCameraFrameLocked(true);
    });
    frame.rerender({ key: null });
    frame.rerender({ key: "work:2" });
    expect(frame.result.current).toMatchObject({ cameraFrameLocked: false, compositionGuideMode: "none" });
  });

  it("구도에서 이동 축을 숨기고 작화 적용에서 안내선도 숨긴 뒤 배치와 정밀 화면에 복원한다", () => {
    const frame = renderHook(() => useStudioBg3dCameraFrameLock("draft"));
    for (const step of ["choose", "arrange", "frame", "finish", "arrange", null] as const) {
      act(() => {
        frame.result.current.setCompositionGuideMode("ruleOfThirds");
        frame.result.current.setAssistantStep(step);
      });
      expect(frame.result.current.hidePlacementTools).toBe(step !== "arrange" && step !== null);
      expect(frame.result.current.hideCompositionGuides).toBe(step === "finish");
      expect(frame.result.current.compositionGuideMode).toBe("ruleOfThirds");
    }
  });

  it("인물 드래그가 끝나도 구도가 고정돼 있으면 카메라 입력을 되살리지 않는다", () => {
    const host = { cameraFrameLocked: true, isTransforming: true };
    expect(canUseStudioBg3dOrbit(host, false)).toBe(false);
    expect(canUseStudioBg3dOrbit({ ...host, cameraFrameLocked: false })).toBe(false);
    expect(canUseStudioBg3dOrbit({ ...host, cameraFrameLocked: false }, false)).toBe(true);
  });

  it.each([
    { placementActive: true }, { measurementActive: true }, { isCapturing: true },
    { immersiveSceneActive: true }, { cameraNavigation: { state: { restoring: true } } },
    { dollyZoom: { active: true } },
  ])("구도 보호를 꺼도 다른 카메라 사용 조건이 남아 있으면 입력을 기다린다 (#%#)", busy => {
    expect(canUseStudioBg3dOrbit({ ...busy, cameraFrameLocked: false }, false)).toBe(false);
  });
});
