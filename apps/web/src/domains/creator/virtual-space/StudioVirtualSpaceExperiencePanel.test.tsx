// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_STUDIO_VIRTUAL_EXPERIENCE } from "./studio-virtual-space-experience-preference";
import { StudioVirtualSpaceExperiencePanel } from "./StudioVirtualSpaceExperiencePanel";

afterEach(cleanup);

describe("StudioVirtualSpaceExperiencePanel", () => {
  it("changes bounded play preferences and exposes local-only runtime health", () => {
    const onChange = vi.fn();
    const onCapture = vi.fn();
    render(<StudioVirtualSpaceExperiencePanel value={DEFAULT_STUDIO_VIRTUAL_EXPERIENCE}
      metrics={{ fps: 57, frameTimeMs: 17.5, qualityTier: "high", peerCount: 2, visiblePeerCount: 2, npcCount: 8, visibleNpcCount: 6, routeWaypoints: 0, failedTextures: 0, updatedAt: 1 }}
      onChange={onChange} onCapture={onCapture} />);
    fireEvent.click(screen.getByRole("button", { name: "탭 이동" }));
    expect(onChange).toHaveBeenCalledWith(expect.objectContaining({ controlMode: "tap" }));
    expect(screen.getByText(/57\.0 FPS/u)).toBeTruthy();
    expect(screen.getByText(/닉네임, 채팅, 문서 내용/u)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "현재 월드 PNG 저장" }));
    expect(onCapture).toHaveBeenCalledOnce();
  });

  it("office2d 스테이지에서는 3D 전용 5개 옵션을 숨기고 2D 실동작 옵션·FPS·PNG 저장만 표시한다", () => {
    const onChange = vi.fn();
    const onCapture = vi.fn();
    render(
      <StudioVirtualSpaceExperiencePanel
        stageKind="office2d"
        value={DEFAULT_STUDIO_VIRTUAL_EXPERIENCE}
        metrics={{ fps: 59.5, frameTimeMs: 16.8, qualityTier: "high", peerCount: 1, visiblePeerCount: 1, npcCount: 4, visibleNpcCount: 4, routeWaypoints: 0, failedTextures: 0, updatedAt: 2 }}
        onChange={onChange}
        onCapture={onCapture}
      />,
    );

    expect(screen.queryByText("PLAY & ACCESS")).toBeNull();
    expect(screen.queryByText("그래픽 품질")).toBeNull();
    expect(screen.queryByRole("button", { name: "시네마틱" })).toBeNull();
    expect(screen.queryByRole("button", { name: "거리 자동" })).toBeNull();
    expect(screen.queryByText("환경 효과")).toBeNull();
    expect(screen.queryByLabelText("근처 상호작용 링 표시")).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "왼손" }));
    expect(onChange).toHaveBeenLastCalledWith(expect.objectContaining({ handedness: "left" }));
    fireEvent.click(screen.getByRole("button", { name: "크게" }));
    expect(onChange).toHaveBeenLastCalledWith(expect.objectContaining({ dialogueScale: "large" }));
    fireEvent.click(screen.getByLabelText("버튼으로 답변 읽기 허용"));
    expect(onChange).toHaveBeenLastCalledWith(expect.objectContaining({ ttsEnabled: !DEFAULT_STUDIO_VIRTUAL_EXPERIENCE.ttsEnabled }));
    expect(screen.getByText(/59\.5 FPS/u)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "현재 월드 PNG 저장" }));
    expect(onCapture).toHaveBeenCalledOnce();
  });

  it("마우스 중심 데스크톱(pointer: fine)에서는 모바일 조작 조이스틱 설정을 접이식 공개로 접어 둔다", () => {
    const originalMatchMedia = window.matchMedia;
    Object.defineProperty(window, "matchMedia", {
      writable: true,
      configurable: true,
      value: vi.fn((query: string) => ({
        matches: query === "(pointer: fine)",
        media: query,
        onchange: null,
        addListener: vi.fn(),
        removeListener: vi.fn(),
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
        dispatchEvent: vi.fn(),
      })),
    });
    try {
      render(
        <StudioVirtualSpaceExperiencePanel
          stageKind="office2d"
          value={DEFAULT_STUDIO_VIRTUAL_EXPERIENCE}
          onChange={vi.fn()}
        />,
      );
      const disclosure = screen.getByTestId("space-experience-mobile-controls-disclosure");
      expect(disclosure.tagName).toBe("DETAILS");
      expect(disclosure.hasAttribute("open")).toBe(false);
    } finally {
      Object.defineProperty(window, "matchMedia", {
        writable: true,
        configurable: true,
        value: originalMatchMedia,
      });
    }
  });
});
