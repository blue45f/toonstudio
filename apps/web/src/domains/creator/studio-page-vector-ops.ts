import {
  requireStudioDrawingPointerTransport,
} from "./brush/studio-drawing-pointer-transport";
import { refineStudioDrawElementWithPaper } from "./brush/studio-paper-vector-document-adapter";
import {
  combineStudioShapesWithCanvasKit,
} from "./render/studio-canvaskit-path-boolean-document-adapter";
import { hasTrack, removeTrack } from "./timeline/anim-tracks";
import { selectionShapeForIds } from "./workspace/group-selection";
import { isEffectivelyLocked } from "./layer/layers";
import {
  studioPathBooleanOpLabel,
  studioPathBooleanUnavailableReason,
  type StudioPathBooleanOp,
} from "./studio-path-boolean";
import { studioVectorAsyncCommandStaleReason } from "./drawing/vector-async-command-guard";

import type { El } from "./studio-element-model";
import type { StudioQualityWorkerClient } from "./workspace/quality-worker-client";
import {
  buildPathBooleanPieceElements,
  orderPathBooleanSelectionPair,
  refitSettledStudioStrokeCenterline,
  splicePathBooleanPieces,
  STUDIO_PATH_BOOLEAN_SYNC_MAX_TOTAL_POINTS,
  studioPathBooleanSyncPolygonPointTotal,
  type StudioPageVectorOps,
  type StudioPageVectorOpsContext,
  type StudioSettledCenterlineRefitOptions,
  type StudioSettledCenterlineRefitOutcome,
} from "./workspace/studio-page-vector-ops-helpers";
import { translateBilingualPair } from "@/shared/lib/i18n-bilingual-copy";
import { frozenStatus6Text } from "./status-i18n/studio-runtime-ops-status-i18n";
import {
  resolveStudioPathBooleanReasonCode,
  resolveStudioPathBooleanResult,
} from "./status-i18n/studio-producer-error-i18n-path-boolean";

export {
  refitSettledStudioStrokeCenterline,
  STUDIO_PATH_BOOLEAN_SYNC_MAX_TOTAL_POINTS,
  studioPathBooleanSyncPolygonPointTotal,
  type StudioPageVectorOps,
  type StudioPageVectorOpsContext,
  type StudioSettledCenterlineRefitOptions,
  type StudioSettledCenterlineRefitOutcome,
};

/**
 * Async vector-path commands extracted from StudioPage. Behavior-identical move: the bodies
 * below are verbatim, with dependencies received through {@link ctx} instead of component
 * closure. The captureStudioMutationTicket/canApplyStudioMutation authority guards stay inside
 * the extracted code so a stale worker result can never overwrite a newer document.
 */
