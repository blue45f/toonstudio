import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  encodeStudioCrdtUpdate,
  STUDIO_CRDT_PROTOCOL_VERSION,
  type StudioCrdtTransportMessage,
} from "./studio-crdt-protocol";
import {
  createStudioMemoryLiveTransportFactory,
  StudioMemoryBroadcastHub,
} from "./studio-live-collaboration-transport";
import { STUDIO_MULTIWINDOW_FRAME_INTERVAL_MS } from "./studio-multiwindow-frame-batcher";

function updateId(index: number): string {
  return `00000000-0000-4000-8000-${String(index).padStart(12, "0")}`;
}

function windows(hub: StudioMemoryBroadcastHub, intervalMs: number) {
  const factory = createStudioMemoryLiveTransportFactory(hub, { crdtFrameIntervalMs: intervalMs });
  const participant = (sessionId: string) => ({ sessionId, displayName: sessionId, role: "editor" as const });
  return {
    leader: factory({ roomName: "room-1", workId: "work-1", participant: participant("window-a") }),
    follower: factory({ roomName: "room-1", workId: "work-1", participant: participant("window-b") }),
  };
}

describe("창 간 로컬 CRDT 델타 16ms 프레임 배치", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("한 프레임 동안의 업데이트를 postMessage 한 번으로 묶고 수신 창에는 원래 순서·ID 그대로 전달한다", async () => {
    const hub = new StudioMemoryBroadcastHub();
    const { leader, follower } = windows(hub, STUDIO_MULTIWINDOW_FRAME_INTERVAL_MS);
    await leader.connect();
    await follower.connect();
    const received: StudioCrdtTransportMessage[] = [];
    follower.subscribeCrdt?.((message) => received.push(message));
    const publish = vi.spyOn(hub, "publish");

    const acks = [1, 2, 3, 4].map((index) => leader.publishCrdtUpdate!({
      protocolVersion: STUDIO_CRDT_PROTOCOL_VERSION,
      workId: "work-1",
      updateId: updateId(index),
      clientSequence: index,
      update: encodeStudioCrdtUpdate(new Uint8Array([index])),
    }));
    expect(publish).not.toHaveBeenCalled();
    expect(received).toEqual([]);

    await vi.advanceTimersByTimeAsync(STUDIO_MULTIWINDOW_FRAME_INTERVAL_MS);
    const settled = await Promise.all(acks);
    expect(settled.map((ack) => ack.updateId)).toEqual([1, 2, 3, 4].map(updateId));
    expect(publish).toHaveBeenCalledTimes(1);
    expect(received.map((message) => message.type === "update" ? message.update.updateId : null)).toEqual([1, 2, 3, 4].map(updateId));

    // 같은 updateId 재전송은 프레임에 다시 싣지 않는다.
    await expect(leader.publishCrdtUpdate!({
      protocolVersion: STUDIO_CRDT_PROTOCOL_VERSION, workId: "work-1", updateId: updateId(1), clientSequence: 1,
      update: encodeStudioCrdtUpdate(new Uint8Array([1])),
    })).resolves.toMatchObject({ duplicate: true });
    leader.close();
    follower.close();
  });

  it("창을 닫을 때 묶여 있던 델타를 먼저 내보내고, 간격 0이면 기존처럼 즉시 보낸다", async () => {
    const hub = new StudioMemoryBroadcastHub();
    const { leader, follower } = windows(hub, STUDIO_MULTIWINDOW_FRAME_INTERVAL_MS);
    await leader.connect();
    await follower.connect();
    const received: StudioCrdtTransportMessage[] = [];
    follower.subscribeCrdt?.((message) => received.push(message));
    const pending = leader.publishCrdtUpdate!({
      protocolVersion: STUDIO_CRDT_PROTOCOL_VERSION, workId: "work-1", updateId: updateId(7), clientSequence: 1,
      update: encodeStudioCrdtUpdate(new Uint8Array([7])),
    });
    leader.close();
    await expect(pending).resolves.toMatchObject({ updateId: updateId(7) });
    expect(received).toHaveLength(1);
    follower.close();

    const immediateHub = new StudioMemoryBroadcastHub();
    const immediate = windows(immediateHub, 0);
    await immediate.leader.connect();
    await immediate.follower.connect();
    const direct: StudioCrdtTransportMessage[] = [];
    immediate.follower.subscribeCrdt?.((message) => direct.push(message));
    await immediate.leader.publishCrdtUpdate!({
      protocolVersion: STUDIO_CRDT_PROTOCOL_VERSION, workId: "work-1", updateId: updateId(8), clientSequence: 1,
      update: encodeStudioCrdtUpdate(new Uint8Array([8])),
    });
    expect(direct).toHaveLength(1);
    immediate.leader.close();
    immediate.follower.close();
  });
});
