// @vitest-environment jsdom
import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  createStudioLiveSyncChannel,
  EMPTY_STUDIO_LIVE_CONTEXT,
  StudioLiveCollaborationContext,
  StudioLiveSyncChannelContext,
  useStudioLiveCollaboration,
  useStudioLivePresence,
} from "./studio-live-collaboration-context";
import { INITIAL_STUDIO_LIVE_SYNC_SNAPSHOT } from "./studio-live-sync-safety";

const syncing = { ...INITIAL_STUDIO_LIVE_SYNC_SNAPSHOT, phase: "syncing", pendingCount: 1 } as const;
const synced = { ...INITIAL_STUDIO_LIVE_SYNC_SNAPSHOT, phase: "synced", pendingCount: 0 } as const;

afterEach(cleanup);

function setup(channel: ReturnType<typeof createStudioLiveSyncChannel> | null) {
  const drawn = { toolbar: vi.fn(), status: vi.fn() };
  function Toolbar() { drawn.toolbar(); return <p>동료 {useStudioLivePresence().peers.length}</p>; }
  function Status() { drawn.status(); return <output>{useStudioLiveCollaboration().sync.phase}</output>; }
  const children = <><Toolbar /><Status /></>;
  const view = (value: typeof EMPTY_STUDIO_LIVE_CONTEXT) => (
    <StudioLiveSyncChannelContext.Provider value={channel}>
      <StudioLiveCollaborationContext.Provider value={value}>{children}</StudioLiveCollaborationContext.Provider>
    </StudioLiveSyncChannelContext.Provider>
  );
  return { drawn, view };
}

describe("실시간 협업 context를 읽는 두 길", () => {
  it("동기화 상태만 바뀌면 그것을 읽는 곳만 다시 그린다", () => {
    const channel = createStudioLiveSyncChannel();
    const value = { ...EMPTY_STUDIO_LIVE_CONTEXT, sync: synced };
    const { drawn, view } = setup(channel);
    channel.set({ value, sync: synced });
    render(view(value));
    const before = drawn.toolbar.mock.calls.length;
    act(() => channel.set({ value, sync: syncing }));
    expect(screen.getByRole("status").textContent).toBe("syncing");
    expect(drawn.toolbar).toHaveBeenCalledTimes(before);
  });

  it("내용이 같은 상태를 다시 받으면 아무것도 다시 그리지 않는다", () => {
    const channel = createStudioLiveSyncChannel();
    const value = { ...EMPTY_STUDIO_LIVE_CONTEXT, sync: synced };
    const { drawn, view } = setup(channel);
    channel.set({ value, sync: synced });
    render(view(value));
    const before = drawn.status.mock.calls.length;
    act(() => channel.set({ value, sync: { ...synced } }));
    expect(drawn.status).toHaveBeenCalledTimes(before);
  });

  it("다른 원고의 값에는 지난 원고의 동기화 상태를 섞지 않는다", () => {
    const channel = createStudioLiveSyncChannel();
    const previous = { ...EMPTY_STUDIO_LIVE_CONTEXT, sync: synced };
    const { view } = setup(channel);
    channel.set({ value: previous, sync: syncing });
    render(view({ ...EMPTY_STUDIO_LIVE_CONTEXT, sync: INITIAL_STUDIO_LIVE_SYNC_SNAPSHOT }));
    expect(screen.getByRole("status").textContent).toBe("initializing");
  });

  it("따로 전하는 길이 없으면 context에 실린 값을 그대로 쓴다", () => {
    const { view } = setup(null);
    render(view({ ...EMPTY_STUDIO_LIVE_CONTEXT, sync: syncing }));
    expect(screen.getByRole("status").textContent).toBe("syncing");
  });
});
