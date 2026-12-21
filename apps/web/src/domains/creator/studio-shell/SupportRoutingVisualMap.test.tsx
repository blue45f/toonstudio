// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useI18n } from "@/shared/lib/i18n";

import { SupportRoutingVisualMap } from "./SupportRoutingVisualMap";

const initialI18n = useI18n.getState();

beforeEach(() => {
  useI18n.setState({ lang: "ko" });
});

afterEach(() => {
  cleanup();
  useI18n.setState(initialI18n);
});

describe("SupportRoutingVisualMap", () => {
  it("6단계 지원 노드 선택과 44px 음성 브리핑 토글을 제공하며 role=status를 오염시키지 않는다", () => {
    const onSelect = vi.fn();
    const onSpeak = vi.fn();
    render(
      <SupportRoutingVisualMap
        activeCategory="story"
        onSelectCategory={onSelect}
        onSpeakOverview={onSpeak}
      />,
    );

    expect(screen.queryByRole("status")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "4 · 판권" }));
    expect(onSelect).toHaveBeenCalledWith("rights");

    const voiceBtn = screen.getByTestId("support-visual-voice-btn");
    expect(voiceBtn.className).toContain("min-h-11");
    fireEvent.click(voiceBtn);
    expect(onSpeak).toHaveBeenCalledOnce();
    expect(voiceBtn.getAttribute("aria-pressed")).toBe("true");
  });

  it("영어(en) 로케일에서 한글 없이 렌더링된다", () => {
    useI18n.setState({ lang: "en" });
    render(
      <SupportRoutingVisualMap
        activeCategory="rights"
        onSelectCategory={vi.fn()}
        onSpeakOverview={vi.fn()}
      />,
    );

    const map = screen.getByTestId("support-routing-visual-map");
    expect(map.textContent).not.toMatch(/[가-힣]/u);
    expect(screen.getByTestId("support-visual-voice-btn").textContent).toContain("Support audio guide");
  });
});
