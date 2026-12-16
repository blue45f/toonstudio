import type { Dispatch, MutableRefObject, SetStateAction } from "react";
import type { StudioAdvancedFillPreview } from "../fill/advanced-fill-preview";
import { isEffectivelyLocked, type LayerGroup } from "../layer/layers";
import type * as RasterAssetClient from "../render/studio-raster-asset-client";
import { clampCanvasPlacementCenter, viewportSpawnCenter } from "../selection/selection";
import type { StudioAdvancedFillTapGesture } from "../studio-advanced-fill-tap";
import type { ColorDropGestureView, ColorDropSession } from "../studio-colordrop-gesture";
import type { El } from "../studio-element-model";
import type {
  PixelSelection,
  PolyLassoSession,
  SelectionDragState,
  SelectionOperationMode,
  SelPoint,
} from "../studio-selection-tools";
import { confirmStudioDestructiveAction } from "../workspace/destructive-action-preview";
import {
  settleStudioDestructiveCommit,
  studioRemoveEmeresUnderlaysRequest,
} from "../workspace/destructive-command-catalog";
import {
  createPixelSelectionHistory,
  redoPixelSelectionHistory,
  undoPixelSelectionHistory,
  type PixelSelectionHistoryOperation,
} from "../workspace/pixel-selection-session-history";
import { invertMask, maskToSelection } from "../workspace/quick-mask";
import type { StudioPageInsertState } from "../workspace/quick-comic-shipped";
import { buildStudioInsertState } from "./studio-host-element-layout-helpers";
import type { StudioPixelDragSession } from "./studio-host-liquify-and-selection-pointer-helpers";

export type StudioPixelSelectionHistoryState = ReturnType<typeof createPixelSelectionHistory>;

export function runStudioClearPolyLassoDraft(input: {
  readonly polyLassoSessionRef: MutableRefObject<PolyLassoSession | null>;
  readonly polyLassoOperationRef: MutableRefObject<SelectionOperationMode>;
  readonly setPolyLassoSession: Dispatch<SetStateAction<PolyLassoSession | null>>;
  readonly setPolyLassoHover: Dispatch<SetStateAction<SelPoint | null>>;
}): void {
  input.polyLassoSessionRef.current = null;
  input.polyLassoOperationRef.current = "replace";
  input.setPolyLassoSession(null);
  input.setPolyLassoHover(null);
}

export function runStudioPublishPixelSelectionHistory(input: {
  readonly history: StudioPixelSelectionHistoryState;
  readonly selection: PixelSelection | null;
  readonly pixelSelectionDocumentHistoryOwnsLatestEditRef: MutableRefObject<boolean>;
  readonly pixelSelectionHistoryRef: MutableRefObject<StudioPixelSelectionHistoryState>;
  readonly pixelSelRef: MutableRefObject<PixelSelection | null>;
  readonly setPixelSelectionHistory: Dispatch<SetStateAction<StudioPixelSelectionHistoryState>>;
  readonly setPixelSel: Dispatch<SetStateAction<PixelSelection | null>>;
}): void {
  input.pixelSelectionDocumentHistoryOwnsLatestEditRef.current = false;
  input.pixelSelectionHistoryRef.current = input.history;
  input.pixelSelRef.current = input.selection;
  input.setPixelSelectionHistory(input.history);
  input.setPixelSel(input.selection);
}

export function runStudioApplyPixelSelectionHistoryCommand(input: {
  readonly command: "undo" | "redo";
  readonly ownerElementId: string | null;
  readonly pixelSelectionHistoryRef: MutableRefObject<StudioPixelSelectionHistoryState>;
  readonly publishPixelSelectionHistory: (
    history: StudioPixelSelectionHistoryState,
    selection: PixelSelection | null,
  ) => void;
  readonly announceDrawingShortcut: (message: string) => void;
}): boolean {
  const transition = input.command === "undo"
    ? undoPixelSelectionHistory(input.pixelSelectionHistoryRef.current, input.ownerElementId)
    : redoPixelSelectionHistory(input.pixelSelectionHistoryRef.current, input.ownerElementId);
  if (!transition.applied) return false;
  input.publishPixelSelectionHistory(transition.history, transition.selection);
  input.announceDrawingShortcut(
    input.command === "undo" ? "선택 작업 실행 취소" : "선택 작업 다시 실행",
  );
  return true;
}

