import { afterEach, describe, expect, it, vi } from "vitest";

import {
  dispatchRemoteStudioSpatialPose,
  hasActiveStudioSpatialPoseTransport,
  isLocalStudioSpatialPoseActor,
  isStudioSpatialCameraFollowEnabled,
  publishLocalStudioSpatialPose,
  registerSpatialPoseTscrPublisher,
  registerSpatialPoseWebTransportSink,
  resetStudioSpatialPoseBridgeForTests,
  setStudioSpatialCameraFollowEnabled,
  STUDIO_SPATIAL_POSE_IDLE_SETTLE_MS,
  STUDIO_SPATIAL_POSE_THROTTLE_MS,
  subscribeRemoteStudioSpatialPose,
  subscribeStudioSpatialCameraFollow,
  type StudioSpatialPosePublishInput,
} from "./studio-live-spatial-pose-bridge";
import {
  decodeStudioSpatialPoseDatagram,
  STUDIO_SPATIAL_POSE_DATAGRAM_BYTES,
  type StudioSpatialPoseDatagram,
} from "./studio-live-spatial-pose-datagram";

function makePose(
  overrides: Partial<StudioSpatialPosePublishInput> = {},
): StudioSpatialPosePublishInput {
  return {
    kind: overrides.kind ?? "camera-orbit",
    position: overrides.position ?? { x: 1, y: 2, z: 3 },
    quaternion: overrides.quaternion ?? { x: 0, y: 0, z: 0, w: 1 },
    scalarParam: overrides.scalarParam ?? 4_800,
  };
}

afterEach(() => {
  resetStudioSpatialPoseBridgeForTests();
  vi.restoreAllMocks();
});

