// @vitest-environment jsdom

import { afterEach, describe, expect, it, vi } from "vitest";

import { defaultStudioShortcuts } from "../studio-app-settings";
import { buildStudioShortcutHandler, type StudioShortcutHandlerContext } from "../studio-page-shortcut-dispatcher";
import { shouldStartStudioSpacePan } from "../workspace/space-pan-shortcut";
import { acceptsQuickLauncherKey } from "./studio-quick-launcher-key";

/** 속성 패널의 칸을 만진 뒤처럼, 그 칸에 초점이 남은 채로 키를 누른다. */
function press(control: string, key: string, code: string, modifier: KeyboardEventInit = {}) {
  document.body.innerHTML = control;
  const target = document.body.firstElementChild!;
  const undo = vi.fn(), pen = vi.fn(), remove = vi.fn();
  const context = new Proxy({
    undo, activateDrawToolWithProperties: pen, removeSelected: remove,
    appSettingsRef: { current: { shortcuts: defaultStudioShortcuts() } }, drawingShortcutStateRef: { current: { tool: "draw" } },
    pixelSelectionHistoryRef: { current: { past: [], future: [] } }, pixelSelectionDocumentHistoryOwnsLatestEditRef: { current: false },
  } as Record<string, unknown>, {
    get: (known, name) => known[name as string] ?? (String(name).endsWith("Ref") ? { current: null } : undefined),
  }) as unknown as StudioShortcutHandlerContext;
  const event = new KeyboardEvent("keydown", { key, code, bubbles: true, cancelable: true, ...modifier });
  target.addEventListener("keydown", (e) => buildStudioShortcutHandler(context)(e as KeyboardEvent));
  target.dispatchEvent(event);
  return { undo: undo.mock.calls.length, pen: pen.mock.calls.length, taken: event.defaultPrevented };
}

const SLIDER = '<input type="range">', CHECK = '<input type="checkbox">', LIST = "<select><option>곱하기</option></select>";
const NONE = { undo: 0, pen: 0, taken: false };

afterEach(() => { document.body.innerHTML = ""; });

describe("속성 패널을 만진 뒤의 단축키", () => {
  it.each([["슬라이더", SLIDER], ["체크박스", CHECK], ["색 고르기", '<input type="color">'], ["목록", LIST]])("%s에 초점이 남아 있어도 되돌린다", (_name, control) => {
    expect(press(control, "z", "KeyZ", { ctrlKey: true })).toEqual({ undo: 1, pen: 0, taken: true });
  });

  it("슬라이더와 체크박스 뒤에는 도구 키도 듣는다", () => {
    for (const control of [SLIDER, CHECK]) expect(press(control, "b", "KeyB")).toEqual({ undo: 0, pen: 1, taken: true });
  });

  it("그 칸이 쓰는 키는 그 칸에 둔다", () => {
    for (const key of ["ArrowLeft", "ArrowUp", "Home", "End", "PageUp"]) expect(press(SLIDER, key, key), key).toEqual(NONE);
    expect(press(CHECK, " ", "Space")).toEqual(NONE);
    expect(press(LIST, "b", "KeyB")).toEqual(NONE);
  });

  it("글자를 넣는 칸에서는 아무것도 하지 않는다", () => {
    for (const field of ['<input type="text">', '<input type="number">', "<input>", "<textarea></textarea>", '<div role="textbox"></div>']) {
      expect(press(field, "z", "KeyZ", { ctrlKey: true }), field).toEqual(NONE);
      expect(press(field, "b", "KeyB"), field).toEqual(NONE);
    }
  });

  it("퀵 휠과 스페이스 화면 옮기기도 슬라이더 뒤에 듣는다", () => {
    const launch = (control: string) => {
      document.body.innerHTML = control;
      let accepted = false;
      document.body.firstElementChild!.addEventListener("keydown", (event) => { accepted = acceptsQuickLauncherKey(event as KeyboardEvent); });
      document.body.firstElementChild!.dispatchEvent(new KeyboardEvent("keydown", { key: "q", code: "KeyQ", bubbles: true }));
      return [accepted, shouldStartStudioSpacePan({ code: "Space", editing: false, isSpacePressed: false, target: document.body.firstElementChild })];
    };
    expect(launch(SLIDER)).toEqual([true, true]);
    expect(launch(CHECK)).toEqual([true, false]);
    expect(launch('<input type="text">')).toEqual([false, false]);
  });
});
