import type {
  Dispatch,
  KeyboardEvent as ReactKeyboardEvent,
  MouseEvent as ReactMouseEvent,
  MutableRefObject,
  RefObject,
  SetStateAction,
} from "react";
import { CANVAS_W } from "../studio-assets";
import type { StudioEditorMutationTicket } from "../workspace/editor-scope";
import type { El } from "../studio-element-model";
import { finitePositiveGroupResizeBounds } from "../workspace/group-resize-bounds";
import type { StudioGroupUniformResizeBounds } from "../studio-group-uniform-resize";
import type { CanvasImagePlacement } from "../studio-image-placement";
import { resolveStudioInsertTarget } from "../workspace/insert-drag-core";
import {
  isEffectivelyHidden,
  isEffectivelyLocked,
  type LayerGroup,
} from "../layer/layers";
import { preloadStudioAssetMenuPanel } from "../studio-page-lazy-ui";
import { isStudioViewToolsHudEventTarget } from "../project/page-shell-runtime";
import {
  planStudioViewRestore,
  planStudioViewScrollToDocumentPoint,
  projectStudioViewPointToDocument,
  resolveStudioVisibleDocumentPlacement,
  type StudioViewRotation,
  type StudioViewSnapshot,
  type StudioVisibleDocumentPlacement,
} from "../studio-view-controls";

export interface StudioGroupResizeSession {
  phase: "active" | "cancel-requested" | "settling";
  selectedIds: string[];
  sourceBounds: StudioGroupUniformResizeBounds;
  sourceElements: El[];
  /** O(1) persisted-project generation fence; sample payloads are never serialized at begin. */
  sourceDocumentGeneration: number;
  pageId: string;
  masterEditMode: boolean;
  mutationTicket: StudioEditorMutationTicket;
}

export function computeStudioMinimapClickScrollTarget(input: {
  readonly clientX: number;
  readonly clientY: number;
  readonly rect: {
    readonly left: number;
    readonly top: number;
    readonly width: number;
    readonly height: number;
  };
  readonly canvasWidth?: number;
  readonly canvasHeight: number;
  readonly canvasFlipH: boolean;
  readonly canvasRotation: StudioViewRotation;
  readonly scale: number;
  readonly viewportWidth: number;
  readonly viewportHeight: number;
}): { readonly scrollLeft: number; readonly scrollTop: number } {
  const mx = input.clientX - input.rect.left;
  const my = input.clientY - input.rect.top;
  return planStudioViewScrollToDocumentPoint({
    documentWidth: input.canvasWidth ?? CANVAS_W,
    documentHeight: input.canvasHeight,
    canvasFlipH: input.canvasFlipH,
    canvasRotation: input.canvasRotation,
    scale: input.scale,
    viewportWidth: input.viewportWidth,
    viewportHeight: input.viewportHeight,
    x: (mx / input.rect.width) * (input.canvasWidth ?? CANVAS_W),
    y: (my / input.rect.height) * input.canvasHeight,
  });
}

export function resolveStudioMinimapArrowScrollDelta(
  key: string,
  viewportWidth: number,
  viewportHeight: number,
): { readonly dx: number; readonly dy: number } | null {
  const stepX = viewportWidth / 4;
  const stepY = viewportHeight / 4;
  if (key === "ArrowLeft") return { dx: -stepX, dy: 0 };
  if (key === "ArrowRight") return { dx: stepX, dy: 0 };
  if (key === "ArrowUp") return { dx: 0, dy: -stepY };
  if (key === "ArrowDown") return { dx: 0, dy: stepY };
  return null;
}

export function projectStudioHostClientPointToDocument(input: {
  readonly clientX: number;
  readonly clientY: number;
  readonly hostRect: {
    readonly left: number;
    readonly top: number;
    readonly width: number;
    readonly height: number;
  };
  readonly canvasWidth?: number;
  readonly canvasHeight: number;
  readonly canvasFlipH: boolean;
  readonly canvasRotation: StudioViewRotation;
}): { readonly x: number; readonly y: number } | null {
  if (!(input.hostRect.width > 0) || !(input.hostRect.height > 0)) return null;
  const quarterTurn = input.canvasRotation === 90 || input.canvasRotation === 270;
  const viewWidth = quarterTurn ? input.canvasHeight : (input.canvasWidth ?? CANVAS_W);
  const viewHeight = quarterTurn ? (input.canvasWidth ?? CANVAS_W) : input.canvasHeight;
  return projectStudioViewPointToDocument({
    documentWidth: input.canvasWidth ?? CANVAS_W,
    documentHeight: input.canvasHeight,
    canvasFlipH: input.canvasFlipH,
    canvasRotation: input.canvasRotation,
    x: ((input.clientX - input.hostRect.left) / input.hostRect.width) * viewWidth,
    y: ((input.clientY - input.hostRect.top) / input.hostRect.height) * viewHeight,
  });
}

