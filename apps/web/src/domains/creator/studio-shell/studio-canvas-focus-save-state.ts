import { useEffect, useState, useSyncExternalStore } from "react";

import type { StudioSelectionKind } from "../selection/StudioSelectionContextBar";
import type { StudioSurfaceRect } from "../studio-oncanvas-command-surfaces";
import {
  getStudioReliabilityStatusSnapshot,
  subscribeStudioReliabilityStatus,
} from "../studio-reliability-status-store";
import {
  EMPTY_STUDIO_SAVE_SYNC_SIGNALS,
  resolveSaveSyncStatusFromSignals,
  type StudioSaveSyncSignalStore,
} from "../workspace/save-sync-signals";

export type StudioCanvasFocusSaveState = "saved" | "saving" | "unsaved" | "attention";

export const SELECTION_BOUNDS_MUTATION_ATTRIBUTES = [
  "data-studio-selection-bounds",
  "data-studio-selection-count",
  "data-studio-selection-kind",
  "data-studio-selected",
  "data-studio-element-selected",
  "aria-selected",
  "style",
] as const;

const NOOP_SYNC_SUBSCRIBE = () => () => {};
const SELECTION_BOUNDS_EXCLUDED_ANCESTORS =
  '.studio-drawing-clarity-context-row, [data-studio-selection-command-lane="true"], [data-studio-selection-context-bar="true"], [data-studio-select-options="true"], [data-studio-canvas-focus-bar="true"]';
const DOM_SAVE_ATTRS = [
  "data-state",
  "data-save-state",
  "data-studio-local-save-state",
  "data-studio-save-receipt",
  "data-studio-pending-operations",
  "data-studio-cloud-sync-status",
];

interface DomSaveSnapshot {
  readonly dotState: string | null;
  readonly centerState: string | null;
  readonly centerReceipt: string | null;
  readonly centerPending: number;
  readonly centerCloud: string | null;
  readonly barState: string | null;
}

function readDomSaveSnapshot(): DomSaveSnapshot {
  if (typeof document === "undefined") {
    return {
      dotState: null,
      centerState: null,
      centerReceipt: null,
      centerPending: 0,
      centerCloud: null,
      barState: null,
    };
  }
  const center = document.querySelector("[data-studio-save-sync-status-center] [data-studio-local-save-state]");
  const rawPending = Number(center?.getAttribute("data-studio-pending-operations") ?? "0");
  return {
    dotState: document.querySelector(".studio-drawing-save-dot")?.getAttribute("data-state") ?? null,
    centerState: center?.getAttribute("data-studio-local-save-state") ?? null,
    centerReceipt: center?.getAttribute("data-studio-save-receipt") ?? null,
    centerPending: Number.isFinite(rawPending) && rawPending > 0 ? rawPending : 0,
    centerCloud: center?.getAttribute("data-studio-cloud-sync-status") ?? null,
    barState: document.querySelector("[data-studio-save-status-bar]")?.getAttribute("data-save-state") ?? null,
  };
}