describe("3D 공간 포즈 리프 중재자 (studio-live-spatial-pose-bridge)", () => {
  it("활성 전송이 없으면 O(1)로 즉시 false를 반환하고 카메라 따라가기 플래그는 기본 비활성이다", () => {
    expect(hasActiveStudioSpatialPoseTransport()).toBe(false);
    expect(isStudioSpatialCameraFollowEnabled()).toBe(false);
    expect(publishLocalStudioSpatialPose(makePose(), 100)).toBe(false);

    setStudioSpatialCameraFollowEnabled(true);
    expect(isStudioSpatialCameraFollowEnabled()).toBe(true);
    setStudioSpatialCameraFollowEnabled(false);
    expect(isStudioSpatialCameraFollowEnabled()).toBe(false);
  });

  it("WebTransport 바이너리 싱크를 우선 사용하고 사전 할당 36바이트 스크래치 버퍼와 순환 시퀀스를 재사용한다", () => {
    const receivedFrames: Uint8Array[] = [];
    const seenBuffers: ArrayBufferLike[] = [];
    const tscrFallback = vi.fn(() => true);

    const unregisterTscr = registerSpatialPoseTscrPublisher(tscrFallback);
    const unregisterWt = registerSpatialPoseWebTransportSink({
      actorId: 0x1234_5678,
      sendBinaryPose: (bytes) => {
        seenBuffers.push(bytes.buffer);
        receivedFrames.push(bytes.slice());
        return true;
      },
    });

    expect(hasActiveStudioSpatialPoseTransport()).toBe(true);
    expect(publishLocalStudioSpatialPose(makePose({ position: { x: 1, y: 2, z: 3 } }), 0)).toBe(true);
    expect(
      publishLocalStudioSpatialPose(
        makePose({ position: { x: 4, y: 5, z: 6 }, scalarParam: 5_200 }),
        STUDIO_SPATIAL_POSE_THROTTLE_MS,
      ),
    ).toBe(true);

    expect(tscrFallback).not.toHaveBeenCalled();
    expect(receivedFrames).toHaveLength(2);
    expect(receivedFrames[0]!.byteLength).toBe(STUDIO_SPATIAL_POSE_DATAGRAM_BYTES);
    expect(seenBuffers[0]).toBe(seenBuffers[1]);

    const decoded0 = decodeStudioSpatialPoseDatagram(receivedFrames[0]!);
    const decoded1 = decodeStudioSpatialPoseDatagram(receivedFrames[1]!);
    expect(decoded0?.actorId).toBe(0x1234_5678);
    expect(decoded0?.sequence).toBe(1);
    expect(decoded1?.sequence).toBe(2);
    expect(decoded1?.scalarParam).toBe(5_200);

    // WebTransport 해제 후에는 TSCR 퍼블리셔로 자동 폴백한다
    unregisterWt();
    expect(hasActiveStudioSpatialPoseTransport()).toBe(true);
    expect(
      publishLocalStudioSpatialPose(
        makePose({ position: { x: 9, y: 2, z: 1 } }),
        STUDIO_SPATIAL_POSE_THROTTLE_MS * 2,
      ),
    ).toBe(true);
    expect(tscrFallback).toHaveBeenCalledTimes(1);

    // 중복 해제 호출도 안전하며 마지막 전송 해제 시 활성 상태와 데드밴드 상태가 초기화된다
    unregisterWt();
    unregisterTscr();
    expect(hasActiveStudioSpatialPoseTransport()).toBe(false);
  });

  it("WebTransport 싱크가 실패하거나 예외를 던지면 TSCR 퍼블리셔로 폴백한다", () => {
    const tscrCalls: StudioSpatialPosePublishInput[] = [];
    registerSpatialPoseTscrPublisher((input) => {
      tscrCalls.push(input);
      return true;
    });
    registerSpatialPoseWebTransportSink({
      actorId: 77,
      sendBinaryPose: () => false,
    });
    registerSpatialPoseWebTransportSink({
      actorId: 88,
      sendBinaryPose: () => {
        throw new Error("datagram write failed");
      },
    });

    expect(publishLocalStudioSpatialPose(makePose(), 100)).toBe(true);
    expect(tscrCalls).toHaveLength(1);
  });

  it("종류별 33ms 스로틀과 데드밴드 필터를 적용하고 250ms 유휴 후 변경 시 즉시 전송한다", () => {
    const sent: StudioSpatialPosePublishInput[] = [];
    registerSpatialPoseTscrPublisher((input) => {
      sent.push({
        kind: input.kind,
        position: { ...input.position },
        quaternion: { ...input.quaternion },
        scalarParam: input.scalarParam,
      });
      return true;
    });

    // t=0: 최초 camera-orbit 즉시 전송
    expect(publishLocalStudioSpatialPose(makePose({ position: { x: 0, y: 0, z: 5 } }), 0)).toBe(true);

    // t=16 (< 33ms): camera-orbit 스로틀 차단, 그러나 다른 종류(gizmo-transform)는 독립 통과
    expect(publishLocalStudioSpatialPose(makePose({ position: { x: 2, y: 0, z: 5 } }), 16)).toBe(false);
    expect(
      publishLocalStudioSpatialPose(
        makePose({ kind: "gizmo-transform", position: { x: 1, y: 1, z: 1 } }),
        16,
      ),
    ).toBe(true);

    // t=33: 스로틀 통과 -> 전송
    expect(publishLocalStudioSpatialPose(makePose({ position: { x: 2, y: 0, z: 5 } }), 33)).toBe(true);

    // 데드밴드 필터: 위치 변화 < 0.0005, |q1·q2| > 0.9999996(부호 반전 -q 포함), scalarParam 동일 -> 스킵
    expect(
      publishLocalStudioSpatialPose(
        makePose({
          position: { x: 2.0002, y: 0.0001, z: 5 },
          quaternion: { x: 0, y: 0, z: 0, w: -1 },
          scalarParam: 4_800,
        }),
        100,
      ),
    ).toBe(false);

    // 250ms 이상 유휴여도 데드밴드 이내 무변화면 전송하지 않는다
    expect(
      publishLocalStudioSpatialPose(
        makePose({ position: { x: 2.0001, y: 0, z: 5 }, scalarParam: 4_800 }),
        33 + STUDIO_SPATIAL_POSE_IDLE_SETTLE_MS + 50,
      ),
    ).toBe(false);

    // 250ms 이상 유휴 이후 실제 변경(scalarParam 또는 위치/회전) 발생 시 즉시 전송
    expect(
      publishLocalStudioSpatialPose(
        makePose({ position: { x: 2, y: 0, z: 5 }, scalarParam: 5_500 }),
        33 + STUDIO_SPATIAL_POSE_IDLE_SETTLE_MS + 60,
      ),
    ).toBe(true);

    // 위치는 같아도 회전이 데드밴드를 넘으면 전송
    expect(
      publishLocalStudioSpatialPose(
        makePose({
          position: { x: 2, y: 0, z: 5 },
          quaternion: { x: 0, y: 0.05, z: 0, w: Math.sqrt(1 - 0.0025) },
          scalarParam: 5_500,
        }),
        400,
      ),
    ).toBe(true);

    expect(sent).toHaveLength(5);
    expect(sent.map((item) => item.kind)).toEqual([
      "camera-orbit",
      "gizmo-transform",
      "camera-orbit",
      "camera-orbit",
      "camera-orbit",
    ]);
  });

  it("비유한 좌표·영 쿼터니언·범위 초과 scalarParam은 예외 없이 거부하고 기존 상태를 오염시키지 않는다", () => {
    const sent: StudioSpatialPosePublishInput[] = [];
    registerSpatialPoseTscrPublisher((input) => {
      sent.push(input);
      return true;
    });

    expect(
      publishLocalStudioSpatialPose(makePose({ position: { x: Number.NaN, y: 0, z: 0 } }), 10),
    ).toBe(false);
    expect(
      publishLocalStudioSpatialPose(makePose({ quaternion: { x: 0, y: 0, z: 0, w: 0 } }), 20),
    ).toBe(false);
    expect(publishLocalStudioSpatialPose(makePose({ scalarParam: 70_000 }), 30)).toBe(false);
    expect(publishLocalStudioSpatialPose(makePose(), 40)).toBe(true);
    expect(sent).toHaveLength(1);
  });

  it("원격 포즈 구독자에게 전달할 때 예외 리스너를 격리하고 구독 해제를 정확히 반영한다", () => {
    const received: StudioSpatialPoseDatagram[] = [];
    const unsubscribeBroken = subscribeRemoteStudioSpatialPose(() => {
      throw new Error("listener boom");
    });
    const unsubscribeOk = subscribeRemoteStudioSpatialPose((pose) => {
      received.push(pose);
    });

    const sample: StudioSpatialPoseDatagram = {
      kind: "light-rig",
      actorId: 901,
      sequence: 7,
      position: { x: 3, y: 6, z: -2 },
      quaternion: { x: 0, y: 0, z: 0, w: 1 },
      scalarParam: 10_000,
    };

    expect(() => dispatchRemoteStudioSpatialPose(sample)).not.toThrow();
    expect(received).toEqual([sample]);

    unsubscribeOk();
    dispatchRemoteStudioSpatialPose({ ...sample, sequence: 8 });
    expect(received).toHaveLength(1);
    unsubscribeBroken();
  });

  it("WebTransport와 TSCR 이중 전송의 로컬 actorId를 동시 판별하고 등록 해제 시 정확히 정리한다", () => {
    expect(isLocalStudioSpatialPoseActor(0x1111_2222)).toBe(false);
    expect(isLocalStudioSpatialPoseActor(Number.NaN)).toBe(false);
    expect(isLocalStudioSpatialPoseActor(-1)).toBe(false);
    expect(isLocalStudioSpatialPoseActor(1.5)).toBe(false);
    expect(isLocalStudioSpatialPoseActor(0x1_0000_0000)).toBe(false);

    const unregisterWt = registerSpatialPoseWebTransportSink({
      actorId: 0x1111_2222,
      sendBinaryPose: () => true,
    });
    const unregisterTscr = registerSpatialPoseTscrPublisher(() => true, 0x3333_4444);
    // 하위 호환: 2번째 인자 생략 등록도 허용되며 다른 액터를 오판하지 않는다
    const unregisterLegacyTscr = registerSpatialPoseTscrPublisher(() => true);

    expect(isLocalStudioSpatialPoseActor(0x1111_2222)).toBe(true);
    expect(isLocalStudioSpatialPoseActor(0x3333_4444)).toBe(true);
    expect(isLocalStudioSpatialPoseActor(0x5555_6666)).toBe(false);

    unregisterWt();
    expect(isLocalStudioSpatialPoseActor(0x1111_2222)).toBe(false);
    expect(isLocalStudioSpatialPoseActor(0x3333_4444)).toBe(true);

    unregisterTscr();
    expect(isLocalStudioSpatialPoseActor(0x3333_4444)).toBe(false);
    unregisterLegacyTscr();
  });

  it("subscribeStudioSpatialCameraFollow는 상태 변경과 테스트 리셋 시 리스너를 안전하게 통지하고 해제한다", () => {
    const events: boolean[] = [];
    const broken = subscribeStudioSpatialCameraFollow(() => {
      throw new Error("follow listener boom");
    });
    const unsub = subscribeStudioSpatialCameraFollow(() => {
      events.push(isStudioSpatialCameraFollowEnabled());
    });

    // 동일 값(false -> false)은 중복 통지하지 않는다
    setStudioSpatialCameraFollowEnabled(false);
    expect(events).toEqual([]);

    expect(() => setStudioSpatialCameraFollowEnabled(true)).not.toThrow();
    expect(events).toEqual([true]);

    // 동일 값(true -> true)은 중복 통지하지 않는다
    setStudioSpatialCameraFollowEnabled(true);
    expect(events).toEqual([true]);

    setStudioSpatialCameraFollowEnabled(false);
    expect(events).toEqual([true, false]);

    // 리셋 시 구독자에게 통지한 뒤 리스너 목록을 비운다
    setStudioSpatialCameraFollowEnabled(true);
    expect(events).toEqual([true, false, true]);
    expect(() => resetStudioSpatialPoseBridgeForTests()).not.toThrow();
    expect(isStudioSpatialCameraFollowEnabled()).toBe(false);
    expect(events).toEqual([true, false, true, false]);

    // 리셋 이후 변경에는 이전 리스너가 다시 호출되지 않는다
    setStudioSpatialCameraFollowEnabled(true);
    expect(events).toEqual([true, false, true, false]);

    // 개별 구독 해제 확인
    const afterReset = vi.fn();
    const unsubAfter = subscribeStudioSpatialCameraFollow(afterReset);
    unsubAfter();
    setStudioSpatialCameraFollowEnabled(false);
    expect(afterReset).not.toHaveBeenCalled();

    unsub();
    broken();
  });
});
