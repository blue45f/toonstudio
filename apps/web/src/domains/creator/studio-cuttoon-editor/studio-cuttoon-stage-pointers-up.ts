/* Extracted stage pointer handlers from StudioCuttoonEditor.
 * Closures keep the original editor typing envelope via an `any` host bag. */
"use no memo";
// React Compiler 옵트아웃: 가변 호스트 백(h) 을 렌더마다 재대입해 공유하는 추출 패턴이라,
// 컴파일러가 h 참조 동일성만 보고 JSX/계산을 캐시하면 첫 렌더에서 UI 가 영구 동결된다
// (탭 전환 등 커밋된 상태 변경이 화면에 반영되지 않음).

import {
  cancelStudioNodeEditPointer,
  ownsStudioNodeEditPointer,
  studioNodeEditSourceMatches,
} from "../vector/studio-node-edit-pointer-session";
import { requireStudioDrawingPointerTransport } from "../brush/studio-drawing-pointer-transport";
import { moveBubbleShapePoint } from "../lettering/studio-bubble-custom-shape";
import {
  endStudioAdvancedFillTap,
  moveStudioAdvancedFillTap,
} from "../studio-advanced-fill-tap";
import { colorDropGestureView, endColorDropSession } from "../studio-colordrop-gesture";
import { endStudioLassoFillDrag } from "../selection/lasso-fill-gesture";
import { finishStudioAutoColorCanvasStroke } from "../fill/studio-auto-color-canvas-stroke";
import { uid } from "../workspace/studio-id";
import { isEffectivelyLocked } from "../layer/layers";
import { BUBBLE_TEXT_MEASURER } from "../lettering/studio-bubble-text-runtime";
import { isStudioLiquifyPointerOwner } from "../filter/liquify-pointer";
import { planPanelSplit } from "../canvas/panel-split";
import { replaceStudioSplitPanel, studioSplitPanelHalf } from "../canvas/panel-split-links";
import { inStudioReadingOrder } from "../canvas/studio-cut-reading-order";
import { isStudioStrokePointerEvent } from "../canvas/studio-pointer-input";
import { isMeaningfulMarquee } from "../selection/selection";
import { planStudioMarqueeSelection } from "../selection/studio-marquee-selection";
import type { StudioMarqueeArea, StudioMarqueeStart } from "../selection/studio-marquee-selection";
import type { El } from "../studio-element-model";
import type { StudioKonvaEventLike } from "../canvas/studio-stage-handle-types";
import { recordStudioDrawingStabilityCounts } from "./studio-cuttoon-drawing-stability-telemetry";
import {
  isolateStudioPalmTouchIfNeeded,
  shouldSalvageStudioInterruptedStroke,
} from "./studio-cuttoon-stroke-interruption-guard";
import { createStudioPixelBrushContact } from "./studio-cuttoon-pixel-brush-contact";
import { handleStudioStagePointerRetouchAndMaskUp } from "./studio-cuttoon-stage-pointers-up-retouch";
import { triggerStudioUiMicroFoleyIfLoaded } from "./studio-foley-tool-gesture";
import type { StudioCuttoonStagePointersHost } from "./studio-cuttoon-stage-pointers-types";
import type { StudioCuttoonStagePointersApi } from "./studio-cuttoon-stage-pointers-api";

import { translateBilingualPair } from "@/shared/lib/i18n-bilingual-copy";

