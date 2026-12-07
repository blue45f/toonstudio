// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useI18n } from "@/shared/lib/i18n";

import { studioVirtualCampusManifest } from "../studio-virtual-space-campus-world";
import { StudioVirtualSpaceEngineBridge } from "../studio-virtual-space-engine-bridge";
import type { StudioVirtualSpaceSnapshot } from "../studio-virtual-space-presence-protocol";
import { StudioVirtualSpaceThreeCanvas } from "./StudioVirtualSpaceThreeCanvas";
import * as runtimeHostModule from "./studio-virtual-space-three-runtime-host";
import { DEFAULT_VIRTUAL_THREE_THEME } from "./themes/virtual-three-theme-catalog";

const CAMPUS_MANIFEST = studioVirtualCampusManifest(false);

function createSnapshot(): StudioVirtualSpaceSnapshot {
  return {
    self: {
      x: 240,
      y: 260,
      zoneId: CAMPUS_MANIFEST.rooms[0]?.id ?? "hq-lobby",
      facing: "down",
      activity: "available",
      moving: false,
      avatarIndex: 0,
    },
    peers: [],
    nearbyPeers: [],
    selfReaction: null,
    peerReactions: [],
    chatMessages: [],
    chatBubbles: [],
    selfChatBubble: null,
    peerTyping: [],
    peerImpacts: [],
    objectStates: [],
    peerFixtures: [],
    direct: false,
  };
}

const INITIAL_LANG = useI18n.getState().lang;

beforeEach(() => {
  useI18n.setState({ lang: "ko" });
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  useI18n.setState({ lang: INITIAL_LANG });
});

describe("StudioVirtualSpaceThreeCanvas ↔ VirtualThreeThemePicker 통합 연결", () => {
  it("외부 커스터마이즈 핸들러가 없을 때 HUD 버튼으로 VirtualThreeThemePicker 드로어를 열고 테마를 미리보기·저장·닫기한다", () => {
    const selectedThemes: string[] = [];
    const previewEvents: Array<{ id: string; status: string }> = [];

    vi.spyOn(runtimeHostModule, "mountStudioThreeStageRuntime").mockImplementation(({ getLatest }) => ({
      applyLighting: vi.fn(),
      applyDynamicLighting: vi.fn(),
      resetCamera: vi.fn(),
      triggerOverlayTarget: vi.fn(),
      reloadActorVrm: vi.fn(),
      selectTheme: (nextTheme) => {
        selectedThemes.push(nextTheme.id);
        getLatest().callbacks.onThemePreviewChange?.(nextTheme.id, { status: "ready" });
      },
      syncDecorations: vi.fn(),
      capturePhoto: vi.fn(),
      dispose: vi.fn(),
    }));

    const bridge = new StudioVirtualSpaceEngineBridge();
    render(
      <StudioVirtualSpaceThreeCanvas
        manifest={CAMPUS_MANIFEST}
        snapshot={createSnapshot()}
        bridge={bridge}
        theme={DEFAULT_VIRTUAL_THREE_THEME}
        onThemePreviewChange={(id, preview) => previewEvents.push({ id, status: preview.status })}
        onLocalState={() => undefined}
        onInteract={() => undefined}
      />,
    );

    expect(screen.queryByTestId("three-theme-picker-drawer")).toBeNull();
    fireEvent.click(screen.getByTestId("three-open-customize-btn"));

    const drawer = screen.getByTestId("three-theme-picker-drawer");
    expect(drawer).toBeTruthy();

    fireEvent.click(screen.getByTestId("three-theme-option-hero-bg-kr-atelier-cafe-interior"));
    expect(selectedThemes).toContain("hero-bg-kr-atelier-cafe-interior");
    expect(previewEvents.some((ev) => ev.id === "hero-bg-kr-atelier-cafe-interior" && ev.status === "ready")).toBe(true);

    fireEvent.click(screen.getByTestId("three-theme-picker-close-btn"));
    expect(screen.queryByTestId("three-theme-picker-drawer")).toBeNull();
  });
});