export function resolveStudioHostVisibleCanvasPlacement(input: {
  readonly canvasWidth?: number;
  readonly canvasHeight: number;
  readonly canvasFlipH: boolean;
  readonly canvasRotation: StudioViewRotation;
  readonly hostRect: {
    readonly left: number;
    readonly top: number;
    readonly right: number;
    readonly bottom: number;
  };
  readonly viewportRect: {
    readonly left: number;
    readonly top: number;
    readonly right: number;
    readonly bottom: number;
  };
}) {
  return resolveStudioVisibleDocumentPlacement({
    documentWidth: input.canvasWidth ?? CANVAS_W,
    documentHeight: input.canvasHeight,
    canvasFlipH: input.canvasFlipH,
    canvasRotation: input.canvasRotation,
    hostRect: {
      left: input.hostRect.left,
      top: input.hostRect.top,
      right: input.hostRect.right,
      bottom: input.hostRect.bottom,
    },
    viewportRect: {
      left: input.viewportRect.left,
      top: input.viewportRect.top,
      right: input.viewportRect.right,
      bottom: input.viewportRect.bottom,
    },
  });
}

export function resolveStudioHostCanvasInsertionTarget(input: {
  readonly selected: El | null;
  readonly canvasWidth?: number;
  readonly canvasHeight: number;
  readonly activePageId: string;
  readonly masterEditMode: boolean;
  readonly getVisiblePlacement: () => StudioVisibleDocumentPlacement | null;
}): {
  key: string;
  center: { x: number; y: number };
  placement: CanvasImagePlacement;
} {
  const selectedFrame = input.selected?.type === "frame"
    ? {
        x: input.selected.x,
        y: input.selected.y,
        width: input.selected.width,
        height: input.selected.height,
      }
    : null;
  const visible = selectedFrame ? null : input.getVisiblePlacement();
  const target = resolveStudioInsertTarget({
    documentWidth: input.canvasWidth ?? CANVAS_W,
    documentHeight: input.canvasHeight,
    selectedFrame,
    viewport: visible,
  });
  const inset = target.source === "selected-frame"
    ? Math.max(10, Math.min(28, Math.min(target.bounds.width, target.bounds.height) * 0.04))
    : Math.max(16, Math.min(40, Math.min(target.bounds.width, target.bounds.height) * 0.05));
  const key = target.source === "selected-frame" && input.selected?.type === "frame"
    ? `${input.activePageId}:${input.masterEditMode ? "master" : "page"}:frame:${input.selected.id}`
    : `${input.activePageId}:${input.masterEditMode ? "master" : "page"}:view:${Math.round(target.anchor.x / 80)}:${Math.round(target.anchor.y / 80)}`;
  return {
    key,
    center: target.anchor,
    placement: {
      anchor: target.anchor,
      bounds: target.bounds,
      inset,
    },
  };
}

export function validateStudioSelectionResizeBegin(input: {
  readonly selectedIds: readonly string[];
  readonly currentElements: readonly El[];
  readonly activeGroups: LayerGroup[];
  readonly sourceBounds: StudioGroupUniformResizeBounds;
  readonly activeSurfaceReviewLocked: boolean;
}): { readonly ok: true; readonly sourceElements: El[] } | { readonly ok: false } {
  const uniqueIds = new Set(input.selectedIds);
  const currentById = new Map(input.currentElements.map((element) => [element.id, element]));
  const singleDrawResize =
    input.selectedIds.length === 1
    && currentById.get(input.selectedIds[0]!)?.type === "draw";
  if (
    (input.selectedIds.length < 2 && !singleDrawResize) ||
    uniqueIds.size !== input.selectedIds.length ||
    !finitePositiveGroupResizeBounds(input.sourceBounds) ||
    input.activeSurfaceReviewLocked ||
    input.selectedIds.some((id) => !currentById.has(id)) ||
    input.selectedIds.some((id) => {
      const element = currentById.get(id);
      return Boolean(element && isEffectivelyLocked(element, input.activeGroups));
    }) ||
    input.selectedIds.some((id) => {
      const element = currentById.get(id);
      return Boolean(element && isEffectivelyHidden(element, input.activeGroups));
    })
  ) {
    return { ok: false };
  }
  return {
    ok: true,
    sourceElements: input.selectedIds.map((id) => currentById.get(id)!),
  };
}

