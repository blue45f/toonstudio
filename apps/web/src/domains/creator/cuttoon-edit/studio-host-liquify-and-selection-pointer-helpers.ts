import type { StudioStageLike } from "../canvas/studio-stage-handle-types";
import type { MutableRefObject } from "react";

import type { StudioLiquifyMode } from "../filter/liquify-contract";
import {
  endStudioLiquifyPointerSession,
  isStudioLiquifyPointerOwner,
  type StudioLiquifyPointerSession,
} from "../filter/liquify-pointer";
import type { PixelSelectionHistoryOperation } from "../workspace/pixel-selection-session-history";
import {
  endStudioPendingRasterRetouchGesture,
  type StudioPendingRasterRetouchGesture,
  type StudioRasterRetouchNormalizedPoint,
} from "../workspace/retouch-raster-gesture";
import {
  canvasPointToNormalized,
  commitSelectionDrag,
  commitSelectionDragAtPoint,
  isSelectionUsable,
  resolveSelectionCombineOverride,
  selectionOperationBase,
  translateSelection,
  type PixelSelection,
  type SelectionDragState,
  type SelectionFrame,
  type SelectionLuminanceField,
  type SelectionOperationMode,
  type SelectionToolKind,
  type SelPoint,
} from "../studio-selection-tools";

import type { StudioLiquifyDrawing, StudioLiquifyLive } from "./studio-host-liquify-live";

export interface StudioPendingPixelSelectionRasterGesture {
  runId: number;
  pointerId: number;
  tool: SelectionToolKind | "wand" | "quick-select";
  forceCircle: boolean;
  combine: SelectionOperationMode;
  start: { x: number; y: number };
  current: { x: number; y: number };
  shift: boolean;
  alt: boolean;
  released: boolean;
  cancelled: boolean;
  captureTarget: Element | null;
}

export interface StudioPixelDragSession {
  elId: string;
  frame: SelectionFrame;
  drag: SelectionDragState;
  operation: SelectionOperationMode;
  pointerId: number;
  magneticField: SelectionLuminanceField | null;
  marqueeMove?: {
    startNorm: { x: number; y: number };
    baseSelection: PixelSelection;
  };
}

export type StudioPixelSelectionStateUpdate =
  | PixelSelection
  | null
  | ((current: PixelSelection | null) => PixelSelection | null);

export function runStudioLiquifyPointerSessionFinish(input: {
  readonly pointerEvent: PointerEvent;
  readonly cancelled: boolean;
  readonly stage: StudioStageLike | null;
  readonly liquifyDragRef: MutableRefObject<StudioLiquifyPointerSession | null>;
  readonly releaseCapture: (session: StudioLiquifyPointerSession) => void;
  readonly clearStrokePreview: () => void;
  /** 긋는 동안 그림에 보이던 획. 뗀 획은 저장된 그림이 나타날 때까지 남긴다. */
  readonly display: Pick<StudioLiquifyLive, "finish" | "cancel"> | null;
  readonly applyStroke: (
    elId: string,
    points: readonly StudioRasterRetouchNormalizedPoint[],
    mode: StudioLiquifyMode,
    drawing: StudioLiquifyDrawing | null,
  ) => Promise<void>;
}): boolean {
  const session = input.liquifyDragRef.current;
  if (!session || !isStudioLiquifyPointerOwner(session, input.pointerEvent)) return false;
  let releasePoint: SelPoint | undefined;
  if (!input.cancelled && input.stage) {
    try {
      input.stage.setPointersPositions(input.pointerEvent);
      const position = input.stage.getRelativePointerPosition();
      if (position) {
        releasePoint = canvasPointToNormalized(position.x, position.y, session.frame);
      }
    } catch {
      // An outside release can race Stage teardown; the accumulated prefix remains usable.
    }
  }
  const outcome = endStudioLiquifyPointerSession(session, input.pointerEvent, {
    cancelled: input.cancelled,
    releasePoint,
  });
  if (outcome.kind === "ignored") return false;
  input.liquifyDragRef.current = null;
  input.releaseCapture(session);
  input.clearStrokePreview();
  if (outcome.kind === "apply") {
    void input.applyStroke(outcome.elId, outcome.points, session.mode, input.display?.finish(session, outcome.points) ?? null);
  } else input.display?.cancel();
  return true;
}

