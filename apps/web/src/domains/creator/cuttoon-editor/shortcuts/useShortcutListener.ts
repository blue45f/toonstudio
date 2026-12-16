import { useEffect, useRef } from "react";

import type { EditorTestTap } from "../runtime/testTap";
import {
  DEFAULT_STUDIO_KEYMAP,
  matchShortcutBinding,
  type ShortcutBinding,
  type ShortcutScope,
} from "./keymap";
import { isImeComposingEvent, normalizeEventKey } from "./normalizeCombo";

export interface ShortcutListenerOptions {
  readonly getScope: () => ShortcutScope;
  readonly bindings?: readonly ShortcutBinding[];
  readonly onMatched: (binding: ShortcutBinding, event: KeyboardEvent) => boolean | void;
  readonly onHoldRelease?: (binding: ShortcutBinding) => void;
  readonly fallbackKeydown?: (event: KeyboardEvent) => void;
  readonly enabled?: boolean;
  readonly testTap?: EditorTestTap;
}

export function attachShortcutListeners(
  target: Pick<Window, "addEventListener" | "removeEventListener">,
  documentTarget: Pick<Document, "addEventListener" | "removeEventListener" | "hidden"> | null,
  getOptions: () => ShortcutListenerOptions,
): () => void {
  const activeHolds = new Map<string, ShortcutBinding>();

  function releaseAllHolds(): void {
    if (activeHolds.size === 0) return;
    const opts = getOptions();
    for (const [key, binding] of activeHolds.entries()) {
      activeHolds.delete(key);
      opts.onHoldRelease?.(binding);
      opts.testTap?.emit("shortcut", "shortcut.hold.release", { id: binding.id, key });
    }
  }

  function onKeyDown(event: KeyboardEvent): void {
    const opts = getOptions();
    if (opts.enabled === false) return;
    if (event.defaultPrevented) return;
    if (isImeComposingEvent(event)) return;

    if (opts.fallbackKeydown) {
      opts.fallbackKeydown(event);
      if (event.defaultPrevented) return;
    }

    const match = matchShortcutBinding(
      event,
      opts.getScope(),
      opts.bindings ?? DEFAULT_STUDIO_KEYMAP,
    );
    if (!match) return;

    const rawKey = normalizeEventKey(event);
    if (match.binding.holdToActivate && rawKey && activeHolds.has(rawKey)) {
      event.preventDefault();
      return;
    }

    const handled = opts.onMatched(match.binding, event);
    if (handled !== false) {
      event.preventDefault();
      opts.testTap?.emit("shortcut", "shortcut.matched", { id: match.binding.id, combo: match.combo });
      if (match.binding.holdToActivate && rawKey) {
        activeHolds.set(rawKey, match.binding);
      }
    }
  }

  function onKeyUp(event: KeyboardEvent): void {
    const rawKey = normalizeEventKey(event);
    if (!rawKey) return;
    const held = activeHolds.get(rawKey);
    if (!held) return;
    activeHolds.delete(rawKey);
    const opts = getOptions();
    opts.onHoldRelease?.(held);
    opts.testTap?.emit("shortcut", "shortcut.hold.release", { id: held.id, key: rawKey });
  }

  function onVisibilityChange(): void {
    if (documentTarget?.hidden) releaseAllHolds();
  }

  target.addEventListener("keydown", onKeyDown);
  target.addEventListener("keyup", onKeyUp);
  target.addEventListener("blur", releaseAllHolds);
  documentTarget?.addEventListener("visibilitychange", onVisibilityChange);

  return () => {
    releaseAllHolds();
    target.removeEventListener("keydown", onKeyDown);
    target.removeEventListener("keyup", onKeyUp);
    target.removeEventListener("blur", releaseAllHolds);
    documentTarget?.removeEventListener("visibilitychange", onVisibilityChange);
  };
}

export function useShortcutListener(options: ShortcutListenerOptions): void {
  const latestRef = useRef(options);
  latestRef.current = options;

  useEffect(() => {
    if (typeof window === "undefined") return;
    return attachShortcutListeners(
      window,
      typeof document !== "undefined" ? document : null,
      () => latestRef.current,
    );
  }, []);
}
