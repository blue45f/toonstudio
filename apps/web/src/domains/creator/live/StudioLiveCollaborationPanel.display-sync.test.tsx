// @vitest-environment jsdom

import { act, cleanup, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { StudioLiveCollaborationPanelView } from "./StudioLiveCollaborationPanel";
import type { StudioLiveSyncSnapshot } from "./studio-live-sync-safety";

const noop = () => undefined;

function syncSnapshot(
  overrides: Partial<StudioLiveSyncSnapshot> = {}
): StudioLiveSyncSnapshot {
  return {
    phase: "synced",
    pendingCount: 0,
    persistenceDurability: "durable",
    transportReady: true,
    operationSyncReady: true,
    lastAckAt: 1_000_000,
    lastAckServerSequence: "18",
    editsDurablyProtected: true,
    message: "팀 원고가 실시간으로 동기화돼요.",
    mode: "server",
    ...overrides,
  };
}

function renderPanel(sync: StudioLiveSyncSnapshot) {
  return (
    <StudioLiveCollaborationPanelView
      availability="ready"
      mode="server"
      peers={[]}
      chatMessages={[]}
      canChat={true}
      chatDraft=""
      chatNotice={null}
      screenState={{ localSharing: false, shares: [], watching: null, pendingRequests: [], viewers: [] }}
      screenSupported={true}
      screenReady={true}
      screenNetworkMode="direct"
      serverAvailable={true}
      localFallbackAllowed={false}
      usingLocalFallback={false}
      busyAction={null}
      error={null}
      onApproveRequest={noop}
      onChatDraftChange={noop}
      onChatSubmit={noop}
      onRejectRequest={noop}
      onStartShare={noop}
      onStopShare={noop}
      onRetryServer={noop}
      onUseLocalFallback={noop}
      onExportRecovery={noop}
      onReloadAuthoritative={noop}
      onStopViewer={noop}
      onWatchShare={noop}
      onStopWatching={noop}
      syncSnapshot={sync}
    />
  );
}

describe("StudioLiveCollaborationPanel sync detail display stabilization", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-09-10T12:00:00.000Z"));
  });

  afterEach(() => {
    cleanup();
    vi.useRealTimers();
  });

  it("keeps sync detail rows aligned with displaySyncSnapshot during brief transient delays", () => {
    const view = render(renderPanel(syncSnapshot()));
    expect(
      view.container.querySelector("[data-studio-sync-safety-detail]")?.getAttribute("data-studio-sync-safety-detail")
    ).toBe("synced");

    view.rerender(
      renderPanel(
        syncSnapshot({
          phase: "retrying",
          transportReady: false,
          persistenceDurability: "checking",
          pendingCount: 3,
          lastAckAt: null,
        })
      )
    );

    const detail = view.container.querySelector("[data-studio-sync-safety-detail]");
    expect(detail?.getAttribute("data-studio-sync-safety-detail")).toBe("synced");
    expect(detail?.textContent).toContain("연결됨");
    expect(detail?.textContent).not.toContain("아직 서버 승인을 기다리는 변경");

    act(() => vi.advanceTimersByTime(450));
    const settled = view.container.querySelector("[data-studio-sync-safety-detail]");
    expect(settled?.getAttribute("data-studio-sync-safety-detail")).toBe("retrying");
    expect(settled?.textContent).toContain("연결 대기");
    expect(settled?.textContent).toContain("아직 서버 승인을 기다리는 변경 3개");
  });
});
