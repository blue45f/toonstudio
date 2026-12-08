// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { useI18n } from "@/shared/lib/i18n";

import { StudioTextPathPanel } from "./StudioTextPathPanel";
import type { TextPathConfig } from "./studio-text-path";

const initialLanguage = useI18n.getState().lang;
afterEach(() => {
  cleanup();
  useI18n.setState({ lang: initialLanguage });
});

const callbacks = () => ({ onPatch: vi.fn(), onApplyPreset: vi.fn(), onReset: vi.fn() });

describe("경로 글자 시작 위치 패널", () => {
  it.each([
    ["ko", "시작 위치", "시작 위치를 조절할 수 없어요"],
    ["en", "Start position", "start position cannot be adjusted"],
  ])("%s에서는 시작 위치 이름과 해당 잠금 사유를 표시한다", (lang, label, reason) => {
    useI18n.setState({ lang });
    render(<StudioTextPathPanel value={{ shape: "none", curve: 50 }} {...callbacks()} />);
    const input = screen.getByRole("slider", { name: new RegExp(label) });
    expect(input.hasAttribute("disabled")).toBe(true);
    expect(input.getAttribute("title")).toContain(reason);
    expect(input.getAttribute("min")).toBe("0");
    expect(input.getAttribute("max")).toBe("100");
  });

  it("시작 슬라이더는 곡률을 덮어쓰지 않고 숫자 0..100 패치를 전달한다", () => {
    useI18n.setState({ lang: "ko" });
    const actions = callbacks();
    const view = render(
      <StudioTextPathPanel value={{ shape: "arcUp", curve: 60 }} {...actions} />,
    );
    for (const start of [50, 100, 0]) {
      const input = screen.getByRole("slider", { name: /시작 위치/ });
      expect(input.hasAttribute("disabled")).toBe(false);
      fireEvent.change(input, { target: { value: String(start) } });
      expect(actions.onPatch).toHaveBeenLastCalledWith({ start });
      view.rerender(
        <StudioTextPathPanel value={{ shape: "arcUp", curve: 60, start }} {...actions} />,
      );
      expect(screen.getByRole("slider", { name: /시작 위치/ }).getAttribute("value")).toBe(String(start));
      expect(screen.getByRole("slider", { name: /휘어짐/ }).getAttribute("value")).toBe("60");
    }
  });

  it("프리셋과 직선 복귀는 기존 시작 위치가 없는 설정으로 교체하도록 전달한다", () => {
    useI18n.setState({ lang: "ko" });
    const actions = callbacks();
    const value: TextPathConfig = { shape: "arcUp", curve: 60, start: 75 };
    render(<StudioTextPathPanel value={value} {...actions} />);
    const preset = document.querySelector('[data-inspector-control-id="typography.path.preset.wave"]');
    expect(preset).not.toBeNull();
    if (!preset) throw new Error("물결 프리셋이 없습니다.");
    fireEvent.click(preset);
    expect(actions.onApplyPreset).toHaveBeenCalledWith({ shape: "wave", curve: 60 });
    fireEvent.click(screen.getByRole("button", { name: "직선으로" }));
    expect(actions.onReset).toHaveBeenCalledOnce();
  });
});
