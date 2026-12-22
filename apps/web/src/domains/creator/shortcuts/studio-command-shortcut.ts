/**
 * 명령 옆에 적는 키를 편집기가 실제로 받는 키와 맞춘다.
 *
 * 작가는 «단축키 설정»에서 키를 바꾸거나 비울 수 있고, 편집기는 그 설정을 읽어 키를 받는다. 메뉴·검색창·도움말이
 * 키를 따로 적어 두면 바꾼 뒤에도 예전 키를 안내하므로, 설정으로 움직이는 명령은 보여 줄 때마다 설정에서 읽는다.
 */
import { parseStudioShortcutChord, type StudioShortcutActionId } from "../studio-app-settings";

import type { StudioMainMenuGroup, StudioMainMenuItem } from "../workspace/main-menu-model";

export type StudioShortcutSettings = Readonly<Partial<Record<StudioShortcutActionId, string>>>;

/** 편집기가 설정에서 키를 읽는 명령. */
export const STUDIO_SHORTCUT_BY_COMMAND: Readonly<Record<string, StudioShortcutActionId>> = {
  "brush.correct-current-stroke": "correct-current-stroke",
  "brush.size-decrease": "brush-smaller",
  "brush.size-increase": "brush-larger",
  "color.swap-primary-secondary": "swap-colors",
  "color.toggle-transparent": "toggle-transparent-color",
  "edit.duplicate": "duplicate-layer",
  "edit.redo": "redo",
  "edit.undo": "undo",
  "help.shortcuts": "shortcuts-help",
  "layer.duplicate": "duplicate-layer",
  "layer.group": "group-layers",
  "layer.merge-down": "merge-layer-down",
  "select.deselect": "deselect-pixels",
  "select.invert": "invert-pixels",
  "tool.comment": "tool-comment",
  "tool.crop": "tool-crop",
  "tool.dodge-burn": "tool-dodge-burn",
  "tool.eraser": "tool-eraser",
  "tool.eyedropper": "tool-eyedropper",
  "tool.fill": "tool-fill",
  "tool.hand": "tool-hand",
  "tool.lasso": "tool-lasso",
  "tool.lettering": "tool-lettering",
  "tool.liquify": "tool-liquify",
  "tool.marquee-ellipse": "tool-marquee-circle",
  "tool.marquee-rect": "tool-marquee",
  "tool.pen": "tool-pen",
  "tool.pixel-pen": "tool-pixel",
  "tool.rotate-view": "tool-rotate-view",
  "tool.select": "tool-select",
  "tool.smudge": "tool-blend",
  "tool.transform": "tool-transform",
  "tool.wet-mix": "tool-wet-mix",
  "tool.zoom": "tool-zoom",
  "transform.flip-selection-horizontal": "flip-selection-h",
  "transform.flip-selection-vertical": "flip-selection-v",
  "view.actual-pixels": "actual-size-view",
  "view.fit-width": "fit-view",
  "view.flip-horizontal": "flip-canvas",
  "view.reset": "reset-view",
  "view.zoom-to-selection": "zoom-to-selection",
  "window.canvas-only": "toggle-chrome",
  "window.quick-hud": "quick-hud",
};

function displayChord(chord: string): string | undefined {
  const parsed = parseStudioShortcutChord(chord);
  if (!parsed) return undefined;
  return `${parsed.mod ? "⌘" : ""}${parsed.alt ? "⌥" : ""}${parsed.shift ? "⇧" : ""}${parsed.key}`;
}

/** 명령 옆에 적을 키. 작가가 키를 비웠으면 없고, 설정과 상관없는 명령이면 `written`을 그대로 쓴다. */
export function studioShortcutFor(
  commandId: string | undefined,
  settings: StudioShortcutSettings | null,
  written?: string,
): string | undefined {
  const action = commandId === undefined ? undefined : STUDIO_SHORTCUT_BY_COMMAND[commandId];
  const chord = action === undefined ? undefined : settings?.[action];
  return chord === undefined ? written : displayChord(chord);
}

/** 메뉴에 적힌 키를 작가 설정으로 바꾼다. */
export function withStudioMenuShortcuts(
  groups: StudioMainMenuGroup[],
  settings: StudioShortcutSettings,
): StudioMainMenuGroup[] {
  return groups.map((group) => ({
    ...group,
    items: group.items.map((item): StudioMainMenuItem => {
      const shortcut = studioShortcutFor(item.commandId, settings, item.shortcut);
      if (shortcut === item.shortcut) return item;
      const { shortcut: _written, ...rest } = item;
      return shortcut === undefined ? rest : { ...rest, shortcut };
    }),
  }));
}

let published: StudioShortcutSettings | null = null;
const listeners = new Set<() => void>();

function setPublished(next: StudioShortcutSettings | null): void {
  published = next;
  for (const listener of listeners) listener();
}

export function subscribeStudioShortcuts(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** 열린 편집기가 지금 받는 키. 편집기가 없으면 null이다. */
export const getStudioShortcuts = () => published;

/** 열린 편집기가 지금 받는 키를 알린다. 돌려주는 함수는 편집기를 떠날 때 부른다. */
export function publishStudioShortcuts(settings: StudioShortcutSettings): () => void {
  setPublished(settings);
  return () => {
    if (published === settings) setPublished(null);
  };
}

/** 열린 편집기의 설정으로 찾은 키. 편집기가 없으면 적어 둔 키다. */
export function currentStudioShortcut(commandId: string, written?: string): string | undefined {
  return studioShortcutFor(commandId, published, written);
}
