// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  EMPTY_STUDIO_LIVE_CONTEXT,
  StudioLiveCollaborationContext,
} from "./studio-live-collaboration-context";
import {
  setStudioLiveCursorFocus,
  setStudioLiveCursorTrails,
  setStudioLiveCursorVisibility,
} from "./studio-live-viewport-preferences";
import { StudioLiveCollaborationQuickControls } from "./StudioLiveCollaborationQuickControls";

import type { StudioLivePeer } from "./studio-live-collaboration-room";

const peer: StudioLivePeer = {
  sessionId: "peer-focus",
  displayName: "민호 · 이 탭",
  role: "editor",
  visibility: "active",
  pageId: "page-2",
  lastSeenAt: 1_000,
};

function renderControls(options: {
  followingSessionId?: string | null;
  onToggleFollow?: (sessionId: string) => void;
  onOpenTeam?: () => void;
} = {}) {
  return render(
    <StudioLiveCollaborationContext.Provider
      value={{
        ...EMPTY_STUDIO_LIVE_CONTEXT,
        availability: "ready",
        mode: "server",
        peers: [peer],
      }}
    >
      <StudioLiveCollaborationQuickControls
        followingSessionId={options.followingSessionId ?? null}
        onOpenTeam={options.onOpenTeam ?? (() => undefined)}
        onToggleFollow={options.onToggleFollow ?? (() => undefined)}
      />
    </StudioLiveCollaborationContext.Provider>,
  );
}

beforeEach(() => {
  window.localStorage.clear();
  setStudioLiveCursorFocus(null);
  setStudioLiveCursorVisibility("all");
  setStudioLiveCursorTrails(true);
});

afterEach(() => {
  cleanup();
  setStudioLiveCursorFocus(null);
  setStudioLiveCursorVisibility("all");
  setStudioLiveCursorTrails(true);
});

describe("StudioLiveCollaborationQuickControls", () => {
  it("stays off the canvas while working alone and returns when a peer joins", () => {
    const solo = (peers: StudioLivePeer[]) => (
      <StudioLiveCollaborationContext.Provider
        value={{ ...EMPTY_STUDIO_LIVE_CONTEXT, availability: "ready", mode: "server", peers }}
      >
        <StudioLiveCollaborationQuickControls
          followingSessionId={null}
          onOpenTeam={() => undefined}
          onToggleFollow={() => undefined}
        />
      </StudioLiveCollaborationContext.Provider>
    );
    const rendered = render(solo([]));
    expect(screen.queryByRole("button", { name: /실시간 협업 보기 설정/u })).toBeNull();
    rendered.rerender(solo([peer]));
    expect(screen.getByRole("button", { name: "모든 커서 및 실시간 협업 보기 설정" })).toBeTruthy();
  });

  it("drops its open panel and Escape listener when the last peer leaves", () => {
    const solo = (peers: StudioLivePeer[]) => (
      <StudioLiveCollaborationContext.Provider
        value={{ ...EMPTY_STUDIO_LIVE_CONTEXT, availability: "ready", mode: "server", peers }}
      >
        <StudioLiveCollaborationQuickControls
          followingSessionId={null}
          onOpenTeam={() => undefined}
          onToggleFollow={() => undefined}
        />
      </StudioLiveCollaborationContext.Provider>
    );
    const rendered = render(solo([peer]));
    fireEvent.click(screen.getByRole("button", { name: "모든 커서 및 실시간 협업 보기 설정" }));
    expect(screen.getByRole("dialog", { name: "실시간 협업 보기 설정" })).toBeTruthy();

    rendered.rerender(solo([]));
    expect(screen.queryByRole("button", { name: /실시간 협업 보기 설정/u })).toBeNull();
    expect(screen.queryByRole("dialog")).toBeNull();

    // 숨은 동안 누른 Escape는 다른 창의 닫기 처리로 그대로 넘어가야 한다.
    const escape = new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true });
    document.dispatchEvent(escape);
    expect(escape.defaultPrevented).toBe(false);

    // 동료가 다시 들어와도 사용자가 열지 않은 패널이 저절로 열려 있으면 안 된다.
    rendered.rerender(solo([peer]));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(
      screen
        .getByRole("button", { name: "모든 커서 및 실시간 협업 보기 설정" })
        .getAttribute("aria-expanded"),
    ).toBe("false");
  });

  it("switches between all, hidden, and trail-free local cursor views", () => {
    renderControls();

    const trigger = screen.getByRole("button", {
      name: "모든 커서 및 실시간 협업 보기 설정",
    });
    fireEvent.click(trigger);
    const panel = screen.getByRole("dialog", { name: "실시간 협업 보기 설정" });

    fireEvent.click(within(panel).getByRole("button", { name: "커서 숨김" }));
    expect(trigger.getAttribute("data-studio-live-cursor-visibility")).toBe("hidden");

    fireEvent.click(
      within(panel).getByRole("button", { name: /실시간 획 트레일/u }),
    );
    expect(
      within(panel)
        .getByRole("button", { name: /실시간 획 트레일/u })
        .getAttribute("aria-pressed"),
    ).toBe("false");
  });

  it("starts a focused follow session directly from the compact participant list", () => {
    const onToggleFollow = vi.fn();
    renderControls({ onToggleFollow });

    fireEvent.click(
      screen.getByRole("button", {
        name: "모든 커서 및 실시간 협업 보기 설정",
      }),
    );
    const panel = screen.getByRole("dialog", { name: "실시간 협업 보기 설정" });
    fireEvent.click(within(panel).getByRole("button", { name: /민호 · 이 탭/u }));

    expect(onToggleFollow).toHaveBeenCalledWith("peer-focus");
    expect(
      screen.getByRole("button", {
        name: "따라가기만 및 실시간 협업 보기 설정",
      }).getAttribute("data-studio-live-cursor-visibility"),
    ).toBe("followed");
  });

  it("closes the popover on Escape and restores focus to the trigger", () => {
    renderControls();

    const trigger = screen.getByRole("button", {
      name: "모든 커서 및 실시간 협업 보기 설정",
    });
    fireEvent.click(trigger);
    expect(screen.getByRole("dialog", { name: "실시간 협업 보기 설정" })).toBeTruthy();

    fireEvent.keyDown(document, { key: "Escape" });
    expect(screen.queryByRole("dialog", { name: "실시간 협업 보기 설정" })).toBeNull();
    expect(document.activeElement).toBe(trigger);
  });
});
