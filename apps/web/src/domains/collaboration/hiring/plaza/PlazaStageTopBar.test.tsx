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

  it("테마 레일이 가로로 넘치면 마우스 휠과 좌우 화살표 단추로 가로 스크롤하고 선택 테마를 시야 안으로 맞춘다", () => {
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

    const rail = container.querySelector<HTMLElement>("[data-plaza-theme-rail='true']");
    expect(rail).not.toBeNull();
    if (!rail) return;

    let currentScrollLeft = 0;
    Object.defineProperties(rail, {
      scrollWidth: { configurable: true, value: 640 },
      clientWidth: { configurable: true, value: 260 },
      scrollLeft: {
        configurable: true,
        get: () => currentScrollLeft,
        set: (value: number) => {
          currentScrollLeft = value;
        },
      },
    });
    const scrollByMock = vi.fn((options?: ScrollToOptions | number) => {
      const delta = typeof options === "number" ? options : (options?.left ?? 0);
      currentScrollLeft = Math.max(0, Math.min(380, currentScrollLeft + delta));
    });
    rail.scrollBy = scrollByMock as typeof rail.scrollBy;

    // 크기 변화를 알려 좌우 화살표 단추가 열리도록 동기화한다.
    fireEvent(window, new Event("resize"));
    const prevBtn = screen.getByTestId("plaza-topbar-theme-scroll-prev") as HTMLButtonElement;
    const nextBtn = screen.getByTestId("plaza-topbar-theme-scroll-next") as HTMLButtonElement;
    expect(prevBtn.className).toContain("min-h-11");
    expect(prevBtn.className).toContain("min-w-11");
    expect(nextBtn.className).toContain("min-h-11");
    expect(nextBtn.className).toContain("min-w-11");
    expect(prevBtn.disabled).toBe(true);
    expect(nextBtn.disabled).toBe(false);

    // 세로 마우스 휠을 가로 스크롤로 전환한다.
    const wheelEvent = new WheelEvent("wheel", { bubbles: true, cancelable: true, deltaY: 120, deltaX: 0 });
    fireEvent(rail, wheelEvent);
    expect(wheelEvent.defaultPrevented).toBe(true);
    expect(scrollByMock).toHaveBeenCalledWith(expect.objectContaining({ left: 120 }));
    expect(currentScrollLeft).toBe(120);
    expect(prevBtn.disabled).toBe(false);

    // 가로 휠 자체(deltaX >= deltaY)는 가로채지 않는다.
    scrollByMock.mockClear();
    const horizontalWheel = new WheelEvent("wheel", { bubbles: true, cancelable: true, deltaX: 80, deltaY: 10 });
    fireEvent(rail, horizontalWheel);
    expect(horizontalWheel.defaultPrevented).toBe(false);
    expect(scrollByMock).not.toHaveBeenCalled();

    // 좌우 화살표 클릭으로 끝까지 이동한다.
    fireEvent.click(nextBtn);
    expect(scrollByMock).toHaveBeenCalledTimes(1);
    expect(currentScrollLeft).toBeGreaterThan(120);
    fireEvent.click(prevBtn);
    expect(scrollByMock).toHaveBeenCalledTimes(2);

    // 테마가 바뀌면 해당 버튼에 scrollIntoView(nearest)를 부른다.
    const neonBtn = screen.getByTestId("plaza-topbar-theme-cyber-neon");
    const scrollIntoViewMock = vi.fn();
    neonBtn.scrollIntoView = scrollIntoViewMock;
    rerender(
      <PlazaStageTopBar
        visualMode="studio"
        themeId="cyber-neon"
        lightingId="daylight"
        archetypeId="line-artist"
        onChangeVisualMode={vi.fn()}
        onChangeTheme={vi.fn()}
        onChangeLighting={vi.fn()}
        onChangeArchetype={vi.fn()}
      />,
    );
    expect(scrollIntoViewMock).toHaveBeenCalledWith(expect.objectContaining({ inline: "nearest", block: "nearest" }));
  });
});
