// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";

import { acceptsQuickLauncherKey, openQuickMenuTakesKey } from "./studio-quick-launcher-key";

afterEach(() => {
  document.body.replaceChildren();
  vi.restoreAllMocks();
});

/** `target`에서 난 키를 창이 받은 그대로 돌려준다. */
function pressed(target: EventTarget, init: KeyboardEventInit, prevent = false): KeyboardEvent {
  const event = new KeyboardEvent("keydown", { bubbles: true, cancelable: true, ...init });
  if (prevent) event.preventDefault();
  target.dispatchEvent(event);
  return event;
}

function add(html: string): HTMLElement {
  document.body.insertAdjacentHTML("beforeend", html);
  return document.body.lastElementChild as HTMLElement;
}

describe("휠과 다이얼을 여는 키", () => {
  it("캔버스에서 누른 키만 받는다", () => {
    expect(acceptsQuickLauncherKey(pressed(document.body, { key: "q" }))).toBe(true);
    expect(acceptsQuickLauncherKey(pressed(window, { key: "w", altKey: true }))).toBe(true);
  });

  it("편집기가 이미 쓴 키, 길게 누른 키, 한글 조합 중인 키는 받지 않는다", () => {
    expect(acceptsQuickLauncherKey(pressed(document.body, { key: "q" }, true))).toBe(false);
    expect(acceptsQuickLauncherKey(pressed(document.body, { key: "q", repeat: true }))).toBe(false);
    expect(acceptsQuickLauncherKey(pressed(document.body, { key: "ㅂ", isComposing: true }))).toBe(false);
  });

  it("글자를 넣는 칸과 단축키를 막은 영역에서는 받지 않는다", () => {
    for (const html of [
      "<input>", "<textarea></textarea>", "<select></select>", "<div role='textbox'></div>",
    ]) {
      expect(acceptsQuickLauncherKey(pressed(add(html), { key: "q" })), html).toBe(false);
    }
    const inside = add("<div data-studio-shortcut-boundary='true'><button>안</button></div>").querySelector("button")!;
    expect(acceptsQuickLauncherKey(pressed(inside, { key: "q" }))).toBe(false);
  });

  it("다른 창이 열려 있으면 초점이 어디에 있든 받지 않는다", () => {
    const modal = add("<div role='dialog' aria-modal='true'></div>");
    vi.spyOn(modal, "getClientRects").mockReturnValue([{}] as unknown as DOMRectList);
    expect(acceptsQuickLauncherKey(pressed(document.body, { key: "q" }))).toBe(false);
    modal.hidden = true;
    expect(acceptsQuickLauncherKey(pressed(document.body, { key: "q" }))).toBe(true);
  });
});

describe("열린 휠과 다이얼이 쓰는 키", () => {
  const menu = () => add(
    "<div role='menu'><button role='menuitem'>칸</button><button data-edit>슬롯 편집</button></div>",
  );

  it("조합 키와 한글 조합은 편집기에 넘긴다", () => {
    expect(openQuickMenuTakesKey(pressed(document.body, { key: "1" }))).toBe(true);
    for (const modifier of [{ ctrlKey: true }, { metaKey: true }, { altKey: true }, { isComposing: true }]) {
      expect(openQuickMenuTakesKey(pressed(document.body, { key: "1", ...modifier }))).toBe(false);
    }
  });

  it("칸이 아닌 버튼에서 누른 Enter와 Space는 그 버튼에 맡긴다", () => {
    const root = menu();
    const slot = root.querySelector("[role='menuitem']")!;
    const edit = root.querySelector("[data-edit]")!;
    for (const key of ["Enter", " "]) {
      expect(openQuickMenuTakesKey(pressed(slot, { key })), key).toBe(true);
      expect(openQuickMenuTakesKey(pressed(edit, { key })), key).toBe(false);
      expect(openQuickMenuTakesKey(pressed(document.body, { key })), key).toBe(true);
    }
    expect(openQuickMenuTakesKey(pressed(edit, { key: "Escape" }))).toBe(true);
  });
});
