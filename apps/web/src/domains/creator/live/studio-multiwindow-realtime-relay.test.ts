import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { StudioRealtimeProviderUnavailableError } from "./realtime-provider-runtime";
import { StudioMultiWindowFrameBatcher } from "./studio-multiwindow-frame-batcher";
import {
  StudioMultiWindowRealtimeRelay,
  studioMultiWindowRoomKey,
  type StudioRealtimeCoordinatorLike,
} from "./studio-multiwindow-realtime-relay";
import { StudioMultiWindowChannelHub, StudioMultiWindowMemoryLocks } from "./studio-multiwindow.test-support";

import type { StudioRealtimeInboundEvent, StudioRealtimeWorkload } from "../studio-realtime-provider-protocol";
import type { StudioRealtimeWorkloadStatus } from "./realtime-workload-coordinator";

const SCOPE = { workId: "work_multiwindow", roomId: "room_multiwindow" };

/** 리더 창에서만 만들어져야 하는 업스트림 코디네이터. `connect` 한 번 = `ws_ticket` 발급 + 소켓 1개. */
class FakeUpstreamCoordinator implements StudioRealtimeCoordinatorLike {
  readonly eventListeners = new Set<(event: StudioRealtimeInboundEvent) => void>();
  readonly statusListeners = new Set<(status: StudioRealtimeWorkloadStatus) => void>();
  ticketsIssued = 0;
  disposed = false;
  ready = false;

  async connect() {
    this.ticketsIssued += 1;
    this.ready = true;
    this.emitStatus({ routeId: "cloudflare-ephemeral", workload: "presence", status: { state: "ready", providerId: "cloudflare-realtime-v1", attempt: 1 } });
    return [];
  }
  async dispose() {
    this.disposed = true;
  }
  isReady(_workload: StudioRealtimeWorkload) {
    return this.ready;
  }
  publish = vi.fn(async () => ({
    version: 1 as const, providerId: "cloudflare-realtime-v1", providerSessionId: "provider-session", scope: SCOPE,
    workload: "presence" as const, eventId: "00000000-0000-4000-8000-000000000001",
    idempotencyKey: "00000000-0000-4000-8000-000000000002", clientSequence: "1", serverSequence: "1", duplicate: false,
  }));
  subscribe(listener: (event: StudioRealtimeInboundEvent) => void) {
    this.eventListeners.add(listener);
    return () => this.eventListeners.delete(listener);
  }
  subscribeStatus(listener: (status: StudioRealtimeWorkloadStatus) => void) {
    this.statusListeners.add(listener);
    return () => this.statusListeners.delete(listener);
  }
  emitEvent(event: StudioRealtimeInboundEvent) {
    for (const listener of this.eventListeners) listener(event);
  }
  emitStatus(status: StudioRealtimeWorkloadStatus) {
    for (const listener of this.statusListeners) listener(status);
  }
}

function cursorEvent(sequence: number): StudioRealtimeInboundEvent {
  return {
    version: 1,
    scope: SCOPE,
    eventId: `00000000-0000-4000-8000-${String(sequence).padStart(12, "0")}`,
    idempotencyKey: `00000000-0000-4000-9000-${String(sequence).padStart(12, "0")}`,
    sentAt: "2026-12-17T00:00:00.000Z",
    senderSessionId: "remote-collaborator",
    targetSessionId: null,
    workload: "presence",
    kind: "presence.cursor",
    serverSequence: String(sequence),
    payload: { x: 0.5, y: 0.25, pageId: null, tool: null, drawing: false },
  };
}

