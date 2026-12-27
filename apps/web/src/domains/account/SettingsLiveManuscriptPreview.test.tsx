// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { SettingsLookPanel } from "./SettingsLookPanel";

import { useI18n } from "@/shared/lib/i18n-core";
import { useTheme } from "@/shared/lib/theme";

beforeEach(() => {
  window.localStorage.clear();
  useTheme.getState().setPreference("dark");
  useI18n.getState().setLang("ko");
});

afterEach(cleanup);

describe("SettingsLiveManuscriptPreview", () => {
  it("테마·움직임·대비 선택이 미니 원고 미리보기에 즉시 반영되고 이전 테마로 복원할 수 있다", () => {
    const onSaved = vi.fn();
    const { container } = render(<SettingsLookPanel onSaved={onSaved} />);

    const preview = screen.getByTestId("settings-live-manuscript-preview");
    expect(preview.getAttribute("data-appearance-preview")).toBe("dark");
    expect(preview.getAttribute("data-preview-contrast")).toBe("standard");

    // 페이퍼 테마 선택 → 밝은 종이 미리보기 즉시 반영
    fireEvent.click(screen.getByRole("radio", { name: "페이퍼" }));
    expect(preview.getAttribute("data-appearance-preview")).toBe("light");
    expect(preview.getAttribute("data-preview-mode")).toBe("light");
    expect(preview.textContent).toContain("밝은 종이");

    // 움직임 전환 → 톤 카드 상태 즉시 반영
    fireEvent.click(screen.getByRole("radio", { name: "화려하게" }));
    expect(preview.textContent).toContain("화려하게");

    // 미리보기 글자 크기 전환 (미리보기 전용임을 안내)
    const sizeGroup = screen.getByRole("group", { name: "미리보기 글자 크기" });
    const largeBtn = within(sizeGroup).getByRole("button", { name: "크게" });
    expect(largeBtn.className).toContain("min-h-11");
    fireEvent.click(largeBtn);
    expect(largeBtn.getAttribute("aria-pressed")).toBe("true");
    expect(preview.getAttribute("data-preview-text-size")).toBe("large");
    expect(preview.textContent).toContain("미리보기 전용");

    // 선 대비 강화 → 실제 고대비 테마 적용 후 다시 누르면 직전 테마(페이퍼)로 복귀
    const contrastBtn = screen.getByTestId("settings-preview-contrast-toggle");
    expect(contrastBtn.className).toContain("min-h-11");
    fireEvent.click(contrastBtn);
    expect(useTheme.getState().resolvedTheme).toBe("contrast");
    expect(preview.getAttribute("data-preview-contrast")).toBe("more");
    expect(preview.textContent).toContain("굵은 먹선");

    fireEvent.click(contrastBtn);
    expect(useTheme.getState().resolvedTheme).toBe("light");
    expect(preview.getAttribute("data-preview-contrast")).toBe("standard");
    expect(onSaved).toHaveBeenCalledTimes(4);

    // 중첩 details 없음
    expect(container.querySelector("details details")).toBeNull();
  });

  it("영어 화면에서는 미리보기 카드 안에 한글을 노출하지 않는다", () => {
    useI18n.getState().setLang("en");
    render(<SettingsLookPanel onSaved={() => {}} />);

    const preview = screen.getByTestId("settings-live-manuscript-preview");
    expect(preview.textContent).not.toMatch(/[가-힣]/u);
    expect(screen.getByTestId("settings-live-preview-balloon").textContent).toBeTruthy();
  });
});
