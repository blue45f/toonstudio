import type { Dispatch, MutableRefObject, SetStateAction } from "react";

import { invertLayerMaskAlpha } from "../layer/studio-layer-mask";
import type { AdvancedFillMaskLike } from "../fill/advanced-fill";
import type { ColorRangeSample } from "../studio-color-range";
import { COLOR_RANGE_MAX_SAMPLES } from "../selection/studio-color-range-limits";
import type { StudioEditorMutationTicket } from "../workspace/editor-scope";
import type { El, ImageEl } from "../studio-element-model";
import { resolveHistoryBrushSource } from "../workspace/history-brush";
import { isEffectivelyHidden, isEffectivelyLocked, type LayerGroup } from "../layer/layers";
import {
  encodeStudioPixelEditResultPng,
  yieldStudioPixelEditMainThread,
  type createStudioPixelEditCanvas,
  type loadStudioPixelEditImage,
} from "../studio-legacy-editor-runtime-helpers";
import { applyMagicWandRegionToSelection } from "../studio-magic-wand";
import {
  resolveStudioMagneticLassoGesture,
  studioMagneticLassoFieldKey,
  type StudioMagneticLassoFieldState,
  type StudioMagneticLassoGestureResolution,
} from "../workspace/magnetic-lasso-authority";
import type { PixelSelectionHistory } from "../studio-pixel-selection-history";
import { loadStudioPixelEditBrushRuntime } from "../project/page-editor-runtime-loaders";
import type { PageState } from "../project/page-state";
import {
  bindPixelSelectionHistory,
  commitPixelSelectionHistory,
  type PixelSelectionHistoryOperation,
} from "../workspace/pixel-selection-session-history";
import {
  quickMaskRasterSize,
  selectionToMask,
  writeQuickMaskTintPixels,
  type QuickMaskDirtyRect,
} from "../workspace/quick-mask";
import { quickSelectionToleranceFromSlider } from "../studio-quick-selection";
import { readMagicWandOptions } from "../selection/magic-wand-options";
import type { MagicWandTraceSize } from "../studio-magic-wand-browser";
import { causeText } from "../workspace/cause-text";
import {
  buildSelectionMaskPlan,
  canvasPointToNormalized,
  isSelectionUsable,
  rasterizeSelectionMask,
  selectionCombineModeForOperation,
  selectionOperationBase,
  type PixelSelection,
  type SelectionFrame,
  type SelectionOperationMode,
  type SelectionToolKind,
  type SelPoint,
} from "../studio-selection-tools";

import { translateBilingualPair } from "@/shared/lib/i18n-bilingual-copy";

export interface StudioQuickSelectStrokeSession {
  elId: string;
  frame: SelectionFrame;
  points: SelPoint[];
  radiusNorm: number;
  target: ImageEl & El;
  base: PixelSelection | null;
  combine: SelectionOperationMode;
  mutationTicket: StudioEditorMutationTicket;
  scanInFlight: boolean;
  scanQueued: boolean;
  finished: boolean;
}