function openWindows(hub: StudioMultiWindowChannelHub, locks: StudioMultiWindowMemoryLocks, ids: readonly string[]) {
  return ids.map((windowId) => {
    const upstreams: FakeUpstreamCoordinator[] = [];
    const relay = new StudioMultiWindowRealtimeRelay({
      scope: SCOPE,
      windowId,
      createLeaderCoordinator: () => {
        const upstream = new FakeUpstreamCoordinator();
        upstreams.push(upstream);
        return upstream;
      },
      createChannel: hub.create,
      locks,
      heartbeatMs: 100,
      leaderTimeoutMs: 300,
    });
    const events: StudioRealtimeInboundEvent[] = [];
    const statuses: StudioRealtimeWorkloadStatus[] = [];
    relay.subscribe((event) => events.push(event));
    relay.subscribeStatus((status) => statuses.push(status));
    return { windowId, relay, upstreams, events, statuses };
  });
}

describe("멀티 윈도우 실시간 중계(리더 1개만 ws_ticket 소켓 유지)", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("세 창 중 리더만 업스트림을 열고, 이벤트를 16ms 프레임 하나로 묶어 팔로워에 전한다", async () => {
    const hub = new StudioMultiWindowChannelHub();
    const locks = new StudioMultiWindowMemoryLocks();
    const [leader, followerA, followerB] = openWindows(hub, locks, ["win-1", "win-2", "win-3"]);
    await leader!.relay.connect();
    await Promise.all([followerA!.relay.connect(), followerB!.relay.connect()]);
    await vi.advanceTimersByTimeAsync(20);

    expect([leader, followerA, followerB].map((entry) => entry!.upstreams.length)).toEqual([1, 0, 0]);
    expect(leader!.upstreams[0]!.ticketsIssued).toBe(1);
    expect(followerA!.statuses.at(-1)?.status.state).toBe("ready");
    expect(followerA!.relay.isReady("presence")).toBe(false);
    expect(leader!.relay.isReady("presence")).toBe(true);

    const relayChannel = `toonstudio-studio-realtime-relay:${studioMultiWindowRoomKey(SCOPE)}`;
    const framesBefore = hub.posted.filter((entry) => entry.name === relayChannel).length;
    for (let sequence = 1; sequence <= 5; sequence += 1) leader!.upstreams[0]!.emitEvent(cursorEvent(sequence));
    expect(leader!.events).toHaveLength(5);
    expect(followerA!.events).toHaveLength(0);
    await vi.advanceTimersByTimeAsync(16);
    expect(followerA!.events.map((event) => event.serverSequence)).toEqual(["1", "2", "3", "4", "5"]);
    expect(followerB!.events).toHaveLength(5);
    expect(hub.posted.filter((entry) => entry.name === relayChannel).length - framesBefore).toBe(1);

    await expect(followerA!.relay.publish(cursorEventAsOutbound())).rejects.toBeInstanceOf(StudioRealtimeProviderUnavailableError);
    for (const entry of [leader, followerA, followerB]) await entry!.relay.dispose();
  });

  it("리더 창이 닫히면 다음 창이 자기 ws_ticket으로 다시 연결하고 남은 팔로워에게 중계를 이어 간다", async () => {
    const hub = new StudioMultiWindowChannelHub();
    const locks = new StudioMultiWindowMemoryLocks();
    const [leader, next, follower] = openWindows(hub, locks, ["win-1", "win-2", "win-3"]);
    await leader!.relay.connect();
    await Promise.all([next!.relay.connect(), follower!.relay.connect()]);
    await vi.advanceTimersByTimeAsync(20);

    await leader!.relay.dispose();
    expect(leader!.upstreams[0]!.disposed).toBe(true);
    await vi.advanceTimersByTimeAsync(20);
    expect(next!.relay.leadership.role).toBe("leader");
    expect(next!.upstreams).toHaveLength(1);
    expect(next!.upstreams[0]!.ticketsIssued).toBe(1);
    expect(follower!.upstreams).toHaveLength(0);
    expect(follower!.relay.leadership).toMatchObject({ role: "follower", leaderId: "win-2" });
    // 리더 교체 중에는 준비 상태를 내려 기본 전송으로 돌아가게 한다.
    expect(follower!.statuses.some((status) => status.status.state === "reconnecting")).toBe(true);

    next!.upstreams[0]!.emitEvent(cursorEvent(9));
    await vi.advanceTimersByTimeAsync(16);
    expect(follower!.events.map((event) => event.serverSequence)).toEqual(["9"]);
    expect(follower!.statuses.at(-1)?.status.state).toBe("ready");
    for (const entry of [next, follower]) await entry!.relay.dispose();
  });

  it("범위가 다른 방의 이벤트와 형식이 깨진 프레임은 팔로워가 버린다", async () => {
    const hub = new StudioMultiWindowChannelHub();
    const locks = new StudioMultiWindowMemoryLocks();
    const [leader, follower] = openWindows(hub, locks, ["win-1", "win-2"]);
    await leader!.relay.connect();
    await follower!.relay.connect();
    await vi.advanceTimersByTimeAsync(20);
    leader!.upstreams[0]!.emitEvent({ ...cursorEvent(3), scope: { workId: "other", roomId: "other" } });
    await vi.advanceTimersByTimeAsync(16);
    expect(follower!.events).toHaveLength(0);
    for (const entry of [leader, follower]) await entry!.relay.dispose();
  });
});

