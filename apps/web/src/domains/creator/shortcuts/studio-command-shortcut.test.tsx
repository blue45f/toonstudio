// @vitest-environment jsdom

/** 화면에 적은 키와 편집기가 실제로 받는 키가 어긋나지 않는지 지킨다. */

import { act, cleanup, render, renderHook, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { candidatesFromStudioBindings, knowledgeFromStudioCatalog } from "../ai/assist/assist-command-candidates";
import { planStudioHandShortcutMigration } from "../canvas/studio-hand-shortcut-policy";
import { useStudioHandShortcutController } from "../canvas/useStudioHandShortcutController";
import { defaultStudioAppSettings, defaultStudioShortcuts, type StudioShortcutActionId } from "../studio-app-settings";
import { STUDIO_COMMAND_CATALOG } from "../studio-command-catalog";
import {
  currentStudioShortcut,
  publishStudioShortcuts,
  STUDIO_SHORTCUT_BY_COMMAND,
  studioShortcutFor,
  withStudioMenuShortcuts,
} from "./studio-command-shortcut";
import { StudioCommandSearchDialog } from "../StudioCommandSearchDialog";
import { buildStudioToolHelp } from "../studio-current-tool-help";
import { buildStudioShortcutHandler, type StudioShortcutHandlerContext } from "../studio-page-shortcut-dispatcher";
import { normalizeStudioQuickAccessState } from "../studio-quick-access";
import { buildStudioQuickAccessCommandCatalog } from "../studio-quick-access-integration";
import { StudioQuickAccessSurface } from "../workspace/StudioQuickAccessSurface";
import { studioTerminologyRows } from "../workspace/terminology-dictionary";

import type { StudioMainMenuGroup } from "../workspace/main-menu-model";

/** 편집기는 열릴 때 손 도구와 캔버스 반전이 겹치지 않게 키를 옮긴다. */
const moved = planStudioHandShortcutMigration(defaultStudioShortcuts())!;
const realKeys = { ...defaultStudioShortcuts(), "tool-hand": moved.handShortcut, "flip-canvas": moved.canvasFlipShortcut };
const noKeys = Object.fromEntries(Object.keys(realKeys).map((id) => [id, ""])) as Record<StudioShortcutActionId, string>;

let unpublish: (() => void) | null = null;
const publish = (settings: Partial<Record<StudioShortcutActionId, string>>) => {
  unpublish?.();
  unpublish = publishStudioShortcuts(settings);
};

afterEach(() => {
  cleanup();
  unpublish?.();
  unpublish = null;
  vi.unstubAllGlobals();
});

/** 실제 키 처리기를 돌린다. 아래 일이 쓰는 것만 채워 두어, 그 밖의 함수가 불리면 거기서 멈춘다. */
function press(init: KeyboardEventInit, shortcuts: Record<string, string>, extra: Partial<StudioShortcutHandlerContext> = {}) {
  const event = new KeyboardEvent("keydown", { cancelable: true, ...init });
  const context = Object.assign(Object.create(null) as StudioShortcutHandlerContext, {
    appSettingsRef: { current: { shortcuts } },
    drawingShortcutStateRef: { current: { tool: "draw", drawMode: "pen", strokeWidth: 8, brushOpacity: 1 } },
    pixelSelectionHistoryRef: { current: null },
    pixelSelectionDocumentHistoryOwnsLatestEditRef: { current: false },
    activeSurfaceReviewLockedRef: { current: false },
    selectedId: null, marqueeIds: [], groups: [],
    ...extra,
  });
  try {
    buildStudioShortcutHandler(context)(event);
  } catch (error) {
    if (!(error instanceof TypeError)) throw error;
  }
  return event.defaultPrevented;
}

describe("작가 설정으로 움직이는 키", () => {
  it("설정에 넣은 키를 편집기가 실제로 받는 명령만 설정에서 읽는다", () => {
    const unused = { key: "9", code: "Digit9", altKey: true, shiftKey: true };
    const image = {
      selected: { type: "image", id: "a" },
      pixelSel: { invert: true, subpaths: [] },
      openSmartShapeEditor: () => undefined,
    } as unknown as Partial<StudioShortcutHandlerContext>;
    expect(press(unused, noKeys, image)).toBe(false);
    const ignored = Object.values(STUDIO_SHORTCUT_BY_COMMAND)
      // 손 도구 키는 `useStudioHandShortcutController`가 따로 받는다.
      .filter((action) => action !== "tool-hand")
      .filter((action) => !press(unused, { ...noKeys, [action]: "Alt+Shift+9" }, image));
    expect(ignored).toEqual([]);
  });

  it("설정에 묶인 명령을 빠뜨리지 않는다", () => {
    // 설정 화면에는 있지만 편집기가 아직 읽지 않는 키. 이 명령들은 카탈로그에 적은 고정 키로 움직인다.
    const notRead = ["edit.undo", "edit.redo", "layer.merge-down", "layer.duplicate", "layer.group", "view.fit-width", "view.actual-pixels"];
    const bound = STUDIO_COMMAND_CATALOG.flatMap(({ id, origins }) => {
      const action = origins.find(({ source, status }) => source === "keymap" && status !== "legacy")?.nativeId;
      return action && !notRead.includes(id) ? [[id, action]] : [];
    });
    expect(Object.entries(STUDIO_SHORTCUT_BY_COMMAND).sort()).toEqual(bound.sort());
  });

  it("카탈로그에 적어 둔 기본 키는 편집기가 받는 기본 키와 같다", () => {
    const compact = (chord: string | undefined) => chord?.replaceAll("Shift+", "⇧").replaceAll("Alt+", "⌥");
    const wrong = STUDIO_COMMAND_CATALOG.flatMap(({ id, shortcut }) => {
      const real = studioShortcutFor(id, realKeys, shortcut);
      return compact(real) === compact(shortcut) ? [] : [`${id}: ${shortcut} ≠ ${real}`];
    });
    expect(wrong).toEqual([]);
  });

  it("바꾼 키를 보여 주고, 비운 키는 보여 주지 않으며, 설정과 상관없는 명령은 적어 둔 키를 쓴다", () => {
    expect(studioShortcutFor("tool.pen", { "tool-pen": "Mod+Alt+Shift+P" }, "B")).toBe("⌘⌥⇧P");
    expect(studioShortcutFor("tool.pen", { "tool-pen": "" }, "B")).toBeUndefined();
    expect(studioShortcutFor("tool.pen", null, "B")).toBe("B");
    expect(studioShortcutFor("edit.copy", realKeys, "⌘C")).toBe("⌘C");
    expect(studioShortcutFor(undefined, realKeys, "F2")).toBe("F2");
  });
});

describe("복제와 선택 해제", () => {
  it("⌘J는 복제하고 ⌘D는 선택을 해제한다", () => {
    const duplicateSelected = vi.fn();
    const deselectForEdit = vi.fn();
    const one = { selectedId: "a", duplicateSelected, deselectForEdit } as Partial<StudioShortcutHandlerContext>;
    press({ key: "j", code: "KeyJ", metaKey: true }, realKeys, one);
    expect(duplicateSelected).toHaveBeenCalledOnce();
    expect(deselectForEdit).not.toHaveBeenCalled();
    press({ key: "d", code: "KeyD", metaKey: true }, realKeys, one);
    expect(duplicateSelected).toHaveBeenCalledOnce();
    expect(deselectForEdit).toHaveBeenCalledOnce();
  });
});

describe("메뉴", () => {
  const groups: StudioMainMenuGroup[] = [{
    id: "view",
    label: "보기",
    items: [
      { id: "flip-horizontal", commandId: "view.flip-horizontal", label: "수평 반전", shortcut: "H", onSelect: () => undefined },
      { id: "deselect", commandId: "select.deselect", label: "선택 해제", onSelect: () => undefined },
      { id: "fullscreen", commandId: "view.fullscreen", label: "전체 화면", shortcut: "F11", onSelect: () => undefined },
    ],
  }];
  const keys = (settings: Partial<Record<StudioShortcutActionId, string>>) =>
    withStudioMenuShortcuts(groups, settings)[0]!.items.map((item) => ("shortcut" in item ? item.shortcut : null));

  it("작가 설정의 키를 적는다", () => {
    expect(keys(realKeys)).toEqual(["⌥H", "⌘D", "F11"]);
    expect(keys({ ...realKeys, "flip-canvas": "Shift+K", "deselect-pixels": "" })).toEqual(["⇧K", null, "F11"]);
  });
});

describe("열린 편집기의 설정", () => {
  it("편집기가 열려 있는 동안만 알리고, 닫히면 적어 둔 키로 돌아간다", () => {
    const settings = defaultStudioAppSettings();
    const appSettings = { ...settings, shortcuts: { ...realKeys, "tool-pen": "K" } };
    const onToggleHandTool = vi.fn();
    const view = renderHook(() => useStudioHandShortcutController({
      appSettings, settingsReady: true, commitAppSettings: vi.fn(), onToggleHandTool,
    }));
    expect(currentStudioShortcut("tool.pen", "B")).toBe("K");
    // 손 도구도 설정에 적힌 키로 켠다.
    window.dispatchEvent(new KeyboardEvent("keydown", { key: "h", code: "KeyH" }));
    expect(onToggleHandTool).toHaveBeenCalledOnce();
    view.unmount();
    expect(currentStudioShortcut("tool.pen", "B")).toBe("B");
  });

  it("검색창과 도움말, AI 도우미가 같은 키를 보여 준다", () => {
    publish({ ...realKeys, "tool-pen": "Shift+P" });
    render(<StudioCommandSearchDialog open initialQuery="펜" onClose={() => undefined} />);
    const pen = screen.getAllByRole("option").find((row) => row.textContent?.startsWith("펜"))!;
    expect(within(pen).getByText("⇧P")).not.toBeNull();
    act(() => publish({ ...realKeys, "tool-pen": "" }));
    expect(pen.querySelector("kbd")).toBeNull();

    publish({ ...realKeys, "tool-pen": "Shift+P" });
    expect(buildStudioToolHelp("tool.pen")?.shortcut).toBe("⇧P");
    expect(studioTerminologyRows().find(({ ourId }) => ourId === "tool.pen")?.shortcut).toBe("⇧P");
    const binding = { commandId: "tool.pen", label: "펜", execute: () => undefined, disabled: false };
    const bindings = new Map([[binding.commandId, binding]]);
    expect(candidatesFromStudioBindings(bindings, STUDIO_COMMAND_CATALOG)[0]?.shortcut).toBe("⇧P");
    expect(knowledgeFromStudioCatalog(bindings, STUDIO_COMMAND_CATALOG)
      .find(({ commandId }) => commandId === "tool.pen")?.shortcut).toBe("⇧P");
  });

  it("빠른 액세스도 같은 키를 보여 준다", () => {
    vi.stubGlobal("matchMedia", vi.fn(() => ({
      matches: false, addEventListener: () => undefined, removeEventListener: () => undefined,
    })));
    publish({ ...realKeys, "tool-pen": "Shift+P", "tool-eraser": "" });
    render(
      <StudioQuickAccessSurface
        state={normalizeStudioQuickAccessState({
          version: 1,
          sets: [{ id: "keys", name: "키", commandIds: ["pen", "eraser", "duplicate"] }],
          activeSetId: "keys",
          displayMode: "list",
          density: "comfortable",
        })}
        catalog={buildStudioQuickAccessCommandCatalog({ pen: true, eraser: true, duplicate: true })}
        isMobile={false}
        onStateChange={() => undefined}
        onExecute={() => undefined}
        onClose={() => undefined}
      />,
    );
    const shown = (name: RegExp) => screen.getByRole("button", { name }).querySelector("kbd")?.textContent ?? null;
    expect(shown(/^펜/u)).toBe("⇧P");
    expect(shown(/^지우개/u)).toBeNull();
    expect(shown(/^선택 복제/u)).toBe("⌘J");
  });
});