export async function runStudioMagicWandSelectOnTarget({
  target, pos, frame, activeSurfaceReviewLockedRef, groups, wandTolerance, pixelCombine,
  pixelWandRunIdRef, pixelWandActiveRunIdRef, captureStudioMutationTicket,
  canApplyStudioMutation, activePixelSelectionElementId, commitPixelSelectionState,
  setPixelBusy, setError, pointNotFoundMessage, drawReference,
}: {
  readonly target: ImageEl & El;
  readonly pos: { readonly x: number; readonly y: number };
  readonly frame: SelectionFrame;
  readonly activeSurfaceReviewLockedRef: MutableRefObject<boolean>;
  readonly groups: LayerGroup[];
  readonly wandTolerance: number;
  readonly pixelCombine: SelectionOperationMode;
  readonly pixelWandRunIdRef: MutableRefObject<number>;
  readonly pixelWandActiveRunIdRef: MutableRefObject<number | null>;
  readonly captureStudioMutationTicket: () => StudioEditorMutationTicket;
  readonly canApplyStudioMutation: (ticket: StudioEditorMutationTicket) => boolean;
  readonly activePixelSelectionElementId: () => string | null;
  readonly commitPixelSelectionState: (
    next: PixelSelection | null | ((previous: PixelSelection | null) => PixelSelection | null),
    kind: "magic-wand",
  ) => void;
  readonly setPixelBusy: Dispatch<SetStateAction<boolean>>;
  readonly setError: Dispatch<SetStateAction<string | null>>;
  readonly pointNotFoundMessage: string;
  /** 참조 선화를 훑는 크기로 그린다. «참조 선화 레이어 기준»을 켰을 때만 부른다. */
  readonly drawReference?: (target: ImageEl & El, size: MagicWandTraceSize) => Promise<Uint8ClampedArray>;
}): Promise<void> {
  if (
    activeSurfaceReviewLockedRef.current
    || isEffectivelyLocked(target, groups)
    || isEffectivelyHidden(target, groups)
  ) {
    setError(translateBilingualPair("studio.magicWand", "매직완드 대상 레이어의 표시·잠금 상태를 확인해 주세요.", "Check that the layer is visible and unlocked."));
    return;
  }
  const mutationTicket = captureStudioMutationTicket();
  const p = { x: (pos.x - frame.x) / frame.width, y: (pos.y - frame.y) / frame.height };
  const runId = ++pixelWandRunIdRef.current;
  pixelWandActiveRunIdRef.current = runId;
  setPixelBusy(true);
  const { closeGapPx, referenceOnly } = readMagicWandOptions();
  try {
    const { magicWandScanFromImage } = await loadStudioPixelEditBrushRuntime();
    const region = await magicWandScanFromImage(target.src, p.x, p.y, wandTolerance, {
      flipX: target.flipped,
      flipY: target.flippedY,
      closeGapPx,
      drawBoundary: referenceOnly && drawReference ? (size) => drawReference(target, size) : undefined,
    });
    if (!canApplyStudioMutation(mutationTicket)) return;
    if (runId !== pixelWandRunIdRef.current) return;
    if (activePixelSelectionElementId() !== target.id) return;
    commitPixelSelectionState(
      (previous) => applyMagicWandRegionToSelection(
        selectionOperationBase(previous, pixelCombine),
        region,
        selectionCombineModeForOperation(pixelCombine),
      ),
      "magic-wand",
    );
  } catch (err) {
    if (runId === pixelWandRunIdRef.current) setError(causeText(err, pointNotFoundMessage));
  } finally {
    if (pixelWandActiveRunIdRef.current === runId) {
      pixelWandActiveRunIdRef.current = null;
    }
    if (runId === pixelWandRunIdRef.current) setPixelBusy(false);
  }
}

export async function runStudioScanQuickSelectionSession({
  session, quickSelectTolerance, quickSelectRunIdRef, quickSelectActiveRunIdRef,
  quickSelectDragRef, canApplyStudioMutation, activePixelSelectionElementId,
  commitPixelSelectionState, setPixelBusy, setError, scanQuickSelectionSession,
  rubAreaNotFoundMessage,
}: {
  readonly session: StudioQuickSelectStrokeSession;
  readonly quickSelectTolerance: number;
  readonly quickSelectRunIdRef: MutableRefObject<number>;
  readonly quickSelectActiveRunIdRef: MutableRefObject<number | null>;
  readonly quickSelectDragRef: MutableRefObject<StudioQuickSelectStrokeSession | null>;
  readonly canApplyStudioMutation: (ticket: StudioEditorMutationTicket) => boolean;
  readonly activePixelSelectionElementId: () => string | null;
  readonly commitPixelSelectionState: (
    next: PixelSelection | null | ((previous: PixelSelection | null) => PixelSelection | null),
    kind: "magic-wand",
    coalesceKey?: string,
  ) => void;
  readonly setPixelBusy: Dispatch<SetStateAction<boolean>>;
  readonly setError: Dispatch<SetStateAction<string | null>>;
  readonly scanQuickSelectionSession: (session: StudioQuickSelectStrokeSession) => Promise<void>;
  readonly rubAreaNotFoundMessage: string;
}): Promise<void> {
  if (session.scanInFlight) {
    session.scanQueued = true;
    return;
  }
  session.scanInFlight = true;
  const runId = ++quickSelectRunIdRef.current;
  quickSelectActiveRunIdRef.current = runId;
  try {
    const { quickSelectionScanFromImage } = await loadStudioPixelEditBrushRuntime();
    const region = await quickSelectionScanFromImage(
      session.target.src,
      { points: session.points.slice(), radiusNorm: session.radiusNorm },
      quickSelectionToleranceFromSlider(quickSelectTolerance),
      { flipX: session.target.flipped, flipY: session.target.flippedY },
    );
    if (!canApplyStudioMutation(session.mutationTicket)) return;
    if (runId !== quickSelectRunIdRef.current) return;
    if (activePixelSelectionElementId() !== session.target.id) return;
    commitPixelSelectionState(
      () => applyMagicWandRegionToSelection(
        session.base,
        region,
        selectionCombineModeForOperation(session.combine),
      ),
      "magic-wand",
      `quick-selection:${session.target.id}`,
    );
  } catch (err) {
    if (runId === quickSelectRunIdRef.current) {
      setError(err instanceof Error ? err.message : rubAreaNotFoundMessage);
    }
  } finally {
    session.scanInFlight = false;
    if (quickSelectActiveRunIdRef.current === runId) {
      quickSelectActiveRunIdRef.current = null;
    }
    if (session.scanQueued && (quickSelectDragRef.current === session || session.finished)) {
      session.scanQueued = false;
      void scanQuickSelectionSession(session);
    } else if (session.finished) {
      setPixelBusy(false);
    }
  }
}

