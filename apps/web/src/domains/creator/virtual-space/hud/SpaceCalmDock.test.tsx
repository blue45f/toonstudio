// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { Sparkles } from "lucide-react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { SpaceCalmDock } from "./SpaceCalmDock";
import type { SpaceDockMenuItem } from "./space-dock-model";

afterEach(() => {
  cleanup();
});

const calmDockSource = readFileSync(
  join(dirname(fileURLToPath(import.meta.url)), "SpaceCalmDock.tsx"),
  "utf8",
);
const calmHudCss = readFileSync(
  join(dirname(fileURLToPath(import.meta.url)), "space-calm-hud.css"),
  "utf8",
);

const SAMPLE_MORE_ITEMS: readonly SpaceDockMenuItem[] = [
  {
    id: "character-menu",
    group: "space",
    icon: Sparkles,
    labelKo: "캐릭터 꾸미기",
    labelEn: "Customize avatar",
    descriptionKo: "의상과 스프라이트를 바꿔요",
    descriptionEn: "Change outfit and sprite",
    active: false,
    onSelect: vi.fn(),
  },
];

describe("SpaceCalmDock (아틀리에 플로팅 도크)", () => {
  it("말하기·몸짓·캐릭터·테마·지도·초대·더보기 슬롯을 렌더링하고 토글 상태를 전달한다", () => {
    const onTalk = vi.fn();
    const onCharacter = vi.fn();
    const onTheme = vi.fn();
    const onMap = vi.fn();
    const onInvite = vi.fn();
    const onPopover = vi.fn();
    const onEmote = vi.fn();

    render(
      <SpaceCalmDock
        popover={null}
        moreItems={SAMPLE_MORE_ITEMS}
        characterOpen={true}
        themeOpen={false}
        mapOpen={true}
        onPopover={onPopover}
        onEmote={onEmote}
        onTalk={onTalk}
        onCharacter={onCharacter}
        onTheme={onTheme}
        onMap={onMap}
        onInvite={onInvite}
      />,
    );

    const dock = screen.getByTestId("space-calm-dock");
    expect(dock.querySelector('[data-calm-slot="talk"]')).not.toBeNull();
    expect(dock.querySelector('[data-calm-slot="gesture"]')).not.toBeNull();
    const characterBtn = dock.querySelector('[data-calm-slot="character"]') as HTMLButtonElement;
    expect(characterBtn).not.toBeNull();
    expect(characterBtn.getAttribute("aria-pressed")).toBe("true");
    const themeBtn = dock.querySelector('[data-calm-slot="theme"]') as HTMLButtonElement;
    expect(themeBtn).not.toBeNull();
    expect(themeBtn.getAttribute("aria-pressed")).toBe("false");
    const mapBtn = dock.querySelector('[data-calm-slot="map"]') as HTMLButtonElement;
    expect(mapBtn).not.toBeNull();
    expect(mapBtn.getAttribute("aria-pressed")).toBe("true");
    expect(dock.querySelector('[data-calm-slot="invite"]')).not.toBeNull();
    expect(dock.querySelector('[data-calm-slot="more"]')).not.toBeNull();

    fireEvent.click(characterBtn);
    expect(onCharacter).toHaveBeenCalledOnce();

    fireEvent.click(themeBtn);
    expect(onTheme).toHaveBeenCalledOnce();

    fireEvent.click(mapBtn);
    expect(onMap).toHaveBeenCalledOnce();

    fireEvent.click(screen.getByRole("button", { name: "말하기" }));
    expect(onTalk).toHaveBeenCalledOnce();

    fireEvent.click(screen.getByRole("button", { name: "몸짓" }));
    expect(onPopover).toHaveBeenCalledWith("react");

    fireEvent.click(screen.getByRole("button", { name: "초대" }));
    expect(onInvite).toHaveBeenCalledOnce();
  });

  it("원시 색·보라색 계열을 쓰지 않고 44px 터치 타깃과 접근성 미디어 쿼리를 지킨다", () => {
    expect(calmDockSource).not.toMatch(/#[0-9a-fA-F]{3,8}\b/u);
    expect(calmDockSource).not.toMatch(/\b(?:rgb|rgba|hsl|hsla)\s*\(/u);
    expect(calmHudCss).toContain("min-height: 48px");
    expect(calmHudCss).toContain("prefers-reduced-motion");
    expect(calmHudCss).toContain("forced-colors: active");
    expect(calmHudCss).toContain(".space-calm-dock-wrap");
    expect(calmHudCss).toContain("100cqi");
    expect(calmHudCss).toContain("margin-bottom: calc(var(--space-gutter, 10px) + var(--space-safe-bottom, 0px));");
  });

  it("몸짓 팝오버는 <nav> 뒤 형제로 열리며 초점 이동·Escape 복귀·바깥 클릭 닫기를 지원한다", () => {
    const onPopover = vi.fn();
    const onEmote = vi.fn();

    render(
      <SpaceCalmDock
        popover="react"
        moreItems={SAMPLE_MORE_ITEMS}
        onPopover={onPopover}
        onEmote={onEmote}
        onTalk={vi.fn()}
        onInvite={vi.fn()}
      />,
    );

    const dock = screen.getByTestId("space-calm-dock");
    const gestures = screen.getByTestId("space-calm-dock-gestures");
    const gestureTrigger = dock.querySelector('[data-calm-slot="gesture"]') as HTMLButtonElement;
    expect(dock.tagName).toBe("NAV");
    expect(dock.contains(gestures)).toBe(false);
    expect(gestures.parentElement).toBe(dock.parentElement);
    expect(dock.parentElement?.classList.contains("space-calm-dock-wrap")).toBe(true);
    expect(Boolean(dock.compareDocumentPosition(gestures) & Node.DOCUMENT_POSITION_FOLLOWING)).toBe(true);
    expect(gestures.id).toBe("space-calm-dock-gestures");
    expect(gestureTrigger.getAttribute("aria-controls")).toBe("space-calm-dock-gestures");

    const firstEmoteButton = gestures.querySelector("button[data-emote-id]") as HTMLButtonElement | null;
    expect(firstEmoteButton).not.toBeNull();
    expect(document.activeElement).toBe(firstEmoteButton);

    fireEvent.keyDown(document, { key: "Escape" });
    expect(onPopover).toHaveBeenCalledWith(null);
    expect(document.activeElement).toBe(gestureTrigger);

    onPopover.mockClear();
    fireEvent.pointerDown(document.body);
    expect(onPopover).toHaveBeenCalledWith(null);

    onPopover.mockClear();
    fireEvent.click(firstEmoteButton!);
    expect(onPopover).toHaveBeenCalledWith(null);
    expect(onEmote).toHaveBeenCalledOnce();
  });
});
