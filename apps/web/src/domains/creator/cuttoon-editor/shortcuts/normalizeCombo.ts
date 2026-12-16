const CODE_KEY_ALIASES: Readonly<Record<string, string>> = {
  Space: "space",
  Escape: "escape",
  Enter: "enter",
  NumpadEnter: "enter",
  Backspace: "backspace",
  Delete: "delete",
  Tab: "tab",
  BracketLeft: "[",
  BracketRight: "]",
  Equal: "=",
  NumpadAdd: "=",
  Minus: "-",
  NumpadSubtract: "-",
  Comma: ",",
  Period: ".",
  Slash: "/",
  Backslash: "\\",
  ArrowUp: "arrowup",
  ArrowDown: "arrowdown",
  ArrowLeft: "arrowleft",
  ArrowRight: "arrowright",
};

const MODIFIER_ONLY_KEYS = new Set([
  "Shift", "Control", "Alt", "Meta", "CapsLock", "NumLock", "ScrollLock",
  "HangulMode", "HanjaMode", "Process", "Dead",
]);

export interface KeyboardEventLike {
  readonly key: string;
  readonly code?: string;
  readonly keyCode?: number;
  readonly isComposing?: boolean;
  readonly metaKey: boolean;
  readonly ctrlKey: boolean;
  readonly shiftKey: boolean;
  readonly altKey: boolean;
  readonly target?: EventTarget | null;
}

export function isImeComposingEvent(event: KeyboardEventLike): boolean {
  return Boolean(event.isComposing) || event.keyCode === 229 || event.key === "Process";
}

export function isTextInputTarget(target: EventTarget | null | undefined): boolean {
  if (!target || typeof target !== "object") return false;
  const el = target as { tagName?: unknown; isContentEditable?: unknown; closest?: (sel: string) => unknown };
  const tag = typeof el.tagName === "string" ? el.tagName.toUpperCase() : "";
  if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return true;
  if (el.isContentEditable === true) return true;
  if (typeof el.closest === "function") {
    return Boolean(el.closest("[contenteditable='true'], [role='textbox']"));
  }
  return false;
}

export function normalizeEventKey(event: KeyboardEventLike): string | null {
  const code = event.code ?? "";
  if (code && CODE_KEY_ALIASES[code]) return CODE_KEY_ALIASES[code];
  if (code.startsWith("Key") && code.length === 4) {
    return code.slice(3).toLowerCase();
  }
  if (code.startsWith("Digit") && code.length === 6) {
    return code.slice(5);
  }
  if (code.startsWith("Numpad") && /^Numpad\d$/.test(code)) {
    return code.slice(6);
  }
  if (/^F([1-9]|1[0-2])$/.test(code)) {
    return code.toLowerCase();
  }
  if (MODIFIER_ONLY_KEYS.has(event.key)) return null;
  if (event.key === " ") return "space";
  if (event.key === "+") return "=";
  return event.key.length === 1 ? event.key.toLowerCase() : event.key.toLowerCase();
}

export function normalizeKeyboardCombo(event: KeyboardEventLike): string | null {
  if (isImeComposingEvent(event)) return null;
  const key = normalizeEventKey(event);
  if (!key) return null;
  const parts: string[] = [];
  if (event.metaKey || event.ctrlKey) parts.push("mod");
  if (event.altKey) parts.push("alt");
  if (event.shiftKey) parts.push("shift");
  parts.push(key);
  return parts.join("+");
}

export function normalizeShortcutString(combo: string): string {
  const tokens = combo
    .trim()
    .toLowerCase()
    .split("+")
    .map((part) => (part === " " || part === "spacebar" ? "space" : part === "cmd" || part === "ctrl" ? "mod" : part))
    .filter(Boolean);
  const modifiers = new Set(tokens.slice(0, -1));
  const key = tokens[tokens.length - 1] ?? "";
  const ordered: string[] = [];
  if (modifiers.has("mod")) ordered.push("mod");
  if (modifiers.has("alt")) ordered.push("alt");
  if (modifiers.has("shift")) ordered.push("shift");
  if (key) ordered.push(key);
  return ordered.join("+");
}