export async function runStudioColorRangeSample({
  selected, p, setColorRangeSamples, setError, colorPickFailedMessage,
}: {
  readonly selected: El | null;
  readonly p: { readonly x: number; readonly y: number };
  readonly setColorRangeSamples: Dispatch<SetStateAction<ColorRangeSample[]>>;
  readonly setError: Dispatch<SetStateAction<string | null>>;
  readonly colorPickFailedMessage: string;
}): Promise<void> {
  if (selected?.type !== "image") return;
  const target = selected;
  try {
    const { sampleImageColorAt } = await import("../color/color-range-browser");
    const sample = await sampleImageColorAt(target.src, p.x, p.y, {
      flipX: target.flipped,
      flipY: target.flippedY,
    });
    setColorRangeSamples((prev) => [...prev, sample].slice(-COLOR_RANGE_MAX_SAMPLES));
  } catch (err) {
    setError(err instanceof Error ? err.message : colorPickFailedMessage);
  }
}

export function runStudioInvertImageMask({
  kind, selected, activeSurfaceReviewLocked, groups,
  captureStudioMutationTicket, canApplyStudioMutation, isLatestLayerContentMutationLocked,
  loadSourceImage, loadMaskImage, createCanvas, patchEl,
}: {
  readonly kind: "layer" | "filter";
  readonly selected: El | null;
  readonly activeSurfaceReviewLocked: boolean;
  readonly groups: LayerGroup[];
  readonly captureStudioMutationTicket: () => StudioEditorMutationTicket;
  readonly canApplyStudioMutation: (ticket: StudioEditorMutationTicket) => boolean;
  readonly isLatestLayerContentMutationLocked: (elementId: string) => boolean;
  readonly loadSourceImage: typeof loadStudioPixelEditImage;
  readonly loadMaskImage: typeof loadStudioPixelEditImage;
  readonly createCanvas: typeof createStudioPixelEditCanvas;
  readonly patchEl: (id: string, patch: Partial<El>) => boolean;
}): void {
  const existingMaskSrc = selected?.type === "image"
    ? (kind === "layer" ? selected.maskSrc : selected.filterMaskSrc)
    : undefined;
  if (
    selected?.type !== "image"
    || !existingMaskSrc
    || activeSurfaceReviewLocked
    || isEffectivelyLocked(selected, groups)
  ) return;
  const target = selected;
  const mutationTicket = captureStudioMutationTicket();
  void (async () => {
    const img = await loadSourceImage(target.src);
    const w = img.naturalWidth || img.width;
    const h = img.naturalHeight || img.height;
    const maskImg = await loadMaskImage(existingMaskSrc);
    const out = invertLayerMaskAlpha(maskImg, w, h, createCanvas);
    if (!out) return;
    await yieldStudioPixelEditMainThread();
    const nextMaskSrc = await encodeStudioPixelEditResultPng(out as HTMLCanvasElement);
    if (!canApplyStudioMutation(mutationTicket)) return;
    if (isLatestLayerContentMutationLocked(target.id)) return;
    patchEl(
      target.id,
      (kind === "layer" ? { maskSrc: nextMaskSrc } : { filterMaskSrc: nextMaskSrc }) as Partial<El>,
    );
  })();
}