describe("16ms 프레임 배처", () => {
  it("프레임 동안 메시지를 순서대로 묶고 상태는 최신값만 남기며, 프레임 실패 시 메시지별로 다시 보낸다", async () => {
    vi.useFakeTimers();
    try {
      const frames: Array<{ messages: readonly number[]; states: Readonly<Record<string, string>> }> = [];
      let failFrame = false;
      const singles: number[] = [];
      const batcher = new StudioMultiWindowFrameBatcher<number, string>({
        post: (frame) => {
          if (failFrame) throw new Error("DataCloneError");
          frames.push({ messages: frame.messages, states: frame.states });
        },
        postSingle: (message) => {
          if (message === 13) throw new Error("too large");
          singles.push(message);
        },
      });
      const sent = [batcher.enqueue(1), batcher.enqueue(2)];
      batcher.setState("preview", "a");
      batcher.setState("preview", "b");
      await vi.advanceTimersByTimeAsync(15);
      expect(frames).toHaveLength(0);
      await vi.advanceTimersByTimeAsync(1);
      await Promise.all(sent);
      expect(frames).toEqual([{ messages: [1, 2], states: { preview: "b" } }]);

      failFrame = true;
      const delivered = batcher.enqueue(12);
      const rejected = batcher.enqueue(13).then(() => null, (error: unknown) => error);
      await vi.advanceTimersByTimeAsync(16);
      await expect(delivered).resolves.toBeUndefined();
      expect(await rejected).toEqual(new Error("too large"));
      expect(singles).toEqual([12]);
      batcher.dispose();
      await expect(batcher.enqueue(99)).rejects.toThrow();
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("숨김 탭 즉시 전송", () => {
  it("문서가 숨겨지면 1초로 묶이는 타이머를 기다리지 않고 바로 프레임을 보낸다", async () => {
    const frames: number[][] = [];
    let hidden = false;
    const batcher = new StudioMultiWindowFrameBatcher<number>({
      post: (frame) => frames.push([...frame.messages]),
      flushImmediately: () => hidden,
    });
    void batcher.enqueue(1);
    expect(frames).toEqual([]);
    hidden = true;
    await batcher.enqueue(2);
    expect(frames).toEqual([[1, 2]]);
    batcher.dispose();
  });
});

function cursorEventAsOutbound() {
  const inbound = cursorEvent(1);
  return {
    version: 1 as const, scope: inbound.scope, eventId: inbound.eventId, idempotencyKey: inbound.idempotencyKey,
    sentAt: inbound.sentAt, senderSessionId: "win-2", targetSessionId: null, workload: "presence" as const,
    kind: "presence.cursor" as const, clientSequence: "1", payload: { x: 0.1, y: 0.1, pageId: null, tool: null, drawing: false },
  };
}