export function runStudioPendingPixelSelectionRasterGestureFinish(input: {
  readonly pointerEvent: PointerEvent;
  readonly cancelled: boolean;
  readonly stage: StudioStageLike | null;
  readonly pendingRef: MutableRefObject<StudioPendingPixelSelectionRasterGesture | null>;
  readonly releaseGesture: (pending: StudioPendingPixelSelectionRasterGesture) => void;
}): boolean {
  const pending = input.pendingRef.current;
  const pointerId = Number.isFinite(input.pointerEvent.pointerId) ? input.pointerEvent.pointerId : 1;
  if (!pending || pending.pointerId !== pointerId) return false;
  if (pending.released) return true;
  if (!input.cancelled && input.stage) {
    try {
      input.stage.setPointersPositions(input.pointerEvent);
      const position = input.stage.getRelativePointerPosition();
      if (position) {
        pending.current = { x: position.x, y: position.y };
        pending.shift = input.pointerEvent.shiftKey;
        pending.alt = input.pointerEvent.altKey;
      }
    } catch {
      // The latest captured move remains an exact bounded fallback after Stage teardown.
    }
  }
  pending.released = true;
  pending.cancelled = input.cancelled;
  input.releaseGesture(pending);
  if (input.cancelled) input.pendingRef.current = null;
  return true;
}

export function runStudioPendingRasterRetouchGestureFinish(input: {
  readonly pointerEvent: PointerEvent;
  readonly cancelled: boolean;
  readonly stage: StudioStageLike | null;
  readonly pendingRef: MutableRefObject<StudioPendingRasterRetouchGesture | null>;
  readonly targetRef: MutableRefObject<{ frame: SelectionFrame; id: string } | null>;
  readonly releaseCapture: (gesture: StudioPendingRasterRetouchGesture) => void;
  readonly clearPending: () => void;
  readonly queueGesture: (
    gesture: StudioPendingRasterRetouchGesture,
    target: { frame: SelectionFrame; id: string },
  ) => void;
}): boolean {
  const pending = input.pendingRef.current;
  const pointerId = Number.isFinite(input.pointerEvent.pointerId) ? input.pointerEvent.pointerId : 1;
  if (!pending || pending.pointerId !== pointerId) return false;
  if (pending.released) return true;
  let releasePoint: { x: number; y: number } | undefined;
  if (!input.cancelled && input.stage) {
    try {
      input.stage.setPointersPositions(input.pointerEvent);
      const position = input.stage.getRelativePointerPosition();
      if (position) releasePoint = { x: position.x, y: position.y };
    } catch {
      // Preserve the last captured sample if Stage teardown races the outside pointer release.
    }
  }
  const finished = endStudioPendingRasterRetouchGesture(
    pending,
    input.pointerEvent,
    { cancelled: input.cancelled, ...(releasePoint ? { releasePoint } : {}) },
  );
  input.pendingRef.current = finished;
  input.releaseCapture(finished);
  if (input.cancelled) {
    input.clearPending();
    return true;
  }
  const target = input.targetRef.current;
  if (target) input.queueGesture(finished, target);
  return true;
}