export function runStudioDesignateHistoryBrushSource({
  index, masterEditMode, activeSurfaceReviewLocked, selected, groups,
  pagesHistory, activePageId, setHistoryBrushSourceIndex, setHistoryBrushSourceSrc,
  setError, sourceMissingMessage,
}: {
  readonly index: number;
  readonly masterEditMode: boolean;
  readonly activeSurfaceReviewLocked: boolean;
  readonly selected: El | null;
  readonly groups: LayerGroup[];
  readonly pagesHistory: readonly (readonly PageState[])[];
  readonly activePageId: string;
  readonly setHistoryBrushSourceIndex: Dispatch<SetStateAction<number | null>>;
  readonly setHistoryBrushSourceSrc: Dispatch<SetStateAction<string | null>>;
  readonly setError: Dispatch<SetStateAction<string | null>>;
  readonly sourceMissingMessage: string;
}): void {
  if (
    masterEditMode
    || activeSurfaceReviewLocked
    || selected?.type !== "image"
    || isEffectivelyLocked(selected, groups)
  ) return;
  const snapshot = pagesHistory[index];
  if (!snapshot) return;
  const result = resolveHistoryBrushSource(snapshot, activePageId, selected.id);
  if (!result.ok) {
    setError(sourceMissingMessage);
    return;
  }
  setHistoryBrushSourceIndex(index);
  setHistoryBrushSourceSrc(result.src);
  setError(null);
}

export function buildStudioAdvancedFillSelectionMask({
  pixelSel, target, width, height, createCanvas, maskCreateFailedMessage, maskReadFailedMessage,
}: {
  readonly pixelSel: PixelSelection | null;
  readonly target: ImageEl & El;
  readonly width: number;
  readonly height: number;
  readonly createCanvas: typeof createStudioPixelEditCanvas;
  readonly maskCreateFailedMessage: string;
  readonly maskReadFailedMessage: string;
}): AdvancedFillMaskLike | undefined {
  if (!pixelSel || !isSelectionUsable(pixelSel)) return undefined;
  const maskPlan = buildSelectionMaskPlan(pixelSel, width, height, {
    featherScale: target.width > 0 ? width / target.width : 1,
    flipX: target.flipped,
    flipY: target.flippedY,
  });
  if (!maskPlan) return undefined;
  const maskCanvas = rasterizeSelectionMask(maskPlan, createCanvas) as HTMLCanvasElement | null;
  if (!maskCanvas) throw new Error(maskCreateFailedMessage);
  try {
    const context = maskCanvas.getContext("2d", { willReadFrequently: true });
    if (!context) throw new Error(maskReadFailedMessage);
    const rgba = context.getImageData(0, 0, width, height).data;
    const data = new Uint8Array(width * height);
    for (let position = 0; position < data.length; position++) data[position] = rgba[position * 4 + 3]!;
    return { data, width, height };
  } finally {
    maskCanvas.width = 0;
    maskCanvas.height = 0;
  }
}

export function runStudioMagneticLassoFieldEffect({
  magneticLassoFieldKey, magneticLassoFieldSrc, selectedImageElementId,
  magneticLassoFieldFlipX, magneticLassoFieldFlipY,
  pixelMagneticFieldRunIdRef, pixelMagneticFieldStateRef, fieldLoadFailedMessage,
}: {
  readonly magneticLassoFieldKey: string | null;
  readonly magneticLassoFieldSrc: string | null;
  readonly selectedImageElementId: string | null;
  readonly magneticLassoFieldFlipX: boolean;
  readonly magneticLassoFieldFlipY: boolean;
  readonly pixelMagneticFieldRunIdRef: MutableRefObject<number>;
  readonly pixelMagneticFieldStateRef: MutableRefObject<StudioMagneticLassoFieldState>;
  readonly fieldLoadFailedMessage: () => string;
}): void {
  if (!magneticLassoFieldKey || !magneticLassoFieldSrc || !selectedImageElementId) {
    pixelMagneticFieldRunIdRef.current += 1;
    pixelMagneticFieldStateRef.current = { status: "disabled" };
    return;
  }
  const cached = pixelMagneticFieldStateRef.current;
  if (cached.status === "ready" && cached.key === magneticLassoFieldKey) return;
  const runId = ++pixelMagneticFieldRunIdRef.current;
  pixelMagneticFieldStateRef.current = { status: "loading", key: magneticLassoFieldKey };
  void (async () => {
    try {
      const { sampleImageLuminanceField } = await loadStudioPixelEditBrushRuntime();
      const field = await sampleImageLuminanceField(magneticLassoFieldSrc, {
        flipX: magneticLassoFieldFlipX,
        flipY: magneticLassoFieldFlipY,
      });
      if (runId !== pixelMagneticFieldRunIdRef.current) return;
      pixelMagneticFieldStateRef.current = { status: "ready", key: magneticLassoFieldKey, field };
    } catch (error) {
      if (runId !== pixelMagneticFieldRunIdRef.current) return;
      const reason = error instanceof Error && error.message.trim()
        ? error.message.trim()
        : fieldLoadFailedMessage();
      pixelMagneticFieldStateRef.current = { status: "unavailable", key: magneticLassoFieldKey, reason };
    }
  })();
}