export function validateStudioSelectionResizeCommit(input: {
  readonly session: StudioGroupResizeSession;
  readonly currentIds: readonly string[];
  readonly currentElements: readonly El[];
  readonly targetBounds: StudioGroupUniformResizeBounds;
  readonly rotationDeg: number;
  readonly documentGeneration: number;
  readonly currentPageId: string;
  readonly masterEditMode: boolean;
  readonly activeSurfaceReviewLocked: boolean;
  readonly canApplyMutation: boolean;
}): boolean {
  const currentIdSet = new Set(input.currentIds);
  const currentById = new Map(input.currentElements.map((element) => [element.id, element]));
  const selectionStillMatches =
    input.currentIds.length === input.session.selectedIds.length &&
    currentIdSet.size === input.currentIds.length &&
    input.session.selectedIds.every((id) => currentIdSet.has(id));
  const sourceStillMatches = input.session.sourceElements.every(
    (element) => currentById.get(element.id) === element,
  );
  return !(
    !finitePositiveGroupResizeBounds(input.targetBounds) ||
    !Number.isFinite(input.rotationDeg) ||
    !selectionStillMatches ||
    !sourceStillMatches ||
    input.documentGeneration !== input.session.sourceDocumentGeneration ||
    input.currentPageId !== input.session.pageId ||
    input.masterEditMode !== input.session.masterEditMode ||
    input.activeSurfaceReviewLocked ||
    !input.canApplyMutation
  );
}

export function runStudioMobileKeyboardInsetEffect(
  isMobile: boolean,
  setMobileKeyboardInset: Dispatch<SetStateAction<number>>,
): (() => void) | undefined {
  if (!isMobile || !globalThis.visualViewport) {
    setMobileKeyboardInset(0);
    return undefined;
  }
  const viewport = globalThis.visualViewport;
  const updateInset = () => {
    const occluded = Math.max(
      0,
      globalThis.innerHeight - viewport.height - viewport.offsetTop,
    );
    setMobileKeyboardInset(occluded >= 80 ? Math.round(occluded) : 0);
  };
  updateInset();
  viewport.addEventListener("resize", updateInset);
  viewport.addEventListener("scroll", updateInset);
  return () => {
    viewport.removeEventListener("resize", updateInset);
    viewport.removeEventListener("scroll", updateInset);
  };
}

export function runStudioCloseViewToolWithFocus({
  options = {}, wrapRef, lastNonViewHudFocusRef, viewTool, setViewTool,
}: {
  readonly options?: { preferCanvas?: boolean };
  readonly wrapRef: RefObject<HTMLDivElement | null>;
  readonly lastNonViewHudFocusRef: MutableRefObject<HTMLElement | null>;
  readonly viewTool: "zoom" | "rotate" | null;
  readonly setViewTool: Dispatch<SetStateAction<"zoom" | "rotate" | null>>;
}): void {
  const activeElement = document.activeElement;
  const focusOwnedByHud = activeElement instanceof HTMLElement
    && activeElement.closest("[data-studio-view-tools-hud]") !== null;
  const canvas = wrapRef.current
    ?? document.querySelector<HTMLElement>("[data-studio-canvas-viewport]");
  const remembered = lastNonViewHudFocusRef.current;
  const rememberedAvailable = remembered?.isConnected
    && remembered.closest('[aria-disabled="true"], [inert], [hidden]') === null;
  const currentModeTrigger = viewTool
    ? document.querySelector<HTMLElement>(`[data-studio-view-tool-trigger="${viewTool}"]`)
    : null;
  const triggerAvailable = currentModeTrigger?.isConnected
    && currentModeTrigger.closest('[aria-disabled="true"], [inert], [hidden]') === null;
  const restoreTarget = options.preferCanvas
    ? canvas
    : rememberedAvailable
      ? remembered
      : triggerAvailable
        ? currentModeTrigger
        : canvas;

  setViewTool(null);
  if (!focusOwnedByHud || !restoreTarget) return;
  globalThis.requestAnimationFrame(() => restoreTarget.focus({ preventScroll: true }));
}