export function runStudioPixelSelectionPointerSessionFinish(input: {
  readonly pointerEvent: PointerEvent;
  readonly cancelled: boolean;
  readonly stage: StudioStageLike | null;
  readonly pixelDragRef: MutableRefObject<StudioPixelDragSession | null>;
  readonly pixelSelRef: MutableRefObject<PixelSelection | null>;
  readonly setPixelSel: (selection: PixelSelection | null) => void;
  readonly releaseCapture: (session: StudioPixelDragSession) => void;
  readonly clearPreview: () => void;
  readonly finishBrushStroke?: (id: string, stroke: PixelSelection) => void;
  readonly commitSelectionState: (
    update: StudioPixelSelectionStateUpdate,
    operation: PixelSelectionHistoryOperation,
  ) => boolean;
}): boolean {
  const session = input.pixelDragRef.current;
  const pointerId = Number.isFinite(input.pointerEvent.pointerId) ? input.pointerEvent.pointerId : 1;
  if (!session || session.pointerId !== pointerId) return false;
  let releasePoint: SelPoint | null = null;
  if (!input.cancelled && input.stage) {
    try {
      input.stage.setPointersPositions(input.pointerEvent);
      const position = input.stage.getRelativePointerPosition();
      if (position) {
        releasePoint = canvasPointToNormalized(position.x, position.y, session.frame);
      }
    } catch {
      // An outside release can race Stage teardown; commit the accumulated prefix in that case.
    }
  }
  input.pixelDragRef.current = null;
  input.releaseCapture(session);
  input.clearPreview();
  if (session.marqueeMove) {
    if (input.cancelled) {
      input.pixelSelRef.current = session.marqueeMove.baseSelection;
      input.setPixelSel(session.marqueeMove.baseSelection);
      return true;
    }
    const end = releasePoint ?? session.marqueeMove.startNorm;
    const dx = end.x - session.marqueeMove.startNorm.x;
    const dy = end.y - session.marqueeMove.startNorm.y;
    input.commitSelectionState(
      (previous) => translateSelection(
        previous ?? session.marqueeMove!.baseSelection,
        dx,
        dy,
      ) ?? previous,
      "move",
    );
    return true;
  }
  if (!input.cancelled) {
    if (session.drag.tool === "brush" && input.finishBrushStroke) {
      const drag: SelectionDragState = { ...session.drag, mode: "add" };
      const stroke = releasePoint ? commitSelectionDragAtPoint(null, drag, releasePoint) : commitSelectionDrag(null, drag);
      if (stroke) input.finishBrushStroke(session.elId, stroke);
      return true;
    }
    input.commitSelectionState(
      (previous) => (
        releasePoint
          ? commitSelectionDragAtPoint(
              selectionOperationBase(previous, session.operation),
              session.drag,
              releasePoint,
              {
                shift: input.pointerEvent.shiftKey,
                alt: input.pointerEvent.altKey,
                aspect: session.frame.height / Math.max(1, session.frame.width),
                magneticField: session.magneticField,
              },
            )
          : commitSelectionDrag(
              selectionOperationBase(previous, session.operation),
              session.drag,
            )
      ) ?? previous,
      session.drag.tool === "lasso"
        ? "free-lasso"
        : session.drag.tool === "brush"
          ? "brush"
          : "marquee",
    );
  }
  return true;
}

export function createStudioPendingPixelSelectionRasterGesture(input: {
  readonly runId: number;
  readonly event: PointerEvent;
  readonly position: { readonly x: number; readonly y: number };
  readonly tool: SelectionToolKind | "wand" | "quick-select";
  readonly forceCircle: boolean;
  readonly captureFallback: Element | null;
  readonly pixelCombine: SelectionOperationMode;
  readonly currentSelection: PixelSelection | null;
}): StudioPendingPixelSelectionRasterGesture {
  const pointerId = Number.isFinite(input.event.pointerId) ? input.event.pointerId : 1;
  const captureTarget =
    typeof Element !== "undefined" && input.event.target instanceof Element
      ? input.event.target
      : input.captureFallback;
  return {
    runId: input.runId,
    pointerId,
    tool: input.tool,
    forceCircle: input.forceCircle,
    combine: resolveSelectionCombineOverride(
      input.pixelCombine,
      { shift: input.event.shiftKey, alt: input.event.altKey },
      isSelectionUsable(input.currentSelection),
    ),
    start: { x: input.position.x, y: input.position.y },
    current: { x: input.position.x, y: input.position.y },
    shift: input.event.shiftKey,
    alt: input.event.altKey,
    released: false,
    cancelled: false,
    captureTarget,
  };
}