export function runStudioSchedulePixelDragPreview(input: {
  readonly next: SelectionDragState | null;
  readonly pendingPixelDragRef: MutableRefObject<SelectionDragState | null>;
  readonly pixelDragRafRef: MutableRefObject<number | null>;
  readonly setPixelDragPreview: Dispatch<SetStateAction<SelectionDragState | null>>;
}): void {
  input.pendingPixelDragRef.current = input.next;
  if (input.pixelDragRafRef.current !== null) return;
  input.pixelDragRafRef.current = globalThis.requestAnimationFrame(() => {
    input.pixelDragRafRef.current = null;
    input.setPixelDragPreview(input.pendingPixelDragRef.current);
  });
}

export function runStudioClearPixelDragPreview(input: {
  readonly pendingPixelDragRef: MutableRefObject<SelectionDragState | null>;
  readonly pixelDragRafRef: MutableRefObject<number | null>;
  readonly setPixelDragPreview: Dispatch<SetStateAction<SelectionDragState | null>>;
}): void {
  input.pendingPixelDragRef.current = null;
  if (input.pixelDragRafRef.current !== null) {
    globalThis.cancelAnimationFrame(input.pixelDragRafRef.current);
    input.pixelDragRafRef.current = null;
  }
  input.setPixelDragPreview(null);
}

export function runStudioReleasePixelSelectionPointerCapture(input: {
  readonly session: StudioPixelDragSession | null;
  readonly pixelSelectionCaptureTargetRef: MutableRefObject<Element | null>;
}): void {
  const target = input.pixelSelectionCaptureTargetRef.current;
  input.pixelSelectionCaptureTargetRef.current = null;
  if (!input.session || !target) return;
  try {
    if (target.hasPointerCapture(input.session.pointerId)) {
      target.releasePointerCapture(input.session.pointerId);
    }
  } catch {
    // Pointer capture may already be released after an outside pointerup or browser cancel.
  }
}

export function runStudioClearPendingRasterRetouchGesture<T>(input: {
  readonly pendingRasterRetouchGestureRef: MutableRefObject<T | null>;
  readonly pendingRasterRetouchTargetRef: MutableRefObject<unknown>;
  readonly releasePendingRasterRetouchGestureCapture: (pending: T | null) => void;
}): void {
  const pending = input.pendingRasterRetouchGestureRef.current;
  input.pendingRasterRetouchGestureRef.current = null;
  input.pendingRasterRetouchTargetRef.current = null;
  input.releasePendingRasterRetouchGestureCapture(pending);
}

export function runStudioCancelPixelSelectionPointerSession(input: {
  readonly pixelDragRef: MutableRefObject<StudioPixelDragSession | null>;
  readonly releasePixelSelectionPointerCapture: (session: StudioPixelDragSession | null) => void;
  readonly pendingPixelDragRef: MutableRefObject<SelectionDragState | null>;
  readonly pixelDragRafRef: MutableRefObject<number | null>;
  readonly setPixelDragPreview: Dispatch<SetStateAction<SelectionDragState | null>>;
}): void {
  const session = input.pixelDragRef.current;
  input.pixelDragRef.current = null;
  input.releasePixelSelectionPointerCapture(session);
  input.pendingPixelDragRef.current = null;
  if (input.pixelDragRafRef.current !== null) {
    globalThis.cancelAnimationFrame(input.pixelDragRafRef.current);
    input.pixelDragRafRef.current = null;
  }
  input.setPixelDragPreview(null);
}

export function computeStudioSpawnCenter(input: {
  readonly elements: El[];
  readonly canvasW: number;
  readonly canvasH: number;
  readonly selected: El | null;
  readonly viewCenter: { readonly x: number; readonly y: number };
  readonly footprint?: { readonly width: number; readonly height: number; readonly margin?: number };
  readonly at?: { readonly x: number; readonly y: number };
}): [number, number] {
  const state: StudioPageInsertState = {
    ...buildStudioInsertState({
      elements: input.elements,
      canvasH: input.canvasH,
      selected: input.selected,
      viewCenter: input.viewCenter,
    }),
    canvasW: input.canvasW,
  };
  const selectedRect = state.selected
    ? {
        x: state.selected.x,
        y: state.selected.y,
        w: state.selected.width,
        h: state.selected.height,
      }
    : null;
  const [x, y] = input.at
    ? [input.at.x, input.at.y]
    : viewportSpawnCenter(
        state.canvasW ?? input.canvasW,
        state.canvasH,
        selectedRect,
        state.viewCenter,
      );
  return input.footprint
    ? clampCanvasPlacementCenter(
        state.canvasW ?? input.canvasW,
        state.canvasH,
        { x, y },
        input.footprint,
      )
    : [x, y];
}

