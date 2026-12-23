// @vitest-environment jsdom
import { act, cleanup, renderHook } from "@testing-library/react";
import { OrthographicCamera, PerspectiveCamera, Quaternion, Vector3 } from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  dispatchRemoteStudioSpatialPose,
  registerSpatialPoseTscrPublisher,
  resetStudioSpatialPoseBridgeForTests,
  setStudioSpatialCameraFollowEnabled,
  type StudioSpatialPosePublishInput,
} from "../live/studio-live-spatial-pose-bridge";
import { useStudioBg3dLiveSpatialPoseSync } from "./useStudioBg3dLiveSpatialPoseSync";

function createTestRig() {
  const camera = new PerspectiveCamera(48, 16 / 9, 0.1, 200);
  camera.position.set(2, 3, 10);
  const controls = new OrbitControls(camera, document.createElement("div"));
  controls.target.set(0, 1, 0);
  controls.enableDamping = true;
  controls.update();
  return { camera, controls };
}

function createManualRafHarness(initialMs = 1_000) {
  let nowMs = initialMs;
  let nextId = 1;
  const pending = new Map<number, FrameRequestCallback>();

  const nowSpy = vi.spyOn(performance, "now").mockImplementation(() => nowMs);
  const rafSpy = vi
    .spyOn(globalThis, "requestAnimationFrame")
    .mockImplementation((callback: FrameRequestCallback) => {
      const id = nextId++;
      pending.set(id, callback);
      return id;
    });
  const cafSpy = vi
    .spyOn(globalThis, "cancelAnimationFrame")
    .mockImplementation((id: number) => {
      pending.delete(id);
    });

  const advanceFrame = (dtMs: number) => {
    nowMs += dtMs;
    const entries = [...pending.entries()];
    pending.clear();
    for (const [, callback] of entries) {
      callback(nowMs);
    }
  };

  return {
    get nowMs() {
      return nowMs;
    },
    setNowMs(next: number) {
      nowMs = next;
    },
    get pendingCount() {
      return pending.size;
    },
    rafSpy,
    cafSpy,
    advanceFrame,
    restore() {
      nowSpy.mockRestore();
      rafSpy.mockRestore();
      cafSpy.mockRestore();
    },
  };
}

afterEach(() => {
  cleanup();
  resetStudioSpatialPoseBridgeForTests();
  vi.restoreAllMocks();
});

