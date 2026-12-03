// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { defaultStudioAppSettings, normalizeStudioAppSettings } from "../studio-app-settings";
import { StudioAppSettingsPanel } from "../StudioAppSettingsPanel";

import type { StudioAppSettings, StudioAppSettingsTab } from "../studio-app-settings";

import { useI18n } from "@/shared/lib/i18n";

function mount(tab: StudioAppSettingsTab, settings: StudioAppSettings = defaultStudioAppSettings()) {
  const onChange = vi.fn();
  render(
    <StudioAppSettingsPanel
      open
      settings={settings}
      initialTab={tab}
      onClose={() => undefined}
      onChange={onChange}
      onResetAll={() => undefined}
    />,
  );
  return { onChange, dialog: screen.getByRole("dialog") };
}

describe("입력 설정 화면(터치·마우스 휠)", () => {
  beforeEach(() => useI18n.getState().setLang("ko"));
  afterEach(() => {
    cleanup();
    useI18n.getState().setLang("ko");
  });

  it("세 손가락 톡을 고르면 설정이 그 값으로 바뀌고, 요약 문구가 실제 설정을 따른다", () => {
    const legacy = normalizeStudioAppSettings({ touch: { twoFinger: "pan-zoom", threeFinger: "undo" } });
    const { onChange, dialog } = mount("touch", legacy);
    const summary = dialog.querySelector("[data-studio-touch-gesture-summary]");
    expect(summary?.textContent).toContain("세 손가락으로 톡 치면 되돌려요.");
    // 1판 사용자가 그리기 도구에서 쓰던 두 손가락 톡 되돌리기도 요약에 그대로 나온다.
    expect(summary?.textContent).toContain("두 손가락으로 톡 치면 되돌려요.");
    fireEvent.click(within(dialog).getByRole("button", { name: "다시 하기" }));
    expect(onChange).toHaveBeenCalledWith(expect.objectContaining({
      touch: expect.objectContaining({ threeFinger: "redo", twoFinger: "pan-zoom", twoFingerTap: "undo" }),
    }));
  });

  it("영어 화면의 손가락·휠 설정에는 한글이 남지 않는다", () => {
    useI18n.getState().setLang("en");
    const touch = mount("touch").dialog;
    for (const label of ["Two-finger drag", "Two-finger tap", "Three-finger tap", "Redo", "Full-screen canvas"]) {
      expect(within(touch).getAllByText(label).length).toBeGreaterThan(0);
    }
    const summary = touch.querySelector("[data-studio-touch-gesture-summary]");
    expect(summary?.textContent).toContain("Tap with three fingers to redo.");
    expect(summary?.textContent).not.toMatch(/[가-힣]/u);
    cleanup();
    const mouse = mount("mouse").dialog;
    expect(within(mouse).getByText("Wheel scrolls up and down (hold ⌘/Ctrl to zoom). Shift+wheel scrolls sideways.")).toBeTruthy();
  });
});
