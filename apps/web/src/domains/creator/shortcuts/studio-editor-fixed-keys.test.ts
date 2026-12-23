import { describe, expect, it } from "vitest";

import { resolveStudioDrawingShortcut } from "../brush/studio-drawing-shortcuts";
import { defaultStudioShortcuts, normalizeStudioShortcutChordKey, STUDIO_SHORTCUT_ACTIONS } from "../studio-app-settings";
import { catalogShortcutIndex } from "../studio-command-catalog";
import { resolveStudioEditShortcut } from "../studio-edit-controls";
import { resolveStudioViewShortcut } from "../studio-view-controls";
import { STUDIO_SHORTCUT_BY_COMMAND } from "./studio-command-shortcut";
import { STUDIO_EDITOR_FIXED_KEYS } from "./studio-editor-fixed-keys";

const shortcuts = defaultStudioShortcuts();
const SETTINGS_KEYS = new Set(
  STUDIO_SHORTCUT_ACTIONS.map(({ id }) => normalizeStudioShortcutChordKey(shortcuts[id])),
);

const KEYS: readonly (readonly [key: string, code: string])[] = [
  ...[..."ABCDEFGHIJKLMNOPQRSTUVWXYZ"].map((key) => [key, `Key${key}`] as const),
  ...[..."0123456789"].map((key) => [key, `Digit${key}`] as const),
  ["[", "BracketLeft"], ["]", "BracketRight"], ["=", "Equal"], ["-", "Minus"], ["`", "Backquote"],
  ["/", "Slash"], [";", "Semicolon"], ["'", "Quote"], [",", "Comma"], [".", "Period"],
  ["Home", "Home"], ["End", "End"], ["PageUp", "PageUp"], ["PageDown", "PageDown"], ["Tab", "Tab"],
  ...Array.from({ length: 12 }, (_, index) => [`F${index + 1}`, `F${index + 1}`] as const),
];

/** 편집기의 실제 키 해석기 셋이 받는 키 가운데 설정에 없는 것. */
function resolvedFixedKeys(): string[] {
  const found: string[] = [];
  for (const mod of [false, true]) for (const shift of [false, true]) for (const alt of [false, true]) {
    for (const [key, code] of KEYS) {
      const event = {
        key: shift ? key : key.toLowerCase().length === 1 ? key.toLowerCase() : key,
        code, ctrlKey: mod, metaKey: false, altKey: alt, shiftKey: shift, repeat: false, isComposing: false,
      } as unknown as KeyboardEvent;
      const taken = resolveStudioViewShortcut(event) ?? resolveStudioEditShortcut(event)
        ?? resolveStudioDrawingShortcut(event, { shortcuts });
      const chord = normalizeStudioShortcutChordKey(
        [mod && "Mod", shift && "Shift", alt && "Alt", key].filter(Boolean).join("+"),
      )!;
      if (taken && !SETTINGS_KEYS.has(chord)) found.push(chord);
    }
  }
  return found;
}

/** 명령 목록에 적힌 키 가운데 설정에서 바꿀 수 없는 것. 끌기·휠 동작은 키가 아니라서 뺀다. */
function catalogFixedKeys(): string[] {
  return [...catalogShortcutIndex()].flatMap(([shown, ids]) => {
    if (ids.some((id) => id in STUDIO_SHORTCUT_BY_COMMAND) || /드래그|휠/u.test(shown)) return [];
    return shown.split(" · ").flatMap((part) => {
      const chord = part.replace(/⌘/gu, "Mod+").replace(/⇧/gu, "Shift+").replace(/⌥/gu, "Alt+");
      const range = /^(.*?)(\d)–(\d)$/u.exec(chord);
      const each = range
        ? Array.from({ length: Number(range[3]) - Number(range[2]) + 1 }, (_, i) => `${range[1]}${Number(range[2]) + i}`)
        : chord.endsWith("방향키")
          ? ["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"].map((key) => chord.replace("방향키", key))
          : [chord.replace(/Esc$/u, "Escape")];
      return each.map((item) => normalizeStudioShortcutChordKey(item)!).filter((item) => !SETTINGS_KEYS.has(item));
    });
  });
}

describe("설정에서 바꿀 수 없는 편집기 키", () => {
  it("편집기가 실제로 받는 키와 명령 목록의 키를 빠짐없이 담는다", () => {
    const resolved = resolvedFixedKeys();
    const listed = catalogFixedKeys();
    expect(resolved.length).toBeGreaterThan(25);
    expect(listed.length).toBeGreaterThan(30);
    expect([...resolved, ...listed].filter((chord) => !STUDIO_EDITOR_FIXED_KEYS.has(chord))).toEqual([]);
  });

  it("쓰이지 않는 키를 쓰는 키라고 하지 않는다", () => {
    const used = new Set([...resolvedFixedKeys(), ...catalogFixedKeys()]);
    // 해석기와 명령 목록 밖에서 따로 받는 키: 다시 실행(⌘Y), 기능 찾기(⌘K), 소재 검색(⌘⇧K), 문서 창(⌘⇧M), 지우기(⌫).
    expect([...STUDIO_EDITOR_FIXED_KEYS.keys()].filter((chord) => !used.has(chord)).sort()).toEqual(
      ["Backspace", "Mod+K", "Mod+Shift+K", "Mod+Shift+M", "Mod+Y"],
    );
  });

  it("이름이 모두 있고 설정에서 바꾸는 키와 겹치지 않는다", () => {
    for (const [chord, label] of STUDIO_EDITOR_FIXED_KEYS) {
      expect(label.trim(), chord).not.toBe("");
      expect(normalizeStudioShortcutChordKey(chord), chord).toBe(chord);
      expect(SETTINGS_KEYS.has(chord), chord).toBe(false);
    }
    expect(STUDIO_EDITOR_FIXED_KEYS.get("Alt+Q")).toContain("흑백");
    expect(STUDIO_EDITOR_FIXED_KEYS.has("Alt+W")).toBe(false);
  });
});
