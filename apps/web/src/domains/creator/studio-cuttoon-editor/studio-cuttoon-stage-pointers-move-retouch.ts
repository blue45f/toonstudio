/* Extracted stage pointer retouch/mask/cursor move branches from studio-cuttoon-stage-pointers-move-handler.ts. */
"use no memo";

import { isStudioBrushCursorMode } from "../canvas/studio-canvas-cursor";
import { noteStudioMarqueeDrawn } from "../canvas/studio-marquee-press";
import {
  appendStudioLiquifyPointerPoint,
  isStudioLiquifyPointerOwner,
} from "../filter/liquify-pointer";
import { studioLiquifyDragMinDistance } from "../filter/liquify-stroke-sampling";
import { appendStudioRasterRetouchDragPoint } from "../render/studio-raster-retouch-stroke-sampling";
import { isMeaningfulMarquee } from "../selection/selection";
import { followStudioMarquee } from "../selection/studio-marquee-selection";
import { snapshotStudioStagePointerBatchMapper } from "../canvas/studio-stage-pointer-coordinate";
import {
  appendBrushPointInPlace,
  canvasPointToNormalized,
  translateSelection,
  updateSelectionDrag,
  type SelectionFrame,
  type SelPoint,
} from "../studio-selection-tools";
import { withPenPressure } from "../workspace/retouch-raster-gesture";
import type { StudioKonvaEventLike } from "../canvas/studio-stage-handle-types";
import type { StudioCuttoonStagePointersHost } from "./studio-cuttoon-stage-pointers-types";
import type { StudioCuttoonStagePointersApi } from "./studio-cuttoon-stage-pointers-api";

/** 이 이벤트가 알려 주는 포인터의 자리. 화면을 한 번 그리는 사이에 펜이 지나간 자리까지 차례대로 돌려준다. */
function pointerSamples(e: StudioKonvaEventLike<MouseEvent | TouchEvent>): { readonly at: { x: number; y: number }; readonly event: PointerEvent }[] {
  const stage = e.target.getStage();
  const event = e.evt as PointerEvent;
  const passed = event.getCoalescedEvents?.() ?? [];
  if (stage && passed.length > 1) {
    const mapper = snapshotStudioStagePointerBatchMapper(stage);
    return passed.flatMap((sample) => {
      const at = mapper.pointFor(sample);
      return at ? [{ at, event: sample }] : [];
    });
  }
  const at = stage?.getRelativePointerPosition();
  return at ? [{ at, event }] : [];
}

interface PendingRafCommit<T> {
  session: object;
  value: T;
  commit: (value: T) => void;
  isValid: (session: object) => boolean;
}
const pendingRafCommits = new WeakMap<object, PendingRafCommit<unknown>>();

function scheduleRafCommit<T>(
  ref: object,
  session: object,
  value: T,
  commit: (value: T) => void,
  isValid: (session: object) => boolean,
): void {
  if (typeof globalThis.requestAnimationFrame !== "function") {
    commit(value);
    return;
  }
  const existing = pendingRafCommits.get(ref);
  if (existing) {
    existing.session = session;
    existing.value = value;
    existing.commit = commit as (value: unknown) => void;
    existing.isValid = isValid;
    return;
  }
  const pending: PendingRafCommit<unknown> = { session, value, commit: commit as (value: unknown) => void, isValid };
  pendingRafCommits.set(ref, pending);
  globalThis.requestAnimationFrame(() => {
    pendingRafCommits.delete(ref);
    if (pending.isValid(pending.session)) pending.commit(pending.value);
  });
}

/**
 * 픽셀 선택·리터치·마스크 드래그 및 호버 브러시 커서 갱신 분기를 처리한다.
 * 드래그/마퀴가 이벤트를 소비해 상위 `onStageMove`가 즉시 반환해야 하면 `true`를 반환한다.
 */
