// @vitest-environment jsdom
import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { StudioVirtualSpaceEngineBridge } from "../studio-virtual-space-engine-bridge";
import { useVirtualSpaceOverlays } from "./use-virtual-space-overlays";

afterEach(cleanup);

function setup() {
  const engineBridge = {
    focusWorld: vi.fn(),
    clearMovement: vi.fn(),
    userZoom: { apply: vi.fn() },
    cameraPan: { recenter: vi.fn() },
  } as unknown as StudioVirtualSpaceEngineBridge;
  return renderHook(() => useVirtualSpaceOverlays({
    search: "",
    personal: false,
    desktop: true,
    worldReady: false,
    entryJustConfirmed: false,
    engineBridge,
    chatOpen: false,
    setChatOpen: vi.fn(),
    pendingInteraction: null,
    closePendingInteraction: vi.fn(),
    dialogueNpc: null,
    closeDialogue: vi.fn(),
    emote: vi.fn(),
    zoomAvailable: false,
    onDeskShortcut: vi.fn(),
    onToggleQuietMode: vi.fn(),
  }));
}

describe("useVirtualSpaceOverlays", () => {
  it("미니맵은 접힌 상태로 시작하고 펼칠 수 있다", () => {
    const { result } = setup();
    expect(result.current.minimapExpanded).toBe(false);
    act(() => {
      result.current.setMinimapExpanded(true);
    });
    expect(result.current.minimapExpanded).toBe(true);
  });
});
