// @vitest-environment jsdom
import { act, cleanup, renderHook } from "@testing-library/react";
import { OrthographicCamera, PerspectiveCamera, Quaternion, Vector3 } from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  dispatchRemoteStudioSpatialPose,
  registerSpatialPoseTscrPublisher,
  registerSpatialPoseWebTransportSink,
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

afterEach(() => {
  cleanup();
  resetStudioSpatialPoseBridgeForTests();
  vi.restoreAllMocks();
});

describe("useStudioBg3dLiveSpatialPoseSync", () => {
  it("활성 전송이 없으면 발행을 생략하고, 활성 전송 시 원근 FOV·직교 0 파라미터로 camera-orbit을 발행한다", () => {
    const { camera, controls } = createTestRig();
    const invalidate = vi.fn();
    const { result, unmount } = renderHook(() =>
      useStudioBg3dLiveSpatialPoseSync({
        camera,
        controls,
        invalidate,
        blocked: () => false,
      }),
    );

    expect(result.current.publishCurrentCamera(100)).toBe(false);
    expect(invalidate).not.toHaveBeenCalled();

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

    camera.fov = 52.35;
    camera.position.set(3, 4, 8);
    expect(result.current.publishCurrentCamera(200)).toBe(true);
    expect(published).toHaveLength(1);
    expect(published[0]?.kind).toBe("camera-orbit");
    expect(published[0]?.position).toEqual({ x: 3, y: 4, z: 8 });
    expect(published[0]?.scalarParam).toBe(5_235);
    const q = published[0]!.quaternion;
    expect(Math.hypot(q.x, q.y, q.z, q.w)).toBeCloseTo(1, 6);
    expect(invalidate).not.toHaveBeenCalled();
    unmount();
    controls.dispose();

    // 직교 카메라는 scalarParam = 0으로 발행한다
    const ortho = new OrthographicCamera(-5, 5, 5, -5, 0.1, 100);
    ortho.position.set(-1, 2, 7);
    const orthoHook = renderHook(() =>
      useStudioBg3dLiveSpatialPoseSync({
        camera: ortho,
        invalidate,
        blocked: () => false,
      }),
    );
    expect(orthoHook.result.current.publishCurrentCamera(300)).toBe(true);
    expect(published[1]?.scalarParam).toBe(0);
    orthoHook.unmount();
  });

  it("촬영 중·프레임 잠금·blocked·비활성 상태에서는 송신과 원격 반영을 모두 차단한다", () => {
    const { camera, controls } = createTestRig();
    const invalidate = vi.fn();
    const captureInFlightRef = { current: true };
    let isBlocked = false;
    const published: StudioSpatialPosePublishInput[] = [];
    registerSpatialPoseTscrPublisher((input) => {
      published.push(input);
      return true;
    });

    const { result, rerender, unmount } = renderHook(
      ({ frameLocked, enabled }: { frameLocked: boolean; enabled: boolean }) =>
        useStudioBg3dLiveSpatialPoseSync({
          camera,
          controls,
          invalidate,
          captureInFlightRef,
          frameLocked,
          blocked: () => isBlocked,
          enabled,
          applyRemoteCamera: true,
        }),
      { initialProps: { frameLocked: false, enabled: true } },
    );

    const remotePose = {
      kind: "camera-orbit" as const,
      actorId: 901,
      sequence: 1,
      position: { x: 10, y: 6, z: -4 },
      quaternion: { x: 0, y: 0, z: 0, w: 1 },
      scalarParam: 6_000,
    };

    // captureInFlight 차단
    expect(result.current.publishCurrentCamera(100)).toBe(false);
    act(() => dispatchRemoteStudioSpatialPose(remotePose));
    expect(camera.position.x).toBeCloseTo(2, 5);
    expect(invalidate).not.toHaveBeenCalled();

    // frameLocked 차단
    captureInFlightRef.current = false;
    rerender({ frameLocked: true, enabled: true });
    expect(result.current.publishCurrentCamera(200)).toBe(false);
    act(() => dispatchRemoteStudioSpatialPose({ ...remotePose, sequence: 2 }));
    expect(camera.position.x).toBeCloseTo(2, 5);

    // blocked 차단
    rerender({ frameLocked: false, enabled: true });
    isBlocked = true;
    expect(result.current.publishCurrentCamera(300)).toBe(false);
    act(() => dispatchRemoteStudioSpatialPose({ ...remotePose, sequence: 3 }));
    expect(camera.position.x).toBeCloseTo(2, 5);

    // enabled=false 차단
    isBlocked = false;
    rerender({ frameLocked: false, enabled: false });
    expect(result.current.publishCurrentCamera(400)).toBe(false);
    act(() => dispatchRemoteStudioSpatialPose({ ...remotePose, sequence: 4 }));
    expect(published).toHaveLength(0);
    expect(invalidate).not.toHaveBeenCalled();

    unmount();
    controls.dispose();
  });

  it("기본값에서는 원격 시점 탈취를 막고, follow 또는 applyRemoteCamera 활성 시에만 관성을 비우고 반영하며 에코를 억제한다", () => {
    const { camera, controls } = createTestRig();
    const invalidate = vi.fn();
    const localGesturingRef = { current: false };
    let panning = false;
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

    const clock = vi.spyOn(performance, "now").mockReturnValue(1_000);
    const updateMatrixSpy = vi.spyOn(camera, "updateMatrixWorld");

    const { result, unmount } = renderHook(() =>
      useStudioBg3dLiveSpatialPoseSync({
        camera,
        controls,
        invalidate,
        blocked: () => false,
        localGesturingRef,
        isPanning: () => panning,
      }),
    );

    const remoteQuat = new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), Math.PI / 2);
    const remotePose = {
      kind: "camera-orbit" as const,
      actorId: 333,
      sequence: 1,
      position: { x: 8, y: 2.5, z: -3 },
      quaternion: { x: remoteQuat.x, y: remoteQuat.y, z: remoteQuat.z, w: remoteQuat.w },
      scalarParam: 6_250,
    };

    // 1) follow=false 기본값 -> 원격 포즈 무시
    act(() => dispatchRemoteStudioSpatialPose(remotePose));
    expect(camera.position.x).toBeCloseTo(2, 5);
    expect(invalidate).not.toHaveBeenCalled();

    // 2) follow=true지만 로컬 제스처·패닝 중이면 원격 반영 보류
    setStudioSpatialCameraFollowEnabled(true);
    localGesturingRef.current = true;
    act(() => dispatchRemoteStudioSpatialPose({ ...remotePose, sequence: 2 }));
    expect(camera.position.x).toBeCloseTo(2, 5);

    localGesturingRef.current = false;
    panning = true;
    act(() => dispatchRemoteStudioSpatialPose({ ...remotePose, sequence: 3 }));
    expect(camera.position.x).toBeCloseTo(2, 5);
    panning = false;

    // 3) camera-orbit 외 종류(gizmo-transform)는 카메라에 적용하지 않는다
    act(() =>
      dispatchRemoteStudioSpatialPose({
        ...remotePose,
        kind: "gizmo-transform",
        sequence: 4,
      }),
    );
    expect(invalidate).not.toHaveBeenCalled();

    // 4) 정상 원격 camera-orbit 반영: 위치·쿼터니언·FOV·damping 보존·행렬 갱신·invalidate
    act(() => dispatchRemoteStudioSpatialPose({ ...remotePose, sequence: 5 }));
    expect(camera.position.x).toBeCloseTo(8, 5);
    expect(camera.position.y).toBeCloseTo(2.5, 5);
    expect(camera.position.z).toBeCloseTo(-3, 5);
    expect(Math.abs(camera.quaternion.dot(remoteQuat))).toBeGreaterThan(0.999999);
    expect(camera.fov).toBeCloseTo(62.5, 4);
    expect(controls.enableDamping).toBe(true);
    expect(updateMatrixSpy).toHaveBeenCalled();
    expect(invalidate).toHaveBeenCalledTimes(1);

    // 5) 원격 반영 직후 및 동일 정지 상태에서는 에코 재발행을 차단한다
    expect(result.current.publishCurrentCamera(1_010)).toBe(false);
    clock.mockReturnValue(1_500);
    expect(result.current.publishCurrentCamera(1_500)).toBe(false);
    expect(published).toHaveLength(0);

    // 6) 로컬 제스처 시작 후 카메라가 움직이면 즉시 새 포즈를 발행한다
    localGesturingRef.current = true;
    result.current.notifyLocalGestureStart();
    camera.position.set(9.5, 3, -2);
    expect(result.current.publishCurrentCamera(1_550)).toBe(true);
    expect(published).toHaveLength(1);
    expect(published[0]?.position.x).toBeCloseTo(9.5, 5);

    unmount();
    controls.dispose();
  });

  it("극단 좌표(1e38)·범위 밖 FOV(0.01°·179.99°)·타깃 범위 초과는 카메라를 변조하거나 invalidate하지 않고 무시한다", () => {
    const { camera, controls } = createTestRig();
    const invalidate = vi.fn();
    const initialPosition = camera.position.clone();
    const initialQuaternion = camera.quaternion.clone();
    const initialTarget = controls.target.clone();
    const initialFov = camera.fov;

    const { unmount } = renderHook(() =>
      useStudioBg3dLiveSpatialPoseSync({
        camera,
        controls,
        invalidate,
        blocked: () => false,
        applyRemoteCamera: true,
      }),
    );

    const updateMatrixSpy = vi.spyOn(camera, "updateMatrixWorld");
    const updateProjectionSpy = vi.spyOn(camera, "updateProjectionMatrix");
    const identity = { x: 0, y: 0, z: 0, w: 1 };

    // 1) 유한 float32 극단 좌표(1e38, -1e38) 및 ±10,000 초과 좌표 거부
    const outOfBoundsPositions = [
      { x: 1e38, y: 0, z: 0 },
      { x: 0, y: -1e38, z: 0 },
      { x: 0, y: 0, z: 10_000.01 },
      { x: -10_000.01, y: 2, z: 3 },
    ];
    outOfBoundsPositions.forEach((position, idx) => {
      act(() =>
        dispatchRemoteStudioSpatialPose({
          kind: "camera-orbit",
          actorId: 404,
          sequence: idx + 1,
          position,
          quaternion: identity,
          scalarParam: 5_000,
        }),
      );
    });

    // 2) 특이·범위 밖 PerspectiveCamera FOV(0.01°, 9.99°, 120.01°, 179.99°, 655.35°) 거부
    const outOfRangeFovScalars = [1, 999, 12_001, 17_999, 65_535];
    outOfRangeFovScalars.forEach((scalarParam, idx) => {
      act(() =>
        dispatchRemoteStudioSpatialPose({
          kind: "camera-orbit",
          actorId: 404,
          sequence: 20 + idx,
          position: { x: 5, y: 4, z: 6 },
          quaternion: identity,
          scalarParam,
        }),
      );
    });

    // 3) 카메라 위치는 경계(±10,000) 안이지만 앞쪽 orbitDistance로 투영한 controls.target이 경계를 넘는 경우 거부
    act(() =>
      dispatchRemoteStudioSpatialPose({
        kind: "camera-orbit",
        actorId: 404,
        sequence: 40,
        position: { x: 0, y: 0, z: -10_000 },
        quaternion: identity,
        scalarParam: 5_000,
      }),
    );

    expect(camera.position.equals(initialPosition)).toBe(true);
    expect(camera.quaternion.equals(initialQuaternion)).toBe(true);
    expect(controls.target.equals(initialTarget)).toBe(true);
    expect(camera.fov).toBe(initialFov);
    expect(updateProjectionSpy).not.toHaveBeenCalled();
    expect(updateMatrixSpy).not.toHaveBeenCalled();
    expect(invalidate).not.toHaveBeenCalled();

    // 4) 유효 경계 FOV(10°, 120°)와 미지정 FOV(scalarParam=0) 및 안쪽 시선 포즈는 정상 반영한다
    act(() =>
      dispatchRemoteStudioSpatialPose({
        kind: "camera-orbit",
        actorId: 404,
        sequence: 50,
        position: { x: 0, y: 0, z: 10_000 },
        quaternion: identity,
        scalarParam: 1_000,
      }),
    );
    expect(camera.position.z).toBeCloseTo(10_000, 4);
    expect(controls.target.z).toBeLessThan(10_000);
    expect(camera.fov).toBeCloseTo(10, 4);
    expect(invalidate).toHaveBeenCalledTimes(1);

    act(() =>
      dispatchRemoteStudioSpatialPose({
        kind: "camera-orbit",
        actorId: 404,
        sequence: 51,
        position: { x: 1, y: 2, z: 5 },
        quaternion: identity,
        scalarParam: 12_000,
      }),
    );
    expect(camera.fov).toBeCloseTo(120, 4);
    expect(invalidate).toHaveBeenCalledTimes(2);

    // 부드러운 보간 대상(이동 거리 1.732m <= 4.0m)이므로 rAF 프레임을 진행해 최종 수렴을 확인한다.
    let nowRef = Math.ceil(performance.now()) + 1_000;
    const perfNowSpy = vi.spyOn(performance, "now").mockImplementation(() => nowRef);
    const rafQueue: Array<(t: number) => void> = [];
    const origRaf = globalThis.requestAnimationFrame;
    const origCancelRaf = globalThis.cancelAnimationFrame;
    globalThis.requestAnimationFrame = ((cb: FrameRequestCallback) => {
      rafQueue.push(cb);
      return rafQueue.length;
    }) as typeof requestAnimationFrame;
    globalThis.cancelAnimationFrame = (() => {}) as typeof cancelAnimationFrame;
    try {
      act(() =>
        dispatchRemoteStudioSpatialPose({
          kind: "camera-orbit",
          actorId: 404,
          sequence: 52,
          position: { x: 2, y: 3, z: 6 },
          quaternion: identity,
          scalarParam: 0,
        }),
      );
      let steps = 0;
      while (rafQueue.length > 0 && steps < 40) {
        const next = rafQueue.shift()!;
        nowRef += 16;
        steps += 1;
        act(() => next(nowRef));
      }
      expect(camera.position.x).toBeCloseTo(2, 3);
      expect(camera.fov).toBeCloseTo(120, 4);
      expect(invalidate.mock.calls.length).toBeGreaterThanOrEqual(3);
    } finally {
      perfNowSpy.mockRestore();
      globalThis.requestAnimationFrame = origRaf;
      globalThis.cancelAnimationFrame = origCancelRaf;
    }

    unmount();
    controls.dispose();
  });

  it("localActorId 및 브리지 등록 로컬 액터의 셀프 에코를 차단하고, 시점 따라가기 해제 시 대기 rAF 보간을 즉시 취소한다", () => {
    const { camera, controls } = createTestRig();
    const invalidate = vi.fn();
    const initialPosition = camera.position.clone();
    setStudioSpatialCameraFollowEnabled(true);

    const unregisterWt = registerSpatialPoseWebTransportSink({
      actorId: 0x2222_3333,
      sendBinaryPose: () => true,
    });
    const unregisterTscr = registerSpatialPoseTscrPublisher(() => true, 0x4444_5555);

    const rafPending = new Map<number, FrameRequestCallback>();
    let nextRafId = 1;
    let nowMs = 5_000;
    const nowSpy = vi.spyOn(performance, "now").mockImplementation(() => nowMs);
    const rafSpy = vi.spyOn(globalThis, "requestAnimationFrame").mockImplementation((cb) => {
      const id = nextRafId++;
      rafPending.set(id, cb);
      return id;
    });
    const cafSpy = vi.spyOn(globalThis, "cancelAnimationFrame").mockImplementation((id) => {
      rafPending.delete(id);
    });

    const { unmount } = renderHook(() =>
      useStudioBg3dLiveSpatialPoseSync({
        camera,
        controls,
        invalidate,
        blocked: () => false,
        localActorId: 777,
      }),
    );

    const identity = { x: 0, y: 0, z: 0, w: 1 };
    try {
      // 1) localActorId, WebTransport 등록 로컬 액터, TSCR 등록 로컬 액터 셀프 에코 모두 무시
      for (const [idx, actorId] of [777, 0x2222_3333, 0x4444_5555].entries()) {
        act(() =>
          dispatchRemoteStudioSpatialPose({
            kind: "camera-orbit",
            actorId,
            sequence: idx + 1,
            position: { x: 6, y: 4, z: 2 },
            quaternion: identity,
            scalarParam: 5_500,
          }),
        );
      }
      expect(camera.position.equals(initialPosition)).toBe(true);
      expect(invalidate).not.toHaveBeenCalled();

      // 2) 외부 액터 1차 샘플(스냅) + 2차 소폭 이동 샘플(rAF 보간 대기)
      act(() =>
        dispatchRemoteStudioSpatialPose({
          kind: "camera-orbit",
          actorId: 888,
          sequence: 1,
          position: { x: 1, y: 2, z: 5 },
          quaternion: identity,
          scalarParam: 5_000,
        }),
      );
      expect(camera.position.x).toBeCloseTo(1, 5);
      expect(rafPending.size).toBe(0);

      nowMs += 300;
      act(() =>
        dispatchRemoteStudioSpatialPose({
          kind: "camera-orbit",
          actorId: 888,
          sequence: 2,
          position: { x: 2.5, y: 2, z: 5 },
          quaternion: identity,
          scalarParam: 5_000,
        }),
      );
      expect(rafPending.size).toBe(1);

      // 3) 시점 따라가기 true -> false 전환 시 대기 rAF를 즉시 취소하고 추가 이동하지 않는다
      const invBeforeDisable = invalidate.mock.calls.length;
      act(() => setStudioSpatialCameraFollowEnabled(false));
      expect(cafSpy).toHaveBeenCalledTimes(1);
      expect(rafPending.size).toBe(0);
      expect(invalidate).toHaveBeenCalledTimes(invBeforeDisable);
    } finally {
      nowSpy.mockRestore();
      rafSpy.mockRestore();
      cafSpy.mockRestore();
      unregisterWt();
      unregisterTscr();
      unmount();
      controls.dispose();
    }
  });
});
