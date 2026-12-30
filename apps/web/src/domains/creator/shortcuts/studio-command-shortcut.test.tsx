// @vitest-environment jsdom

/** 화면에 적은 키와 편집기가 실제로 받는 키가 어긋나지 않는지 지킨다. */

import { act, cleanup, render, renderHook, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { candidatesFromStudioBindings, knowledgeFromStudioCatalog } from "../ai/assist/assist-command-candidates";
import { planStudioHandShortcutMigration } from "../canvas/studio-hand-shortcut-policy";
import { StudioCanvasContextMenu } from "../canvas/StudioCanvasContextMenu";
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
import { StudioHistoryPanel } from "../StudioHistoryPanel";
import { StudioInspectorSelectionActions } from "../StudioInspectorOrderAlignSection";
import { buildStudioToolHelp } from "../studio-current-tool-help";
import { buildStudioShortcutHandler, type StudioShortcutHandlerContext } from "../studio-page-shortcut-dispatcher";
import { createPixelSelectionHistory } from "../studio-pixel-selection-history";
import { normalizeStudioQuickAccessState } from "../studio-quick-access";
import { buildStudioQuickAccessCommandCatalog } from "../studio-quick-access-integration";
import { StudioQuickAccessSurface } from "../workspace/StudioQuickAccessSurface";
import { studioTerminologyRows } from "../workspace/terminology-dictionary";

import type { StudioMainMenuGroup } from "../workspace/main-menu-model";
import type { ComponentProps } from "react";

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
    pixelSelectionHistoryRef: { current: createPixelSelectionHistory(null) },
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
    const bound = STUDIO_COMMAND_CATALOG.flatMap(({ id, origins }) => {
      const action = origins.find(({ source, status }) => source === "keymap" && status !== "legacy")?.nativeId;
      return action ? [[id, action]] : [];
    });
    // «선택 복제»와 «레이어 복제»는 같은 키 하나로 움직인다.
    expect(Object.entries(STUDIO_SHORTCUT_BY_COMMAND).sort()).toEqual([...bound, ["edit.duplicate", "duplicate-layer"]].sort());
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
  it("선택 해제 키를 길게 눌러도 같은 이미지의 선택까지 연이어 해제하지 않는다", () => {
    const deselectForEdit = vi.fn();
    const context = { selectedId: "image", deselectForEdit };
    const deselect = { key: "d", code: "KeyD", metaKey: true };
    expect(press(deselect, realKeys, context)).toBe(true);
    expect(press({ ...deselect, repeat: true }, realKeys, context)).toBe(true);
    expect(deselectForEdit).toHaveBeenCalledOnce();
    expect(press(deselect, realKeys, context)).toBe(true);
    expect(deselectForEdit).toHaveBeenCalledTimes(2);
  });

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

describe("설정에서 옮긴 고정 키", () => {
  /** 설정 이름, 처음 키, 그 키가 부르는 일. */
  const commands: [StudioShortcutActionId, KeyboardEventInit, (run: () => void) => Partial<StudioShortcutHandlerContext>][] = [
    ["undo", { key: "z", code: "KeyZ", metaKey: true }, (undo) => ({ undo })],
    ["redo", { key: "Z", code: "KeyZ", metaKey: true, shiftKey: true }, (redo) => ({ redo })],
    ["duplicate-layer", { key: "j", code: "KeyJ", metaKey: true }, (duplicateSelected) => ({ duplicateSelected })],
    ["merge-layer-down", { key: "e", code: "KeyE", metaKey: true }, (mergeSelectedLayers) => ({ mergeSelectedLayers })],
    ["group-layers", { key: "g", code: "KeyG", metaKey: true }, (run) => ({
      marqueeIdsRef: { current: ["a", "b"] }, groupSelectedElements: () => { run(); return true; },
    })],
    ["fit-view", { key: "0", code: "Digit0", metaKey: true }, (fitCanvasToWidth) => ({ fitCanvasToWidth, announceDrawingShortcut: () => undefined })],
    ["actual-size-view", { key: "1", code: "Digit1", metaKey: true }, (setActualPixelView) => ({ setActualPixelView, announceDrawingShortcut: () => undefined })],
  ];
  const other = { key: "9", code: "Digit9", altKey: true, shiftKey: true };

  it.each(commands)("%s는 설정에 적힌 키로만 움직인다", (action, first, context) => {
    const run = vi.fn();
    expect(press(first, realKeys, context(run))).toBe(true);
    expect(run).toHaveBeenCalledOnce();

    const moved = { ...realKeys, [action]: "Alt+Shift+9" };
    expect(press(other, moved, context(run))).toBe(true);
    expect(run).toHaveBeenCalledTimes(2);
    press(first, moved, context(run));
    press(first, { ...realKeys, [action]: "" }, context(run));
    expect(run).toHaveBeenCalledTimes(2);
  });

  it("글자를 조합하는 중에 누른 키는 옮긴 키로도 읽지 않는다", () => {
    const undo = vi.fn();
    const composing = { ...other, key: "Process", keyCode: 229 };
    expect(press(composing, { ...realKeys, undo: "Alt+Shift+9" }, { undo })).toBe(false);
    expect(undo).not.toHaveBeenCalled();
  });

  it("비운 키를 다른 도구에 주면 그 도구가 받는다", () => {
    const duplicateSelected = vi.fn();
    const activatePrimaryCanvasTool = vi.fn();
    press({ key: "j", code: "KeyJ", metaKey: true }, { ...realKeys, "duplicate-layer": "", "tool-select": "Mod+J" }, { duplicateSelected, activatePrimaryCanvasTool });
    expect(activatePrimaryCanvasTool).toHaveBeenCalledWith("select");
    expect(duplicateSelected).not.toHaveBeenCalled();
  });

  it("언제나 쓰는 키(⌘Y·Home·End)는 설정을 옮겨도 그대로 움직인다", () => {
    const moved = { ...realKeys, redo: "Alt+Shift+9", "fit-view": "", "actual-size-view": "" };
    const [redo, fitCanvasToWidth, setActualPixelView] = [vi.fn(), vi.fn(), vi.fn()];
    const context = { redo, fitCanvasToWidth, setActualPixelView, announceDrawingShortcut: () => undefined };
    press({ key: "y", code: "KeyY", metaKey: true }, moved, context);
    press({ key: "Home", code: "Home" }, moved, context);
    press({ key: "End", code: "End" }, moved, context);
    for (const run of [redo, fitCanvasToWidth, setActualPixelView]) expect(run).toHaveBeenCalledOnce();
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

  it("오른쪽 클릭 메뉴와 작업 내역, 선택 작업의 안내도 같은 키를 보여 준다", () => {
    Element.prototype.scrollIntoView = vi.fn();
    publish({ ...realKeys, "duplicate-layer": "Shift+D", undo: "Alt+U", redo: "" });
    const run = () => undefined;
    const view = render(
      <>
        <StudioCanvasContextMenu {...({ open: true, x: 0, y: 0, hasElement: true, onUndo: run, onRedo: run, onDuplicate: run, onClose: run } as unknown as ComponentProps<typeof StudioCanvasContextMenu>)} />
        <StudioHistoryPanel history={[[]]} currentIndex={0} onJumpTo={run} onClose={run} />
        <StudioInspectorSelectionActions selectionCount={2} reorder={run} alignSelected={run} duplicateSelected={run} removeSelected={run} />
      </>,
    );
    expect(screen.getByRole("menuitem", { name: "복제하기 (⇧D)" })).not.toBeNull();
    expect(screen.getByRole("menuitem", { name: "실행 취소 (⌥U)" })).not.toBeNull();
    expect(screen.getByRole("menuitem", { name: "다시 실행" })).not.toBeNull();
    expect(screen.getByRole("button", { name: "2개 선택 복제" }).title).toBe("복제 (⇧D)");
    expect(view.container.textContent).toContain("이동해요 · ⌥U 실행취소");
    expect(view.container.textContent).not.toContain("⇧⌘Z");
  });

  it("빠른 액세스도 같은 키를 보여 준다", () => {
    vi.stubGlobal("matchMedia", vi.fn(() => ({
      matches: false, addEventListener: () => undefined, removeEventListener: () => undefined,
    })));
    publish({ ...realKeys, "tool-pen": "Shift+P", "tool-eraser": "", "duplicate-layer": "Shift+D", redo: "", "fit-view": "Alt+F" });
    render(
      <StudioQuickAccessSurface
        state={normalizeStudioQuickAccessState({
          version: 1,
          sets: [{ id: "keys", name: "키", commandIds: ["pen", "eraser", "duplicate", "undo", "redo", "fit-canvas"] }],
          activeSetId: "keys",
          displayMode: "list",
          density: "comfortable",
        })}
        catalog={buildStudioQuickAccessCommandCatalog({ pen: true, eraser: true, duplicate: true, undo: true, redo: true, "fit-canvas": true })}
        isMobile={false}
        onStateChange={() => undefined}
        onExecute={() => undefined}
        onClose={() => undefined}
      />,
    );
    const shown = (name: RegExp) => screen.getByRole("button", { name }).querySelector("kbd")?.textContent ?? null;
    expect(shown(/^펜/u)).toBe("⇧P");
    expect(shown(/^지우개/u)).toBeNull();
    expect(shown(/^선택 복제/u)).toBe("⇧D");
    expect(shown(/^되돌리기/u)).toBe("⌘Z");
    expect(shown(/^다시 ?실행/u)).toBeNull();
    expect(shown(/^화면에 맞게/u)).toBe("⌥F");
  });
});
