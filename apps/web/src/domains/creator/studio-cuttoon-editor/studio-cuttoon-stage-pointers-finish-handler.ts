/* Extracted stage pointer handlers from StudioCuttoonEditor — finish 핸들러 본체.
 * bind 진입점(studio-cuttoon-stage-pointers-finish.ts)에서 분리했다.
 * Closures keep the original editor typing envelope via an `any` host bag. */
"use no memo";
// React Compiler 옵트아웃: 가변 호스트 백(h) 을 렌더마다 재대입해 공유하는 추출 패턴이라,
// 컴파일러가 h 참조 동일성만 보고 JSX/계산을 캐시하면 첫 렌더에서 UI 가 영구 동결된다
// (탭 전환 등 커밋된 상태 변경이 화면에 반영되지 않음).
import { isCompleteStudioDrawOp } from "../brush/studio-draw-completion";
import { planStudioDrawPointerRelease } from "../brush/studio-draw-pointer-release-plan";
import { requireStudioDrawingPointerTransport } from "../brush/studio-drawing-pointer-transport";
import { hasStudioCanonicalVNextQualityShadowRuntime } from "../brush/canonical-quality-shadow-installed";
import { planStudioDeferredStrokePostprocess } from "../workspace/deferred-stroke-postprocess";
import { containingPanel, elBounds } from "../workspace/element-geometry";
import { STUDIO_AUTOMATIC_RASTER_PUBLICATION_ENABLED } from "../render/studio-raster-publication-feature";
import { QUICKSHAPE_KIND_LABELS, shownQuickShapeLabel } from "../workspace/quickshape-labels";
import {
  EMPTY_FREEHAND_OBJECT_SNAP_LATCH,
  EMPTY_SMART_GUIDE_OVERLAY,
  SMART_GUIDE_EPSILON,
  SMART_SNAP_THRESHOLD,
  buildPointObjectSnapOverlay,
  buildSmartGuideOverlay,
  buildSmartGuideOverlayPreview,
  computeSmartSnap,
  planFreehandObjectSnapPoint,
  shouldApplyStrokeObjectSnap,
  shouldMutateStrokeWithObjectSnap,
  snapPointToObjectGuides,
  type GuideBox,
} from "../workspace/smart-guides";
import {
  shouldSynchronizeStudioStagePointerPosition,
  snapshotStudioStagePointerBatchMapper,
  type StudioStagePointerBatchMapper,
} from "../canvas/studio-stage-pointer-coordinate";
import { mergeStudioPendingStrokeElements } from "../workspace/pending-stroke-durability";
import { announceStudioErase } from "../layer/studio-erase-notice";
import { studioErasedLayerPatch } from "../layer/studio-layer-erase-scope";
import { canPatchStudioLayers } from "../team-collab/studio-scoped-write-mutation";
import type { DrawEl, El, FrameEl, ImageEl } from "../studio-element-model";
import type { PageState } from "../project/page-state";
import type { StudioCuttoonStagePointersHost } from "./studio-cuttoon-stage-pointers-types";
import type { StudioCuttoonStagePointersApi } from "./studio-cuttoon-stage-pointers-api";
import type { StudioLiveStrokeFoleyBridgeRuntime } from "./studio-live-stroke-foley-bridge";
import type { StudioStageLike } from "../canvas/studio-stage-handle-types";

import { formatI18nTemplate, translateBilingualPair } from "@/shared/lib/i18n-bilingual-copy";