export function runStudioToggleSelectedFrameDiagonal(input: {
  readonly selected: El | null;
  readonly groups: LayerGroup[];
  readonly patchEl: (id: string, patch: Partial<El>) => boolean;
}): void {
  if (!input.selected || input.selected.type !== "frame" || isEffectivelyLocked(input.selected, input.groups)) return;
  if (input.selected.points) {
    input.patchEl(input.selected.id, { points: undefined } as Partial<El>);
  } else {
    const skew = Math.round(input.selected.width * 0.14);
    input.patchEl(input.selected.id, {
      points: [skew, 0, input.selected.width, 0, input.selected.width - skew, input.selected.height, 0, input.selected.height],
    } as Partial<El>);
  }
}

export async function runStudioRemoveEmeresUnderlays(input: {
  readonly emeresUnderlayCount: number;
  readonly elements: readonly El[];
  readonly commit: (nextElements: El[]) => boolean;
  readonly undo: () => void;
}): Promise<void> {
  if (input.emeresUnderlayCount === 0) return;
  const emeresRequest = studioRemoveEmeresUnderlaysRequest(input.emeresUnderlayCount);
  if (!(await confirmStudioDestructiveAction(emeresRequest))) return;
  settleStudioDestructiveCommit(
    emeresRequest,
    input.commit(input.elements.filter((e) => e.emeresSourceId == null)),
    input.undo,
  );
}

export interface StudioQuickMaskSessionLike {
  mask: Uint8ClampedArray;
  readonly maskW: number;
  readonly maskH: number;
  readonly featherScale?: number;
}

export function runStudioExitQuickMask(input: {
  readonly quickMaskSessionRef: MutableRefObject<StudioQuickMaskSessionLike | null>;
  readonly quickMaskDragRef: MutableRefObject<unknown>;
  readonly clearQuickMaskDragPreview: () => void;
  readonly setQuickMaskTintCanvas: (canvas: null) => void;
  readonly setQuickMaskActive: Dispatch<SetStateAction<boolean>>;
}): void {
  input.quickMaskSessionRef.current = null;
  input.quickMaskDragRef.current = null;
  input.clearQuickMaskDragPreview();
  input.setQuickMaskTintCanvas(null);
  input.setQuickMaskActive(false);
}

export function runStudioCommitQuickMask(input: {
  readonly quickMaskSessionRef: MutableRefObject<StudioQuickMaskSessionLike | null>;
  readonly commitPixelSelectionState: (selection: PixelSelection | null, op: PixelSelectionHistoryOperation) => boolean;
  readonly exitQuickMask: () => void;
}): void {
  const session = input.quickMaskSessionRef.current;
  if (session) {
    const sel = maskToSelection(session.mask, session.maskW, session.maskH, {
      featherScale: session.featherScale,
    });
    input.commitPixelSelectionState(sel, "other");
  }
  input.exitQuickMask();
}

export function runStudioInvertQuickMask(input: {
  readonly quickMaskSessionRef: MutableRefObject<StudioQuickMaskSessionLike | null>;
  readonly refreshQuickMaskTint: () => void;
}): void {
  const session = input.quickMaskSessionRef.current;
  if (!session) return;
  session.mask = invertMask(session.mask);
  input.refreshQuickMaskTint();
}

export function runStudioClearAdvancedFillTapGesture(input: {
  readonly advancedFillTapGestureRef: MutableRefObject<StudioAdvancedFillTapGesture | null>;
  readonly advancedFillColorDropRef: MutableRefObject<ColorDropSession | null>;
  readonly advancedFillColorDropPreviewPendingRef: MutableRefObject<unknown>;
  readonly advancedFillColorDropPreviewToleranceRef: MutableRefObject<number | null>;
  readonly setAdvancedFillColorDropView: Dispatch<SetStateAction<ColorDropGestureView | null>>;
  readonly advancedFillTapPayloadRef: MutableRefObject<unknown>;
  readonly advancedFillTouchPanRef: MutableRefObject<unknown>;
}): void {
  input.advancedFillTapGestureRef.current = null;
  input.advancedFillColorDropRef.current = null;
  input.advancedFillColorDropPreviewPendingRef.current = null;
  input.advancedFillColorDropPreviewToleranceRef.current = null;
  input.setAdvancedFillColorDropView(null);
  input.advancedFillTapPayloadRef.current = null;
  input.advancedFillTouchPanRef.current = null;
}

