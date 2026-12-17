// @vitest-environment jsdom

import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { StudioLiveCollaborationContextValue } from "./studio-live-collaboration-context";
import type { StudioLivePeer } from "./studio-live-collaboration-room";

const BODY_CHUNK = "StudioLiveCollaborationQuickControls";
/** 지연 컴포넌트가 처음 그려질 때 로더가 동기적으로 불리므로, 요청 시점을 바로 잡는다. */
const requestedChunks: string[] = [];

const peer: StudioLivePeer = {
  sessionId: "peer-focus",
  displayName: "민호 · 이 탭",
  role: "editor",
  visibility: "active",
  pageId: "page-2",
  lastSeenAt: 1_000,
};

beforeEach(() => {
  vi.resetModules();
  window.localStorage.clear();
  requestedChunks.length = 0;
  vi.doMock("@/shared/lib/lazy-retry", async (importOriginal) => {
    const actual = await importOriginal<typeof import("@/shared/lib/lazy-retry")>();
    const lazyRetry: typeof actual.lazyRetry = (load, chunkId) =>
      actual.lazyRetry(() => {
        requestedChunks.push(chunkId);
        return load();
      }, chunkId);
    return { ...actual, lazyRetry };
  });
});

afterEach(() => {
  cleanup();
  vi.doUnmock("@/shared/lib/lazy-retry");
});

/** 테스트마다 모듈을 새로 읽어, 앞 테스트에서 받아 둔 청크가 다음 테스트로 넘어가지 않게 한다. */
async function loadGate() {
  const context = await import("./studio-live-collaboration-context");
  const preferences = await import("./studio-live-viewport-preferences");
  const { StudioLiveCollaborationQuickControlsGate } = await import("./StudioLiveCollaborationQuickControlsGate");
  function gate(value: Partial<StudioLiveCollaborationContextValue>, followingSessionId: string | null = null) {
    return (
      <context.StudioLiveCollaborationContext.Provider value={{ ...context.EMPTY_STUDIO_LIVE_CONTEXT, ...value }}>
        <StudioLiveCollaborationQuickControlsGate
          followingSessionId={followingSessionId}
          onOpenTeam={() => undefined}
          onToggleFollow={() => undefined}
        />
      </context.StudioLiveCollaborationContext.Provider>
    );
  }
  return { gate, preferences };
}

describe("StudioLiveCollaborationQuickControlsGate", () => {
  it("혼자 작업할 때는 빠른 협업 조작 청크를 받지 않고 아무것도 그리지 않는다", async () => {
    const { gate } = await loadGate();
    const { container } = render(gate({ availability: "ready", mode: "server", peers: [] }));
    expect(container.innerHTML).toBe("");
    expect(requestedChunks).not.toContain(BODY_CHUNK);
  });

  it("동료가 들어오면 청크를 한 번 받아 본문 조작을 그린다", async () => {
    const { gate } = await loadGate();
    const rendered = render(gate({ availability: "ready", mode: "server", peers: [] }));
    expect(requestedChunks).not.toContain(BODY_CHUNK);
    rendered.rerender(gate({ availability: "ready", mode: "server", peers: [peer] }));
    expect(await screen.findByRole("button", { name: "모든 커서 및 실시간 협업 보기 설정" })).toBeTruthy();
    expect(requestedChunks.filter((chunkId) => chunkId === BODY_CHUNK)).toHaveLength(1);
  });

  it("협업을 쓸 수 없는 환경에서는 동료가 있어도 청크를 받지 않는다", async () => {
    const { gate } = await loadGate();
    const { container } = render(gate({ availability: "unsupported", mode: "server", peers: [peer] }));
    expect(container.innerHTML).toBe("");
    expect(requestedChunks).not.toContain(BODY_CHUNK);
  });

  it("청크 없이도 따라가는 동료를 커서 집중에 맞춘다", async () => {
    const { gate, preferences } = await loadGate();
    const rendered = render(gate({ availability: "ready", mode: "server", peers: [] }, "peer-focus"));
    expect(preferences.getStudioLiveViewportPreferencesSnapshot().focusedSessionId).toBe("peer-focus");
    rendered.rerender(gate({ availability: "ready", mode: "server", peers: [] }, null));
    expect(preferences.getStudioLiveViewportPreferencesSnapshot().focusedSessionId).toBeNull();
    expect(requestedChunks).not.toContain(BODY_CHUNK);
  });
});
