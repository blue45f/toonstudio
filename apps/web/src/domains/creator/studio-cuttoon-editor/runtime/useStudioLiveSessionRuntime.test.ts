// @vitest-environment jsdom
import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { StudioLiveRoom } from "../../live/studio-live-collaboration-room";

interface RecordedAdapter {
  readonly calls: string[];
  readonly instance: {
    getSnapshot: () => readonly never[];
    getEligiblePreviewKeys: () => readonly string[];
    subscribe: (listener: () => void) => () => void;
    setRoom: (room: StudioLiveRoom | null) => void;
    setActivePage: (pageId: string | null) => void;
    setAuthoritativeElementIds: (pageId: string | null, elementIds: Iterable<string>) => boolean;
    markAuthoritativeProjection: (pageId: string, gestureId: string) => boolean;
    setCoalesceListenerNotifications: (enabled: boolean) => void;
    flushPendingNotifications: () => void;
    reconcileAfterVisibilityResume: () => void;
    dispose: () => void;
  };
}

function createFakeRoom(label: string): StudioLiveRoom {
  return {
    label,
    subscribe: () => () => undefined,
    getPeers: () => [],
  } as unknown as StudioLiveRoom;
}

async function setupLazyRuntime() {
  vi.resetModules();
  const createdAdapters: RecordedAdapter[] = [];
  let resolveModule!: (mod: { StudioLiveGesturePreviewRoomAdapter: unknown }) => void;
  const modulePromise = new Promise<{ StudioLiveGesturePreviewRoomAdapter: unknown }>((resolve) => {
    resolveModule = resolve;
  });

  class FakeAdapter {
    readonly calls: string[] = [];
    constructor(options: { pageId?: string | null } = {}) {
      this.calls.push(`ctor:${String(options.pageId ?? null)}`);
      createdAdapters.push({ calls: this.calls, instance: this });
    }
    getSnapshot = () => [] as const;
    getEligiblePreviewKeys = () => [] as const;
    subscribe = () => () => undefined;
    setRoom = (room: StudioLiveRoom | null) => {
      this.calls.push(`setRoom:${room ? (room as unknown as { label: string }).label : "null"}`);
    };
    setActivePage = (pageId: string | null) => {
      this.calls.push(`setActivePage:${String(pageId)}`);
    };
    setAuthoritativeElementIds = (pageId: string | null, elementIds: Iterable<string>) => {
      this.calls.push(`setAuthoritativeElementIds:${String(pageId)}:[${[...elementIds].join(",")}]`);
      return true;
    };
    markAuthoritativeProjection = (pageId: string, gestureId: string) => {
      this.calls.push(`markAuthoritativeProjection:${pageId}:${gestureId}`);
      return true;
    };
    setCoalesceListenerNotifications = (enabled: boolean) => {
      this.calls.push(`setCoalesce:${String(enabled)}`);
    };
    flushPendingNotifications = () => {
      this.calls.push("flushPendingNotifications");
    };
    reconcileAfterVisibilityResume = () => {
      this.calls.push("reconcileAfterVisibilityResume");
    };
    dispose = () => {
      this.calls.push("dispose");
    };
  }

  vi.doMock("../../live/studio-live-gesture-preview-room-adapter", () => modulePromise);
  const { useStudioLiveSessionRuntime } = await import("./useStudioLiveSessionRuntime");
  const hook = renderHook(() => useStudioLiveSessionRuntime());
  const resolveLoad = async () => {
    await act(async () => {
      resolveModule({ StudioLiveGesturePreviewRoomAdapter: FakeAdapter });
      await modulePromise;
      await Promise.resolve();
      await Promise.resolve();
    });
  };
  return {
    adapter: hook.result.current.studioLiveGesturePreviewAdapter,
    createdAdapters,
    resolveLoad,
  };
}

afterEach(() => {
  cleanup();
  vi.doUnmock("../../live/studio-live-gesture-preview-room-adapter");
});

describe("useStudioLiveSessionRuntime lazy gesture preview adapter", () => {
  it("does not spoof setAuthoritativeElementIds before load and flushes queued actions in order after room setup", async () => {
    const { adapter, createdAdapters, resolveLoad } = await setupLazyRuntime();
    const room = createFakeRoom("room-a");

    adapter.setActivePage("page-a");
    expect(adapter.setAuthoritativeElementIds("page-a", ["el-1", "el-2"])).toBe(false);
    adapter.setRoom(room);
    expect(adapter.markAuthoritativeProjection("page-a", "g-1")).toBe(false);
    adapter.reconcileAfterVisibilityResume();
    expect(adapter.markAuthoritativeProjection("page-a", "g-2")).toBe(false);

    await resolveLoad();

    expect(createdAdapters).toHaveLength(1);
    expect(createdAdapters[0]!.calls).toEqual([
      "ctor:page-a",
      "setActivePage:page-a",
      "setAuthoritativeElementIds:page-a:[el-1,el-2]",
      "setRoom:room-a",
      "markAuthoritativeProjection:page-a:g-1",
      "reconcileAfterVisibilityResume",
      "markAuthoritativeProjection:page-a:g-2",
    ]);

    // Once loaded, same-page setActivePage is forwarded instead of dropped by the proxy.
    adapter.setActivePage("page-a");
    expect(createdAdapters[0]!.calls.at(-1)).toBe("setActivePage:page-a");
    expect(adapter.setAuthoritativeElementIds("page-a", ["el-3"])).toBe(true);
    adapter.dispose();
  });

  it("drops queued post-room actions when setRoom(null) resets the pending room before load finishes", async () => {
    const { adapter, createdAdapters, resolveLoad } = await setupLazyRuntime();
    adapter.setActivePage("page-a");
    adapter.setRoom(createFakeRoom("room-1"));
    adapter.markAuthoritativeProjection("page-a", "stale-gesture");
    adapter.reconcileAfterVisibilityResume();
    adapter.setRoom(null);
    adapter.setRoom(createFakeRoom("room-2"));

    await resolveLoad();

    expect(createdAdapters).toHaveLength(1);
    expect(createdAdapters[0]!.calls).toEqual([
      "ctor:page-a",
      "setActivePage:page-a",
      "setRoom:room-2",
    ]);
    adapter.dispose();
  });
});