/** 신뢰성 스토어·saveSyncStore·DOM 저장 표시를 통합해 집중 바의 보관 상태를 거짓 없이 도출한다. */
export function useStudioFocusBarSaveState(options?: {
  readonly saving?: boolean;
  readonly saveSyncStore?: StudioSaveSyncSignalStore;
  readonly enabled?: boolean;
}): StudioCanvasFocusSaveState {
  const enabled = options?.enabled ?? true;
  const saving = options?.saving ?? false;
  const saveSyncStore = options?.saveSyncStore;
  const reliability = useSyncExternalStore(
    enabled ? subscribeStudioReliabilityStatus : NOOP_SYNC_SUBSCRIBE,
    getStudioReliabilityStatusSnapshot,
    getStudioReliabilityStatusSnapshot,
  );
  const storeSignals = useSyncExternalStore(
    enabled && saveSyncStore ? saveSyncStore.subscribe : NOOP_SYNC_SUBSCRIBE,
    () => (enabled && saveSyncStore ? saveSyncStore.getSignals() : EMPTY_STUDIO_SAVE_SYNC_SIGNALS),
    () => EMPTY_STUDIO_SAVE_SYNC_SIGNALS,
  );
  const [domSave, setDomSave] = useState<DomSaveSnapshot>(readDomSaveSnapshot);

  useEffect(() => {
    if (!enabled || typeof document === "undefined") return undefined;
    const sync = () => {
      const next = readDomSaveSnapshot();
      setDomSave((prev) =>
        prev.dotState === next.dotState
        && prev.centerState === next.centerState
        && prev.centerReceipt === next.centerReceipt
        && prev.centerPending === next.centerPending
        && prev.centerCloud === next.centerCloud
        && prev.barState === next.barState
          ? prev
          : next,
      );
    };
    sync();
    const observer = new MutationObserver(sync);
    observer.observe(document.documentElement, {
      subtree: true,
      attributes: true,
      attributeFilter: DOM_SAVE_ATTRS,
      childList: true,
    });
    if (typeof window !== "undefined") window.addEventListener("toonstudio:save-sync-updated", sync);
    return () => {
      observer.disconnect();
      if (typeof window !== "undefined") window.removeEventListener("toonstudio:save-sync-updated", sync);
    };
  }, [enabled]);

  if (!enabled) return "saved";

  const hasAttention = reliability.save?.level === "failed"
    || reliability.save?.level === "degraded"
    || reliability.storage?.level === "failed"
    || reliability.storage?.level === "degraded";
  const storeStatus = saveSyncStore ? resolveSaveSyncStatusFromSignals(storeSignals) : null;
  const storeFailed = saveSyncStore !== undefined && (
    storeSignals.leadership === "follower"
    || !storeStatus?.localDurable
    || (storeSignals.lastFailureAtMs !== null
      && (storeSignals.lastReceipt === null || storeSignals.lastFailureAtMs > storeSignals.lastReceipt.savedAtMs))
  );
  if (
    hasAttention
    || storeFailed
    || domSave.dotState === "problem"
    || domSave.centerState === "readonly"
    || domSave.centerState === "failed"
    || domSave.barState === "readonly"
    || domSave.barState === "failed"
    || domSave.barState === "offline"
    || domSave.barState === "server-unavailable"
  ) {
    return "attention";
  }

  const storePending = storeStatus !== null
    && (storeStatus.pendingOperationsCount > 0 || storeStatus.cloudSyncStatus === "pending");
  if (
    saving
    || storePending
    || domSave.dotState === "saving"
    || domSave.centerPending > 0
    || domSave.centerState === "pending"
    || domSave.centerCloud === "pending"
    || domSave.barState === "saving"
    || domSave.barState === "reconnecting"
  ) {
    return "saving";
  }

  if (saveSyncStore) return storeSignals.lastReceipt !== null ? "saved" : "unsaved";
  if (domSave.centerState !== null) {
    return domSave.centerState === "saved" && domSave.centerReceipt === "true" ? "saved" : "unsaved";
  }
  if (domSave.dotState !== null) return domSave.dotState === "saved" ? "saved" : "unsaved";
  return "unsaved";
}

export function syncUiDensityFromFocusMode(mode: "focus" | "simple", onlyIfFocus = false): void {
  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent("toonstudio:sync-ui-density", { detail: { mode, onlyIfFocus } }));
  }
}

function isElementVisibleForBounds(element: Element): boolean {
  if (!element.isConnected || element.closest(SELECTION_BOUNDS_EXCLUDED_ANCESTORS)) return false;
  if (typeof getComputedStyle !== "function") return true;
  for (let cur: Element | null = element; cur; cur = cur.parentElement) {
    const style = getComputedStyle(cur);
    if (style.display === "none" || style.visibility === "hidden") return false;
  }
  return true;
}

export function rectFromElement(element: Element | null): StudioSurfaceRect | null {
  if (!element || !isElementVisibleForBounds(element)) return null;
  const rect = element.getBoundingClientRect();
  return rect.width > 0 && rect.height > 0
    ? { left: rect.left, top: rect.top, width: rect.width, height: rect.height }
    : null;
}

function unionRects(rects: readonly StudioSurfaceRect[]): StudioSurfaceRect | null {
  let minLeft = Infinity;
  let minTop = Infinity;
  let maxRight = -Infinity;
  let maxBottom = -Infinity;
  for (const rect of rects) {
    if (rect.width <= 0 || rect.height <= 0) continue;
    minLeft = Math.min(minLeft, rect.left);
    minTop = Math.min(minTop, rect.top);
    maxRight = Math.max(maxRight, rect.left + rect.width);
    maxBottom = Math.max(maxBottom, rect.top + rect.height);
  }
  return Number.isFinite(minLeft) && maxRight > minLeft && maxBottom > minTop
    ? { left: minLeft, top: minTop, width: maxRight - minLeft, height: maxBottom - minTop }
    : null;
}

interface KonvaNodeLike {
  readonly nodes?: () => readonly unknown[];
  readonly isVisible?: () => boolean;
  readonly getClientRect?: (config?: { skipShadow?: boolean }) => {
    x: number;
    y: number;
    width: number;
    height: number;
  };
}

interface KonvaStageLike {
  readonly container?: () => Element | null;
  readonly content?: HTMLElement | null;
  readonly width?: () => number;
  readonly height?: () => number;
  readonly find?: (selector: string) => readonly KonvaNodeLike[];
}