interface StudioQuickMaskTintBuffers {
  readonly canvases: [HTMLCanvasElement, HTMLCanvasElement];
  readonly contexts: [CanvasRenderingContext2D, CanvasRenderingContext2D];
  readonly imageData: ImageData;
  readonly width: number;
  readonly height: number;
  readonly pendingDirtyFor: [QuickMaskDirtyRect | null, QuickMaskDirtyRect | null];
  activeIndex: 0 | 1;
  maskRef: Uint8ClampedArray;
  color: string;
  opacity: number;
}

export interface StudioQuickMaskSession {
  elId: string;
  maskW: number;
  maskH: number;
  featherScale: number;
  mask: Uint8ClampedArray;
  pendingTintDirty?: QuickMaskDirtyRect | null;
  tintBuffers?: StudioQuickMaskTintBuffers;
}

export type StudioPixelSelectionActivationKind =
  | SelectionToolKind
  | "circle"
  | "wand"
  | "quick-select"
  | "color-range";

export function runStudioCommitPixelSelectionState(input: {
  readonly update: PixelSelection | null | ((current: PixelSelection | null) => PixelSelection | null);
  readonly operation: PixelSelectionHistoryOperation;
  readonly coalesceKey?: string;
  readonly ownerElementId: string | null;
  readonly historyRef: MutableRefObject<PixelSelectionHistory>;
  readonly selectionRef: MutableRefObject<PixelSelection | null>;
  readonly publishHistory: (history: PixelSelectionHistory, selection: PixelSelection | null) => void;
}): boolean {
  const bound = bindPixelSelectionHistory(
    input.historyRef.current,
    input.ownerElementId,
    input.selectionRef.current,
  );
  const current = input.selectionRef.current;
  const next = typeof input.update === "function" ? input.update(current) : input.update;
  const transition = commitPixelSelectionHistory(bound, input.ownerElementId, next, {
    operation: input.operation,
    ...(input.coalesceKey ? { coalesceKey: input.coalesceKey } : {}),
  });
  if (!transition.applied) {
    if (bound !== input.historyRef.current) input.publishHistory(bound, current);
    return false;
  }
  input.publishHistory(transition.history, transition.selection);
  return true;
}

export function resolveStudioCurrentMagneticLassoField(input: {
  readonly target: ImageEl;
  readonly pixelMagneticLasso: boolean;
  readonly pixelTool: SelectionToolKind | "wand" | "quick-select" | null;
  readonly fieldState: StudioMagneticLassoFieldState;
}): StudioMagneticLassoGestureResolution {
  const selectedKey = input.pixelMagneticLasso
    && (input.pixelTool === "lasso" || input.pixelTool === "poly-lasso")
    ? studioMagneticLassoFieldKey(
        input.target.id,
        input.target.src,
        Boolean(input.target.flipped),
        Boolean(input.target.flippedY),
      )
    : null;
  return resolveStudioMagneticLassoGesture(selectedKey, input.fieldState);
}

