import { useLayoutEffect, type RefObject } from "react";

const flagCounts = new WeakMap<Element, Map<string, number>>();

function acquireFlag(target: Element | null | undefined, attribute: string, active: boolean): () => void {
  if (!target || !active) return () => undefined;
  let counts = flagCounts.get(target);
  if (!counts) {
    counts = new Map<string, number>();
    flagCounts.set(target, counts);
  }
  const next = (counts.get(attribute) ?? 0) + 1;
  counts.set(attribute, next);
  if (next === 1) target.setAttribute(attribute, "true");
  let released = false;
  return () => {
    if (released) return;
    released = true;
    const currentCounts = flagCounts.get(target);
    if (!currentCounts) return;
    const remaining = (currentCounts.get(attribute) ?? 1) - 1;
    if (remaining <= 0) {
      currentCounts.delete(attribute);
      target.removeAttribute(attribute);
      if (currentCounts.size === 0) flagCounts.delete(target);
    } else {
      currentCounts.set(attribute, remaining);
    }
  };
}

/**
 * Ref-counted `data-*` attribute hoisted onto `document.body` so studio CSS can
 * react to mobile sheets, dock state, and coaches without broad `:has(...)` scans.
 */
export function useStudioBodyFlag(attribute: string, active: boolean): void {
  useLayoutEffect(() => {
    if (typeof document === "undefined") return;
    return acquireFlag(document.body, attribute, active);
  }, [attribute, active]);
}

/**
 * Ref-counted dock state flags hoisted onto `:root`/editor and `document.body`
 * from `StudioMobileEditingDock` so global floating chrome avoids `:has(...)`.
 */
export function useStudioMobileDockChromeFlags(
  dockRef: RefObject<HTMLElement | null>,
  flags: {
    readonly dockPresent: boolean;
    readonly dockCompact: boolean;
    readonly selectionActionsOpen: boolean;
    readonly drawSheetActive: boolean;
    readonly sheetActive: boolean;
    readonly coachActive: boolean;
  },
): void {
  const { dockPresent, dockCompact, selectionActionsOpen, drawSheetActive, sheetActive, coachActive } = flags;
  useLayoutEffect(() => {
    if (typeof document === "undefined" || !dockCompact) return;
    const doc = dockRef.current?.ownerDocument ?? document;
    const editor = dockRef.current?.closest<HTMLElement>('[data-studio-editor="true"]');
    const releaseRoot = acquireFlag(doc.documentElement, "data-studio-mobile-dock-compact", true);
    const releaseEditor = editor && editor !== doc.documentElement
      ? acquireFlag(editor, "data-studio-mobile-dock-compact", true)
      : undefined;
    return () => {
      releaseRoot();
      releaseEditor?.();
    };
  }, [dockRef, dockCompact]);
  useStudioBodyFlag("data-studio-mobile-dock-present", dockPresent);
  useStudioBodyFlag("data-studio-mobile-selection-actions-open", selectionActionsOpen);
  useStudioBodyFlag("data-studio-mobile-draw-sheet-active", drawSheetActive);
  useStudioBodyFlag("data-studio-mobile-sheet-active", sheetActive);
  useStudioBodyFlag("data-studio-mobile-coach-active", coachActive);
}
