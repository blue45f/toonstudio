import { describe, expect, it, vi } from "vitest";

import { matchShortcutBinding } from "../shortcuts/keymap";
import { normalizeKeyboardCombo } from "../shortcuts/normalizeCombo";
import { attachShortcutListeners } from "../shortcuts/useShortcutListener";
import type { ShortcutScope } from "../shortcuts/keymap";

function fakeTarget(): {
  listeners: Record<string, Array<(e: unknown) => void>>;
  addEventListener: (type: string, fn: (e: unknown) => void) => void;
  removeEventListener: (type: string, fn: (e: unknown) => void) => void;
  emit: (type: string, e: unknown) => void;
} {
  const listeners: Record<string, Array<(e: unknown) => void>> = {};
  return {
    listeners,
    addEventListener: (type, fn) => {
      listeners[type] ??= [];
      listeners[type].push(fn);
    },
    removeEventListener: (type, fn) => {
      listeners[type] = (listeners[type] ?? []).filter((f) => f !== fn);
    },
    emit: (type, e) => {
      for (const fn of [...(listeners[type] ?? [])]) fn(e);
    },
  };
}

describe("shortcuts keymap and listener (S3)", () => {
  it("normalizes physical event.code across Hangul/non-Latin layouts and ignores IME composition", () => {
    expect(normalizeKeyboardCombo({
      key: "ㅋ",
      code: "KeyZ",
      metaKey: true,
      ctrlKey: false,
      shiftKey: false,
      altKey: false,
    })).toBe("mod+z");

    expect(normalizeKeyboardCombo({
      key: "Process",
      code: "KeyZ",
      keyCode: 229,
      isComposing: true,
      metaKey: false,
      ctrlKey: false,
      shiftKey: false,
      altKey: false,
    })).toBeNull();
  });

  it("blocks canvas hotkeys inside text inputs unless allowInTextInput is true", () => {
    const inputEl = { tagName: "INPUT", isContentEditable: false };
    const brushMatch = matchShortcutBinding({
      key: "b",
      code: "KeyB",
      metaKey: false,
      ctrlKey: false,
      shiftKey: false,
      altKey: false,
      target: inputEl as unknown as EventTarget,
    }, "canvas");
    expect(brushMatch).toBeNull();

    const escapeMatch = matchShortcutBinding({
      key: "Escape",
      code: "Escape",
      metaKey: false,
      ctrlKey: false,
      shiftKey: false,
      altKey: false,
      target: inputEl as unknown as EventTarget,
    }, "canvas");
    expect(escapeMatch?.binding.commandId).toBe("selection.deselect");
  });

  it("tracks holdToActivate keys (Space) and releases them cleanly on blur/visibilitychange", () => {
    const win = fakeTarget();
    const doc = Object.assign(fakeTarget(), { hidden: false });
    const onMatched = vi.fn(() => true);
    const onHoldRelease = vi.fn();
    const scope: ShortcutScope = "canvas";

    const detach = attachShortcutListeners(
      win as unknown as Window,
      doc as unknown as Document,
      () => ({ getScope: () => scope, onMatched, onHoldRelease }),
    );

    const preventDefault = vi.fn();
    win.emit("keydown", { key: " ", code: "Space", metaKey: false, ctrlKey: false, shiftKey: false, altKey: false, defaultPrevented: false, preventDefault });
    // Repeat keydown while Space is held must not re-dispatch onMatched
    win.emit("keydown", { key: " ", code: "Space", metaKey: false, ctrlKey: false, shiftKey: false, altKey: false, defaultPrevented: false, preventDefault });
    expect(onMatched).toHaveBeenCalledTimes(1);

    win.emit("blur", {});
    expect(onHoldRelease).toHaveBeenCalledTimes(1);

    win.emit("keydown", { key: " ", code: "Space", metaKey: false, ctrlKey: false, shiftKey: false, altKey: false, defaultPrevented: false, preventDefault });
    doc.hidden = true;
    doc.emit("visibilitychange", {});
    expect(onHoldRelease).toHaveBeenCalledTimes(2);

    detach();
  });
});
