// @vitest-environment jsdom

import { afterEach, describe, expect, it, vi } from "vitest";

import { buildStudioShortcutHandler, type StudioShortcutHandlerContext } from "../studio-page-shortcut-dispatcher";
import { defaultStudioShortcuts } from "../studio-app-settings";

/** 열린 모달을 띄우고 그 안의 단추(또는 글자 칸)에서 키를 누른다. */
function press(key: string, options: { shift?: boolean; sheet?: string; extraModal?: boolean; field?: boolean } = {}) {
  document.body.innerHTML = `<div aria-modal="true" ${options.sheet === undefined ? "" : `data-studio-mobile-sheet="${options.sheet}"`}><button>b</button><input></div>${
    options.extraModal ? '<div aria-modal="true"></div>' : ""}`;
  for (const modal of document.querySelectorAll<HTMLElement>("[aria-modal]")) modal.getClientRects = () => [{}] as unknown as DOMRectList;
  const undo = vi.fn();
  const redo = vi.fn();
  const context = new Proxy({
    undo, redo, mobileSheet: "layers", appSettingsRef: { current: { shortcuts: defaultStudioShortcuts() } },
    drawingShortcutStateRef: { current: { tool: "draw" } }, pixelSelectionHistoryRef: { current: { past: [], future: [] } },
    pixelSelectionDocumentHistoryOwnsLatestEditRef: { current: false },
  } as Record<string, unknown>, {
    get: (known, name) => known[name as string] ?? (String(name).endsWith("Ref") ? { current: null } : undefined),
  }) as unknown as StudioShortcutHandlerContext;
  const event = new KeyboardEvent("keydown", { key, code: `Key${key.toUpperCase()}`, metaKey: true, shiftKey: options.shift, bubbles: true, cancelable: true });
  document.querySelector(options.field ? "input" : "button")!.addEventListener("keydown", (e) => buildStudioShortcutHandler(context)(e as KeyboardEvent));
  document.querySelector(options.field ? "input" : "button")!.dispatchEvent(event);
  return { undo: undo.mock.calls.length, redo: redo.mock.calls.length, prevented: event.defaultPrevented };
}

afterEach(() => { document.body.innerHTML = ""; });

describe("아래 서랍 위의 되돌리기", () => {
  it("편집기 자신의 서랍이면 ⌘Z·⇧⌘Z·⌘Y를 원고로 보낸다", () => {
    expect(press("z", { sheet: "true" })).toEqual({ undo: 1, redo: 0, prevented: true });
    expect(press("z", { sheet: "true", shift: true })).toEqual({ undo: 0, redo: 1, prevented: true });
    expect(press("y", { sheet: "true" })).toEqual({ undo: 0, redo: 1, prevented: true });
  });
  it("글자 칸, 다른 대화상자, 다른 단축키는 지금처럼 막는다", () => {
    const blocked = { undo: 0, redo: 0, prevented: false };
    expect(press("z", { sheet: "true", field: true })).toEqual(blocked);
    expect(press("z")).toEqual(blocked);
    expect(press("z", { sheet: "true", extraModal: true })).toEqual(blocked);
    expect(press("d", { sheet: "true" })).toEqual(blocked);
  });
});