describe("useStudioBg3dLiveSpatialPoseSync", () => {
  it("최초 샘플과 컷/텔레포트는 추가 rAF 없이 즉시 스냅하고, 일반 이동은 중간 보간 프레임을 거쳐 0 유휴 rAF로 수렴한다", () => {
    const { camera, controls } = createTestRig();
    const invalidate = vi.fn();
    const raf = createManualRafHarness(1_000);

    const { unmount } = renderHook(() =>
      useStudioBg3dLiveSpatialPoseSync({
        camera,
        controls,
        invalidate,
        blocked: () => false,
        applyRemoteCamera: true,
      }),
    );

    try {
      const q0 = new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), 0.1);
      const q1 = new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), 0.6);

      // 1) 최초 샘플: 즉시 스냅 + invalidate 1회 + 추가 rAF 0건
      act(() =>
        dispatchRemoteStudioSpatialPose({
          kind: "camera-orbit",
          actorId: 501,
          sequence: 1,
          position: { x: 1, y: 2, z: 6 },
          quaternion: { x: q0.x, y: q0.y, z: q0.z, w: q0.w },
          scalarParam: 5_000,
        }),
      );
      expect(camera.position.x).toBeCloseTo(1, 5);
      expect(camera.fov).toBeCloseTo(50, 4);
      expect(invalidate).toHaveBeenCalledTimes(1);
      expect(raf.rafSpy).not.toHaveBeenCalled();
      expect(raf.pendingCount).toBe(0);

      // 2) 소폭 이동(1.5m, ~29° 회전, FOV 56°): 수요 기반 rAF로 중간 보간 프레임 생성
      raf.setNowMs(1_500);
      act(() =>
        dispatchRemoteStudioSpatialPose({
          kind: "camera-orbit",
          actorId: 501,
          sequence: 2,
          position: { x: 2.5, y: 2, z: 6 },
          quaternion: { x: q1.x, y: q1.y, z: q1.z, w: q1.w },
          scalarParam: 5_600,
        }),
      );
      // 즉시 스냅하지 않고 rAF 1건 예약
      expect(camera.position.x).toBeCloseTo(1, 5);
      expect(raf.pendingCount).toBe(1);

      // 첫 16ms 프레임: 중간 보간 위치·FOV·쿼터니언 확인
      act(() => raf.advanceFrame(16));
      expect(camera.position.x).toBeGreaterThan(1.3);
      expect(camera.position.x).toBeLessThan(1.8);
      expect(camera.fov).toBeGreaterThan(51);
      expect(camera.fov).toBeLessThan(55);
      expect(controls.enableDamping).toBe(true);
      expect(raf.pendingCount).toBe(1);

      // 유한 시간 안에 정확히 수렴하고 rAF·invalidate 모두 0 유휴 상태로 종료된다
      let frames = 0;
      while (raf.pendingCount > 0 && frames < 45) {
        act(() => raf.advanceFrame(16));
        frames += 1;
      }
      expect(raf.pendingCount).toBe(0);
      expect(camera.position.x).toBeCloseTo(2.5, 5);
      expect(camera.fov).toBeCloseTo(56, 4);
      expect(Math.abs(camera.quaternion.dot(q1))).toBeGreaterThan(0.999999);

      const invalidateAtSettle = invalidate.mock.calls.length;
      const rafCallsAtSettle = raf.rafSpy.mock.calls.length;
      act(() => raf.advanceFrame(16));
      act(() => raf.advanceFrame(16));
      expect(invalidate).toHaveBeenCalledTimes(invalidateAtSettle);
      expect(raf.rafSpy).toHaveBeenCalledTimes(rafCallsAtSettle);

      // 3) 컷/텔레포트(> 4.0m): 즉시 스냅 + invalidate 1회 + 추가 rAF 0건
      raf.setNowMs(raf.nowMs + 33);
      act(() =>
        dispatchRemoteStudioSpatialPose({
          kind: "camera-orbit",
          actorId: 501,
          sequence: 3,
          position: { x: 10, y: 4, z: -2 },
          quaternion: { x: 0, y: 0, z: 0, w: 1 },
          scalarParam: 6_200,
        }),
      );
      expect(camera.position.x).toBeCloseTo(10, 5);
      expect(camera.fov).toBeCloseTo(62, 4);
      expect(invalidate).toHaveBeenCalledTimes(invalidateAtSettle + 1);
      expect(raf.rafSpy).toHaveBeenCalledTimes(rafCallsAtSettle);
      expect(raf.pendingCount).toBe(0);
    } finally {
      unmount();
      controls.dispose();
      raf.restore();
    }
  });

  it("로컬 제스처 시작·enabled=false·언마운트 시 대기 중인 보간 rAF를 즉시 취소하고 상태를 초기화한다", () => {
    const { camera, controls } = createTestRig();
    const invalidate = vi.fn();
    const raf = createManualRafHarness(2_000);

    const { result, rerender, unmount } = renderHook(
      ({ enabled }: { enabled: boolean }) =>
        useStudioBg3dLiveSpatialPoseSync({
          camera,
          controls,
          invalidate,
          blocked: () => false,
          enabled,
          applyRemoteCamera: true,
        }),
      { initialProps: { enabled: true } },
    );

    try {
      // 최초 스냅 후 보간 루프 시작
      act(() =>
        dispatchRemoteStudioSpatialPose({
          kind: "camera-orbit",
          actorId: 707,
          sequence: 1,
          position: { x: 0, y: 2, z: 5 },
          quaternion: { x: 0, y: 0, z: 0, w: 1 },
          scalarParam: 5_000,
        }),
      );
      raf.setNowMs(2_300);
      act(() =>
        dispatchRemoteStudioSpatialPose({
          kind: "camera-orbit",
          actorId: 707,
          sequence: 2,
          position: { x: 2, y: 2, z: 5 },
          quaternion: { x: 0, y: 0, z: 0, w: 1 },
          scalarParam: 5_200,
        }),
      );
      expect(raf.pendingCount).toBe(1);

      // 1) notifyLocalGestureStart() -> 즉시 cancelAnimationFrame + interpolator 리셋
      const invBeforeGesture = invalidate.mock.calls.length;
      act(() => result.current.notifyLocalGestureStart());
      expect(raf.cafSpy).toHaveBeenCalledTimes(1);
      expect(raf.pendingCount).toBe(0);
      act(() => raf.advanceFrame(16));
      expect(invalidate).toHaveBeenCalledTimes(invBeforeGesture);
      expect(camera.position.x).toBeCloseTo(0, 5);

      // 리셋되었으므로 다음 패킷은 최초 샘플로 즉시 스냅한다
      raf.setNowMs(2_400);
      act(() =>
        dispatchRemoteStudioSpatialPose({
          kind: "camera-orbit",
          actorId: 707,
          sequence: 3,
          position: { x: 1, y: 2, z: 5 },
          quaternion: { x: 0, y: 0, z: 0, w: 1 },
          scalarParam: 5_000,
        }),
      );
      expect(camera.position.x).toBeCloseTo(1, 5);
      expect(raf.pendingCount).toBe(0);

      // 2) enabled=false -> 진행 중 rAF 즉시 취소
      raf.setNowMs(2_700);
      act(() =>
        dispatchRemoteStudioSpatialPose({
          kind: "camera-orbit",
          actorId: 707,
          sequence: 4,
          position: { x: 3, y: 2, z: 5 },
          quaternion: { x: 0, y: 0, z: 0, w: 1 },
          scalarParam: 5_200,
        }),
      );
      expect(raf.pendingCount).toBe(1);
      rerender({ enabled: false });
      expect(raf.cafSpy).toHaveBeenCalledTimes(2);
      expect(raf.pendingCount).toBe(0);

      // 3) 다시 활성화 후 보간 도중 unmount -> 즉시 취소
      rerender({ enabled: true });
      raf.setNowMs(3_000);
      act(() =>
        dispatchRemoteStudioSpatialPose({
          kind: "camera-orbit",
          actorId: 707,
          sequence: 5,
          position: { x: 1, y: 2, z: 5 },
          quaternion: { x: 0, y: 0, z: 0, w: 1 },
          scalarParam: 5_000,
        }),
      );
      raf.setNowMs(3_300);
      act(() =>
        dispatchRemoteStudioSpatialPose({
          kind: "camera-orbit",
          actorId: 707,
          sequence: 6,
          position: { x: 2.5, y: 2, z: 5 },
          quaternion: { x: 0, y: 0, z: 0, w: 1 },
          scalarParam: 5_100,
        }),
      );
      expect(raf.pendingCount).toBe(1);
      unmount();
      expect(raf.cafSpy).toHaveBeenCalledTimes(3);
      expect(raf.pendingCount).toBe(0);
    } finally {
      controls.dispose();
      raf.restore();
    }
  });

  it("Phase 9 안전 가드(±10,000 좌표, [10°,120°] FOV, 에코 억제, follow 플래그, 직교 발행)를 그대로 유지한다", () => {
    const { camera, controls } = createTestRig();
    const invalidate = vi.fn();
    const localGesturingRef = { current: false };
    const raf = createManualRafHarness(1_000);
    const published: StudioSpatialPosePublishInput[] = [];
    registerSpatialPoseTscrPublisher((input) => {
      published.push({
        kind: input.kind,
        position: { ...input.position },
        quaternion: { ...input.quaternion },
        scalarParam: input.scalarParam,
      });
      return true;
    });

    const { result, unmount } = renderHook(() =>
      useStudioBg3dLiveSpatialPoseSync({
        camera,
        controls,
        invalidate,
        blocked: () => false,
        localGesturingRef,
      }),
    );

    try {
      const identity = { x: 0, y: 0, z: 0, w: 1 };
      const initialPos = camera.position.clone();

      // follow=false 기본값 -> 원격 무시
      act(() =>
        dispatchRemoteStudioSpatialPose({
          kind: "camera-orbit",
          actorId: 404,
          sequence: 1,
          position: { x: 5, y: 4, z: 6 },
          quaternion: identity,
          scalarParam: 6_000,
        }),
      );
      expect(camera.position.equals(initialPos)).toBe(true);
      expect(invalidate).not.toHaveBeenCalled();

      // follow=true에서도 범위 밖 좌표·FOV·타깃 초과는 모두 거부
      setStudioSpatialCameraFollowEnabled(true);
      for (const [idx, badPose] of [
        { position: { x: 10_000.01, y: 0, z: 0 }, scalarParam: 5_000 },
        { position: { x: 0, y: 0, z: -10_000 }, scalarParam: 5_000 },
        { position: { x: 5, y: 4, z: 6 }, scalarParam: 999 },
        { position: { x: 5, y: 4, z: 6 }, scalarParam: 12_001 },
      ].entries()) {
        act(() =>
          dispatchRemoteStudioSpatialPose({
            kind: "camera-orbit",
            actorId: 404,
            sequence: 10 + idx,
            position: badPose.position,
            quaternion: identity,
            scalarParam: badPose.scalarParam,
          }),
        );
      }
      expect(camera.position.equals(initialPos)).toBe(true);
      expect(invalidate).not.toHaveBeenCalled();

      // 유효 포즈 스냅 적용 + 120ms 에코 억제 검증
      act(() =>
        dispatchRemoteStudioSpatialPose({
          kind: "camera-orbit",
          actorId: 404,
          sequence: 20,
          position: { x: 6, y: 3, z: 8 },
          quaternion: identity,
          scalarParam: 6_000,
        }),
      );
      expect(camera.position.x).toBeCloseTo(6, 5);
      expect(camera.fov).toBeCloseTo(60, 4);
      expect(controls.target.z).toBeLessThan(8);
      expect(result.current.publishCurrentCamera(1_050)).toBe(false);
      expect(published).toHaveLength(0);

      // 로컬 제스처로 이동 시 즉시 발행
      localGesturingRef.current = true;
      result.current.notifyLocalGestureStart();
      camera.position.set(7.5, 3, 8);
      expect(result.current.publishCurrentCamera(1_080)).toBe(true);
      expect(published).toHaveLength(1);
      expect(published[0]?.scalarParam).toBe(6_000);

      // 직교 카메라 scalarParam=0 발행
      const ortho = new OrthographicCamera(-5, 5, 5, -5, 0.1, 100);
      ortho.position.set(1, 2, 3);
      const orthoHook = renderHook(() =>
        useStudioBg3dLiveSpatialPoseSync({
          camera: ortho,
          invalidate,
          blocked: () => false,
        }),
      );
      expect(orthoHook.result.current.publishCurrentCamera(1_200)).toBe(true);
      expect(published[1]?.scalarParam).toBe(0);
      orthoHook.unmount();
    } finally {
      unmount();
      controls.dispose();
      raf.restore();
    }
  });
});
