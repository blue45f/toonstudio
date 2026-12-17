// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { useRef, useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  EMPTY_STUDIO_LIVE_CONTEXT,
  StudioLiveCollaborationContext,
} from "./studio-live-collaboration-context";
import type { StudioLiveViewportState } from "./studio-live-collaboration-protocol";
import type { StudioLiveLock, StudioLivePeer, StudioLiveRoom } from "./studio-live-collaboration-room";
import type { StudioLiveDirectPort } from "./studio-live-direct-port";
import { StudioLivePresenceDockConnected } from "./StudioLiveCanvasOverlay";
import { StudioLiveLayerLockStrip } from "./StudioLiveLayerLockStrip";

afterEach(() => {
  vi.useRealTimers();
  cleanup();
});

function createMockRoom(overrides: Partial<Record<string, unknown>> = {}): StudioLiveRoom {
  return {
    workId: "work-1",
    ready: true,
    mode: "local",
    participant: { sessionId: "session-self", displayName: "지훈", role: "owner" },
    updatePresence: vi.fn(),
    subscribe: vi.fn(() => () => undefined),
    requestAttention: vi.fn(() => true),
    claimLockAsync: vi.fn(async (resource: string) => ({
      status: "acquired" as const,
      resource,
      requestId: "req-1",
      lock: {
        resource,
        claimId: "claim-1",
        owner: { sessionId: "session-self", displayName: "지훈", role: "owner" },
        leaseUntil: Date.now() + 15_000,
      },
    })),
    releaseLockAsync: vi.fn(async (resource: string) => ({
      status: "released" as const,
      resource,
      requestId: "req-2",
      claimId: "claim-1",
      released: true,
    })),
    subscribeAudioState: vi.fn(() => () => undefined),
    getVoiceMembers: vi.fn(() => []),
    getVoiceSelfState: vi.fn(() => null),
    ...overrides,
  } as unknown as StudioLiveRoom;
}

