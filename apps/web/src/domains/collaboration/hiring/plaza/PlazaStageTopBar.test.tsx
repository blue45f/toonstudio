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
  it("보기 전환·6대 배경·3단 채광을 원클릭으로 호출하고 h1~h3·주 단추 표지를 쓰지 않는다", () => {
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
    const themeIds = [
      "creator-plaza",
      "hanok-atelier",
      "sunset-rooftop",
      "seoul-editorial",
      "romance-conservatory",
      "cyber-neon",
    ] as const;
    for (const id of themeIds) {
      expect(screen.getByTestId(`plaza-topbar-theme-${id}`)).toBeTruthy();
    }

    fireEvent.click(screen.getByTestId("plaza-topbar-theme-hanok-atelier"));
    expect(onTheme).toHaveBeenCalledWith("hanok-atelier");

    fireEvent.click(screen.getByTestId("plaza-topbar-theme-romance-conservatory"));
    expect(onTheme).toHaveBeenCalledWith("romance-conservatory");

    fireEvent.click(screen.getByTestId("plaza-topbar-theme-cyber-neon"));
    expect(onTheme).toHaveBeenCalledWith("cyber-neon");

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

  it("내 캐릭터 원클릭 팝오버에서 8종 아키타입을 전환하고 Escape로 닫는다", () => {
    const onArchetype = vi.fn();
    render(
      <PlazaStageTopBar
        visualMode="studio"
        themeId="creator-plaza"
        lightingId="daylight"
        archetypeId="line-artist"
        onChangeVisualMode={vi.fn()}
        onChangeTheme={vi.fn()}
        onChangeLighting={vi.fn()}
        onChangeArchetype={onArchetype}
      />,
    );

    const trigger = screen.getByTestId("plaza-topbar-character-btn");
    fireEvent.click(trigger);
    expect(screen.getByTestId("plaza-topbar-character-popover")).toBeTruthy();

    fireEvent.click(screen.getByTestId("plaza-topbar-character-opt-cat-mascot"));
    expect(onArchetype).toHaveBeenCalledWith("cat-mascot");
    expect(screen.queryByTestId("plaza-topbar-character-popover")).toBeNull();

    fireEvent.click(trigger);
    const popover = screen.getByTestId("plaza-topbar-character-popover");
    expect(popover).toBeTruthy();
    expect(popover.className).toContain("max-h-[min(320px,calc(100dvh-180px))]");
    expect(popover.className).toContain("overflow-y-auto");
    expect(popover.className).toContain("overscroll-contain");
    const buttons = [...popover.querySelectorAll<HTMLButtonElement>("button")];
    expect(buttons.length).toBe(9);
    expect(document.activeElement).toBe(buttons[0]);
    fireEvent.keyDown(document, { key: "Tab", shiftKey: true });
    expect(document.activeElement).toBe(buttons[buttons.length - 1]);
    fireEvent.keyDown(document, { key: "Tab" });
    expect(document.activeElement).toBe(buttons[0]);
    fireEvent.keyDown(document, { key: "Escape" });
    expect(screen.queryByTestId("plaza-topbar-character-popover")).toBeNull();
    expect(document.activeElement).toBe(trigger);
  });

  it("데스크톱에서는 좌우 모드·캐릭터·채광을 고정하고 중앙 6대 배경 레일과 페이드 큐를 둔다", () => {
    const { container, rerender } = render(
      <PlazaStageTopBar
        visualMode="studio"
        themeId="creator-plaza"
        lightingId="daylight"
        archetypeId="line-artist"
        onChangeVisualMode={vi.fn()}
        onChangeTheme={vi.fn()}
        onChangeLighting={vi.fn()}
        onChangeArchetype={vi.fn()}
      />,
    );

    const topbar = screen.getByTestId("plaza-stage-topbar");
    expect(topbar.className).toContain("xl:flex-nowrap");
    const themeRail = container.querySelector<HTMLElement>("[data-plaza-theme-rail='true']");
    expect(themeRail).not.toBeNull();
    expect(themeRail?.className).toContain("xl:overflow-x-auto");
    expect(themeRail?.parentElement?.className).toContain("xl:flex-1");
    expect(themeRail?.parentElement?.className).toContain("xl:min-w-0");
    expect(container.querySelector("[data-plaza-scroll-fade='themes']")).not.toBeNull();
    expect(container.querySelector("[data-plaza-scroll-fade='bar']")).not.toBeNull();

    rerender(
      <PlazaStageTopBar
        visualMode="blueprint"
        themeId="creator-plaza"
        lightingId="daylight"
        archetypeId="line-artist"
        onChangeVisualMode={vi.fn()}
        onChangeTheme={vi.fn()}
        onChangeLighting={vi.fn()}
        onChangeArchetype={vi.fn()}
      />,
    );
    expect(container.querySelector("[data-plaza-theme-rail='true']")).toBeNull();
    expect(container.querySelector("[data-plaza-scroll-fade='themes']")).toBeNull();
    expect(container.querySelector("[data-plaza-scroll-fade='bar']")).toBeNull();
  });
});
