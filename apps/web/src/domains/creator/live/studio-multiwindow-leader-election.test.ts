import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { StudioMultiWindowLeaderElection } from "./studio-multiwindow-leader-election";
import { StudioMultiWindowChannelHub, StudioMultiWindowMemoryLocks } from "./studio-multiwindow.test-support";

const CHANNEL = "toonstudio-studio-realtime-leader:test";

function createWindows(hub: StudioMultiWindowChannelHub, ids: readonly string[], locks: StudioMultiWindowMemoryLocks | null) {
  return ids.map((windowId) => {
    const channels: ReturnType<StudioMultiWindowChannelHub["create"]>[] = [];
    const election = new StudioMultiWindowLeaderElection({
      channelName: CHANNEL,
      windowId,
      createChannel: (name) => {
        const channel = hub.create(name);
        channels.push(channel);
        return channel;
      },
      locks,
      heartbeatMs: 100,
      leaderTimeoutMs: 300,
      electionWindowMs: 20,
    });
    return { windowId, election, channels };
  });
}

function leaders(windows: ReturnType<typeof createWindows>) {
  return windows.filter((entry) => entry.election.current.role === "leader").map((entry) => entry.windowId);
}

describe("멀티 윈도우 리더 선출", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("BroadcastChannel 심장 박동 선출은 동시에 열린 창 중 정확히 하나만 리더로 만든다", async () => {
    const hub = new StudioMultiWindowChannelHub();
    const windows = createWindows(hub, ["window-c", "window-a", "window-b"], null);
    const decided = Promise.all(windows.map((entry) => entry.election.start()));
    await vi.advanceTimersByTimeAsync(200);
    await decided;
    expect(leaders(windows)).toEqual(["window-a"]);
    for (const entry of windows) expect(entry.election.current.leaderId).toBe("window-a");
    for (const entry of windows) entry.election.dispose();
  });

  it("리더가 정상 종료(resign)하면 박동 타임아웃 없이 즉시 재선출한다", async () => {
    const hub = new StudioMultiWindowChannelHub();
    const windows = createWindows(hub, ["window-a", "window-b", "window-c"], null);
    windows.forEach((entry) => void entry.election.start());
    await vi.advanceTimersByTimeAsync(200);
    expect(leaders(windows)).toEqual(["window-a"]);

    windows[0]!.election.dispose();
    await vi.advanceTimersByTimeAsync(60);
    const survivors = windows.slice(1);
    expect(leaders(survivors)).toEqual(["window-b"]);
    expect(survivors[1]!.election.current).toMatchObject({ role: "follower", leaderId: "window-b" });
    expect(survivors[0]!.election.current.epoch).toBeGreaterThan(1);
    for (const entry of survivors) entry.election.dispose();
  });

  it("리더 탭이 강제 종료되면 박동이 끊긴 뒤 팔로워가 자동 재선출한다", async () => {
    const hub = new StudioMultiWindowChannelHub();
    const windows = createWindows(hub, ["window-a", "window-b"], null);
    windows.forEach((entry) => void entry.election.start());
    await vi.advanceTimersByTimeAsync(200);
    hub.crash(windows[0]!.channels);
    await vi.advanceTimersByTimeAsync(250);
    expect(windows[1]!.election.current.role).toBe("follower");
    await vi.advanceTimersByTimeAsync(500);
    expect(windows[1]!.election.current).toMatchObject({ role: "leader", leaderId: "window-b" });
    windows[1]!.election.dispose();
  });

  it("Web Locks가 있으면 잠금 보유자만 리더이고, 보유 창이 사라지면 대기열 다음 창이 리더가 된다", async () => {
    const hub = new StudioMultiWindowChannelHub();
    const locks = new StudioMultiWindowMemoryLocks();
    const windows = createWindows(hub, ["window-z", "window-y", "window-x"], locks);
    const observedLeaderCounts: number[] = [];
    for (const entry of windows) entry.election.subscribe(() => observedLeaderCounts.push(leaders(windows).length));

    await windows[0]!.election.start();
    await Promise.all(windows.slice(1).map((entry) => entry.election.start()));
    expect(leaders(windows)).toEqual(["window-z"]);
    expect(windows[2]!.election.current).toMatchObject({ role: "follower", leaderId: "window-z" });

    // 정리 코드 없이 탭이 죽어도 브라우저가 잠금을 풀어 준다.
    hub.crash(windows[0]!.channels);
    locks.releaseHeldBy(CHANNEL);
    await vi.advanceTimersByTimeAsync(10);
    expect(leaders(windows.slice(1))).toEqual(["window-y"]);
    await vi.advanceTimersByTimeAsync(10);
    expect(windows[2]!.election.current).toMatchObject({ role: "follower", leaderId: "window-y" });
    expect(Math.max(...observedLeaderCounts)).toBeLessThanOrEqual(2);
    expect(locks.holderCount(CHANNEL)).toBe(1);
    for (const entry of windows.slice(1)) entry.election.dispose();
    await vi.advanceTimersByTimeAsync(10);
    expect(locks.holderCount(CHANNEL)).toBe(0);
  });

  it("Web Locks 중재 중에는 백그라운드 탭의 늦은 박동을 리더 소멸로 오인하지 않는다", async () => {
    const hub = new StudioMultiWindowChannelHub();
    const locks = new StudioMultiWindowMemoryLocks();
    const [leader, follower] = createWindows(hub, ["window-a", "window-b"], locks);
    await leader!.election.start();
    await follower!.election.start();
    // 리더는 살아 잠금을 쥐고 있지만 박동이 멈춘 상태(숨김 탭 타이머 지연).
    hub.crash(leader!.channels);
    await vi.advanceTimersByTimeAsync(5_000);
    expect(follower!.election.current).toMatchObject({ role: "follower", leaderId: "window-a" });
    expect(locks.holderCount(CHANNEL)).toBe(1);
    leader!.election.dispose();
    follower!.election.dispose();
  });
});