export function handleStudioStagePointerRetouchAndCursorMove(
  h: StudioCuttoonStagePointersHost,
  api: StudioCuttoonStagePointersApi,
  e: StudioKonvaEventLike<MouseEvent | TouchEvent>,
): boolean {
  const {
    dodgeBurnArmed,
    dodgeBurnDragRef,
    drawMode,
    filterMaskCursorRef,
    filterMaskDragRef,
    filterMaskPaintArmed,
    filterMaskRadius,
    healCloneArmed,
    healCloneDragRef,
    historyBrushArmed,
    historyBrushDragRef,
    layerMaskCursorRef,
    layerMaskDragRef,
    layerMaskPaintArmed,
    layerMaskRadius,
    liquifyArmed,
    liquifyDragRef,
    liquifyRadius,
    marqueeStartRef,
    pixelDragRef,
    pixelSelRef,
    pixelTool,
    polyLassoSessionRef,
    quickMaskArmed,
    quickMaskDragRef,
    quickMaskRadius,
    quickSelectDragRef,
    scheduleFilterMaskDragPreview,
    scheduleHealCloneDragPreview,
    scheduleHistoryBrushDragPreview,
    scheduleLayerMaskDragPreview,
    scheduleMarqueeRect,
    schedulePaintRetouchStrokePreview,
    showLiquifyStroke,
    schedulePixelDragPreview,
    scheduleQuickMaskDragPreview,
    scheduleQuickSelectionStrokeScan,
    selected,
    setPixelSel,
    setPolyLassoHover,
    smudgeArmed,
    smudgeCursorRef,
    smudgeDragRef,
    tool,
    wetMixArmed,
    wetMixDragRef,
  } = h;
  /** 붓 크기 원을 펜 자리로 옮긴다. 긋는 동안에도 따라와야 어디에 얼마나 칠하는지 보인다. */
  const moveBrushCircle = (cursorRef: typeof smudgeCursorRef): void => {
    const cursorPos = e.target.getStage()?.getRelativePointerPosition();
    const cursorNode = cursorRef.current;
    if (!cursorPos || !cursorNode) return;
    cursorNode.position(cursorPos);
    if (!cursorNode.visible()) cursorNode.visible(true);
    cursorNode.getLayer()?.batchDraw();
  };

  /** 포인터가 지나간 자리를 모두 획에 잇는다. 하나라도 이어졌으면 true. */
  const follow = (frame: SelectionFrame, add: (point: SelPoint, event: PointerEvent) => boolean): boolean => {
    let grew = false;
    for (const { at, event } of pointerSamples(e)) {
      if (add(canvasPointToNormalized(at.x, at.y, frame), event)) grew = true;
    }
    return grew;
  };

  if (pixelDragRef.current) {
    const stage = e.target.getStage();
    const pos = stage?.getRelativePointerPosition();
    if (pos) {
      const session = pixelDragRef.current;
      const norm = canvasPointToNormalized(pos.x, pos.y, session.frame);
      if (session.marqueeMove) {
        const dx = norm.x - session.marqueeMove.startNorm.x;
        const dy = norm.y - session.marqueeMove.startNorm.y;
        const moved =
          translateSelection(session.marqueeMove.baseSelection, dx, dy)
          ?? session.marqueeMove.baseSelection;
        pixelSelRef.current = moved;
        scheduleRafCommit(
          pixelDragRef,
          session,
          moved,
          setPixelSel,
          (active) => {
            const container = stage?.container?.();
            if (container && container.isConnected === false) return false;
            return pixelDragRef.current === active && Boolean(pixelDragRef.current?.marqueeMove);
          },
        );
      } else {
        const aspect = session.frame.height / Math.max(1, session.frame.width);
        const next = updateSelectionDrag(session.drag, norm, {
          shift: e.evt.shiftKey,
          alt: e.evt.altKey,
          aspect,
          magneticField: session.magneticField,
        });
        if (next !== session.drag) {
          session.drag = next;
          schedulePixelDragPreview(next);
        }
      }
    }
    return true;
  }

  if (polyLassoSessionRef.current && selected?.type === "image" && pixelTool === "poly-lasso") {
    const stage = e.target.getStage();
    const pos = stage?.getRelativePointerPosition();
    if (pos) {
      const frame: SelectionFrame = {
        x: selected.x,
        y: selected.y,
        width: selected.width,
        height: selected.height,
        rotation: selected.rotation,
      };
      const session = polyLassoSessionRef.current;
      scheduleRafCommit(
        polyLassoSessionRef,
        session,
        canvasPointToNormalized(pos.x, pos.y, frame),
        setPolyLassoHover,
        (active) => {
          const container = stage?.container?.();
          if (container && container.isConnected === false) return false;
          return polyLassoSessionRef.current === active;
        },
      );
    }
    return true;
  }

  if (quickSelectDragRef.current) {
    const pos = e.target.getStage()?.getRelativePointerPosition();
    if (pos) {
      const session = quickSelectDragRef.current;
      const next = canvasPointToNormalized(pos.x, pos.y, session.frame);
      if (appendStudioRasterRetouchDragPoint(session.points, next, session.radiusNorm)) {
        scheduleQuickSelectionStrokeScan(session);
      }
    }
    return true;
  }

  const retouchDrag = smudgeDragRef.current ?? dodgeBurnDragRef.current ?? wetMixDragRef.current;
  if (retouchDrag) {
    moveBrushCircle(smudgeCursorRef);
    const { points, radiusNorm } = retouchDrag;
    if (follow(retouchDrag.frame, (point, event) => appendStudioRasterRetouchDragPoint(points, withPenPressure(point, event), radiusNorm))) {
      schedulePaintRetouchStrokePreview(retouchDrag);
    }
    return true;
  }

  if (liquifyDragRef.current) {
    const pointerEvent = e.evt as PointerEvent;
    if (!isStudioLiquifyPointerOwner(liquifyDragRef.current, pointerEvent)) return true;
    moveBrushCircle(smudgeCursorRef);
    const { frame } = liquifyDragRef.current;
    const radiusNorm = liquifyRadius / Math.max(1, frame.width);
    if (follow(frame, (point, event) => {
      liquifyDragRef.current = appendStudioLiquifyPointerPoint(liquifyDragRef.current, event, point, studioLiquifyDragMinDistance(radiusNorm));
      return true;
    })) {
      showLiquifyStroke(liquifyDragRef.current);
    }
    return true;
  }

  if (quickMaskDragRef.current) {
    moveBrushCircle(layerMaskCursorRef);
    const { frame, points } = quickMaskDragRef.current;
    const radiusNorm = quickMaskRadius / Math.max(1, frame.width);
    if (follow(frame, (point) => appendBrushPointInPlace(points, point, radiusNorm))) scheduleQuickMaskDragPreview({ points });
    return true;
  }

  if (layerMaskDragRef.current) {
    moveBrushCircle(layerMaskCursorRef);
    const { frame, points } = layerMaskDragRef.current;
    const radiusNorm = layerMaskRadius / Math.max(1, frame.width);
    if (follow(frame, (point) => appendBrushPointInPlace(points, point, radiusNorm))) scheduleLayerMaskDragPreview({ points });
    return true;
  }

  if (filterMaskDragRef.current) {
    moveBrushCircle(filterMaskCursorRef);
    const { frame, points } = filterMaskDragRef.current;
    const radiusNorm = filterMaskRadius / Math.max(1, frame.width);
    if (follow(frame, (point) => appendBrushPointInPlace(points, point, radiusNorm))) scheduleFilterMaskDragPreview({ points });
    return true;
  }

  if (healCloneDragRef.current) {
    const pos = e.target.getStage()?.getRelativePointerPosition();
    if (pos) {
      const session = healCloneDragRef.current;
      const p = canvasPointToNormalized(pos.x, pos.y, session.frame);
      api.updateHealCloneCursorNodes(p, session.frame);
      if (follow(session.frame, (point) => appendBrushPointInPlace(session.points, point, session.radiusNorm))) {
        scheduleHealCloneDragPreview(session);
      }
    }
    return true;
  }

  if (historyBrushDragRef.current) {
    const pos = e.target.getStage()?.getRelativePointerPosition();
    if (pos) {
      const session = historyBrushDragRef.current;
      const p = canvasPointToNormalized(pos.x, pos.y, session.frame);
      api.updateHistoryBrushCursorNode(p, session.frame);
      if (follow(session.frame, (point) => appendBrushPointInPlace(session.points, point, session.radiusNorm))) {
        scheduleHistoryBrushDragPreview({ points: session.points });
      }
    }
    return true;
  }

  if (marqueeStartRef.current) {
    const stage = e.target.getStage();
    const pos = stage?.getRelativePointerPosition();
    if (stage && pos) {
      const area = followStudioMarquee(marqueeStartRef.current, pos);
      scheduleMarqueeRect(area);
      if (isMeaningfulMarquee(area)) noteStudioMarqueeDrawn(stage);
    }
    return true;
  }

  if (smudgeArmed || liquifyArmed || dodgeBurnArmed || wetMixArmed) {
    api.hideBrushCursor(true);
    moveBrushCircle(smudgeCursorRef);
  } else if (layerMaskPaintArmed || quickMaskArmed) {
    api.hideBrushCursor(true);
    moveBrushCircle(layerMaskCursorRef);
  } else if (filterMaskPaintArmed) {
    api.hideBrushCursor(true);
    moveBrushCircle(filterMaskCursorRef);
  } else if (healCloneArmed && selected?.type === "image") {
    api.hideBrushCursor(true);
    const pos = e.target.getStage()?.getRelativePointerPosition();
    if (pos) {
      const frame: SelectionFrame = {
        x: selected.x,
        y: selected.y,
        width: selected.width,
        height: selected.height,
        rotation: selected.rotation,
      };
      api.updateHealCloneCursorNodes(canvasPointToNormalized(pos.x, pos.y, frame), frame);
    }
  } else if (historyBrushArmed && selected?.type === "image") {
    api.hideBrushCursor(true);
    const pos = e.target.getStage()?.getRelativePointerPosition();
    if (pos) {
      const frame: SelectionFrame = {
        x: selected.x,
        y: selected.y,
        width: selected.width,
        height: selected.height,
        rotation: selected.rotation,
      };
      api.updateHistoryBrushCursorNode(canvasPointToNormalized(pos.x, pos.y, frame), frame);
    }
  } else if (tool === "draw" && isStudioBrushCursorMode(drawMode)) {
    const brushPointerEvent = e.evt as PointerEvent;
    api.updateBrushCursor(e.target.getStage(), brushPointerEvent);
  }

  return false;
}