export async function runStudioQuickSelectionStrokeStart<TTicket, TSession extends {
  elId: string;
  frame: SelectionFrame;
  points: SelPoint[];
  radiusNorm: number;
  target: ImageEl & El;
  base: PixelSelection | null;
  combine: SelectionOperationMode;
  mutationTicket: TTicket;
  scanInFlight: boolean;
  scanQueued: boolean;
  finished: boolean;
}>(input: {
  readonly target: ImageEl & El;
  readonly pos: { x: number; y: number };
  readonly frame: SelectionFrame;
  readonly immediate: boolean;
  readonly reviewLocked: boolean;
  readonly groups: LayerGroup[];
  readonly pixelBrushRadius: number;
  readonly currentSelection: PixelSelection | null;
  readonly pixelCombine: SelectionOperationMode;
  readonly quickSelectDragRef: MutableRefObject<TSession | null>;
  readonly captureMutationTicket: () => TTicket;
  readonly setError: (message: string) => void;
  readonly setPixelBusy: (busy: boolean) => void;
  readonly finishSession: (session: TSession) => Promise<void>;
  readonly scanSession: (session: TSession) => Promise<void>;
}): Promise<void> {
  if (
    input.reviewLocked
    || isEffectivelyLocked(input.target, input.groups)
    || isEffectivelyHidden(input.target, input.groups)
  ) {
    input.setError("빠른 선택 대상 레이어의 표시·잠금 상태를 확인해 주세요.");
    return;
  }
  const start = canvasPointToNormalized(input.pos.x, input.pos.y, input.frame);
  const session = {
    elId: input.target.id,
    frame: input.frame,
    points: [start],
    radiusNorm: input.pixelBrushRadius / Math.max(1, input.frame.width),
    target: input.target,
    base: selectionOperationBase(input.currentSelection, input.pixelCombine),
    combine: input.pixelCombine,
    mutationTicket: input.captureMutationTicket(),
    scanInFlight: false,
    scanQueued: false,
    finished: false,
  } as TSession;
  if (input.immediate) {
    await input.finishSession(session);
    return;
  }
  input.quickSelectDragRef.current = session;
  input.setPixelBusy(true);
  await input.scanSession(session);
}

function clampQuickMaskDirtyRect(
  dirty: QuickMaskDirtyRect,
  width: number,
  height: number,
): QuickMaskDirtyRect | null {
  if (
    !Number.isFinite(width)
    || !Number.isFinite(height)
    || width <= 0
    || height <= 0
    || !Number.isFinite(dirty.x0)
    || !Number.isFinite(dirty.y0)
    || !Number.isFinite(dirty.x1)
    || !Number.isFinite(dirty.y1)
  ) {
    return null;
  }
  const x0 = Math.max(0, Math.min(width - 1, Math.floor(dirty.x0)));
  const y0 = Math.max(0, Math.min(height - 1, Math.floor(dirty.y0)));
  const x1 = Math.max(x0, Math.min(width - 1, Math.ceil(dirty.x1)));
  const y1 = Math.max(y0, Math.min(height - 1, Math.ceil(dirty.y1)));
  return { x0, y0, x1, y1 };
}

function unionQuickMaskDirtyRects(
  a: QuickMaskDirtyRect | null,
  b: QuickMaskDirtyRect | null,
): QuickMaskDirtyRect | null {
  if (!a) return b;
  if (!b) return a;
  return {
    x0: Math.min(a.x0, b.x0),
    y0: Math.min(a.y0, b.y0),
    x1: Math.max(a.x1, b.x1),
    y1: Math.max(a.y1, b.y1),
  };
}

function rectContainsQuickMaskDirtyRect(
  outer: QuickMaskDirtyRect,
  inner: QuickMaskDirtyRect,
): boolean {
  return outer.x0 <= inner.x0 && outer.y0 <= inner.y0 && outer.x1 >= inner.x1 && outer.y1 >= inner.y1;
}