export function runStudioViewRestoreEffect({
  viewTransformSuppressed, captureSuppressedViewRef, wrapRef, activePageId, canvasH, canvasW = CANVAS_W, updateScrollPosRef,
}: {
  readonly viewTransformSuppressed: boolean;
  readonly captureSuppressedViewRef: MutableRefObject<StudioViewSnapshot | null>;
  readonly wrapRef: RefObject<HTMLDivElement | null>;
  readonly activePageId: string;
  readonly canvasW?: number;
  readonly canvasH: number;
  readonly updateScrollPosRef: MutableRefObject<() => void>;
}): void {
  if (viewTransformSuppressed) return;
  const snapshot = captureSuppressedViewRef.current;
  const wrap = wrapRef.current;
  if (!snapshot || !wrap) return;
  const restored = planStudioViewRestore({
    snapshot,
    pageId: activePageId,
    viewportWidth: wrap.clientWidth,
    viewportHeight: wrap.clientHeight,
    canvasWidth: canvasW,
    canvasHeight: canvasH,
  });
  if (!restored) return;
  captureSuppressedViewRef.current = null;
  wrap.scrollLeft = restored.scrollLeft;
  wrap.scrollTop = restored.scrollTop;
  updateScrollPosRef.current();
}

export function runStudioMutationScopeResetEffect({
  previousMutationScopeRef, mutationScopeKey, sharedDocumentSaveAbortRef,
  sharedDocumentRestoreAbortRef, ownerDetailAbortRef, documentRevalidateAbortRef,
  serverRevisionAbortRef, serverRevisionRequestRef, documentSaveInFlightRef,
  setSaving, setIsExporting, setServerRevisionLoading, setFxPanelLoading,
}: {
  readonly previousMutationScopeRef: MutableRefObject<string>;
  readonly mutationScopeKey: string;
  readonly sharedDocumentSaveAbortRef: MutableRefObject<AbortController | null>;
  readonly sharedDocumentRestoreAbortRef: MutableRefObject<AbortController | null>;
  readonly ownerDetailAbortRef: MutableRefObject<AbortController | null>;
  readonly documentRevalidateAbortRef: MutableRefObject<AbortController | null>;
  readonly serverRevisionAbortRef: MutableRefObject<AbortController | null>;
  readonly serverRevisionRequestRef: MutableRefObject<number>;
  readonly documentSaveInFlightRef: MutableRefObject<boolean>;
  readonly setSaving: Dispatch<SetStateAction<boolean>>;
  readonly setIsExporting: Dispatch<SetStateAction<boolean>>;
  readonly setServerRevisionLoading: Dispatch<SetStateAction<boolean>>;
  readonly setFxPanelLoading: Dispatch<SetStateAction<boolean>>;
}): void {
  if (previousMutationScopeRef.current === mutationScopeKey) return;
  previousMutationScopeRef.current = mutationScopeKey;
  sharedDocumentSaveAbortRef.current?.abort();
  sharedDocumentRestoreAbortRef.current?.abort();
  ownerDetailAbortRef.current?.abort();
  documentRevalidateAbortRef.current?.abort();
  serverRevisionAbortRef.current?.abort();
  serverRevisionRequestRef.current += 1;
  documentSaveInFlightRef.current = false;
  setSaving(false);
  setIsExporting(false);
  setServerRevisionLoading(false);
  setFxPanelLoading(false);
}