export function createStudioPageVectorOps(
  ctx: StudioPageVectorOpsContext,
): StudioPageVectorOps {
  const {
    paperVectorRefinementUnavailableReason,
    selected,
    elementById,
    nodeSmoothStrength,
    pageEditLocked,
    masterEditMode,
    activePage,
    animTimeline,
    drawingRef,
    drawingPointerTransportRef,
    pendingStrokeCommitsRef,
    flushPendingStrokeCommitsRef,
    pathBooleanRunIdRef,
    pathBooleanActiveRef,
    pathBooleanAbortRef,
    pathBooleanClientRef,
    paperVectorRefinementRunIdRef,
    paperVectorRefinementActiveRef,
    paperVectorRefinementAbortRef,
    paperVectorRefinementRequestSequenceRef,
    paperVectorRefinementEngineEpochRef,
    paperVectorRefinementClientRef,
    currentPageIdRef,
    masterEditModeRef,
    activeElementsRef,
    activeGroupsRef,
    activeSurfaceReviewLockedRef,
    selectedIdRef,
    marqueeIdsRef,
    activeGroupIdRef,
    captureStudioMutationTicket,
    canApplyStudioMutation,
    currentCanvasSelectionIds,
    commit,
    applyGroupSelectionState,
    setError,
    setPaperVectorRefinementBusy,
    setPathBooleanBusy,
    setSelectedId,
    setMarqueeIds,
    announceDrawingShortcut,
  } = ctx;

  async function applyPaperVectorRefinement(
    operation: "simplify" | "smooth"
  ) {
    if (paperVectorRefinementUnavailableReason) {
      setError(paperVectorRefinementUnavailableReason);
      return;
    }
    if (
      selected?.type !== "draw"
      || elementById.get(selected.id) !== selected
      || paperVectorRefinementActiveRef.current
    ) {
      return;
    }

    const source = selected;
    const runId = paperVectorRefinementRunIdRef.current + 1;
    paperVectorRefinementRunIdRef.current = runId;
    paperVectorRefinementActiveRef.current = true;
    const controller = new AbortController();
    paperVectorRefinementAbortRef.current = controller;
    const mutationTicket = captureStudioMutationTicket();
    const targetPageId = currentPageIdRef.current || activePage.id;
    const targetMasterEditMode = masterEditModeRef.current;
    const requestSequence =
      paperVectorRefinementRequestSequenceRef.current + 1;
    paperVectorRefinementRequestSequenceRef.current = requestSequence;
    const engineEpoch = paperVectorRefinementEngineEpochRef.current;
    const snapshot = {
      runId,
      pageId: targetPageId,
      masterEditMode: targetMasterEditMode,
      selectedIds: [source.id],
      sourceElements: [source],
    } as const;
    setPaperVectorRefinementBusy(true);

    try {
      const {
        getStudioPaperVectorRefinementWorkerClient,
      } = await import("./brush/studio-paper-vector-refinement-worker-client");
      if (
        controller.signal.aborted
        || !paperVectorRefinementActiveRef.current
        || paperVectorRefinementRunIdRef.current !== runId
      ) {
        return;
      }
      const client = getStudioPaperVectorRefinementWorkerClient({
        engineEpoch,
      });
      paperVectorRefinementClientRef.current = client;
      const provider = {
        refine: (request: unknown) =>
          client.refine(request, { signal: controller.signal }),
      };
      const result = await refineStudioDrawElementWithPaper({
        element: source,
        provider,
        requestSequence,
        engineEpoch,
        refinement: operation === "simplify"
          ? { kind: "simplify", tolerance: 0.25 + Math.min(1, Math.max(0, nodeSmoothStrength)) * 2.75 }
          : {
              kind: "smooth",
              strength: Math.min(1, Math.max(0, nodeSmoothStrength)),
              smoothing: { type: "catmull-rom", factor: 0.5 },
            },
        signal: controller.signal,
      });
      if (
        controller.signal.aborted
        || !paperVectorRefinementActiveRef.current
        || paperVectorRefinementRunIdRef.current !== runId
      ) {
        return;
      }
      if (!result.ok) {
        if (
          result.providerReason === "aborted"
          || result.providerReason === "disposed"
          || result.providerReason === "epoch-mismatch"
        ) {
          return;
        }
        console.warn(
          `Paper vector refinement was rejected: ${JSON.stringify({
            reason: result.reason,
            providerReason: result.providerReason ?? null,
            detail: result.detail,
          })}`,
        );
        setError(
          result.reason === "budget-exceeded"
            ? frozenStatus6Text("studio.frozenStatus6.vectorOps.budgetExceeded", "선택한 획이 너무 복잡해 안전한 경로 예산 안에서 정리하지 못했어요.")
            : result.reason === "ineligible-element"
              ? frozenStatus6Text("studio.frozenStatus6.vectorOps.ineligibleBrush", "이 브러시는 질감과 획 의미를 보존하기 위해 경로 정리를 제한해요.")
              : frozenStatus6Text("studio.frozenStatus6.vectorOps.verifyFailed", "경로 정리 결과를 안전하게 검증하지 못했어요. 다시 시도해 주세요.")
        );
        return;
      }

      const latestElements = activeElementsRef.current;
      const staleReason = studioVectorAsyncCommandStaleReason(snapshot, {
        runId: paperVectorRefinementRunIdRef.current,
        pageId: currentPageIdRef.current || activePage.id,
        masterEditMode: masterEditModeRef.current,
        selectedIds: currentCanvasSelectionIds(),
        elements: latestElements,
        mutationAllowed: canApplyStudioMutation(mutationTicket),
        reviewLocked: activeSurfaceReviewLockedRef.current,
        isElementLocked: (element) =>
          isEffectivelyLocked(element, activeGroupsRef.current),
      });
      if (staleReason) {
        if (
          staleReason !== "superseded"
          && staleReason !== "document-changed"
        ) {
          setError(
            staleReason === "locked"
              ? frozenStatus6Text("studio.frozenStatus6.vectorOps.staleLockedRefine", "계산 중 획이나 작업면이 잠겨 경로 정리 결과를 적용하지 않았어요.")
              : frozenStatus6Text("studio.frozenStatus6.vectorOps.staleChangedRefine", "계산 중 페이지·선택 또는 획이 바뀌어 오래된 경로 정리 결과를 적용하지 않았어요.")
          );
        }
        return;
      }

      if (result.replacement === source) {
        return announceDrawingShortcut(translateBilingualPair("vector-refinement", "이 획에는 더 줄일 점이 없어요.", "This stroke has no extra points to remove."));
      }
      const nextElements = latestElements.map((element) => element === source ? result.replacement : element);
      if (!commit(nextElements, undefined, targetPageId)) return;
      selectedIdRef.current = source.id;
      marqueeIdsRef.current = [];
      setSelectedId(source.id);
      setMarqueeIds([]);
      setError(null);
      announceDrawingShortcut(
        operation === "simplify"
          ? "경로의 불필요한 점을 정리했어요."
          : "경로를 자연스러운 곡선으로 다듬었어요."
      );
    } catch (cause) {
      if (!controller.signal.aborted) {
        console.error("Failed to refine vector path with Paper worker:", cause);
        setError(frozenStatus6Text("studio.frozenStatus6.vectorOps.engineStartFailed", "벡터 경로 엔진을 시작하지 못했어요. 다시 시도해 주세요."));
      }
    } finally {
      if (paperVectorRefinementRunIdRef.current === runId) {
        paperVectorRefinementActiveRef.current = false;
        paperVectorRefinementAbortRef.current = null;
        setPaperVectorRefinementBusy(false);
      }
    }
  }

  // 벡터 패스 불리언 결합 — 마퀴로 고른 도형 2개를 합치기/빼기/교차/제외로 치환한다.
  // CanvasKit PathOps는 전용 module Worker에서 곡선을 계산하고 portable contour만 반환한다.
  // 이 제품 명령은 작업 시작 전 CanvasKit PathOps module Worker를 단일 provider로
  // 선택한다. Worker 생성·초기화·통신·실행이 실패하면 원본 도형을 보존하고
  // unavailable로 종료하며, 같은 요청을 polygon-clipping으로 재실행하지 않는다.
  // 계산은 lazy geometry 청크를 기다리므로 시작 시점의 render closure를 그대로 커밋하면 안 된다.
  // 페이지/Undo/선택/원본/잠금이 하나라도 바뀐 결과는 authority 없는 suggestion으로 폐기하고,
  // 최신 ref-backed surface가 정확히 같은 때에만 단일 undo commit으로 소비한다.
  async function applyPathBooleanCombine(op: StudioPathBooleanOp) {
    if (
      drawingRef.current
      || requireStudioDrawingPointerTransport(
        drawingPointerTransportRef,
      ).getSession()
    ) {
      setError(frozenStatus6Text("studio.frozenStatus6.vectorOps.commitStrokeFirst", "현재 획을 마친 뒤 도형을 결합할 수 있어요."));
      return;
    }
    if (
      pendingStrokeCommitsRef.current
      && !flushPendingStrokeCommitsRef.current()
    ) {
        setError(frozenStatus6Text("studio.frozenStatus6.vectorOps.commitFirstCombine", "마지막 획을 원고에 확정하지 못해 도형 결합을 시작하지 않았어요. 잠금·동기화 상태를 확인해 주세요."));
      return;
    }
    if (pathBooleanActiveRef.current) return;

    const selectedIdsAtStart = currentCanvasSelectionIds();
    const elementsAtStart = activeElementsRef.current;
    const groupsAtStart = activeGroupsRef.current;
    const selectionEls = selectedIdsAtStart
      .map((id) => elementsAtStart.find((el) => el.id === id))
      .filter((el): el is El => Boolean(el));
    const gate = studioPathBooleanUnavailableReason(selectionEls);
    if (gate) {
      setError(resolveStudioPathBooleanReasonCode(gate) ?? gate);
      return;
    }
    if (
      selectionEls.some((el) => isEffectivelyLocked(el, groupsAtStart))
    ) {
      setError(frozenStatus6Text("studio.frozenStatus6.vectorOps.lockedShape", "잠긴 도형은 결합할 수 없어요."));
      return;
    }
    const groupIds = new Set(
      selectionEls.map((element) => element.groupId ?? null),
    );
    if (groupIds.size > 1) {
      setError(
        frozenStatus6Text("studio.frozenStatus6.vectorOps.differentGroups", "서로 다른 그룹의 도형은 바로 결합할 수 없어요. 같은 그룹 안에서 선택하거나 먼저 그룹을 해제해 주세요."),
      );
      return;
    }
    if (pageEditLocked && !masterEditMode) {
      setError(frozenStatus6Text("studio.frozenStatus6.vectorOps.reviewLocked", "이 페이지는 검토 잠금 상태예요. 잠금을 해제한 뒤 편집해 주세요."));
      return;
    }

    const runId = pathBooleanRunIdRef.current + 1;
    pathBooleanRunIdRef.current = runId;
    pathBooleanActiveRef.current = true;
    const controller = new AbortController();
    pathBooleanAbortRef.current = controller;
    const mutationTicket = captureStudioMutationTicket();
    const targetPageId = currentPageIdRef.current || activePage.id;
    const targetMasterEditMode = masterEditModeRef.current;
    const selectedIds = selectionEls.map((element) => element.id);
    const snapshot = {
      runId,
      pageId: targetPageId,
      masterEditMode: targetMasterEditMode,
      selectedIds,
      sourceElements: selectionEls,
    } as const;
    setPathBooleanBusy(true);
    try {
      const { base, top, baseSpec, topSpec } = orderPathBooleanSelectionPair(selectionEls, elementsAtStart);
      const qualityModule = await import("./workspace/quality-worker-client");
      if (
        controller.signal.aborted
        || !pathBooleanActiveRef.current
        || pathBooleanRunIdRef.current !== runId
      ) {
        return;
      }
      const client: StudioQualityWorkerClient = pathBooleanClientRef.current
        ?? new qualityModule.StudioQualityWorkerClient();
      pathBooleanClientRef.current = client;
      const result =
        await combineStudioShapesWithCanvasKit(
          client,
          baseSpec,
          topSpec,
          op,
          { signal: controller.signal },
        );
      if (
        controller.signal.aborted
        || !pathBooleanActiveRef.current
        || pathBooleanRunIdRef.current !== runId
      ) {
        return;
      }
      if (!result.ok) {
        setError(resolveStudioPathBooleanResult(result));
        return;
      }

      const latestElements = activeElementsRef.current;
      const mutationAllowed = canApplyStudioMutation(mutationTicket);
      const staleReason = studioVectorAsyncCommandStaleReason(snapshot, {
        runId: pathBooleanRunIdRef.current,
        pageId: currentPageIdRef.current || activePage.id,
        masterEditMode: masterEditModeRef.current,
        selectedIds: marqueeIdsRef.current,
        elements: latestElements,
        mutationAllowed,
        reviewLocked: activeSurfaceReviewLockedRef.current,
        isElementLocked: (element) =>
          isEffectivelyLocked(element, activeGroupsRef.current),
      });
      if (staleReason) {
        if (
          staleReason !== "superseded"
          && staleReason !== "document-changed"
        ) {
          setError(
            staleReason === "locked"
              ? frozenStatus6Text("studio.frozenStatus6.vectorOps.staleLockedCombine", "계산 중 페이지나 도형이 잠겨 결합 결과를 적용하지 않았어요.")
              : frozenStatus6Text("studio.frozenStatus6.vectorOps.staleChangedCombine", "계산 중 페이지·선택 또는 도형이 바뀌어 오래된 결합 결과를 적용하지 않았어요.")
          );
        }
        return;
      }

      const latestSelectionEls = selectedIds
        .map((id) => latestElements.find((element) => element.id === id))
        .filter((element): element is El => Boolean(element));
      const latestGate = studioPathBooleanUnavailableReason(latestSelectionEls);
      if (latestGate) {
        setError(resolveStudioPathBooleanReasonCode(latestGate) ?? latestGate);
        return;
      }
      const pieceEls = buildPathBooleanPieceElements(result.output.pieces, base, op);
      const nextElements = splicePathBooleanPieces(latestElements, base.id, top.id, pieceEls);
      const trackedSourceIds = selectedIds.filter((id) => hasTrack(animTimeline, id));
      const nextTimeline = trackedSourceIds.reduce(
        (document, id) => removeTrack(document, id),
        animTimeline,
      );
      const committed = commit(
        nextElements,
        trackedSourceIds.length > 0 ? { animTimeline: nextTimeline } : undefined,
        targetPageId
      );
      if (!committed) return;
      applyGroupSelectionState({
        ...selectionShapeForIds(pieceEls.map((element) => element.id)),
        activeGroupId:
          base.groupId && activeGroupIdRef.current === base.groupId
            ? base.groupId
            : null,
      });
      setError(null);
      announceDrawingShortcut(
        `${studioPathBooleanOpLabel(op)} 완료 · 2개 → ${pieceEls.length}개 · Skia 고품질 경로`,
      );
    } catch (err) {
      if (!controller.signal.aborted) {
        // A failed Worker must not stay reusable as if it were healthy. Disposing it prepares a
        // later, explicitly initiated operation; it does not authorize another provider now.
        pathBooleanClientRef.current?.dispose();
        pathBooleanClientRef.current = null;
        console.error("Failed to apply path boolean combine:", err);
        setError(
          err instanceof Error && err.name === "TimeoutError"
            ? frozenStatus6Text("studio.frozenStatus6.vectorOps.skiaTimeout", "선택한 Skia 도형 결합 시간이 초과되어 원본 도형을 유지했어요. 다음 작업 전에 provider를 다시 선택해 주세요.")
            : frozenStatus6Text("studio.frozenStatus6.vectorOps.skiaProviderUnavailable", "선택한 Skia 도형 결합 provider를 사용할 수 없어 원본 도형을 유지했어요. 다른 엔진은 자동으로 실행하지 않았어요."),
        );
      }
    } finally {
      if (pathBooleanRunIdRef.current === runId) {
        pathBooleanActiveRef.current = false;
        pathBooleanAbortRef.current = null;
        setPathBooleanBusy(false);
      }
    }
  }

  // 빠른 결합(다각형) — 패널에서 사용자가 명시적으로 선택했을 때만 실행되는 동기 결합.
  // 기본 결합(위 applyPathBooleanCombine, CanvasKit Worker)과 별개 명령이며, 기본 결합의
  // 실패를 받아 자동 실행되는 폴백이 아니다. 반대로 이 경로가 정점 상한을 넘으면
  // 동기 실행을 시작하지 않고 기존 Worker 경로로 보낸다(아래 상한 판정 참조).
  // 결과 커밋·Undo 규율은 기본 결합과 동일하다: runId·mutation ticket 가드 안에서만
  // 실행하고, 결과는 기존 결과 모델(StudioPathBooleanCombineResult → 조각 DrawEl)로
  // 단일 commit 한다. 구멍·분리 영역은 어댑터가 조각의 holeCount 와 복수 조각으로
  // 그대로 반환한다. 이 경로는 Worker 클라이언트를 만들지도, 폐기하지도 않는다.
  async function applyPathBooleanCombineSync(op: StudioPathBooleanOp) {
    if (
      drawingRef.current
      || requireStudioDrawingPointerTransport(
        drawingPointerTransportRef,
      ).getSession()
    ) {
      setError(frozenStatus6Text("studio.frozenStatus6.vectorOps.commitStrokeFirst", "현재 획을 마친 뒤 도형을 결합할 수 있어요."));
      return;
    }
    if (
      pendingStrokeCommitsRef.current
      && !flushPendingStrokeCommitsRef.current()
    ) {
        setError(frozenStatus6Text("studio.frozenStatus6.vectorOps.commitFirstCombine", "마지막 획을 원고에 확정하지 못해 도형 결합을 시작하지 않았어요. 잠금·동기화 상태를 확인해 주세요."));
      return;
    }
    if (pathBooleanActiveRef.current) return;

    const selectedIdsAtStart = currentCanvasSelectionIds();
    const elementsAtStart = activeElementsRef.current;
    const groupsAtStart = activeGroupsRef.current;
    const selectionEls = selectedIdsAtStart
      .map((id) => elementsAtStart.find((el) => el.id === id))
      .filter((el): el is El => Boolean(el));
    const gate = studioPathBooleanUnavailableReason(selectionEls);
    if (gate) {
      setError(resolveStudioPathBooleanReasonCode(gate) ?? gate);
      return;
    }
    if (
      selectionEls.some((el) => isEffectivelyLocked(el, groupsAtStart))
    ) {
      setError(frozenStatus6Text("studio.frozenStatus6.vectorOps.lockedShape", "잠긴 도형은 결합할 수 없어요."));
      return;
    }
    const groupIds = new Set(
      selectionEls.map((element) => element.groupId ?? null),
    );
    if (groupIds.size > 1) {
      setError(
        frozenStatus6Text("studio.frozenStatus6.vectorOps.differentGroups", "서로 다른 그룹의 도형은 바로 결합할 수 없어요. 같은 그룹 안에서 선택하거나 먼저 그룹을 해제해 주세요."),
      );
      return;
    }
    if (pageEditLocked && !masterEditMode) {
      setError(frozenStatus6Text("studio.frozenStatus6.vectorOps.reviewLocked", "이 페이지는 검토 잠금 상태예요. 잠금을 해제한 뒤 편집해 주세요."));
      return;
    }

    const { base, top, baseSpec, topSpec } = orderPathBooleanSelectionPair(selectionEls, elementsAtStart);

    // 정점 상한 판정 — 동기 실행을 시작(runId 선점)하기 전에만 한다. 상한을 넘으면
    // 이 명령은 아무것도 선점·변경하지 않은 채 기존 Worker 경로에 위임한다.
    const syncPointTotal = studioPathBooleanSyncPolygonPointTotal(baseSpec, topSpec);
    if (
      syncPointTotal !== null
      && syncPointTotal > STUDIO_PATH_BOOLEAN_SYNC_MAX_TOTAL_POINTS
    ) {
      return applyPathBooleanCombine(op);
    }

    const runId = pathBooleanRunIdRef.current + 1;
    pathBooleanRunIdRef.current = runId;
    pathBooleanActiveRef.current = true;
    const controller = new AbortController();
    pathBooleanAbortRef.current = controller;
    const mutationTicket = captureStudioMutationTicket();
    const targetPageId = currentPageIdRef.current || activePage.id;
    const targetMasterEditMode = masterEditModeRef.current;
    const selectedIds = selectionEls.map((element) => element.id);
    const snapshot = {
      runId,
      pageId: targetPageId,
      masterEditMode: targetMasterEditMode,
      selectedIds,
      sourceElements: selectionEls,
    } as const;
    setPathBooleanBusy(true);
    try {
      const { combineStudioShapesSync } = await import("./drawing/pathfinder-boolean-adapter");
      const result = combineStudioShapesSync(
        baseSpec,
        topSpec,
        op,
      );
      if (
        controller.signal.aborted
        || !pathBooleanActiveRef.current
        || pathBooleanRunIdRef.current !== runId
      ) {
        return;
      }
      if (!result.ok) {
        setError(resolveStudioPathBooleanResult(result));
        return;
      }

      const latestElements = activeElementsRef.current;
      const mutationAllowed = canApplyStudioMutation(mutationTicket);
      const staleReason = studioVectorAsyncCommandStaleReason(snapshot, {
        runId: pathBooleanRunIdRef.current,
        pageId: currentPageIdRef.current || activePage.id,
        masterEditMode: masterEditModeRef.current,
        selectedIds: marqueeIdsRef.current,
        elements: latestElements,
        mutationAllowed,
        reviewLocked: activeSurfaceReviewLockedRef.current,
        isElementLocked: (element) =>
          isEffectivelyLocked(element, activeGroupsRef.current),
      });
      if (staleReason) {
        if (
          staleReason !== "superseded"
          && staleReason !== "document-changed"
        ) {
          setError(
            staleReason === "locked"
              ? frozenStatus6Text("studio.frozenStatus6.vectorOps.staleLockedCombine", "계산 중 페이지나 도형이 잠겨 결합 결과를 적용하지 않았어요.")
              : frozenStatus6Text("studio.frozenStatus6.vectorOps.staleChangedCombine", "계산 중 페이지·선택 또는 도형이 바뀌어 오래된 결합 결과를 적용하지 않았어요.")
          );
        }
        return;
      }

      const latestSelectionEls = selectedIds
        .map((id) => latestElements.find((element) => element.id === id))
        .filter((element): element is El => Boolean(element));
      const latestGate = studioPathBooleanUnavailableReason(latestSelectionEls);
      if (latestGate) {
        setError(resolveStudioPathBooleanReasonCode(latestGate) ?? latestGate);
        return;
      }
      const pieceEls = buildPathBooleanPieceElements(result.output.pieces, base, op);
      const nextElements = splicePathBooleanPieces(latestElements, base.id, top.id, pieceEls);
      const trackedSourceIds = selectedIds.filter((id) => hasTrack(animTimeline, id));
      const nextTimeline = trackedSourceIds.reduce(
        (document, id) => removeTrack(document, id),
        animTimeline,
      );
      const committed = commit(
        nextElements,
        trackedSourceIds.length > 0 ? { animTimeline: nextTimeline } : undefined,
        targetPageId
      );
      if (!committed) return;
      applyGroupSelectionState({
        ...selectionShapeForIds(pieceEls.map((element) => element.id)),
        activeGroupId:
          base.groupId && activeGroupIdRef.current === base.groupId
            ? base.groupId
            : null,
      });
      setError(null);
      announceDrawingShortcut(
        `${studioPathBooleanOpLabel(op)} 완료 · 2개 → ${pieceEls.length}개 · 빠른 결합(다각형)`,
      );
    } catch (err) {
      if (!controller.signal.aborted) {
        // 동기 경로는 Worker 클라이언트를 소유하지 않으므로 폐기할 것도 없다.
        // 실패해도 다른 provider를 자동 실행하지 않고 원본을 보존한다.
        console.error("Failed to apply sync path boolean combine:", err);
        setError(
          frozenStatus6Text("studio.frozenStatus6.vectorOps.quickCombineFailed", "빠른 결합(다각형)을 처리하지 못해 원본 도형을 유지했어요. 기본 결합은 자동으로 실행하지 않았어요."),
        );
      }
    } finally {
      if (pathBooleanRunIdRef.current === runId) {
        pathBooleanActiveRef.current = false;
        pathBooleanAbortRef.current = null;
        setPathBooleanBusy(false);
      }
    }
  }

  return {
    applyPaperVectorRefinement,
    applyPathBooleanCombine,
    applyPathBooleanCombineSync,
  };
}
