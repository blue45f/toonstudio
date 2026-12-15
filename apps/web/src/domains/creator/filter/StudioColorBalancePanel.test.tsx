// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { StudioColorBalancePanel } from "../color/StudioColorBalancePanel";
import { COLOR_BALANCE_PRESETS, DEFAULT_COLOR_BALANCE, type ColorBalance } from "../studio-color-balance";
import { STUDIO_COLOR_BALANCE_I18N_EN, STUDIO_COLOR_BALANCE_I18N_KO } from "./studio-color-balance-i18n";

function renderPanel(value: ColorBalance) {
  const onPatch = vi.fn();
  const onApplyPreset = vi.fn();
  const onReset = vi.fn();
  render(<StudioColorBalancePanel value={value} onPatch={onPatch} onApplyPreset={onApplyPreset} onReset={onReset} />);
  return { onPatch, onApplyPreset, onReset };
}

afterEach(() => {
  cleanup();
});

describe("StudioColorBalancePanel 밝기 유지(CSP Keep brightness)", () => {
  it("꺼진 상태로 보이고, 켜면 preserveLuminosity 패치를 보낸다", () => {
    const { onPatch } = renderPanel(DEFAULT_COLOR_BALANCE);
    const checkbox = screen.getByRole("checkbox", { name: "밝기 유지" });
    expect((checkbox as HTMLInputElement).checked).toBe(false);
    expect(checkbox.getAttribute("aria-describedby")).toBeTruthy();
    expect(document.getElementById(checkbox.getAttribute("aria-describedby")!)?.textContent).toBe(
      STUDIO_COLOR_BALANCE_I18N_KO["studio.colorBalance.keepBrightnessHint"],
    );

    fireEvent.click(checkbox);
    expect(onPatch).toHaveBeenCalledWith({ preserveLuminosity: true });
  });

  it("켜진 값을 보여 주고, 끄면 false 패치를 보낸다", () => {
    const { onPatch } = renderPanel({ ...DEFAULT_COLOR_BALANCE, preserveLuminosity: true });
    const checkbox = screen.getByRole("checkbox", { name: "밝기 유지" }) as HTMLInputElement;
    expect(checkbox.checked).toBe(true);

    fireEvent.click(checkbox);
    expect(onPatch).toHaveBeenCalledWith({ preserveLuminosity: false });
  });

  it("프리셋을 고르면 쉬프트는 덮어쓰고 밝기 유지 선택은 그대로 둔다", () => {
    const preset = COLOR_BALANCE_PRESETS[1]!;
    const on = renderPanel({ ...DEFAULT_COLOR_BALANCE, preserveLuminosity: true });
    fireEvent.click(screen.getByRole("button", { name: preset.label }));
    expect(on.onApplyPreset).toHaveBeenCalledWith({ ...preset.balance, preserveLuminosity: true });
    cleanup();

    const off = renderPanel(DEFAULT_COLOR_BALANCE);
    fireEvent.click(screen.getByRole("button", { name: preset.label }));
    expect(off.onApplyPreset).toHaveBeenCalledWith(preset.balance);
  });

  it("두 로케일의 키 목록이 같다", () => {
    expect(Object.keys(STUDIO_COLOR_BALANCE_I18N_EN).sort()).toEqual(Object.keys(STUDIO_COLOR_BALANCE_I18N_KO).sort());
  });
});
