// @vitest-environment jsdom
import { act, cleanup, renderHook } from "@testing-library/react";
import { Euler, Group, Quaternion, Vector3 } from "three";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  dispatchRemoteStudioSpatialPose,
  registerSpatialPoseTscrPublisher,
  registerSpatialPoseWebTransportSink,
  resetStudioSpatialPoseBridgeForTests,
  STUDIO_SPATIAL_POSE_THROTTLE_MS,
  type StudioSpatialPosePublishInput,
} from "../live/studio-live-spatial-pose-bridge";
import { computeStudioSpatialEntityTag16 } from "../live/studio-live-spatial-pose-interpolator";
import { useStudioBg3dLiveGizmoPoseSync } from "./useStudioBg3dLiveGizmoPoseSync";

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

describe("useStudioBg3dLiveGizmoPoseSync", () => {
  it("로컬 드래그 중에만 gizmo-transform 포즈를 entityTag16·33ms 스로틀·[-10,10] 클램프로 발행한다", () => {
    const proxy = new Group();
    const draggingRef = { current: false };
    const invalidate = vi.fn();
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

    const entityKey = "shared-char-lead";
    const expectedTag = computeStudioSpatialEntityTag16(entityKey);
    const { result, unmount } = renderHook(() =>
      useStudioBg3dLiveGizmoPoseSync({
        entityKey,
        placementHash: "sha256:hash-1",
        proxyObject: proxy,
        draggingRef,
        invalidate,
        enabled: true,
        localActorId: 77,
      }),
    );

    expect(result.current.entityTag16).toBe(expectedTag);

    // 드래그 중이 아니면 발행하지 않는다
    proxy.position.set(1.5, 0.2, -2.0);
    expect(result.current.publishDragPose(proxy, 100)).toBe(false);
    expect(published).toHaveLength(0);

    // 드래그 중 발행: 위치 클램프 및 entityTag16 확인
    draggingRef.current = true;
    proxy.position.set(14.5, -12.0, 2.25);
    proxy.rotation.set(0, 0.75, 0);
    expect(result.current.publishDragPose(proxy, 100)).toBe(true);
    expect(published).toHaveLength(1);
    expect(published[0]?.kind).toBe("gizmo-transform");
    expect(published[0]?.position).toEqual({ x: 10, y: -10, z: 2.25 });
    expect(published[0]?.scalarParam).toBe(expectedTag);

    // 33ms 스로틀 차단 후 경과 시 재발행
    proxy.position.set(3, 0, 1);
    expect(result.current.publishDragPose(proxy, 115)).toBe(false);
    expect(result.current.publishDragPose(proxy, 100 + STUDIO_SPATIAL_POSE_THROTTLE_MS)).toBe(true);
    expect(published).toHaveLength(2);

    // 비유한 좌표 거부
    proxy.position.set(Number.NaN, 0, 0);
    expect(result.current.publishDragPose(proxy, 300)).toBe(false);
    expect(published).toHaveLength(2);

    unmount();
  });

  it("일치하는 entityTag16의 타 액터 원격 포즈만 클램프·수평 요 투영·보간으로 미리보기하고 0 유휴 rAF로 수렴한다", () => {
    const proxy = new Group();
    const draggingRef = { current: false };
    const invalidate = vi.fn();
    const raf = createManualRafHarness(1_000);
    const entityKey = "shared-char-hero";
    const entityTag16 = computeStudioSpatialEntityTag16(entityKey);
    const otherTag16 = computeStudioSpatialEntityTag16("shared-char-other");

    const { unmount } = renderHook(() =>
      useStudioBg3dLiveGizmoPoseSync({
        entityKey,
        placementHash: "sha256:p1",
        proxyObject: proxy,
        draggingRef,
        invalidate,
        enabled: true,
        localActorId: 100,
      }),
    );

    try {
      // 1) 본인 actorId, 다른 entityTag, 다른 kind, 비유한 좌표는 모두 무시
      const tilted = new Quaternion().setFromEuler(new Euler(0.4, 0.9, -0.3, "YXZ"));
      act(() => {
        dispatchRemoteStudioSpatialPose({
          kind: "gizmo-transform",
          actorId: 100,
          sequence: 1,
          position: { x: 2, y: 0, z: 1 },
          quaternion: { x: tilted.x, y: tilted.y, z: tilted.z, w: tilted.w },
          scalarParam: entityTag16,
        });
        dispatchRemoteStudioSpatialPose({
          kind: "gizmo-transform",
          actorId: 202,
          sequence: 1,
          position: { x: 2, y: 0, z: 1 },
          quaternion: { x: tilted.x, y: tilted.y, z: tilted.z, w: tilted.w },
          scalarParam: otherTag16,
        });
        dispatchRemoteStudioSpatialPose({
          kind: "camera-orbit",
          actorId: 202,
          sequence: 2,
          position: { x: 2, y: 0, z: 1 },
          quaternion: { x: tilted.x, y: tilted.y, z: tilted.z, w: tilted.w },
          scalarParam: entityTag16,
        });
        dispatchRemoteStudioSpatialPose({
          kind: "gizmo-transform",
          actorId: 202,
          sequence: 3,
          position: { x: Number.NaN, y: 0, z: 1 },
          quaternion: { x: tilted.x, y: tilted.y, z: tilted.z, w: tilted.w },
          scalarParam: entityTag16,
        });
      });
      expect(proxy.position.toArray()).toEqual([0, 0, 0]);
      expect(invalidate).not.toHaveBeenCalled();

      // 2) 최초 유효 원격 포즈: [-10, 10] 클램프 + 수평 요만 적용 + 즉시 스냅(rAF 0건)
      act(() =>
        dispatchRemoteStudioSpatialPose({
          kind: "gizmo-transform",
          actorId: 202,
          sequence: 4,
          position: { x: 18, y: -15, z: 1.5 },
          quaternion: { x: tilted.x, y: tilted.y, z: tilted.z, w: tilted.w },
          scalarParam: entityTag16,
        }),
      );
      expect(proxy.position.x).toBeCloseTo(10, 5);
      expect(proxy.position.y).toBeCloseTo(-10, 5);
      expect(proxy.position.z).toBeCloseTo(1.5, 5);
      expect(proxy.rotation.x).toBe(0);
      expect(proxy.rotation.z).toBe(0);
      expect(proxy.rotation.y).toBeCloseTo(0.9, 4);
      expect(invalidate).toHaveBeenCalledTimes(1);
      expect(raf.pendingCount).toBe(0);

      // 3) 소폭 이동: 수요 기반 rAF 보간 후 유한 수렴 + 0 유휴 rAF
      const nextYawQ = new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), 1.3);
      raf.setNowMs(1_400);
      act(() =>
        dispatchRemoteStudioSpatialPose({
          kind: "gizmo-transform",
          actorId: 202,
          sequence: 5,
          position: { x: 8.5, y: -10, z: 2.0 },
          quaternion: { x: nextYawQ.x, y: nextYawQ.y, z: nextYawQ.z, w: nextYawQ.w },
          scalarParam: entityTag16,
        }),
      );
      expect(raf.pendingCount).toBe(1);
      act(() => raf.advanceFrame(16));
      expect(proxy.position.x).toBeLessThan(10);
      expect(proxy.position.x).toBeGreaterThan(8.5);
      expect(proxy.rotation.y).toBeGreaterThan(0.9);
      expect(proxy.rotation.y).toBeLessThan(1.3);

      let ticks = 0;
      while (raf.pendingCount > 0 && ticks < 45) {
        act(() => raf.advanceFrame(16));
        ticks += 1;
      }
      expect(raf.pendingCount).toBe(0);
      expect(proxy.position.x).toBeCloseTo(8.5, 5);
      expect(proxy.position.z).toBeCloseTo(2.0, 5);
      expect(proxy.rotation.y).toBeCloseTo(1.3, 4);

      const invCount = invalidate.mock.calls.length;
      act(() => raf.advanceFrame(16));
      expect(invalidate).toHaveBeenCalledTimes(invCount);
    } finally {
      unmount();
      raf.restore();
    }
  });

  it("로컬 드래그 시작·placementHash 커밋·비활성/잠금·언마운트 시 진행 중인 원격 미리보기 rAF를 즉시 취소한다", () => {
    const proxy = new Group();
    const draggingRef = { current: false };
    const invalidate = vi.fn();
    const raf = createManualRafHarness(2_000);
    const entityKey = "shared-char-cancel";
    const entityTag16 = computeStudioSpatialEntityTag16(entityKey);
    const identity = { x: 0, y: 0, z: 0, w: 1 };

    const { result, rerender, unmount } = renderHook(
      ({ placementHash, enabled }: { placementHash: string; enabled: boolean }) =>
        useStudioBg3dLiveGizmoPoseSync({
          entityKey,
          placementHash,
          proxyObject: proxy,
          draggingRef,
          invalidate,
          enabled,
          localActorId: 10,
        }),
      { initialProps: { placementHash: "sha256:rev-1", enabled: true } },
    );

    const startInterpolating = (seqStart: number, xStart: number, xEnd: number) => {
      act(() =>
        dispatchRemoteStudioSpatialPose({
          kind: "gizmo-transform",
          actorId: 20,
          sequence: seqStart,
          position: { x: xStart, y: 0, z: 0 },
          quaternion: identity,
          scalarParam: entityTag16,
        }),
      );
      raf.setNowMs(raf.nowMs + 300);
      act(() =>
        dispatchRemoteStudioSpatialPose({
          kind: "gizmo-transform",
          actorId: 20,
          sequence: seqStart + 1,
          position: { x: xEnd, y: 0, z: 0 },
          quaternion: identity,
          scalarParam: entityTag16,
        }),
      );
      expect(raf.pendingCount).toBe(1);
    };

    try {
      // 1) 로컬 드래그 시작 취소
      startInterpolating(1, 0, 1.5);
      draggingRef.current = true;
      act(() => result.current.cancelRemotePreview());
      expect(raf.cafSpy).toHaveBeenCalledTimes(1);
      expect(raf.pendingCount).toBe(0);
      draggingRef.current = false;

      // 2) 권위 placementHash 커밋 시 즉시 취소
      startInterpolating(3, 1, 2.5);
      rerender({ placementHash: "sha256:rev-2", enabled: true });
      expect(raf.cafSpy).toHaveBeenCalledTimes(2);
      expect(raf.pendingCount).toBe(0);

      // 3) enabled=false(비활성/잠금/previewOnly) 시 즉시 취소
      startInterpolating(5, 2, 3.5);
      rerender({ placementHash: "sha256:rev-2", enabled: false });
      expect(raf.cafSpy).toHaveBeenCalledTimes(3);
      expect(raf.pendingCount).toBe(0);

      // 4) 언마운트 시 즉시 취소
      rerender({ placementHash: "sha256:rev-2", enabled: true });
      startInterpolating(7, 3, 4.5);
      unmount();
      expect(raf.cafSpy).toHaveBeenCalledTimes(4);
      expect(raf.pendingCount).toBe(0);
    } finally {
      raf.restore();
    }
  });

  it("문서 숨김(visibilitychange) 시 진행 중인 원격 미리보기 rAF를 취소하고, 비-rAF 환경에서는 목표 포즈로 즉시 수렴한다", () => {
    const proxy = new Group();
    const draggingRef = { current: false };
    const invalidate = vi.fn();
    const raf = createManualRafHarness(5_000);
    const entityKey = "shared-char-vis-and-noraf";
    const entityTag16 = computeStudioSpatialEntityTag16(entityKey);
    const identity = { x: 0, y: 0, z: 0, w: 1 };

    const { unmount } = renderHook(() =>
      useStudioBg3dLiveGizmoPoseSync({
        entityKey,
        placementHash: "sha256:vis-1",
        proxyObject: proxy,
        draggingRef,
        invalidate,
        enabled: true,
        localActorId: 10,
      }),
    );

    const hiddenDesc = Object.getOwnPropertyDescriptor(document, "hidden");
    try {
      act(() =>
        dispatchRemoteStudioSpatialPose({
          kind: "gizmo-transform",
          actorId: 20,
          sequence: 1,
          position: { x: 1, y: 0, z: 0 },
          quaternion: identity,
          scalarParam: entityTag16,
        }),
      );
      raf.setNowMs(5_300);
      act(() =>
        dispatchRemoteStudioSpatialPose({
          kind: "gizmo-transform",
          actorId: 20,
          sequence: 2,
          position: { x: 2.5, y: 0, z: 0 },
          quaternion: identity,
          scalarParam: entityTag16,
        }),
      );
      expect(raf.pendingCount).toBe(1);

      // M1: document.hidden = true + visibilitychange -> cancelPendingRaf
      Object.defineProperty(document, "hidden", { configurable: true, get: () => true });
      act(() => {
        document.dispatchEvent(new Event("visibilitychange"));
      });
      expect(raf.pendingCount).toBe(0);
      expect(raf.cafSpy).toHaveBeenCalledTimes(1);

      // 숨김 상태에서 수신된 원격 포즈는 무시됨
      const invBeforeHidden = invalidate.mock.calls.length;
      act(() =>
        dispatchRemoteStudioSpatialPose({
          kind: "gizmo-transform",
          actorId: 20,
          sequence: 3,
          position: { x: 7, y: 0, z: 0 },
          quaternion: identity,
          scalarParam: entityTag16,
        }),
      );
      expect(invalidate).toHaveBeenCalledTimes(invBeforeHidden);

      // L2: visible 복귀 후 requestAnimationFrame 미존재 환경에서는 목표 포즈로 즉시 수렴
      Object.defineProperty(document, "hidden", { configurable: true, get: () => false });
      raf.restore();
      const origRaf = globalThis.requestAnimationFrame;
      (globalThis as unknown as { requestAnimationFrame: unknown }).requestAnimationFrame = undefined;
      try {
        act(() =>
          dispatchRemoteStudioSpatialPose({
            kind: "gizmo-transform",
            actorId: 20,
            sequence: 4,
            position: { x: 3, y: 0, z: 0 },
            quaternion: identity,
            scalarParam: entityTag16,
          }),
        );
        act(() =>
          dispatchRemoteStudioSpatialPose({
            kind: "gizmo-transform",
            actorId: 20,
            sequence: 5,
            position: { x: 4.5, y: 0, z: 1 },
            quaternion: identity,
            scalarParam: entityTag16,
          }),
        );
        expect(proxy.position.x).toBeCloseTo(4.5, 4);
        expect(proxy.position.z).toBeCloseTo(1, 4);
      } finally {
        (globalThis as unknown as { requestAnimationFrame: typeof origRaf }).requestAnimationFrame = origRaf;
      }
    } finally {
      if (hiddenDesc) {
        Object.defineProperty(document, "hidden", hiddenDesc);
      } else {
        delete (document as unknown as Record<string, unknown>).hidden;
      }
      unmount();
      raf.restore();
    }
  });

  it("localActorId 미전달 상태에서도 브리지 등록 WebTransport/TSCR 로컬 액터의 셀프 에코를 차단한다", () => {
    const proxy = new Group();
    const draggingRef = { current: false };
    const invalidate = vi.fn();
    const entityKey = "shared-char-self-echo-bridge";
    const entityTag16 = computeStudioSpatialEntityTag16(entityKey);
    const identity = { x: 0, y: 0, z: 0, w: 1 };

    const unregisterWt = registerSpatialPoseWebTransportSink({
      actorId: 0xabcd_1001,
      sendBinaryPose: () => true,
    });
    const unregisterTscr = registerSpatialPoseTscrPublisher(() => true, 0xabcd_2002);

    const { unmount } = renderHook(() =>
      useStudioBg3dLiveGizmoPoseSync({
        entityKey,
        placementHash: "sha256:self-echo",
        proxyObject: proxy,
        draggingRef,
        invalidate,
        enabled: true,
      }),
    );

    try {
      act(() => {
        dispatchRemoteStudioSpatialPose({
          kind: "gizmo-transform",
          actorId: 0xabcd_1001,
          sequence: 1,
          position: { x: 3, y: 1, z: -2 },
          quaternion: identity,
          scalarParam: entityTag16,
        });
        dispatchRemoteStudioSpatialPose({
          kind: "gizmo-transform",
          actorId: 0xabcd_2002,
          sequence: 2,
          position: { x: -4, y: 2, z: 1 },
          quaternion: identity,
          scalarParam: entityTag16,
        });
      });
      expect(proxy.position.toArray()).toEqual([0, 0, 0]);
      expect(invalidate).not.toHaveBeenCalled();

      act(() =>
        dispatchRemoteStudioSpatialPose({
          kind: "gizmo-transform",
          actorId: 0xabcd_9999,
          sequence: 3,
          position: { x: 2.25, y: 0.5, z: -1.5 },
          quaternion: identity,
          scalarParam: entityTag16,
        }),
      );
      expect(proxy.position.x).toBeCloseTo(2.25, 5);
      expect(proxy.position.z).toBeCloseTo(-1.5, 5);
      expect(invalidate).toHaveBeenCalledTimes(1);
    } finally {
      unregisterWt();
      unregisterTscr();
      unmount();
    }
  });
});