export function createStudioCuttoonStagePointerFinishHandler(
  h: StudioCuttoonStagePointersHost,
  api: StudioCuttoonStagePointersApi,
) {
  const {
    advancedRulerSnapRef,
    announceDrawingShortcut,
    causalPostCorrectionStateRef,
    collaborationAccessRef,
    commit,
    expandDeferredStrokeCommitHistory,
    companionRuntimeRef,
    discardDrawingPointerSession,
    draftPreviewStoreRef,
    drawingCrdtStrokeActiveRef,
    drawingGesturePreviewPublisherRef,
    drawingInputSettingsRef,
    drawingPointerTransportRef,
    drawingRef,
    endLiveResourceEdit,
    finalizeLiveStrokeBackendAudit,
    flushPendingStrokeCommitsRef,
    freehandObjectSnapLatchRef,
    gpuLiveInkPinnedRef,
    inkMeshLivePreviewRuntimeRef,
    isometricAxisRayRef,
    liveDraftDirectRef,
    liveDraftVisualRef,
    liveDynamicBrushDraftDirectRef,
    liveDynamicBrushOverlayRendererRef,
    liveRetainedMediaDraftDirectRef,
    liveRetainedMediaOverlayRendererRef,
    liveInkOverlayRendererRef,
    liveStampOverlayRendererRef,
    liveWetInkDraftDirectRef,
    liveWetInkOverlayRendererRef,
    livingInkWaterNoopStrokeIdsRef,
    masterEditMode,
    noteQuickShapePointerMoved,
    pendingStrokeCommitsRef,
    persistImmediateStrokeEmergencyAutosave,
    perspectiveRayRef,
    postCorrection,
    preserveCorners,
    queueCommittedStrokeSurfaceHandoff,
    queueDeferredStrokeCommit,
    queueDeferredStrokePostprocess,
    quickShapeActive,
    releaseDrawingPointerSession,
    restorePendingStrokeCommits,
    setError,
    snapshotQuickShapeTracking,
    stopFixedRateStrokePump,
    stopQuickShapeTracking,
    strokeObjectSnapCacheRef,
    studioCrdtDocumentRef,
    studioCrdtSceneRuntimeRef,
    takePendingStrokeCommits,
    activePage,
    applySmartGuides,
    authorizedWorkAssetScopeId,
    canvasH,
    canvasW,
    clearDraftPreview,
    DEFERRED_STROKE_COMMIT_IDLE_MS,
    elements,
    liveBrushPressureSamplesFor,
    liveInkStyleFor,
    scheduleLiveDrawPressure,
    salvageRejectedStroke,
    settleGpuLiveStroke,
    studioAuthUserId,
    studioCrdtOperationSyncReady,
  } = h;
  const completeStudioLivingInkRejectedNoop: StudioCuttoonStagePointersApi["completeStudioLivingInkRejectedNoop"] = (...args) =>
    api.completeStudioLivingInkRejectedNoop(...args);
  const finishStudioSpecialistStroke: StudioCuttoonStagePointersApi["finishStudioSpecialistStroke"] = (...args) => api.finishStudioSpecialistStroke(...args);
  const queueStudioRasterDrawPromotion: StudioCuttoonStagePointersApi["queueStudioRasterDrawPromotion"] = (...args) => api.queueStudioRasterDrawPromotion(...args);
  function prepareFinishedStrokeCommitPage(finished: DrawEl): boolean {
    if (h.prepareStrokeCommitPage()) return true;
    // Preserve a completed stroke before cancelling its live draft when another page still owns
    // the rejected batch. Nothing may seal pixels without a page-owned document payload.
    salvageRejectedStroke(finished, "페이지 동기화", "previous-page-commit-pending");
    setError("이전 페이지의 획을 확정하지 못했어요. 현재 획은 상태 레일의 '획 복구'에 보관했어요.");
    discardDrawingPointerSession();
    api.resetPredictionScratch?.();
    return false;
  }
  const sealStudioDrawReleaseInput: StudioCuttoonStagePointersApi["sealStudioDrawReleaseInput"] = (...args) => api.sealStudioDrawReleaseInput(...args);
  function finalizeImmediateStrokeCommitSideEffects(input: {
    committed: boolean;
    finished: DrawEl;
    merged: any;
    deferInkCleanup: boolean;
    rasterPlan: any;
    rasterWorkId: any;
    rasterDocument: any;
    rasterRuntime: any;
    rasterActorId: any;
  }): { pageId: string; strokeIds: string[] } | null {
    const {
      committed,
      finished,
      merged,
      deferInkCleanup,
      rasterPlan,
      rasterWorkId,
      rasterDocument,
      rasterRuntime,
      rasterActorId,
    } = input;
    const handoff = committed && (merged || deferInkCleanup)
      ? {
          pageId: activePage.id,
          strokeIds: [
            ...(merged?.strokes.map((stroke: DrawEl) => stroke.id) ?? []),
            finished.id,
          ],
        }
      : null;
    if (
      committed && rasterPlan && rasterWorkId && rasterDocument &&
      rasterRuntime && rasterActorId
    ) {
      queueStudioRasterDrawPromotion({
        plan: rasterPlan,
        pageId: activePage.id,
        layerId: (finished as DrawEl & { groupId?: string }).groupId ?? "page-root",
        workId: rasterWorkId,
        actorId: rasterActorId,
        document: rasterDocument,
        runtime: rasterRuntime,
        accessGeneration: collaborationAccessRef.current.accessGeneration,
      });
    }
    if (
      committed && merged &&
      STUDIO_AUTOMATIC_RASTER_PUBLICATION_ENABLED &&
      !masterEditMode && rasterWorkId && rasterDocument && rasterRuntime && rasterActorId &&
      studioCrdtOperationSyncReady
    ) {
      for (const strokeEl of merged.strokes) {
        if (containingPanel(strokeEl, elements)) continue;
        const plan = rasterRuntime.planRasterDrawPromotion({
          element: strokeEl,
          pageId: activePage.id,
          documentWidth: canvasW,
          documentHeight: canvasH,
        });
        if (!plan) continue;
        queueStudioRasterDrawPromotion({
          plan,
          pageId: activePage.id,
          layerId: (strokeEl as DrawEl & { groupId?: string }).groupId ?? "page-root",
          workId: rasterWorkId,
          actorId: rasterActorId,
          document: rasterDocument,
          runtime: rasterRuntime,
          accessGeneration: collaborationAccessRef.current.accessGeneration,
        });
      }
    }
    return handoff;
  }
  function restoreDeferredStrokeCommitTimerAfterRelease() {
    // 획 시작이 보류시킨 배치 타이머를 반드시 복원한다(불완전 획으로 끝나도 배치가
    // 영원히 대기하지 않도록). 큐잉이 방금 타이머를 잡았다면 여기서는 건드리지 않는다.
    const strandedBatch = pendingStrokeCommitsRef.current;
    if (strandedBatch && strandedBatch.timer === null) {
      strandedBatch.timer = globalThis.setTimeout(function flushStrandedDeferredStrokeCommit() {
        const current = pendingStrokeCommitsRef.current;
        if (!current) return;
        if (drawingRef.current) {
          current.timer = globalThis.setTimeout(
            flushStrandedDeferredStrokeCommit,
            DEFERRED_STROKE_COMMIT_IDLE_MS,
          );
          return;
        }
        flushPendingStrokeCommitsRef.current();
      }, DEFERRED_STROKE_COMMIT_IDLE_MS);
    }
  }
  function finishDrawingPointer(
    stage: StudioStageLike | null,
    pointerEvent: PointerEvent,
    options: { consumeReleaseSample?: boolean; coordinateMapper?: StudioStagePointerBatchMapper; quickShapeSnapshot?: ReturnType<typeof snapshotQuickShapeTracking> } = {}
  ) {
    if (!drawingRef.current && !requireStudioDrawingPointerTransport(drawingPointerTransportRef).getSession()) return;
    if (drawingRef.current && h.pendingStrokeAdmissionRef?.current?.has(drawingRef.current.id)) {
      stopFixedRateStrokePump();
      const source = sealStudioDrawReleaseInput(stage, pointerEvent, options.consumeReleaseSample !== false, options.coordinateMapper) ?? drawingRef.current;
      const quickShapeSnapshot = snapshotQuickShapeTracking();
      if (source) h.pendingStrokeAdmissionRef.current.complete(source, () => {
        finishDrawingPointer(stage, pointerEvent, { consumeReleaseSample: false, quickShapeSnapshot });
      });
      // 이전 GPU/자연매체의 확정 표면은 이 접촉이 소유하지 않는다. 일반 표면 정리를 호출하지 않는다.
      releaseDrawingPointerSession();
      api.resetPredictionScratch?.();
      drawingRef.current = null;
      ((globalThis as Record<PropertyKey, unknown>)[Symbol.for("toonstudio.liveStrokeFoleyBridge")] as StudioLiveStrokeFoleyBridgeRuntime | undefined)?.studioLiveStrokeFoley.onStrokeEnd();
      stopQuickShapeTracking();
      scheduleLiveDrawPressure(null);
      h.endLiveResourceEdit();
      return;
    }
    const finishingStrokeId = drawingRef.current?.id ?? null;
    let completedLiveStrokeBackendAudit = false;
    let gesturePreviewFinished = false;
    const inputSettings = drawingInputSettingsRef.current;
    stopFixedRateStrokePump();
    if (
      options.consumeReleaseSample !== false
      && quickShapeActive
      && (drawingRef.current?.kind ?? "freehand") === "freehand"
      && stage
    ) {
      stage.setPointersPositions(pointerEvent);
      const releasePoint = stage.getRelativePointerPosition();
      if (releasePoint) noteQuickShapePointerMoved(releasePoint);
    }
    const quickShapeSnapshot = options.quickShapeSnapshot ?? snapshotQuickShapeTracking();
    // 지연 커밋 경로에서만 true — finally 의 초안 정리가 라이브 잉크를 표면에 남기게 한다.
        let deferInkCleanup = false;
        // GPU 지연 표면에는 후보정 이전의, 실제 라이브 표면과 동일한 권위 획을 유지한다.
        let authoritativeLiveStroke: DrawEl | null;
        // Release-planner geometry used to reauthor settled live ink before handoff (anti-flicker).
        let releaseAuthoritativeStroke: DrawEl | null = null;
        let immediateSurfaceHandoff: { pageId: string; strokeIds: string[] } | null = null;
        try {
      authoritativeLiveStroke = sealStudioDrawReleaseInput(
        stage,
        pointerEvent,
        options.consumeReleaseSample !== false,
        options.coordinateMapper,
      );
      if (authoritativeLiveStroke) {
        // Seal the upstream InProgressStroke from hardware-backed DrawEl samples only. The mesh
        // canvas is cleared immediately afterwards; normal release planning still owns document
        // commit, anti-flicker handoff, and every settled pixel.
        inkMeshLivePreviewRuntimeRef.current?.finish(
          authoritativeLiveStroke,
          liveBrushPressureSamplesFor(authoritativeLiveStroke),
        );
      } else {
        inkMeshLivePreviewRuntimeRef.current?.cancel();
        api.resetPredictionScratch?.();
      }
      if (drawingRef.current && isCompleteStudioDrawOp(drawingRef.current)) {
        const completedDrawing = drawingRef.current;
        const overlayRenderer = liveInkOverlayRendererRef.current;
        const releasePostCorrectionStrength = inputSettings?.postCorrection ?? postCorrection;
        const releasePreserveCorners = inputSettings?.preserveCorners ?? preserveCorners;
        const releaseCausalStateSealed = causalPostCorrectionStateRef.current?.phase === "sealed";
        const deferredPostprocessPlan = planStudioDeferredStrokePostprocess({
          stroke: completedDrawing,
          strength: releasePostCorrectionStrength,
          causalStateSealed: releaseCausalStateSealed,
          quickShapeActive,
          workerAvailable: typeof Worker === "function",
        });
        const planRelease = (postCorrectionStrength: number) => planStudioDrawPointerRelease({
          stroke: completedDrawing,
          quickShape: {
            active: quickShapeActive,
            ...quickShapeSnapshot,
          },
          postCorrection: {
            strength: postCorrectionStrength,
            preserveCorners: releasePreserveCorners,
            causalStateSealed: releaseCausalStateSealed,
          },
          commit: {
            masterEditMode,
            directLiveDraft: liveDraftDirectRef.current,
            directInkSurfaceAvailable:
              overlayRenderer.isActive
              || liveStampOverlayRendererRef.current.isActive
              || gpuLiveInkPinnedRef.current
              || liveDynamicBrushOverlayRendererRef.current.isActive
              || liveRetainedMediaOverlayRendererRef.current.isActive
              || liveWetInkOverlayRendererRef.current.isActive,
          },
        });
        // Worker-worthy post-correction can leave pointerup only when the exact live draft already
        // owns the 200ms deferred-commit window. Immediate tools retain synchronous semantics.
        let releasePlan = planRelease(deferredPostprocessPlan ? 0 : releasePostCorrectionStrength);
        if (deferredPostprocessPlan && releasePlan.commitMode !== "deferred") {
          releasePlan = planRelease(releasePostCorrectionStrength);
        }
        const finished = releasePlan.stroke;
        if (!prepareFinishedStrokeCommitPage(finished)) return;
        completedLiveStrokeBackendAudit = true;
        gesturePreviewFinished = drawingGesturePreviewPublisherRef.current.end(finished);
        if (livingInkWaterNoopStrokeIdsRef.current.has(finished.id)) {
          completeStudioLivingInkRejectedNoop(
            finished.id,
            "물리 route가 시작 전에 거부됐어요.",
          );
          api.resetPredictionScratch?.();
          return;
        }
        if (hasStudioCanonicalVNextQualityShadowRuntime()) {
          // Explicitly opted-in material providers receive the exact final DrawEl once for a
          // non-authoritative parity audit. Existing retained Studio pixels stay authoritative:
          // this shadow returns no presentation payload and cannot perform a renderer handoff.
          void import("../brush/canonical-quality-shadow").then((shadow) =>
            shadow.submitStudioCanonicalVNextQualityShadowFinalParity({ element: finished }),
          ).catch(() => undefined);
        }
        releaseAuthoritativeStroke = finished;
        if (
          liveWetInkDraftDirectRef.current
          || liveDynamicBrushDraftDirectRef.current
          || liveRetainedMediaDraftDirectRef.current
        ) {
          // Pointer-up post-correction may replace geometry after the last live append. Keep the
          // exact candidate source available until its selected overlay explicitly accepts seal.
          liveDraftVisualRef.current = finished;
        }
        if (releasePlan.quickShapeAnnouncementKind) {
          const kind = releasePlan.quickShapeAnnouncementKind;
          announceDrawingShortcut(formatI18nTemplate(translateBilingualPair("studio.quickShape", "스마트 도형 · {shape}", "Smart shape · {shape}"), { shape: shownQuickShapeLabel(QUICKSHAPE_KIND_LABELS[kind] ?? kind) }));
        }
        const specialistRelease = finishStudioSpecialistStroke(finished);
        if (specialistRelease !== "ordinary") {
          deferInkCleanup = specialistRelease === "handled-preserve-ink";
          return;
        }
        const gpuPinnedAtRelease = gpuLiveInkPinnedRef.current;
        if (
          gpuPinnedAtRelease
          && !settleGpuLiveStroke(authoritativeLiveStroke ?? finished, finished)
        ) {
          // The selected provider did not seal its exact final operation. Remove the streamed CRDT
          // draft in the same pointer-up task; no canonical or Konva path may present this failed
          // stroke. Its finished geometry is parked for an explicit user restore, not lost.
          salvageRejectedStroke(finished, "WebGPU 라이브 잉크", "final-seal-missing");
          completedLiveStrokeBackendAudit = false;
          discardDrawingPointerSession();
          api.resetPredictionScratch?.();
          return;
        }
        const selectedOverlaySeal = liveWetInkDraftDirectRef.current
          ? {
              provider: "습식 매체",
              result: liveWetInkOverlayRendererRef.current.end(finished, {
                pageEpoch: activePage.id,
                hidden: finished.hidden === true,
              }),
            }
          : liveDynamicBrushDraftDirectRef.current
            ? {
                provider: "동적 브러시",
                result: liveDynamicBrushOverlayRendererRef.current.end(finished),
              }
            : liveRetainedMediaDraftDirectRef.current
              ? {
                  provider: "리테인드 매체",
                  result: liveRetainedMediaOverlayRendererRef.current.end(finished),
                }
              : null;
        if (selectedOverlaySeal && selectedOverlaySeal.result.status !== "settled") {
          // The immutable `finished` source remains the decision authority until this explicit
          // cancellation. It is never queued/committed through a different renderer by itself;
          // the geometry is parked for an explicit user restore instead of being deleted.
          completedLiveStrokeBackendAudit = false;
          const outcome = `${selectedOverlaySeal.result.status}/${selectedOverlaySeal.result.reason}`;
          const salvaged = salvageRejectedStroke(finished, selectedOverlaySeal.provider, outcome).action === "salvage";
          setError(
            `${selectedOverlaySeal.provider} 엔진이 획을 확정하지 못했어요: ${outcome}. `
              + (salvaged ? "완성된 획은 상태 레일의 '획 복구'로 되살릴 수 있어요. " : "")
              + "다른 렌더러를 선택한 뒤 새 획으로 다시 시도해 주세요.",
          );
          discardDrawingPointerSession();
          api.resetPredictionScratch?.();
          return;
        }
        // WebGPU always leaves pointer-up through the receipt-gated deferred transaction. Even an
        // otherwise immediate brush cannot commit before its asynchronous terminal frame arrives.
        const deferCommit = releasePlan.commitMode === "deferred" || gpuPinnedAtRelease;
        const canPatchLayers = canPatchStudioLayers(collaborationAccessRef);
        if (!masterEditMode) {
          announceStudioErase(activePage, finished, { waiting: pendingStrokeCommitsRef.current?.strokes ?? [], canPatchLayers }, announceDrawingShortcut);
        }
        if (deferCommit) {
          deferInkCleanup = true;
          if (!liveDraftDirectRef.current && finished.mode !== "eraser") {
            // 최종 형태(postCorrection·스마트도형 반영)를 settled 프리뷰로 유지한 채 커밋을 미룬다.
            draftPreviewStoreRef.current.settle(finished);
          }
          queueDeferredStrokeCommit(finished);
          if (deferredPostprocessPlan) {
            queueDeferredStrokePostprocess(
              finished,
              deferredPostprocessPlan.normalizedStrength,
              releasePreserveCorners,
            );
          }
        } else {
          // Plan the bounded raster equivalent before the React commit, but keep the vector as a
          // durable fallback until a verified replay frame is ready. Panel-clipped/complex brushes
          // stay entirely on Konva so the migration never changes compositing semantics.
          const rasterWorkId = authorizedWorkAssetScopeId;
          const rasterDocument = studioCrdtDocumentRef.current;
          const rasterRuntime = studioCrdtSceneRuntimeRef.current;
          const rasterActorId = studioAuthUserId;
          const rasterPlan =
            STUDIO_AUTOMATIC_RASTER_PUBLICATION_ENABLED &&
            !masterEditMode && rasterWorkId && rasterDocument && rasterRuntime && rasterActorId &&
            studioCrdtOperationSyncReady &&
            !containingPanel(finished, elements)
              ? rasterRuntime.planRasterDrawPromotion({
                  element: finished,
                  pageId: activePage.id,
                  documentWidth: canvasW,
                  documentHeight: canvasH,
                })
              : null;
          // 즉시 커밋 앞에 대기 배치가 있으면(같은 페이지) 같은 커밋에 합쳐 유실을 막는다.
          if (
            pendingStrokeCommitsRef.current
            && pendingStrokeCommitsRef.current.pageId !== activePage.id
          ) {
            flushPendingStrokeCommitsRef.current();
          }
          const merged = takePendingStrokeCommits();
          const completedStrokes = [...(merged?.strokes ?? []), finished];
          const currentHistory = h.pagesHistoryRef.current;
          const currentHistoryIndex = Math.max(
            0,
            Math.min(
              h.pagesHiRef.current,
              Math.max(0, currentHistory.length - 1),
            ),
          );
          const currentPages = currentHistory[currentHistoryIndex] ?? [activePage];
          const latestPage = currentPages.find((page: PageState) => page.id === activePage.id);
          const baseElements = latestPage?.elements ?? elements;
          const committedElements = mergeStudioPendingStrokeElements(
            baseElements,
            completedStrokes,
          );
          const layerPatch = masterEditMode || !canPatchLayers ? undefined : studioErasedLayerPatch(latestPage?.groups, baseElements, completedStrokes);
          const committed = commit(committedElements, layerPatch, activePage.id);
          if (committed) {
            const document = studioCrdtDocumentRef.current;
            try {
              for (const stroke of completedStrokes) {
                if (document?.getStroke(stroke.id, true)?.status === "drawing") {
                  document.finalizeStroke(stroke.id);
                }
              }
            } catch (cause) {
              setError(
                cause instanceof Error
                  ? `실시간 획 확정: ${cause.message}`
                  : "실시간 획을 최종 상태로 확정하지 못했어요.",
              );
            }
            if (!masterEditMode) {
              // A short/immediate stroke may absorb older deferred strokes so publication remains
              // atomic. Re-expand that combined snapshot here as well: batching is a render/CRDT
              // optimization, never an Undo-granularity contract.
              expandDeferredStrokeCommitHistory({
                pageId: activePage.id,
                strokes: completedStrokes,
                retryCount: merged?.retryCount ?? 0,
              });
            }
            // Immediate strokes never enter pendingStrokeCommitsRef, so the deferred-path
            // pointerup writer cannot see them. Start the same durable OPFS/SQLite write at the
            // microtask checkpoint after commit() has synchronously advanced history refs and
            // finalized any streamed CRDT strokes, before a navigation task can tear down Studio.
            globalThis.queueMicrotask(persistImmediateStrokeEmergencyAutosave);
          }
          if (committed && !masterEditMode && finished.mode !== "eraser") {
            if (liveDraftDirectRef.current) {
              deferInkCleanup = overlayRenderer.isActive
                || liveStampOverlayRendererRef.current.isActive
                || liveStampOverlayRendererRef.current.hasSettledStrokes
                || gpuLiveInkPinnedRef.current
                || liveDynamicBrushOverlayRendererRef.current.isActive
                || liveDynamicBrushOverlayRendererRef.current.hasSettledStrokes
                || liveRetainedMediaOverlayRendererRef.current.isActive
                || liveRetainedMediaOverlayRendererRef.current.hasSettledStrokes
                || liveWetInkOverlayRendererRef.current.isActive
                || liveWetInkOverlayRendererRef.current.hasSettledStrokes;
              if (!deferInkCleanup) {
                // This is the successful document-commit boundary, not renderer error recovery.
                // Keep an exact settled Konva copy until the committed main-layer draw receipt
                // arrives instead of exposing a blank handoff frame while the selected live
                // surface is unavailable.
                // Eraser dest-out remesh of the draft FIFO is a long task on an empty page.
                if ((finished.mode as string) !== "eraser") {
                  draftPreviewStoreRef.current.settle(finished);
                }
                deferInkCleanup = true;
              }
            } else {
              // 불투명도·도형 등 즉시 커밋 경로도 최종 초안을 실제 draw 영수증까지 유지한다.
              if ((finished.mode as string) !== "eraser") {
                draftPreviewStoreRef.current.settle(finished);
              }
              deferInkCleanup = true;
            }
          }
          if (!committed) {
            // A transient save/lock/CRDT publication race must not destroy the only completed
            // stroke. Requeue the new stroke together with any batch consumed above and retain its
            // exact live pixels until a later flush succeeds.
            restorePendingStrokeCommits({
              pageId: activePage.id,
              strokes: [...(merged?.strokes ?? []), finished],
              retryCount: merged?.retryCount ?? 0,
            });
            if (liveDraftDirectRef.current) {
              deferInkCleanup = true;
              if (
                !overlayRenderer.isActive
                && !liveDynamicBrushOverlayRendererRef.current.isActive
                && !liveDynamicBrushOverlayRendererRef.current.hasSettledStrokes
                && !liveRetainedMediaOverlayRendererRef.current.isActive
                && !liveRetainedMediaOverlayRendererRef.current.hasSettledStrokes
                && !liveWetInkOverlayRendererRef.current.isActive
                && !liveWetInkOverlayRendererRef.current.hasSettledStrokes
                && finished.mode !== "eraser"
              ) {
                draftPreviewStoreRef.current.settle(finished);
              }
            } else {
              if (finished.mode !== "eraser") {
                draftPreviewStoreRef.current.settle(finished);
              }
              deferInkCleanup = true;
            }
          }
          immediateSurfaceHandoff = finalizeImmediateStrokeCommitSideEffects({
            committed, finished, merged, deferInkCleanup, rasterPlan,
            rasterWorkId, rasterDocument, rasterRuntime, rasterActorId,
          });
        }
      } else if (drawingRef.current && drawingCrdtStrokeActiveRef.current) {
        // Tiny geometric gestures below the intentional completion threshold are discarded locally.
        // Remove their streaming CRDT draft as well so a hidden `drawing` record cannot reappear on
        // reconnect or pollute the shared frontier.
        try {
          studioCrdtDocumentRef.current?.deleteStroke(drawingRef.current.id);
        } catch (cause) {
          setError(
            cause instanceof Error
              ? `미완성 획 정리: ${cause.message}`
              : "미완성 실시간 획을 정리하지 못했어요."
          );
        }
      }
    } finally {
      if (!gesturePreviewFinished) {
        drawingGesturePreviewPublisherRef.current.cancel(finishingStrokeId ?? undefined);
      }
      // Always clear the hold timer after commit/promote so a second pointerup cannot re-use it.
      stopQuickShapeTracking();
      if (finishingStrokeId) livingInkWaterNoopStrokeIdsRef.current.delete(finishingStrokeId);
      // No error or stale tool ref may strand DOM capture or a predicted RAF after the stroke ends.
      api.resetPredictionScratch?.();
      releaseDrawingPointerSession();
      drawingRef.current = null;
      ((globalThis as Record<PropertyKey, unknown>)[Symbol.for("toonstudio.liveStrokeFoleyBridge")] as StudioLiveStrokeFoleyBridgeRuntime | undefined)?.studioLiveStrokeFoley.onStrokeEnd();
      companionRuntimeRef.current?.schedulePublish();
      perspectiveRayRef.current = null;
      isometricAxisRayRef.current = null;
      advancedRulerSnapRef.current = null;
      scheduleLiveDrawPressure(null);
      applySmartGuides(EMPTY_SMART_GUIDE_OVERLAY);
      strokeObjectSnapCacheRef.current = null;
      freehandObjectSnapLatchRef.current = EMPTY_FREEHAND_OBJECT_SNAP_LATCH;
      finalizeLiveStrokeBackendAudit(
        finishingStrokeId,
        completedLiveStrokeBackendAudit && deferInkCleanup
      );
      clearDraftPreview({ preserveInkForDeferredCommit: deferInkCleanup });
      // Living Ink and Hokusai retain their final DrawEl only inside their selected-provider
      // transaction. Until an exact material frame/canonical image receipt arrives, the canvas
      // intentionally remains hidden; pointer-up never restores a Konva vector shadow.
      // Re-rasterize the newest settled overlay stroke from the release-planner geometry so the
      // live Canvas footprint matches Konva/causal planning before committed-ink handoff. Without
      // this, residual thinning / endpoint promotion can leave a one-frame pop when settled ink is
      // released after mainLayer.draw().
      // Pressures must use the same brush-alias live channel as appendFrom / Konva causal dabs —
      // raw DrawEl.pressures make alias brushes flash a different radius at pointerup.
      if (
        deferInkCleanup
        && releaseAuthoritativeStroke
        && releaseAuthoritativeStroke.mode !== "eraser"
        && liveInkOverlayRendererRef.current.hasSettledStrokes
      ) {
        liveInkOverlayRendererRef.current.reauthorLastSettledFromDocumentPoints({
          style: liveInkStyleFor(releaseAuthoritativeStroke),
          points: releaseAuthoritativeStroke.points,
          pressures: liveBrushPressureSamplesFor(releaseAuthoritativeStroke),
        });
      }
      if (immediateSurfaceHandoff) {
        queueCommittedStrokeSurfaceHandoff(
          immediateSurfaceHandoff.pageId,
          immediateSurfaceHandoff.strokeIds
        );
      }
      endLiveResourceEdit();
      restoreDeferredStrokeCommitTimerAfterRelease();
    }
  }
  return finishDrawingPointer;
}