export function bindStudioCuttoonStagePointersUp(
  h: StudioCuttoonStagePointersHost,
  api: StudioCuttoonStagePointersApi,
) {
  const {
    activeGroupIdRef,
    advancedFillAbortRef,
    advancedFillTapGestureRef,
    advancedFillColorDropRef,
    setAdvancedFillColorDropView,
    runAdvancedFillColorDropCommit,
    cancelAdvancedFillColorDropPreview,
    advancedFillColorDropPreviewBusyRef,
    advancedFillLassoDragRef,
    runAdvancedFillLassoPath,
    advancedFillTapPayloadRef,
    advancedFillTouchPanRef,
    applyGroupSelectionState,
    bubbleShapeDragRef,
    bubbleShapeRafRef,
    colorWheelTimerRef,
    commit,
    cropDragRef,
    discardDrawingPointerSession,
    drawingPointerTransportRef,
    drawingRef,
    finishLiquifyPointerSession,
    finishPendingRasterRetouchGesture,
    finishPixelSelectionPointerSession,
    getClientPointFromKonvaEvent,
    liquifyDragRef,
    liquifyHandledNativeEndEventsRef,
    marqueeIdsRef,
    marqueeStartRef,
    nodeEditDragRef,
    panelGutter,
    panelSplitDragRef,
    panelSplitLastLineRef,
    panelSplitPreview,
    patchEl,
    pendingBubbleShapeDraftRef,
    pendingMarqueeRectRef,
    pendingNodeEditDraftRef,
    pendingRasterRetouchGestureRef,
    pixelDragRef,
    pixelSelectionHandledNativeEndEventsRef,
    releaseBubbleShapePointerCapture,
    runAdvancedFillAt,
    selectedIdRef,
    setBubbleShapeDraft,
    setBubbleShapeSelectedPointIndex,
    setPanelSplitHint,
    setPanelSplitPreview,
    setSelectedId,
    stopQuickShapeTracking,
    activePage,
    activeSurfaceReviewLocked,
    advancedFillArmed,
    clearMarqueePreview,
    elementById,
    elements,
    flushCropRect,
    flushPanelSplitPreview,
    groups,
  } = h;
  const finishDrawingPointer: StudioCuttoonStagePointersApi["finishDrawingPointer"] = (
    ...args
  ) => api.finishDrawingPointer(...args);
  const updateBrushCursor: StudioCuttoonStagePointersApi["updateBrushCursor"] = (
    ...args
  ) => api.updateBrushCursor(...args);

  const pixelBrushContact = createStudioPixelBrushContact(h);

  function onStageUp(e: StudioKonvaEventLike<MouseEvent | TouchEvent>) {
    const pointerEvent = e.evt as PointerEvent;
    const activeDrawingSession =
      requireStudioDrawingPointerTransport(drawingPointerTransportRef).getSession();
    if (isolateStudioPalmTouchIfNeeded(activeDrawingSession, drawingRef.current, pointerEvent)) {
      return;
    }

    if (finishStudioAutoColorCanvasStroke(h, pointerEvent.type)) return;
    if (liquifyHandledNativeEndEventsRef.current.delete(pointerEvent)) return;
    if (pixelSelectionHandledNativeEndEventsRef.current.delete(pointerEvent)) return;
    if (requireStudioDrawingPointerTransport(drawingPointerTransportRef).consumeHandledNativeEnd(pointerEvent)) return;
    if (pendingRasterRetouchGestureRef.current) {
      if (!finishPendingRasterRetouchGesture(pointerEvent, false, e.target.getStage())) return;
      return;
    }
    const drawingPointerSession =
      requireStudioDrawingPointerTransport(drawingPointerTransportRef).getSession();
    if (drawingRef.current || drawingPointerSession) {
      if (!drawingPointerSession) {
        if (
          pointerEvent.pointerType !== "touch"
          && shouldSalvageStudioInterruptedStroke(drawingRef.current)
        ) {
          recordStudioDrawingStabilityCounts({ interruptedStrokesSalvaged: 1 });
          finishDrawingPointer(e.target.getStage(), pointerEvent, { consumeReleaseSample: false });
          return;
        }
        discardDrawingPointerSession();
        return;
      }
      if (!isStudioStrokePointerEvent(drawingPointerSession, pointerEvent)) {
        return;
      }
      if (colorWheelTimerRef.current) {
        clearTimeout(colorWheelTimerRef.current);
        colorWheelTimerRef.current = null;
      }
      finishDrawingPointer(e.target.getStage(), pointerEvent);
      updateBrushCursor(e.target.getStage(), pointerEvent);
      return;
    }
    if (liquifyDragRef.current) {
      if (!isStudioLiquifyPointerOwner(liquifyDragRef.current, pointerEvent)) return;
      finishLiquifyPointerSession(pointerEvent, false, e.target.getStage());
      return;
    }
    if (pixelDragRef.current) {
      if (!finishPixelSelectionPointerSession(pointerEvent, false)) return;
      return;
    }
    stopQuickShapeTracking();
    if (colorWheelTimerRef.current) {
      clearTimeout(colorWheelTimerRef.current);
      colorWheelTimerRef.current = null;
    }
    if (advancedFillLassoDragRef.current) {
      const lassoPointerEvent = e.evt as PointerEvent;
      const pointerId = Number.isFinite(lassoPointerEvent.pointerId)
        ? lassoPointerEvent.pointerId
        : 1;
      const position = e.target.getStage()?.getRelativePointerPosition() ?? undefined;
      const session = advancedFillLassoDragRef.current;
      const outcome = endStudioLassoFillDrag(session.gesture, pointerId, position);
      advancedFillLassoDragRef.current = outcome.gesture
        ? { ...session, gesture: outcome.gesture }
        : null;
      if (outcome.path && !advancedFillAbortRef.current) {
        void runAdvancedFillLassoPath(outcome.path, session.frame);
      }
      return;
    }
    if (advancedFillTapGestureRef.current) {
      const tapPointerEvent = e.evt as PointerEvent;
      const pointerId = Number.isFinite(tapPointerEvent.pointerId) ? tapPointerEvent.pointerId : 1;
      const clientPoint = getClientPointFromKonvaEvent(e.evt);
      const moved = clientPoint
        ? moveStudioAdvancedFillTap(advancedFillTapGestureRef.current, pointerId, clientPoint)
        : advancedFillTapGestureRef.current;
      const outcome = endStudioAdvancedFillTap(moved, pointerId);
      advancedFillTapGestureRef.current = outcome.gesture;
      if (advancedFillTouchPanRef.current?.pointerId === pointerId) {
        advancedFillTouchPanRef.current = null;
      }
      const payload = advancedFillTapPayloadRef.current;
      if (!outcome.gesture) advancedFillTapPayloadRef.current = null;
      if (advancedFillColorDropRef.current) {
        const dropEnd = endColorDropSession(advancedFillColorDropRef.current, pointerId);
        advancedFillColorDropRef.current = dropEnd.session;
        setAdvancedFillColorDropView(colorDropGestureView(dropEnd.session));
        if (
          dropEnd.outcome.type === "commit" &&
          payload &&
          (!advancedFillAbortRef.current || advancedFillColorDropPreviewBusyRef.current)
        ) {
          void runAdvancedFillColorDropCommit(payload, dropEnd.outcome.tolerance);
          return;
        }
        if (dropEnd.outcome.type === "restore") {
          cancelAdvancedFillColorDropPreview();
        }
      }
      if (outcome.execute && payload && !advancedFillAbortRef.current) {
        void runAdvancedFillAt(payload.position, payload.frame);
      }
      return;
    }
    if (advancedFillArmed) return;
    if (cropDragRef.current) {
      cropDragRef.current = null;
      flushCropRect();
      return;
    }
    if (panelSplitDragRef.current) {
      const session = panelSplitDragRef.current;
      panelSplitDragRef.current = null;
      flushPanelSplitPreview();
      const line = panelSplitLastLineRef.current;
      const frame = elements.find((el: El) => el.id === session.targetFrameId);
      if (
        line &&
        frame &&
        frame.type === "frame" &&
        !activeSurfaceReviewLocked &&
        !isEffectivelyLocked(frame, groups)
      ) {
        const plan = planPanelSplit({ frame, line, gutterPx: panelGutter });
        if (plan) {
          const [first, second] = inStudioReadingOrder([plan.shapeA, plan.shapeB]);
          const split = replaceStudioSplitPanel({
            page: { ...activePage, elements, groups }, first: studioSplitPanelHalf(frame, first, frame.id), second: studioSplitPanelHalf(frame, second, uid()), makeId: uid,
          });
          commit(split.elements, split.records);
          setSelectedId(frame.id);
          triggerStudioUiMicroFoleyIfLoaded("panel-cut");
        } else {
          setPanelSplitHint(
            panelSplitPreview
              ? translateBilingualPair("studio.panelSplit", "여백을 적용하면 한쪽 칸이 너무 작아져요. 여백을 줄이거나 더 넓게 갈라보세요.", "With this gutter, one side gets too small. Lower the gutter or split it more evenly.")
              : translateBilingualPair("studio.panelSplit", "선이 패널을 가로지르지 않았어요. 패널 양쪽 변을 관통하도록 다시 그어보세요.", "The line didn't cross the cut. Draw it again so it goes through both sides."),
          );
        }
      }
      panelSplitLastLineRef.current = null;
      setPanelSplitPreview(null);
      return;
    }
    if (nodeEditDragRef.current) {
      const drag = nodeEditDragRef.current;
      if (!ownsStudioNodeEditPointer(drag, pointerEvent)) return;
      const { elId } = drag;
      const finalDraft = pendingNodeEditDraftRef.current;
      cancelStudioNodeEditPointer(h);
      const current = elementById.get(elId);
      if (
        finalDraft &&
        finalDraft.elId === elId &&
        current?.type === "draw" &&
        studioNodeEditSourceMatches(drag, current) &&
        !activeSurfaceReviewLocked &&
        !isEffectivelyLocked(current, groups)
      ) {
        patchEl(elId, { points: finalDraft.points, pressures: finalDraft.pressures } as Partial<El>);
      }
      return;
    }
    if (bubbleShapeDragRef.current) {
      const pointerId = Number.isFinite(pointerEvent.pointerId) ? pointerEvent.pointerId : 1;
      if (bubbleShapeDragRef.current.pointerId !== pointerId) return;
      const { elId, session } = bubbleShapeDragRef.current;
      releaseBubbleShapePointerCapture(bubbleShapeDragRef.current);
      bubbleShapeDragRef.current = null;
      if (bubbleShapeRafRef.current !== null) {
        globalThis.cancelAnimationFrame(bubbleShapeRafRef.current);
        bubbleShapeRafRef.current = null;
      }
      const finalDraft = pendingBubbleShapeDraftRef.current;
      pendingBubbleShapeDraftRef.current = null;
      setBubbleShapeDraft(null);
      const current = elementById.get(elId);
      if (
        finalDraft &&
        finalDraft.elId === elId &&
        current?.type === "bubble" &&
        !activeSurfaceReviewLocked &&
        !isEffectivelyLocked(current, groups)
      ) {
        const pointOffset = session.pointIndex * 2;
        const moved = moveBubbleShapePoint(
          current.customShapePoints ?? [],
          session.pointIndex,
          finalDraft.points[pointOffset],
          finalDraft.points[pointOffset + 1],
        );
        if (moved.changed) {
          patchEl(elId, { customShapePoints: moved.points } as Partial<El>);
          setBubbleShapeSelectedPointIndex(session.pointIndex);
        }
      }
      return;
    }
    if (pixelBrushContact.interceptUp(pointerEvent)) return;
    if (handleStudioStagePointerRetouchAndMaskUp(h)) return;
    if (marqueeStartRef.current) {
      const area: StudioMarqueeArea | null = pendingMarqueeRectRef.current;
      const { additive }: StudioMarqueeStart = marqueeStartRef.current;
      marqueeStartRef.current = null;
      clearMarqueePreview();
      if (area && isMeaningfulMarquee(area)) {
        applyGroupSelectionState(planStudioMarqueeSelection({
          area, elements, groups, additive, measurer: BUBBLE_TEXT_MEASURER,
          current: { selectedId: selectedIdRef.current, marqueeIds: marqueeIdsRef.current, activeGroupId: activeGroupIdRef.current },
        }));
      }
      return;
    }
  }
  api.onStageUp = onStageUp;
}
