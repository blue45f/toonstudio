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
    for (const label of ["Two-finger drag", "Two-finger tap", "Three-finger tap", "Redo", "Canvas only"]) {
      expect(within(touch).getAllByText(label).length).toBeGreaterThan(0);
    }
    const summary = touch.querySelector("[data-studio-touch-gesture-summary]");
    expect(summary?.textContent).toContain("Tap with three fingers to redo.");
    expect(summary?.textContent).not.toMatch(/[가-힣]/u);
    cleanup();
    const mouse = mount("mouse").dialog;
    expect(within(mouse).getByText("Wheel scrolls up and down (hold ⌘/Ctrl to zoom). Shift+wheel scrolls sideways.")).toBeTruthy();
  });

  it("탭을 바꾸면 앞 탭에서 내려 둔 자리가 아니라 맨 위부터 보인다", () => {
    const { dialog } = mount("other");
    const body = () => within(dialog).getByRole("navigation").nextElementSibling as HTMLElement;
    body().scrollTop = 400;
    fireEvent.click(within(dialog).getByRole("button", { name: "단축키" }));
    expect(body().textContent).toContain("도구 키를 누르고 있으면");
    expect(body().scrollTop).toBe(0);
  });

  it("도구 키를 누르는 동안만 쓰기는 기타 탭에서 끄고, 단축키 탭이 그곳을 알려 준다", () => {
    const row = (dialog: HTMLElement, label: string) => within(dialog).getByText(label).closest<HTMLElement>("div.flex")!;
    const { onChange, dialog } = mount("other");
    fireEvent.click(within(row(dialog, "도구 키를 누르는 동안만 쓰기")).getByRole("button"));
    expect(onChange).toHaveBeenCalledWith(expect.objectContaining({ other: expect.objectContaining({ holdToolKeys: false }) }));
    cleanup();
    expect(within(mount("shortcuts").dialog).getByText(/떼면 쓰던 도구로 돌아와요\. ‘기타’ 탭에서 끌 수 있어요/u)).toBeTruthy();
    cleanup();
    useI18n.getState().setLang("en");
    expect(row(mount("other").dialog, "Use a tool while its key is held").textContent).not.toMatch(/[가-힣]/u);
    cleanup();
    expect(within(mount("shortcuts").dialog).getByText(/You can turn this off in the Other tab\./u).textContent).not.toMatch(/[가-힣]/u);
  });
});
