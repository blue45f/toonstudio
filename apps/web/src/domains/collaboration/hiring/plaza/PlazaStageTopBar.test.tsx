// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useI18n } from "@/shared/lib/i18n";

import { PlazaStageTopBar } from "./PlazaStageTopBar";

beforeEach(() => {
  useI18n.setState({ lang: "ko" });
});

afterEach(() => {
  cleanup();
  useI18n.setState({ lang: "ko" });
});

describe("PlazaStageTopBar", () => {
  it("보기 전환·4대 배경·3단 채광을 원클릭으로 호출하고 h1~h3·주 단추 표지를 쓰지 않는다", () => {
    const onMode = vi.fn();
    const onTheme = vi.fn();
    const onLighting = vi.fn();

    const { container } = render(
      <PlazaStageTopBar
        visualMode="studio"
        themeId="creator-plaza"
        lightingId="daylight"
        onChangeVisualMode={onMode}
        onChangeTheme={onTheme}
        onChangeLighting={onLighting}
      />,
    );

    expect(container.querySelector("h1, h2, h3, [data-plaza-primary='true']")).toBeNull();
    fireEvent.click(screen.getByTestId("plaza-topbar-theme-hanok-atelier"));
    expect(onTheme).toHaveBeenCalledWith("hanok-atelier");

    fireEvent.click(screen.getByTestId("plaza-topbar-lighting-golden"));
    expect(onLighting).toHaveBeenCalledWith("golden");

    fireEvent.click(screen.getByTestId("plaza-topbar-mode-blueprint"));
    expect(onMode).toHaveBeenCalledWith("blueprint");
  });

  it("원고 도면 보기에서는 배경·채광 버튼을 숨기고 영어 모드에서 한글이 0자다", () => {
    useI18n.setState({ lang: "en" });
    const { container, rerender } = render(
      <PlazaStageTopBar
        visualMode="studio"
        themeId="creator-plaza"
        lightingId="daylight"
        onChangeVisualMode={vi.fn()}
        onChangeTheme={vi.fn()}
        onChangeLighting={vi.fn()}
      />,
    );

    expect(container.textContent ?? "").not.toMatch(/[가-힣]/);
    rerender(
      <PlazaStageTopBar
        visualMode="blueprint"
        themeId="creator-plaza"
        lightingId="daylight"
        onChangeVisualMode={vi.fn()}
        onChangeTheme={vi.fn()}
        onChangeLighting={vi.fn()}
      />,
    );
    expect(screen.queryByTestId("plaza-topbar-theme-hanok-atelier")).toBeNull();
    expect(screen.queryByTestId("plaza-topbar-lighting-golden")).toBeNull();
  });
});