function readKonvaSelectionSnapshotAndRect(): {
  readonly rect: StudioSurfaceRect | null;
  readonly count: number;
} {
  const stages = (globalThis as { readonly Konva?: { readonly stages?: readonly KonvaStageLike[] } }).Konva?.stages;
  if (!Array.isArray(stages) || stages.length === 0 || typeof document === "undefined") {
    return { rect: null, count: 0 };
  }
  const viewport = document.querySelector("[data-studio-canvas-viewport]");
  const rects: StudioSurfaceRect[] = [];
  let selectedCount = 0;
  for (const stage of stages) {
    const container = stage.container?.();
    const hostEl = stage.content ?? container ?? null;
    if (!container?.isConnected || (viewport && !viewport.contains(container)) || !hostEl || !isElementVisibleForBounds(hostEl)) {
      continue;
    }
    const hostRect = hostEl.getBoundingClientRect();
    if (hostRect.width <= 0 || hostRect.height <= 0) continue;
    const baseWidth = hostEl instanceof HTMLElement && hostEl.offsetWidth > 0 ? hostEl.offsetWidth : (stage.width?.() ?? hostRect.width);
    const baseHeight = hostEl instanceof HTMLElement && hostEl.offsetHeight > 0 ? hostEl.offsetHeight : (stage.height?.() ?? hostRect.height);
    const scaleX = baseWidth > 0 ? hostRect.width / baseWidth : 1;
    const scaleY = baseHeight > 0 ? hostRect.height / baseHeight : scaleX;
    for (const node of stage.find?.("Transformer, .studio-group-selection-overlay, .studio-draw-selection-indicator") ?? []) {
      if (node.isVisible?.() === false) continue;
      const attached = node.nodes?.();
      if (Array.isArray(attached) && attached.length === 0) continue;
      const box = node.getClientRect?.({ skipShadow: true });
      if (!box || box.width <= 0 || box.height <= 0) continue;
      selectedCount = Math.max(selectedCount, Array.isArray(attached) ? attached.length : 1);
      rects.push({
        left: hostRect.left + box.x * scaleX,
        top: hostRect.top + box.y * scaleY,
        width: box.width * scaleX,
        height: box.height * scaleY,
      });
    }
  }
  return { rect: unionRects(rects), count: selectedCount };
}

export function readSelectionRectFromCanvas(): StudioSurfaceRect | null {
  if (typeof document === "undefined") return null;
  const explicitBounds = rectFromElement(document.querySelector('[data-studio-selection-bounds="true"]'));
  if (explicitBounds) return explicitBounds;
  const viewport = document.querySelector("[data-studio-canvas-viewport]");
  if (viewport) {
    const domRects: StudioSurfaceRect[] = [];
    for (const candidate of viewport.querySelectorAll(
      '[data-studio-selection-box="true"], [data-studio-canvas-selection-bounds="true"], [data-studio-selected="true"], [data-studio-element-selected="true"], [aria-selected="true"]',
    )) {
      const rect = rectFromElement(candidate);
      if (rect) domRects.push(rect);
    }
    const combined = unionRects(domRects);
    if (combined) return combined;
  }
  return readKonvaSelectionSnapshotAndRect().rect;
}

export function readFocusCanvasSelectionSnapshot(): {
  readonly count: number;
  readonly kind: StudioSelectionKind;
} {
  if (typeof document === "undefined") return { count: 0, kind: "object" };
  const boundsEl = document.querySelector<HTMLElement>('[data-studio-selection-bounds="true"]');
  if (boundsEl && isElementVisibleForBounds(boundsEl)) {
    const rawCount = Number(boundsEl.getAttribute("data-studio-selection-count") ?? "1");
    const kindAttr = boundsEl.getAttribute("data-studio-selection-kind");
    const kind: StudioSelectionKind = kindAttr === "bubble" || kindAttr === "stroke" ? kindAttr : "object";
    if (Number.isFinite(rawCount) && rawCount > 0) return { count: rawCount, kind };
  }
  const lane = document.querySelector<HTMLElement>(
    '[data-studio-selection-command-lane="true"], [data-studio-select-options="true"]',
  );
  if (lane) {
    const text = lane.textContent ?? "";
    const match = /(\d+)\s*(?:개\s*선택|selected)/iu.exec(text);
    const count = match ? Number(match[1]) : 0;
    if (Number.isFinite(count) && count > 0) {
      if (/말풍선|bubble|대사/iu.test(text)) return { count, kind: "bubble" };
      if (/획|stroke|펜/iu.test(text)) return { count, kind: "stroke" };
      return { count, kind: "object" };
    }
  }
  const viewport = document.querySelector("[data-studio-canvas-viewport]");
  if (viewport) {
    const selectedEls = [...viewport.querySelectorAll(
      '[data-studio-selection-box="true"], [data-studio-canvas-selection-bounds="true"], [data-studio-selected="true"], [data-studio-element-selected="true"], [aria-selected="true"]',
    )].filter((el) => isElementVisibleForBounds(el));
    if (selectedEls.length > 0) return { count: selectedEls.length, kind: "object" };
  }
  const konva = readKonvaSelectionSnapshotAndRect();
  return konva.count > 0 ? { count: konva.count, kind: "object" } : { count: 0, kind: "object" };
}
