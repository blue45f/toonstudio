// @vitest-environment jsdom

/** 키를 바꿀 수 있는 동작의 이름이 어느 화면에서나 읽을 수 있는 이름으로 나오는지 지킨다. */

import { readFileSync } from "node:fs";
import { join } from "node:path";

import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { StudioAppSettingsPanel } from "../inspector/StudioAppSettingsEditor";
import { STUDIO_SHORTCUT_ACTIONS, defaultStudioAppSettings } from "../studio-app-settings";
import { STUDIO_COMMAND_CATALOG } from "../studio-command-catalog";
import { StudioShortcutsHelp } from "../StudioShortcutsHelp";

import { STUDIO_SHORTCUT_BY_COMMAND } from "./studio-command-shortcut";
import { SHORTCUT_NAME_WITHOUT_PACK, studioShortcutActionName } from "./studio-shortcut-action-name";

import { useI18n } from "@/shared/lib/i18n";

const pack = (lang: string) =>
  JSON.parse(readFileSync(join(process.cwd(), "apps/web/public/i18n/studio", `${lang}.json`), "utf8")) as Record<string, string>;

afterEach(() => {
  cleanup();
  useI18n.setState({ lang: "ko" });
});

describe("바꿀 수 있는 키의 이름", () => {
  it("언어 묶음에 이름이 없는 동작은 빠짐없이 따로 적은 이름을 쓴다", () => {
    const [ko, en] = [pack("ko"), pack("en")];
    const missing = STUDIO_SHORTCUT_ACTIONS.filter((action) => !(action.labelKey in ko) || !(action.labelKey in en)).map((action) => action.id);
    expect(Object.keys(SHORTCUT_NAME_WITHOUT_PACK).sort()).toEqual([...missing].sort());
  });

  it("따로 적은 영어 이름은 명령 목록의 영어 이름과 같다", () => {
    const commands = new Map(STUDIO_COMMAND_CATALOG.map((entry) => [entry.id, entry]));
    for (const [commandId, actionId] of Object.entries(STUDIO_SHORTCUT_BY_COMMAND)) {
      const written = SHORTCUT_NAME_WITHOUT_PACK[actionId];
      if (written === undefined) continue;
      expect(written).toBe(commands.get(commandId)?.labels.find((label) => label.locale === "en")?.label);
    }
  });

  it("한국어 화면에는 한국어로, 영어 화면에는 영어로 보인다", () => {
    const t = (_key: string, fallback?: string) => fallback ?? "";
    expect(studioShortcutActionName("quick-hud", t, (ko) => ko)).toBe("캔버스 퀵 HUD");
    expect(studioShortcutActionName("quick-hud", t, (_ko, en) => en)).toBe("Canvas Quick HUD");
    expect(studioShortcutActionName("tool-pen", () => "Pen", (_ko, en) => en)).toBe("Pen");
  });

  it("영어 설정 화면의 키 목록과 충돌 안내에 한국어 이름이 남지 않는다", () => {
    useI18n.setState({ lang: "en" });
    const settings = defaultStudioAppSettings();
    render(
      <StudioAppSettingsPanel
        open
        settings={{ ...settings, shortcuts: { ...settings.shortcuts, "quick-hud": "Shift+F" } }}
        initialTab="shortcuts"
        onClose={vi.fn()}
        onChange={vi.fn()}
        onResetAll={vi.fn()}
      />,
    );
    const rows = [...document.querySelectorAll<HTMLElement>("ul.divide-y > li")];
    expect(rows).toHaveLength(STUDIO_SHORTCUT_ACTIONS.length);
    const named = rows.filter((row) => /Canvas Quick HUD|Zoom to selection/u.test(row.textContent ?? ""));
    expect(named).toHaveLength(2);
    for (const row of named) expect(row.textContent).not.toMatch(/\p{Script=Hangul}/u);
    const banner = document.querySelector<HTMLElement>('[data-studio-shortcut-conflict-banner="true"]')!;
    expect(banner.textContent).toMatch(/Canvas Quick HUD/u);
    expect(banner.textContent).toMatch(/Zoom to selection/u);
  });
});

describe("단축키 표", () => {
  const cheatKeys = () => {
    const sheet = document.querySelector<HTMLElement>('[data-studio-top8-cheatsheet="true"]')!;
    return (label: string) => within(within(sheet).getByText(label, { selector: "span" }).parentElement!).getByText(/./u, { selector: "kbd" }).textContent;
  };

  it("먼저 외울 키도 작가가 바꾼 키로 적는다", () => {
    render(
      <StudioShortcutsHelp
        open
        onClose={vi.fn()}
        shortcuts={{ ...defaultStudioAppSettings().shortcuts, "tool-pen": "P", "brush-smaller": "Shift+J", "tool-eraser": "" }}
      />,
    );
    const key = cheatKeys();
    expect(key("브러시")).toBe("P");
    expect(key("지우개")).toBe("없음");
    expect(key("브러시 크기")).toBe("⇧·J · ]");
    expect(key("캔버스 이동")).toBe("Space");
  });

  it("충돌이 없어도 키를 바꾸는 설정으로 갈 수 있다", () => {
    const openSettings = vi.fn();
    render(<StudioShortcutsHelp open onClose={vi.fn()} shortcuts={defaultStudioAppSettings().shortcuts} onOpenShortcutSettings={openSettings} />);
    expect(document.querySelector('[data-studio-shortcut-conflict-banner="true"]')).toBeNull();
    screen.getByRole("button", { name: "단축키 바꾸기" }).click();
    expect(openSettings).toHaveBeenCalledOnce();
  });
});