export function buildStudioWrapPanAndMinimapHandlers({
  isSpacePressed, tool, isPanning, setIsPanning, wrapRef, panStartRef,
  flushScrollViewportCommitRef, canvasH, canvasW = CANVAS_W, canvasFlipH, canvasRotation, effScale, updateScrollPos,
}: {
  readonly isSpacePressed: boolean;
  readonly tool: string;
  readonly isPanning: boolean;
  readonly setIsPanning: Dispatch<SetStateAction<boolean>>;
  readonly wrapRef: RefObject<HTMLDivElement | null>;
  readonly panStartRef: MutableRefObject<{ scrollLeft: number; scrollTop: number; clientX: number; clientY: number }>;
  readonly flushScrollViewportCommitRef: MutableRefObject<() => void>;
  readonly canvasW?: number;
  readonly canvasH: number;
  readonly canvasFlipH: boolean;
  readonly canvasRotation: StudioViewRotation;
  readonly effScale: number;
  readonly updateScrollPos: () => void;
}) {
  return {
    onWrapMouseDown: (e: ReactMouseEvent) => {
      if (isStudioViewToolsHudEventTarget(e.target)) return;
      if (!isSpacePressed && tool !== "hand") return;
      setIsPanning(true);
      const wrap = wrapRef.current;
      if (!wrap) return;
      panStartRef.current = {
        scrollLeft: wrap.scrollLeft,
        scrollTop: wrap.scrollTop,
        clientX: e.clientX,
        clientY: e.clientY,
      };
    },
    onWrapMouseMove: (e: ReactMouseEvent) => {
      if (!isPanning) return;
      const wrap = wrapRef.current;
      if (!wrap) return;
      const dx = e.clientX - panStartRef.current.clientX;
      const dy = e.clientY - panStartRef.current.clientY;
      wrap.scrollLeft = panStartRef.current.scrollLeft - dx;
      wrap.scrollTop = panStartRef.current.scrollTop - dy;
    },
    onWrapMouseUp: () => {
      setIsPanning(false);
      flushScrollViewportCommitRef.current();
    },
    onMinimapClick: (e: ReactMouseEvent<HTMLDivElement>) => {
      const wrap = wrapRef.current;
      if (!wrap) return;
      const target = computeStudioMinimapClickScrollTarget({
        clientX: e.clientX, clientY: e.clientY, rect: e.currentTarget.getBoundingClientRect(),
        canvasWidth: canvasW, canvasHeight: canvasH, canvasFlipH, canvasRotation, scale: effScale,
        viewportWidth: wrap.clientWidth, viewportHeight: wrap.clientHeight,
      });
      wrap.scrollLeft = target.scrollLeft;
      wrap.scrollTop = target.scrollTop;
      updateScrollPos();
    },
    onMinimapKeyDown: (e: ReactKeyboardEvent<HTMLDivElement>) => {
      const wrap = wrapRef.current;
      if (!wrap) return;
      const delta = resolveStudioMinimapArrowScrollDelta(e.key, wrap.clientWidth, wrap.clientHeight);
      if (!delta) return;
      e.preventDefault();
      wrap.scrollLeft += delta.dx;
      wrap.scrollTop += delta.dy;
      updateScrollPos();
    },
  };
}

export function runStudioCompanionPanelCommand({
  command, setMenu, setTool, companionPendingTextTimerRef,
  setLeftPanelOpenWithOverride, companionUiRef, setStudioUiDensityFromCompanion,
  setCharacterShaperOpen, setBg3dOpen, setCanvasOnlyMode,
}: {
  readonly command: string;
  readonly setMenu: (next: "template" | "bubble" | "aiAssist" | null) => void;
  readonly setTool: (next: "select") => void;
  readonly companionPendingTextTimerRef: MutableRefObject<ReturnType<typeof globalThis.setTimeout> | null>;
  readonly setLeftPanelOpenWithOverride: (open: boolean) => void;
  readonly companionUiRef: MutableRefObject<{ uiDensityMode: string; canvasOnlyMode: boolean }>;
  readonly setStudioUiDensityFromCompanion: (density: "simple") => void;
  readonly setCharacterShaperOpen: Dispatch<SetStateAction<boolean>>;
  readonly setBg3dOpen: Dispatch<SetStateAction<boolean>>;
  readonly setCanvasOnlyMode: Dispatch<SetStateAction<boolean>>;
}): void {
  switch (command) {
    case "template":
      preloadStudioAssetMenuPanel();
      setMenu("template");
      break;
    case "bubble":
      setMenu("bubble");
      break;
    case "text":
      setMenu(null);
      setTool("select");
      if (companionPendingTextTimerRef.current !== null) {
        globalThis.clearTimeout(companionPendingTextTimerRef.current);
      }
      companionPendingTextTimerRef.current = globalThis.setTimeout(() => {
        companionPendingTextTimerRef.current = null;
        window.dispatchEvent(new CustomEvent("studio-companion-add-text"));
      }, 0);
      break;
    case "layers":
      setLeftPanelOpenWithOverride(true);
      if (companionUiRef.current.uiDensityMode === "focus") {
        setStudioUiDensityFromCompanion("simple");
      }
      break;
    case "ai":
      setMenu("aiAssist");
      break;
    case "3d-character":
      setCharacterShaperOpen(true);
      break;
    case "3d-bg":
      setBg3dOpen(true);
      break;
    case "focus-primary":
      try {
        window.focus();
      } catch {
        // ignore
      }
      break;
    case "toggle-canvas-only":
      setCanvasOnlyMode(!companionUiRef.current.canvasOnlyMode);
      break;
    case "enter-canvas-only":
      setCanvasOnlyMode(true);
      break;
    case "exit-canvas-only":
      setCanvasOnlyMode(false);
      break;
    default:
      break;
  }
}
