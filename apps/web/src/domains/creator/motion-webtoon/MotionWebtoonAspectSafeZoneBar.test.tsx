// @vitest-environment jsdom

import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useI18n } from "@/shared/lib/i18n";

import {
  MotionWebtoonAspectSafeZoneBar,
  MotionWebtoonSafeZoneOverlay,
} from "./MotionWebtoonAspectSafeZoneBar";

describe("MotionWebtoonAspectSafeZoneBar & MotionWebtoonSafeZoneOverlay", () => {
  beforeEach(() => {
    useI18n.setState({ lang: "ko" });
  });

  afterEach(() => {
    cleanup();
    useI18n.setState({ lang: "ko" });
  });

  it("9:16·3:4·1:1 프리셋 전환과 세이프존 가이드 토글을 처리하고 영어 모드에서 한글이 남지 않는다", () => {
    const onAspectChange = vi.fn();
    const onSafeZoneChange = vi.fn();

    const { rerender } = render(
      <div>
        <MotionWebtoonAspectSafeZoneBar
          aspectRatio="9:16"
          onAspectRatioChange={onAspectChange}
          showSafeZone={true}
          onShowSafeZoneChange={onSafeZoneChange}
        />
        <MotionWebtoonSafeZoneOverlay aspectRatio="9:16" />
      </div>,
    );

    expect(screen.getByTestId("mw-aspect-active-resolution").textContent).toBe("720×1280");
    expect(screen.getByTestId("mw-aspect-preset-9x16").getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByTestId("mw-player-safezone-overlay").textContent).toContain("우측 버튼 15%");
    expect(screen.getByTestId("mw-player-safezone-inner-box").textContent).toContain(
      "SAFE 9:16 · 720×1280",
    );

    fireEvent.click(screen.getByTestId("mw-aspect-preset-1x1"));
    expect(onAspectChange).toHaveBeenCalledWith("1:1");

    fireEvent.click(screen.getByTestId("mw-safezone-guide-toggle"));
    expect(onSafeZoneChange).toHaveBeenCalledWith(false);

    act(() => {
      useI18n.setState({ lang: "en" });
    });
    rerender(
      <div>
        <MotionWebtoonAspectSafeZoneBar
          aspectRatio="1:1"
          onAspectRatioChange={onAspectChange}
          showSafeZone={true}
          onShowSafeZoneChange={onSafeZoneChange}
        />
        <MotionWebtoonSafeZoneOverlay aspectRatio="1:1" />
      </div>,
    );

    expect(screen.getByTestId("mw-aspect-safezone-bar").textContent).not.toMatch(/[가-힣]/u);
    expect(screen.getByTestId("mw-player-safezone-overlay").textContent).not.toMatch(/[가-힣]/u);
  });
});