describe("StudioLiveViewportSync and StudioLiveLayerLockStrip", () => {
  it("publishes throttled (120ms) viewport coordinates via presence and directPort", () => {
    vi.useFakeTimers();
    vi.setSystemTime(10_000);

    const room = createMockRoom({ mode: "local" });
    const directSend = vi.fn(() => true);
    const directPort: StudioLiveDirectPort = {
      getPeers: () => [{ sessionId: "session-peer", displayName: "수아", role: "editor" }],
      send: directSend,
      subscribe: () => () => undefined,
    };

    function Harness({ zoom }: { readonly zoom: number }) {
      return (
        <StudioLiveCollaborationContext.Provider
          value={{
            ...EMPTY_STUDIO_LIVE_CONTEXT,
            room,
            availability: "ready",
            mode: "local",
            peers: [
              {
                sessionId: "session-peer",
                displayName: "수아",
                role: "editor",
                visibility: "active",
                pageId: "page-1",
                lastSeenAt: 10_000,
              },
            ],
          }}
        >
          <StudioLivePresenceDockConnected
            followingSessionId={null}
            activePageId="page-1"
            zoom={zoom}
            directPort={directPort}
            onOpenTeam={vi.fn()}
            onToggleFollow={vi.fn()}
            onFollowPage={vi.fn()}
          />
        </StudioLiveCollaborationContext.Provider>
      );
    }

    const { rerender } = render(<Harness zoom={1} />);
    expect(room.updatePresence).toHaveBeenCalledTimes(1);
    expect(directSend).toHaveBeenCalledTimes(1);

    rerender(<Harness zoom={1.2} />);
    rerender(<Harness zoom={1.5} />);
    // Within 120ms window: trailing call is debounced, not spammed immediately.
    expect(room.updatePresence).toHaveBeenCalledTimes(1);

    act(() => {
      vi.advanceTimersByTime(130);
    });
    expect(room.updatePresence).toHaveBeenCalledTimes(2);
    expect(room.updatePresence).toHaveBeenLastCalledWith({
      pageId: "page-1",
      viewport: { zoom: 1.5, scrollTop: 0, panX: 0, panY: 0 },
    });
    expect(directSend).toHaveBeenCalledTimes(2);
  });

  it("syncs page + zoom/scroll/pan during follow mode, pauses on manual scroll, and resumes on '다시 맞추기'", async () => {
    const room = createMockRoom({ mode: "local" });
    const onFollowPage = vi.fn();
    const appliedViewports: StudioLiveViewportState[] = [];

    function FollowHarness({ peer }: { readonly peer: StudioLivePeer }) {
      const viewportRef = useRef<HTMLDivElement | null>(null);
      const [zoom, setZoom] = useState(1);

      return (
        <StudioLiveCollaborationContext.Provider
          value={{
            ...EMPTY_STUDIO_LIVE_CONTEXT,
            room,
            availability: "ready",
            mode: "local",
            peers: [peer],
          }}
        >
          <div data-testid="canvas-scroll-viewport" ref={viewportRef} />
          <StudioLivePresenceDockConnected
            followingSessionId={peer.sessionId}
            activePageId="page-1"
            zoom={zoom}
            viewportRef={viewportRef}
            onOpenTeam={vi.fn()}
            onToggleFollow={vi.fn()}
            onFollowPage={onFollowPage}
            applyFollowViewport={(vp) => {
              appliedViewports.push(vp);
              setZoom(vp.zoom);
              if (viewportRef.current) {
                viewportRef.current.scrollTop = vp.scrollTop;
                viewportRef.current.scrollLeft = vp.panX;
              }
            }}
          />
        </StudioLiveCollaborationContext.Provider>
      );
    }

    const peer1: StudioLivePeer = {
      sessionId: "peer-leader",
      displayName: "민호",
      role: "editor",
      visibility: "active",
      pageId: "page-2",
      viewport: { zoom: 1.75, scrollTop: 320, panX: 48, panY: 320 },
      lastSeenAt: 10_000,
    };

    const { rerender } = render(<FollowHarness peer={peer1} />);

    await waitFor(() => {
      expect(onFollowPage).toHaveBeenCalledWith("page-2");
    });
    expect(appliedViewports.at(-1)).toEqual({ zoom: 1.75, scrollTop: 320, panX: 48, panY: 320 });
    const viewportEl = screen.getByTestId("canvas-scroll-viewport");
    expect(viewportEl.scrollTop).toBe(320);
    expect(viewportEl.scrollLeft).toBe(48);

    // Wait until programmatic scroll guard clears (~95ms), then simulate user wheel/scroll.
    await new Promise((resolve) => setTimeout(resolve, 110));
    fireEvent.scroll(viewportEl);

    await waitFor(() => {
      expect(screen.getByText(/수동 조작으로 따라가기 일시정지 · 다시 맞추기/u)).toBeTruthy();
    });

    // While paused, peer updates do not overwrite local viewport.
    const countWhilePaused = appliedViewports.length;
    rerender(
      <FollowHarness
        peer={{
          ...peer1,
          viewport: { zoom: 2.25, scrollTop: 640, panX: 90, panY: 640 },
        }}
      />,
    );
    expect(appliedViewports).toHaveLength(countWhilePaused);

    // Clicking "다시 맞추기" clears pause and catches up immediately.
    fireEvent.click(screen.getByText(/수동 조작으로 따라가기 일시정지 · 다시 맞추기/u));
    await waitFor(() => {
      expect(appliedViewports.at(-1)).toEqual({ zoom: 2.25, scrollTop: 640, panX: 90, panY: 640 });
    });
    expect(screen.queryByText(/수동 조작으로 따라가기 일시정지 · 다시 맞추기/u)).toBeNull();
  });

  it("claims/releases layer lock and triggers attention ping from StudioLiveLayerLockStrip", async () => {
    const room = createMockRoom();
    const selfLock: StudioLiveLock = {
      resource: "layer:page-1:el-bg",
      claimId: "claim-1",
      owner: room.participant,
      leaseUntil: Date.now() + 15_000,
    };

    const { rerender } = render(
      <StudioLiveLayerLockStrip room={room} locks={[]} activePageId="page-1" activeLayerId="el-bg" />,
    );

    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /레이어 잠금/u }));
    });
    expect(room.claimLockAsync).toHaveBeenCalledWith("layer:page-1:el-bg");

    rerender(
      <StudioLiveLayerLockStrip
        room={room}
        locks={[selfLock]}
        activePageId="page-1"
        activeLayerId="el-bg"
      />,
    );
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /레이어 잠금 중/u }));
    });
    expect(room.releaseLockAsync).toHaveBeenCalledWith("layer:page-1:el-bg");

    fireEvent.click(screen.getByRole("button", { name: /주목 핑/u }));
    expect(room.requestAttention).toHaveBeenCalledTimes(1);
    expect(screen.getByText("주목 전달됨")).toBeTruthy();
  });
});
