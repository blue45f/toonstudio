import { afterEach, describe, expect, it, vi } from "vitest";

import {
  dispatchRemoteStudioSpatialPose,
  getActiveStudioSpatialPoseThrottleMs,
  hasActiveStudioSpatialPoseTransport,
  isLocalStudioSpatialPoseActor,
  isStudioSpatialCameraFollowEnabled,
  publishLocalStudioSpatialPose,
  publishVrmJointPose,
  registerSpatialPoseTscrPublisher,
  registerSpatialPoseWebTransportSink,
  resetStudioSpatialPoseBridgeForTests,
  setStudioSpatialCameraFollowEnabled,
  STUDIO_SPATIAL_POSE_IDLE_SETTLE_MS,
  STUDIO_SPATIAL_POSE_THROTTLE_MS,
  STUDIO_SPATIAL_POSE_THROTTLE_SLOT_COUNT,
  STUDIO_SPATIAL_POSE_WEBTRANSPORT_THROTTLE_MS,
  subscribeRemoteStudioSpatialPose,
  subscribeRemoteVrmJointPose,
  subscribeStudioSpatialCameraFollow,
  type StudioRemoteVrmJointPoseEvent,
  type StudioSpatialPosePublishInput,
} from "./studio-live-spatial-pose-bridge";
import {
  decodeStudioSpatialPoseDatagram,
  packVrmJointPoseScalarParam,
  STUDIO_SPATIAL_POSE_DATAGRAM_BYTES,
  unpackVrmJointPoseScalarParam,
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

  it("WebTransport 활성 시 8ms(~120Hz), TSCR 전용 시 33ms(~30Hz) 적응형 스로틀을 적용한다", () => {
    const wtFrames: Uint8Array[] = [];
    const tscrCalls: StudioSpatialPosePublishInput[] = [];
    const unsubTscr = registerSpatialPoseTscrPublisher((input) => {
      tscrCalls.push(input);
      return true;
    });
    expect(getActiveStudioSpatialPoseThrottleMs()).toBe(STUDIO_SPATIAL_POSE_THROTTLE_MS);

    // TSCR 전용: 8ms 간격은 차단되고 33ms 경과 후에만 통과한다.
    expect(publishLocalStudioSpatialPose(makePose({ position: { x: 0, y: 0, z: 0 } }), 0)).toBe(true);
    expect(publishLocalStudioSpatialPose(makePose({ position: { x: 1, y: 0, z: 0 } }), 8)).toBe(false);
    expect(publishLocalStudioSpatialPose(makePose({ position: { x: 2, y: 0, z: 0 } }), 33)).toBe(true);
    expect(tscrCalls).toHaveLength(2);

    // WebTransport 등록 시 즉시 8ms(~120Hz) 스로틀로 전환된다.
    const unsubWt = registerSpatialPoseWebTransportSink({
      actorId: 0x2222_3333,
      sendBinaryPose: (bytes) => {
        wtFrames.push(bytes.slice());
        return true;
      },
    });
    expect(getActiveStudioSpatialPoseThrottleMs()).toBe(STUDIO_SPATIAL_POSE_WEBTRANSPORT_THROTTLE_MS);

    expect(publishLocalStudioSpatialPose(makePose({ position: { x: 3, y: 0, z: 0 } }), 39)).toBe(false); // 6ms < 8ms
    expect(publishLocalStudioSpatialPose(makePose({ position: { x: 4, y: 0, z: 0 } }), 41)).toBe(true);  // 8ms >= 8ms
    expect(publishLocalStudioSpatialPose(makePose({ position: { x: 5, y: 0, z: 0 } }), 48)).toBe(false); // 7ms < 8ms
    expect(publishLocalStudioSpatialPose(makePose({ position: { x: 6, y: 0, z: 0 } }), 49)).toBe(true);  // 8ms >= 8ms
    expect(wtFrames).toHaveLength(2);

    unsubWt();
    expect(getActiveStudioSpatialPoseThrottleMs()).toBe(STUDIO_SPATIAL_POSE_THROTTLE_MS);
    expect(publishLocalStudioSpatialPose(makePose({ position: { x: 7, y: 0, z: 0 } }), 60)).toBe(false);
    expect(publishLocalStudioSpatialPose(makePose({ position: { x: 8, y: 0, z: 0 } }), 82)).toBe(true);
    unsubTscr();
  });

  it("16슬롯 평면 테이블은 동시 다중 기즈모·다중 VRM 본이 서로 스로틀을 굶기지 않고 LRU로 축출한다", () => {
    const decodedFrames: StudioSpatialPoseDatagram[] = [];
    registerSpatialPoseWebTransportSink({
      actorId: 101,
      sendBinaryPose: (bytes) => {
        const decoded = decodeStudioSpatialPoseDatagram(bytes);
        if (decoded) decodedFrames.push(decoded);
        return true;
      },
    });

    // 16개의 서로 다른 VRM 본/엔티티를 동일 타임스탬프(t=0)에 발행 -> 16개 모두 기아 없이 통과
    for (let slot = 0; slot < STUDIO_SPATIAL_POSE_THROTTLE_SLOT_COUNT; slot += 1) {
      expect(
        publishVrmJointPose(
          {
            avatarTag: 12,
            humanoidBoneIndex: slot,
            quaternion: { x: 0, y: 0.1 + slot * 0.01, z: 0, w: 0.99 },
          },
          0,
        ),
      ).toBe(true);
    }
    expect(decodedFrames).toHaveLength(STUDIO_SPATIAL_POSE_THROTTLE_SLOT_COUNT);

    // t=4 (< 8ms): 이미 기록된 16개 본은 각각 스로틀 차단
    for (let slot = 0; slot < STUDIO_SPATIAL_POSE_THROTTLE_SLOT_COUNT; slot += 1) {
      expect(
        publishVrmJointPose(
          {
            avatarTag: 12,
            humanoidBoneIndex: slot,
            quaternion: { x: 0.2, y: 0.1 + slot * 0.01, z: 0, w: 0.97 },
          },
          4,
        ),
      ).toBe(false);
    }

    // t=8: 16개 중 15개(bone 1..15)를 갱신하고 bone 0을 가장 오래된 LRU로 남긴 뒤 17번째 본(bone 30) 발행
    for (let slot = 1; slot < STUDIO_SPATIAL_POSE_THROTTLE_SLOT_COUNT; slot += 1) {
      expect(
        publishVrmJointPose(
          {
            avatarTag: 12,
            humanoidBoneIndex: slot,
            quaternion: { x: 0.25, y: 0.1 + slot * 0.01, z: 0, w: 0.96 },
          },
          8,
        ),
      ).toBe(true);
    }
    expect(
      publishVrmJointPose(
        { avatarTag: 12, humanoidBoneIndex: 30, quaternion: { x: 0, y: 0.3, z: 0, w: 0.95 } },
        10,
      ),
    ).toBe(true);

    // bone 15는 아직 테이블에 살아 있으므로 t=12 (< 8 + 8)에서 스로틀된다.
    expect(
      publishVrmJointPose(
        { avatarTag: 12, humanoidBoneIndex: 15, quaternion: { x: 0.4, y: 0.2, z: 0, w: 0.89 } },
        12,
      ),
    ).toBe(false);
    // 반면 가장 오래됐던 bone 0은 축출되었으므로 t=12에 새 슬롯으로 즉시 전송된다.
    expect(
      publishVrmJointPose(
        { avatarTag: 12, humanoidBoneIndex: 0, quaternion: { x: 0.4, y: 0.1, z: 0, w: 0.91 } },
        12,
      ),
    ).toBe(true);
  });

  it("publishVrmJointPose와 subscribeRemoteVrmJointPose는 자기 반향(localPeerId/로컬 액터)을 엄격 차단한다", () => {
    const sentFrames: Uint8Array[] = [];
    const localActorId = 0xaaaa_1111;
    registerSpatialPoseWebTransportSink({
      actorId: localActorId,
      sendBinaryPose: (bytes) => {
        sentFrames.push(bytes.slice());
        return true;
      },
    });

    expect(
      publishVrmJointPose(
        {
          avatarTag: 305,
          humanoidBoneIndex: 27,
          position: { x: 0.2, y: 1.1, z: -0.3 },
          quaternion: { x: 0.1, y: 0.2, z: 0.3, w: 0.9273618495 },
        },
        100,
      ),
    ).toBe(true);
    expect(sentFrames).toHaveLength(1);
    const wirePose = decodeStudioSpatialPoseDatagram(sentFrames[0]!);
    expect(wirePose?.kind).toBe("vrm-joint-pose");
    expect(unpackVrmJointPoseScalarParam(wirePose!.scalarParam)).toEqual({
      avatarTag: 305,
      humanoidBoneIndex: 27,
    });

    const received: StudioRemoteVrmJointPoseEvent[] = [];
    const explicitPeerId = 0xbbbb_2222;
    const unsubBroken = subscribeRemoteVrmJointPose(() => {
      throw new Error("vrm listener boom");
    });
    const unsub = subscribeRemoteVrmJointPose(
      (event) => {
        received.push(event);
      },
      { localPeerId: explicitPeerId },
    );

    // 1) 등록된 로컬 WebTransport 액터와 동일한 senderPeerId -> 자기 반향 차단
    dispatchRemoteStudioSpatialPose(wirePose!);
    // 2) 구독 옵션의 localPeerId와 동일한 senderPeerId -> 자기 반향 차단
    dispatchRemoteStudioSpatialPose({
      ...wirePose!,
      actorId: explicitPeerId,
      sequence: 2,
    });
    // 3) vrm-joint-pose가 아닌 다른 kind는 VRM 관절 구독자에 전달되지 않는다.
    dispatchRemoteStudioSpatialPose({
      ...wirePose!,
      kind: "gizmo-transform",
      actorId: 0xcccc_3333,
      sequence: 3,
    });
    // 4) 원격 피어의 vrm-joint-pose는 언패킹되어 정상 수신된다.
    dispatchRemoteStudioSpatialPose({
      kind: "vrm-joint-pose",
      actorId: 0xcccc_3333,
      sequence: 4,
      position: { x: 0.5, y: 1.2, z: 0.1 },
      quaternion: { x: 0, y: 0.5, z: 0, w: Math.sqrt(0.75) },
      scalarParam: packVrmJointPoseScalarParam(91, 14),
    });

    expect(received).toHaveLength(1);
    expect(received[0]).toMatchObject({
      senderPeerId: 0xcccc_3333,
      sequence: 4,
      avatarTag: 91,
      humanoidBoneIndex: 14,
      position: { x: 0.5, y: 1.2, z: 0.1 },
    });

    unsub();
    unsubBroken();
  });

  it("TSCR 폴백 퍼블리셔에는 매 호출 독립 복제 페이로드를 넘겨 publishVrmJointPose 스크래치 별칭 오염을 막는다", () => {
    // 비동기·큐잉 퍼블리셔가 전달받은 참조를 그대로 보관하는 시나리오를 재현한다.
    const queued: StudioSpatialPosePublishInput[] = [];
    registerSpatialPoseTscrPublisher((input) => {
      queued.push(input);
      return true;
    });

    expect(
      publishVrmJointPose(
        {
          avatarTag: 7,
          humanoidBoneIndex: 1,
          position: { x: 1, y: 2, z: 3 },
          quaternion: { x: 0, y: 0.1, z: 0, w: Math.sqrt(1 - 0.01) },
        },
        0,
      ),
    ).toBe(true);
    expect(
      publishVrmJointPose(
        {
          avatarTag: 7,
          humanoidBoneIndex: 2,
          position: { x: 9, y: 8, z: 7 },
          quaternion: { x: 0.2, y: 0, z: 0, w: Math.sqrt(1 - 0.04) },
        },
        0,
      ),
    ).toBe(true);
    // 동일 본의 후속 업데이트도 앞서 큐에 쌓인 첫 번째 항목을 덮어쓰지 않아야 한다.
    expect(
      publishVrmJointPose(
        {
          avatarTag: 7,
          humanoidBoneIndex: 1,
          position: { x: -4, y: -5, z: -6 },
          quaternion: { x: 0, y: 0, z: 0.3, w: Math.sqrt(1 - 0.09) },
        },
        STUDIO_SPATIAL_POSE_THROTTLE_MS,
      ),
    ).toBe(true);

    expect(queued).toHaveLength(3);
    expect(queued[0]).not.toBe(queued[1]);
    expect(queued[0]!.position).not.toBe(queued[1]!.position);
    expect(queued[0]!.quaternion).not.toBe(queued[1]!.quaternion);

    expect(queued[0]!.position).toEqual({ x: 1, y: 2, z: 3 });
    expect(queued[0]!.quaternion.y).toBeCloseTo(0.1, 6);
    expect(unpackVrmJointPoseScalarParam(queued[0]!.scalarParam)).toEqual({
      avatarTag: 7,
      humanoidBoneIndex: 1,
    });

    expect(queued[1]!.position).toEqual({ x: 9, y: 8, z: 7 });
    expect(queued[1]!.quaternion.x).toBeCloseTo(0.2, 6);
    expect(unpackVrmJointPoseScalarParam(queued[1]!.scalarParam)).toEqual({
      avatarTag: 7,
      humanoidBoneIndex: 2,
    });

    expect(queued[2]!.position).toEqual({ x: -4, y: -5, z: -6 });
    expect(queued[2]!.quaternion.z).toBeCloseTo(0.3, 6);
    expect(unpackVrmJointPoseScalarParam(queued[2]!.scalarParam)).toEqual({
      avatarTag: 7,
      humanoidBoneIndex: 1,
    });
  });

  it("WebTransport 싱크가 실패(false)할 때 TSCR 폴백은 8ms가 아니라 33ms(~30Hz)로 스로틀된다", () => {
    const tscrCalls: StudioSpatialPosePublishInput[] = [];
    let wtShouldSucceed = false;
    let wtAttempts = 0;

    registerSpatialPoseTscrPublisher((input) => {
      tscrCalls.push(input);
      return true;
    });
    registerSpatialPoseWebTransportSink({
      actorId: 0x4444_5555,
      sendBinaryPose: () => {
        wtAttempts += 1;
        return wtShouldSucceed;
      },
    });

    expect(getActiveStudioSpatialPoseThrottleMs()).toBe(STUDIO_SPATIAL_POSE_WEBTRANSPORT_THROTTLE_MS);

    // t=0: WT 실패 -> 최초 TSCR 폴백 허용
    expect(publishLocalStudioSpatialPose(makePose({ position: { x: 0, y: 0, z: 0 } }), 0)).toBe(true);
    expect(tscrCalls).toHaveLength(1);

    // t=8, 16, 24, 32: WT는 계속 재시도되지만 실패 시 TSCR 폴백은 33ms 미만이라 차단된다.
    expect(publishLocalStudioSpatialPose(makePose({ position: { x: 1, y: 0, z: 0 } }), 8)).toBe(false);
    expect(publishLocalStudioSpatialPose(makePose({ position: { x: 2, y: 0, z: 0 } }), 16)).toBe(false);
    expect(publishLocalStudioSpatialPose(makePose({ position: { x: 3, y: 0, z: 0 } }), 24)).toBe(false);
    expect(publishLocalStudioSpatialPose(makePose({ position: { x: 4, y: 0, z: 0 } }), 32)).toBe(false);
    expect(tscrCalls).toHaveLength(1);
    expect(wtAttempts).toBe(5);

    // t=33: 33ms 경과 -> TSCR 폴백 2번째 전송 허용
    expect(publishLocalStudioSpatialPose(makePose({ position: { x: 5, y: 0, z: 0 } }), 33)).toBe(true);
    expect(tscrCalls).toHaveLength(2);
    expect(tscrCalls[1]!.position).toEqual({ x: 5, y: 0, z: 0 });

    // t=41 (8ms 경과): WT가 복구되면 즉시 120Hz 속도로 재개된다.
    wtShouldSucceed = true;
    expect(publishLocalStudioSpatialPose(makePose({ position: { x: 6, y: 0, z: 0 } }), 41)).toBe(true);
    expect(tscrCalls).toHaveLength(2);

    // t=49 (8ms 경과): WT가 다시 실패해도 마지막 TSCR 전송(t=33)으로부터 16ms < 33ms이므로 TSCR은 차단된다.
    wtShouldSucceed = false;
    expect(publishLocalStudioSpatialPose(makePose({ position: { x: 7, y: 0, z: 0 } }), 49)).toBe(false);
    expect(tscrCalls).toHaveLength(2);

    // t=66 (마지막 TSCR t=33 + 33ms): TSCR 폴백 재허용
    expect(publishLocalStudioSpatialPose(makePose({ position: { x: 8, y: 0, z: 0 } }), 66)).toBe(true);
    expect(tscrCalls).toHaveLength(3);
  });
});