export function runStudioResetDocumentPreviews(input: {
  readonly setScrollPreviewDocumentEpoch: Dispatch<SetStateAction<number>>;
  readonly advancedFillRunIdRef: MutableRefObject<number>;
  readonly advancedFillAbortRef: MutableRefObject<AbortController | null>;
  readonly clearAdvancedFillTapGesture: () => void;
  readonly setAdvancedFillActive: Dispatch<SetStateAction<boolean>>;
  readonly setAdvancedFillBusy: Dispatch<SetStateAction<boolean>>;
  readonly setAdvancedFillPreview: Dispatch<SetStateAction<StudioAdvancedFillPreview | null>>;
  readonly setAdvancedFillVirtualTarget: (next: null) => void;
  readonly advancedFillVirtualReferenceRef: MutableRefObject<unknown>;
  readonly setAdvancedFillStatus: Dispatch<SetStateAction<string | null>>;
}): void {
  input.setScrollPreviewDocumentEpoch((epoch) => epoch + 1);
  input.advancedFillRunIdRef.current += 1;
  input.advancedFillAbortRef.current?.abort();
  input.advancedFillAbortRef.current = null;
  input.clearAdvancedFillTapGesture();
  input.setAdvancedFillActive(false);
  input.setAdvancedFillBusy(false);
  input.setAdvancedFillPreview(null);
  input.setAdvancedFillVirtualTarget(null);
  input.advancedFillVirtualReferenceRef.current = null;
  input.setAdvancedFillStatus(null);
}

export function runStudioInvalidateAdvancedFillWork(input: {
  readonly message: string;
  readonly clearAdvancedFillTapGesture: () => void;
  readonly advancedFillAbortRef: MutableRefObject<AbortController | null>;
  readonly advancedFillBusy: boolean;
  readonly advancedFillPreview: StudioAdvancedFillPreview | null;
  readonly advancedFillRunIdRef: MutableRefObject<number>;
  readonly setAdvancedFillBusy: Dispatch<SetStateAction<boolean>>;
  readonly setAdvancedFillPreview: Dispatch<SetStateAction<StudioAdvancedFillPreview | null>>;
  readonly setAdvancedFillStatus: Dispatch<SetStateAction<string | null>>;
}): boolean {
  input.clearAdvancedFillTapGesture();
  if (!input.advancedFillAbortRef.current && !input.advancedFillBusy && !input.advancedFillPreview) return false;
  input.advancedFillRunIdRef.current += 1;
  input.advancedFillAbortRef.current?.abort();
  input.advancedFillAbortRef.current = null;
  input.setAdvancedFillBusy(false);
  input.setAdvancedFillPreview(null);
  input.setAdvancedFillStatus(input.message);
  return true;
}

export function buildStudioFilterMaskArchiveDependencies<TDoc>(input: {
  readonly workId: string | null | undefined;
  readonly authorizedWorkAssetScopeId: string | null | undefined;
  readonly studioCrdtDocument: TDoc | null | undefined;
  readonly studioCrdtDocumentReady: boolean;
}):
  | {
      readonly document: TDoc;
      readonly download: (
        reference: Parameters<typeof RasterAssetClient.downloadStudioRasterAsset>[1],
        signal?: AbortSignal,
      ) => Promise<Uint8Array>;
    }
  | undefined {
  if (!input.workId || input.authorizedWorkAssetScopeId !== input.workId || !input.studioCrdtDocument || !input.studioCrdtDocumentReady) {
    return undefined;
  }
  const workId = input.workId;
  return {
    document: input.studioCrdtDocument,
    download: async (reference, signal) => {
      const { downloadStudioRasterAsset } = await import("../render/studio-raster-asset-client");
      const downloaded = await downloadStudioRasterAsset(workId, reference, signal);
      return downloaded.bytes;
    },
  };
}