export function runStudioRefreshQuickMaskTint(input: {
  readonly session: StudioQuickMaskSession | null;
  readonly color: string;
  readonly opacity: number;
  readonly setTintCanvas: (canvas: HTMLCanvasElement | null) => void;
  readonly dirty?: QuickMaskDirtyRect | null;
}): void {
  const { session } = input;
  if (!session) {
    input.setTintCanvas(null);
    return;
  }
  const hasExplicitDirty = Object.prototype.hasOwnProperty.call(input, "dirty");
  const rawDirty = hasExplicitDirty ? input.dirty : session.pendingTintDirty;
  session.pendingTintDirty = undefined;

  const { maskW: width, maskH: height, mask } = session;
  const existing = session.tintBuffers;
  const canIncremental =
    existing !== undefined
    && existing.width === width
    && existing.height === height
    && existing.maskRef === mask
    && existing.color === input.color
    && existing.opacity === input.opacity;

  if (canIncremental && rawDirty === null) {
    return;
  }

  if (canIncremental && rawDirty !== undefined && rawDirty !== null) {
    const dirty = clampQuickMaskDirtyRect(rawDirty, width, height);
    if (!dirty) return;
    writeQuickMaskTintPixels(
      existing.imageData.data,
      mask,
      width,
      height,
      { color: input.color, opacity: input.opacity },
      dirty,
    );
    const nextIndex: 0 | 1 = existing.activeIndex === 0 ? 1 : 0;
    const prevIndex: 0 | 1 = existing.activeIndex;
    const nextCtx = existing.contexts[nextIndex];
    const stale = existing.pendingDirtyFor[nextIndex];
    if (stale && !rectContainsQuickMaskDirtyRect(dirty, stale)) {
      nextCtx.putImageData(
        existing.imageData,
        0,
        0,
        stale.x0,
        stale.y0,
        stale.x1 - stale.x0 + 1,
        stale.y1 - stale.y0 + 1,
      );
    }
    nextCtx.putImageData(
      existing.imageData,
      0,
      0,
      dirty.x0,
      dirty.y0,
      dirty.x1 - dirty.x0 + 1,
      dirty.y1 - dirty.y0 + 1,
    );
    existing.pendingDirtyFor[nextIndex] = null;
    existing.pendingDirtyFor[prevIndex] = unionQuickMaskDirtyRects(
      existing.pendingDirtyFor[prevIndex],
      dirty,
    );
    existing.activeIndex = nextIndex;
    input.setTintCanvas(existing.canvases[nextIndex]);
    return;
  }

  let buffers = existing && existing.width === width && existing.height === height ? existing : undefined;
  let nextIndex: 0 | 1 = 0;
  if (!buffers) {
    const canvas0 = document.createElement("canvas");
    const canvas1 = document.createElement("canvas");
    canvas0.width = width;
    canvas0.height = height;
    canvas1.width = width;
    canvas1.height = height;
    const ctx0 = canvas0.getContext("2d");
    const ctx1 = canvas1.getContext("2d");
    if (!ctx0 || !ctx1) return;
    buffers = {
      canvases: [canvas0, canvas1],
      contexts: [ctx0, ctx1],
      imageData: ctx0.createImageData(width, height),
      width,
      height,
      pendingDirtyFor: [null, null],
      activeIndex: 0,
      maskRef: mask,
      color: input.color,
      opacity: input.opacity,
    };
    session.tintBuffers = buffers;
  } else {
    nextIndex = buffers.activeIndex === 0 ? 1 : 0;
    buffers.maskRef = mask;
    buffers.color = input.color;
    buffers.opacity = input.opacity;
    buffers.pendingDirtyFor[0] = null;
    buffers.pendingDirtyFor[1] = null;
    buffers.activeIndex = nextIndex;
  }
  writeQuickMaskTintPixels(buffers.imageData.data, mask, width, height, {
    color: input.color,
    opacity: input.opacity,
  });
  buffers.contexts[0].putImageData(buffers.imageData, 0, 0);
  buffers.contexts[1].putImageData(buffers.imageData, 0, 0);
  input.setTintCanvas(buffers.canvases[nextIndex]);
}

export function runStudioEnterQuickMask(input: {
  readonly selected: El | null;
  readonly selectedImageMutationLocked: boolean;
  readonly currentSelection: PixelSelection | null;
  readonly quickMaskSessionRef: MutableRefObject<StudioQuickMaskSession | null>;
  readonly disarmAllPixelTools: () => void;
  readonly setQuickMaskActive: (active: boolean) => void;
  readonly refreshQuickMaskTint: () => void;
  readonly announceDrawingShortcut: (message: string) => void;
}): void {
  if (input.selected?.type !== "image" || input.selectedImageMutationLocked) return;
  input.disarmAllPixelTools();
  const { width: maskW, height: maskH } = quickMaskRasterSize(
    input.selected.width,
    input.selected.height,
  );
  const featherScale = input.selected.width > 0 ? maskW / input.selected.width : 1;
  input.quickMaskSessionRef.current = {
    elId: input.selected.id,
    maskW,
    maskH,
    featherScale,
    mask: selectionToMask(input.currentSelection, maskW, maskH, { featherScale }),
  };
  input.setQuickMaskActive(true);
  input.refreshQuickMaskTint();
  input.announceDrawingShortcut("퀵 마스크 · 브러시로 선택 영역을 칠하세요 (Q로 완료)");
}
