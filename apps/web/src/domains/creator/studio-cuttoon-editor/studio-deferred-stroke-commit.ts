import { planStudioDeferredStrokeHistoryPrefixes } from "./studio-deferred-stroke-history-prefix";
import { normalizeStudioProceduralSourceTransition, normalizeStudioProceduralDocumentTransition, studioAuthoringDocumentError } from "./studio-procedural-source-transition";
import { registerStudioPendingStrokeCommitFlusher } from "./studio-pending-stroke-commit-flusher";
import { createStudioWaitingStrokeOrder } from "./studio-waiting-stroke-order";
import { requireStudioDrawingPointerTransport } from "../brush/studio-drawing-pointer-transport";
import { studioPageCanvasWidth } from "../canvas/studio-page-canvas-size";
import { noteStudioSliderHistoryHead, planStudioSliderHistoryEdit } from "../history/studio-slider-edit-key";
import { admitStudioScopedPagesCommit } from "../team-collab/studio-scoped-write-mutation";
import { studioPageSetCommitAdmissionError, studioPageContentCommitAdmissionError, studioPageCanvasHeightAdmissionError } from "../page/studio-page-set-commit-admission";
import {
  releaseStudioGpuPendingAuthorityPrefix,
  type StudioGpuPendingDrawAuthority,
} from "../render/studio-webgpu-pending-authority";
import {
  planStudioCommittedInkRetainedRetry,
  type StudioCommittedInkRetainedRetryState,
} from "../workspace/committed-ink-release-retry";
import {
  detachStudioLinked3dCorrections,
  parseStudioLinked3dRenderDocument,
  reconcileStudioLinked3dRenderDocumentAfterElementMutation,
  validateStudioLinked3dRenderDocumentAgainstPage,
  validateStudioLinked3dReservedPageState,
} from "../workspace/linked-3d-render-document";
import { withMasterElements, type DocumentMaster } from "../workspace/master-page";
import { findChangedLockedPageId } from "../studio-page-review";
import {
  STUDIO_GPU_TERMINAL_RECEIPT_TIMEOUT_MS,
  applyBubbleAnchors,
} from "../project/page-shell-runtime";
import {
  appendStudioPagesHistorySnapshot,
  mergeStudioPendingStrokeElements,
  stripStudioPendingStrokeEchoes,
  type StudioPagesHistoryAppendResult,
} from "../workspace/pending-stroke-durability";
import { studioErasedLayerPatch } from "../layer/studio-layer-erase-scope";
import {
  reconcileStudioShared3dStageVisibilityReceiptsAfterElementMutation,
} from "../contracts/studio-shared-3d-stage-collection-eager-ops";
import {
  studioWorkAssetDocumentSourceTransitionReason,
  studioWorkAssetSourceTransitionReason,
} from "../project/work-asset-edit-guard";
import type { LayerGroup } from "../layer/layers";
import type { StudioCollaborationWiringContext } from "../live/studio-collaboration-wiring";
import type { StudioCrdtDocument } from "../live/studio-crdt-document";
import type { StudioLiveDynamicBrushOverlayRenderer } from "../live/studio-live-dynamic-brush-overlay";
import type { StudioLiveInkOverlayRenderer } from "../live/studio-live-ink-overlay";
import type { StudioLiveRetainedMediaOverlayRenderer } from "../live/studio-live-retained-media-overlay";
import type { StudioLiveStrokeGpuFailureReason } from "../live/studio-live-stroke-render-backend";
import type { StudioGpuLiveSourceJournalState } from "../render/studio-webgpu-live-source-journal";
import type { StudioGpuLiveStrokePlan } from "../render/studio-webgpu-live-stroke-plan";
import type { StudioGpuStroke } from "../render/studio-webgpu-stroke";
import type {
  StudioCommittedInkSurfaceCounts,
  StudioCommittedInkSurfaceHandoff,
} from "../workspace/committed-ink-handoff-coordinator";
import type { StudioDraftPreviewStore } from "../workspace/draft-preview-store";
import type { DrawEl, El } from "../studio-element-model";
import type { PageState } from "../project/page-state";
import type {
  StudioHistoryJournalTransitionInput,
} from "../workspace/pages-history-command-journal-client";
import type { StudioShared3dStageDccSource } from "../workspace/shared-3d-stage-document";
import type { StudioWebGpuCanvasHandle } from "../workspace/StudioWebGpuCanvas";
import type { MutableRefObject, SetStateAction } from "react";
import { frozenStatus6Text } from "../status-i18n/studio-runtime-ops-status-i18n-core";
/**
 * 대기(지연) 획 커밋 배치 — StudioPage 의 pendingStrokeCommitsRef 가 들고 있는 배치에서
 * timer 를 제외한 운반 형태다(takePendingStrokeCommits 가 만드는 모양 그대로).
 */
export type PendingStrokeCommitBatch = {
  pageId: string;
  strokes: DrawEl[];
  retryCount: number;
};
/**
 * StudioPage 에서 추출한 지연 획 커밋 엔진(HOT PATH)의 배선 컨텍스트.
 *
 * 스냅샷 히스토리 authority seam(pagesHistoryRef/pagesHiRef 선행 기록, ref-앞·state-뒤 계약)은
 * live/studio-collaboration-wiring 의 StudioCollaborationWiringContext 가 이미 선언한 멤버를
 * Pick 으로 공유한다 — commit 엔진과 라이브 배선이 같은 ref 를 다른 모양으로 재정의하지 않는다.
 * 이 팩토리는 훅이 아니라서 react-compiler 컴파일 경계 밖이다. 반환 클로저의 ref 변이
 * (`pagesHistoryRef.current = …`)는 추출 전 StudioPage 본문과 동일한 텍스트·순서 그대로다.
 */
export interface StudioDeferredStrokeCommitEngineContext extends Pick<
  StudioCollaborationWiringContext,
  | "collaborationAccessRef"
  | "editorMountedRef"
  | "pages"
  | "pagesHiRef"
  | "pagesHistoryRef"
  | "setError"
  | "studioCrdtDocumentRef"
  | "studioCrdtSceneRuntimeRef"
> {
  readonly activeGpuLiveSourceJournalMatchesPlan: (
    el: DrawEl,
    plan: StudioGpuLiveStrokePlan,
    journal: StudioGpuLiveSourceJournalState
  ) => boolean;
  readonly activePage: PageState;
  readonly advancedFillApplyingRef: MutableRefObject<boolean>;
  readonly applyLiveStrokeBackendPresentationEffects: () => void;
  readonly armGpuPinnedRequestWatchdog: (requestId: string, timeoutMs?: number) => void;
  readonly bg3dDccSourceRef: MutableRefObject<StudioShared3dStageDccSource | null>;
  readonly buildGpuLiveStrokePlan: (
    el: DrawEl,
    options?: { sealEndpoint?: boolean; correctedEl?: DrawEl | null }
  ) => StudioGpuLiveStrokePlan | null;
  readonly coalesceKeyRef: MutableRefObject<string | null>;
  readonly collaborationLockMessage: () => string;
  readonly committedInkRetainedRetryRef:
    MutableRefObject<StudioCommittedInkRetainedRetryState | null>;
  readonly committedInkRetainedWarnedKeyRef: MutableRefObject<string | null>;
  readonly committedInkSurfaceHandoffRafRef: MutableRefObject<number>;
  readonly committedInkSurfaceHandoffsRef:
    MutableRefObject<StudioCommittedInkSurfaceHandoff[]>;
  readonly currentPageIdRef: MutableRefObject<string>;
  readonly documentSaveInFlightRef: MutableRefObject<boolean>;
  readonly draftPreviewStoreRef: MutableRefObject<StudioDraftPreviewStore>;
  readonly drawingPointerTransportRef:
    Parameters<typeof requireStudioDrawingPointerTransport>[0];
  readonly drawingRef: MutableRefObject<DrawEl | null>;
  readonly elements: El[];
  readonly flushPendingStrokeCommitsRef: MutableRefObject<() => boolean>;
  readonly gpuLingerRafRef: MutableRefObject<number>;
  readonly gpuLiveAcceptedRequestIdRef: MutableRefObject<string | null>;
  readonly gpuLiveInkPinnedRef: MutableRefObject<boolean>;
  readonly gpuLiveSourceJournalFirstStrokeIndexRef: MutableRefObject<number>;
  readonly gpuLiveSourceJournalRef:
    MutableRefObject<StudioGpuLiveSourceJournalState | null>;
  readonly invalidateAdvancedFillWork: (message: string) => boolean;
  readonly liveDynamicBrushOverlayRendererRef:
    MutableRefObject<StudioLiveDynamicBrushOverlayRenderer>;
  readonly liveInkOverlayRendererRef: MutableRefObject<StudioLiveInkOverlayRenderer>;
  readonly liveRetainedMediaOverlayRendererRef:
    MutableRefObject<StudioLiveRetainedMediaOverlayRenderer>;
  readonly masterEditMode: boolean;
  readonly noteStudioHistoryRetention: (
    appended: StudioPagesHistoryAppendResult<PageState>
  ) => void;
  readonly onHistoryBranch: () => void;
  readonly pageEditLocked: boolean;
  readonly pendingGpuDrawAuthoritiesRef:
    MutableRefObject<StudioGpuPendingDrawAuthority[]>;
  readonly pendingGpuStrokesRef: MutableRefObject<StudioGpuStroke[]>;
  readonly pendingStrokeCommitsRef: MutableRefObject<
    | (PendingStrokeCommitBatch & { timer: ReturnType<typeof setTimeout> | null })
    | null
  >;
  readonly onSelectedGpuLiveInkUnavailable: (
    reason: StudioLiveStrokeGpuFailureReason,
    strokeId: string,
  ) => void;
  readonly prepareLiveStrokeGpuSubmission: (strokeId: string) => boolean;
  readonly processCommittedInkSurfaceHandoffsRef: MutableRefObject<() => void>;
  /**
   * StudioPage 가 라이브 배선 seam(publishStudioCrdtSceneTransitionRef)에 발행하는 것과 같은
   * 렌더의 클로저를 직접 주입한다 — 추출 전 commit 이 캡처하던 identity 그대로다.
   */
  readonly publishStudioCrdtSceneTransition:
    StudioCollaborationWiringContext["publishStudioCrdtSceneTransitionRef"]["current"];
  readonly recordStudioHistoryJournalPages: (
    addedSteps: number,
    nextUndoDepth: number
  ) => void;
  readonly recordStudioHistoryTransition: (
    input: StudioHistoryJournalTransitionInput
  ) => void;
  readonly registerLiveStrokeGpuRequest: (strokeId: string, requestId: string) => boolean;
  readonly setMaster: (next: SetStateAction<DocumentMaster<El>>) => boolean | void;
  readonly setPagesHi: (next: SetStateAction<number>) => void;
  readonly setPagesHistory: (next: SetStateAction<PageState[][]>) => void;
  readonly setSharedDocumentNotice: (notice: string | null) => void;
  readonly studioRevisionProjectGenerationRef: MutableRefObject<number>;
  readonly webGpuCanvasHandleRef: MutableRefObject<StudioWebGpuCanvasHandle | null>;
}
export interface StudioDeferredStrokeBatchCommitInput {
  readonly baseElements: El[];
  readonly baseGroups: readonly LayerGroup[] | undefined;
  readonly batch: PendingStrokeCommitBatch;
  readonly commit: StudioDeferredStrokeCommitEngine["commit"];
  readonly document: StudioCrdtDocument | null;
  readonly reportError: (message: string) => void;
}

/** Commit one retained batch and finalize any CRDT strokes that are still marked as drawing. */
export function commitStudioDeferredStrokeBatch({
  baseElements,
  baseGroups,
  batch,
  commit,
  document,
  reportError,
}: StudioDeferredStrokeBatchCommitInput): boolean {
  const committed = commit(
    mergeStudioPendingStrokeElements(baseElements, batch.strokes),
    studioErasedLayerPatch(baseGroups, baseElements, batch.strokes),
    batch.pageId,
  );
  if (!committed) return false;
  try {
    for (const stroke of batch.strokes) {
      if (document?.getStroke(stroke.id, true)?.status === "drawing") {
        document.finalizeStroke(stroke.id);
      }
    }
  } catch (cause) {
    reportError(
      cause instanceof Error
        ? `실시간 획 확정: ${cause.message}`
        : "실시간 획을 최종 상태로 확정하지 못했어요.",
    );
  }
  return true;
}

export interface StudioDeferredStrokeCommitEngine {
  readonly commit: (
    nextElements: El[],
    extraPatch?: Partial<Omit<PageState, "id" | "elements">>,
    targetPageId?: string, reportRejection?: import("../project/studio-scene-mutation-rejection").StudioSceneMutationRejectionReporter
  ) => boolean;
  readonly commitCoalesced: (nextElements: El[], key: string, patch?: Partial<Pick<PageState, "canvasH">>) => void;
  readonly commitPages: (
    nextPages: PageState[],
    options?: {
      bypassReviewLock?: boolean;
      pendingStrokePolicy?: "preserve" | "drop";
    }
  ) => boolean;
  readonly expandDeferredStrokeCommitHistory: (batch: PendingStrokeCommitBatch) => void;
  readonly releaseCommittedInkSurfaceCounts: (
    released: StudioCommittedInkSurfaceCounts,
    completeGpuElementIds: ReadonlySet<string>,
  ) =>
    | { readonly status: "released" }
    | { readonly status: "retained"; readonly reason: string };
  readonly scheduleCommittedInkRetainedRetry: (
    released: StudioCommittedInkSurfaceCounts,
    completeGpuElementIds: ReadonlySet<string>,
    reason: string
  ) => void;
  readonly scheduleCommittedInkSurfaceHandoffRetry: () => void;
}

/**
 * 렌더마다 StudioPage 본문에서 호출되는 순수 팩토리(훅 아님). 함수 본문들은 StudioPage 에서
 * 그대로 옮겨 왔고(ZERO behavior change), 경계 테스트가 소스 텍스트를 스캔하므로 본문
 * 들여쓰기·주석·문장 순서를 추출 전과 동일하게 유지한다.
 */
export function createStudioDeferredStrokeCommitEngine(
  context: StudioDeferredStrokeCommitEngineContext
): StudioDeferredStrokeCommitEngine {
  const {
    activeGpuLiveSourceJournalMatchesPlan,
    activePage,
    advancedFillApplyingRef,
    applyLiveStrokeBackendPresentationEffects,
    armGpuPinnedRequestWatchdog,
    bg3dDccSourceRef,
    buildGpuLiveStrokePlan,
    coalesceKeyRef,
    collaborationAccessRef,
    collaborationLockMessage,
    committedInkRetainedRetryRef,
    committedInkRetainedWarnedKeyRef,
    committedInkSurfaceHandoffRafRef,
    committedInkSurfaceHandoffsRef,
    currentPageIdRef,
    documentSaveInFlightRef,
    draftPreviewStoreRef,
    drawingPointerTransportRef,
    drawingRef,
    editorMountedRef,
    elements,
    flushPendingStrokeCommitsRef,
    gpuLingerRafRef,
    gpuLiveAcceptedRequestIdRef,
    gpuLiveInkPinnedRef,
    gpuLiveSourceJournalFirstStrokeIndexRef,
    gpuLiveSourceJournalRef,
    invalidateAdvancedFillWork,
    liveDynamicBrushOverlayRendererRef,
    liveInkOverlayRendererRef,
    liveRetainedMediaOverlayRendererRef,
    masterEditMode,
    noteStudioHistoryRetention,
    onHistoryBranch,
    pageEditLocked,
    pages,
    pagesHiRef,
    pagesHistoryRef,
    pendingGpuDrawAuthoritiesRef,
    pendingGpuStrokesRef,
    pendingStrokeCommitsRef,
    onSelectedGpuLiveInkUnavailable,
    prepareLiveStrokeGpuSubmission,
    processCommittedInkSurfaceHandoffsRef,
    publishStudioCrdtSceneTransition,
    recordStudioHistoryJournalPages,
    recordStudioHistoryTransition,
    registerLiveStrokeGpuRequest,
    setError,
    setMaster,
    setPagesHi,
    setPagesHistory,
    setSharedDocumentNotice,
    studioCrdtDocumentRef,
    studioCrdtSceneRuntimeRef,
    studioRevisionProjectGenerationRef,
    webGpuCanvasHandleRef,
  } = context;

  function mergeStudioCrdtFrontier(nextPages: PageState[]): PageState[] {
    const document = studioCrdtDocumentRef.current;
    const runtime = studioCrdtSceneRuntimeRef.current;
    if (!document || !runtime) return nextPages;
    const reconciled = runtime.reconcilePages(
      nextPages,
      document.getStrokes({ includeDeleted: true }),
      document.getSceneElements({ includeDeleted: true }),
      document.getPages(true),
      document.getLayerGroups({ includeDeleted: true })
    );
    // 오프라인 제안은 canonical 문서를 갱신하지 않으므로 정본 병합 뒤 커밋에 다시 투영한다.
    // 원격 요소를 보존하면서 방금 수락한 편집이 이전 정본 값으로 되돌아가는 것을 막는다.
    const offlineBranch = runtime.offlineBranch;
    return offlineBranch && offlineBranch.status.pendingOperations > 0
      ? offlineBranch.projectPages(reconciled.pages)
      : reconciled.pages;
  }

  // 요소 변경을 히스토리에 커밋. (마스터 편집 모드에서는 문서 마스터로 커밋 — 히스토리 미포함, 패널에서 고지)
  // extraPatch — 레이어 삭제 시 elements 와 animTimeline(트랙 정리)을 원자적(단일 undo 스텝)으로
  // 함께 커밋하기 위한 옵셔널 2번째 파라미터(하위호환 — 기존 15곳 이상의 commit(nextElements)
  // 단일 인자 호출은 전부 그대로 동작한다). extraPatch 스프레드 뒤에 elements 를 마지막에 둬서
  // extraPatch 에 실수로 elements 가 섞여도 항상 nextElements 가 이긴다.
  function commit(
    nextElements: El[],
    extraPatch?: Partial<Omit<PageState, "id" | "elements">>,
    // 지연 커밋 배치가 큐잉 시점의 페이지로 정확히 동기화되도록, 활성 페이지가 아닌 대상도 허용.
    targetPageId?: string, reportRejection?: import("../project/studio-scene-mutation-rejection").StudioSceneMutationRejectionReporter
  ): boolean {
    if (!editorMountedRef.current) return false;
    const heightError = extraPatch?.canvasH === undefined ? null : studioPageCanvasHeightAdmissionError(extraPatch.canvasH);
    if (heightError) {
      setError(heightError);
      return false;
    }
    if (documentSaveInFlightRef.current) {
      setError(frozenStatus6Text("studio.frozenStatus6.deferred.saveInProgress", "저장 중에는 원고를 변경할 수 없어요. 저장이 끝난 뒤 다시 시도해 주세요."));
      return false;
    }
    const commitPageId = targetPageId ?? activePage.id;
    // Multiple pointerup/flush commits can run before React renders. Read and advance the
    // ref-backed history, not this render's `pages`, so a cross-page deferred flush cannot be
    // replaced by the immediate stroke that follows it in the same browser task.
    const currentHistory = pagesHistoryRef.current;
    const currentHistoryIndex = Math.max(
      0,
      Math.min(pagesHiRef.current, Math.max(0, currentHistory.length - 1))
    );
    const commitBasePages = currentHistory[currentHistoryIndex] ?? pages;
    const commitTargetPage = commitBasePages.find((page) => page.id === commitPageId);
    const commitBaseElements = masterEditMode ? elements : commitTargetPage?.elements ?? elements;
    if (masterEditMode && collaborationAccessRef.current.locked) { setError(collaborationLockMessage()); return false; }
    nextElements = normalizeStudioProceduralSourceTransition(commitBaseElements, nextElements);
    const workAssetReason = studioAuthoringDocumentError({ ...extraPatch, elements: nextElements }) ?? studioWorkAssetSourceTransitionReason(commitBaseElements, nextElements);
    if (workAssetReason) {
      setError(workAssetReason);
      return false;
    }
    setSharedDocumentNotice(null);
    let resolved = applyBubbleAnchors(nextElements, studioPageCanvasWidth({ ...commitTargetPage, ...extraPatch }));
    if (masterEditMode) {
      if (bg3dDccSourceRef.current) {
        setError(frozenStatus6Text("studio.frozenStatus6.deferred.dccShotMasterOnly", "DCC Shot 연결은 일반 페이지에서만 만들 수 있어요. 문서 마스터를 닫고 다시 추가해 주세요."));
        return false;
      }
      const reservedMasterState = validateStudioLinked3dReservedPageState({
        value: undefined,
        elements: resolved,
      });
      if (!reservedMasterState.ok) {
        setError(frozenStatus6Text("studio.frozenStatus6.deferred.masterLocatorForbidden", "문서 마스터에는 연결형 3D pass locator나 correction을 둘 수 없어요."));
        return false;
      }
      if (setMaster((m) => withMasterElements(m, resolved)) === false) return false; // extraPatch는 마스터엔 개념 없음 — 무시
      return true;
    }
    if (pageEditLocked) {
      setError(frozenStatus6Text("studio.frozenStatus6.deferred.reviewLocked", "이 페이지는 검토 잠금 상태예요. 페이지 검토에서 잠금을 해제한 뒤 편집해 주세요."));
      return false;
    }
    if (commitTargetPage) {
      const admissionError = studioPageContentCommitAdmissionError(
        commitTargetPage,
        { ...commitTargetPage, ...extraPatch, elements: nextElements }, studioCrdtSceneRuntimeRef.current?.admitNativePageMutation,
      );
      if (admissionError) {
        setError(admissionError);
        return false;
      }
    }
    if (!advancedFillApplyingRef.current) {
      invalidateAdvancedFillWork("문서가 바뀌어 진행 중인 계산과 채우기 미리보기를 취소했어요.");
    }
    // Generic mutations preserve Stage entries and missing/ambiguous tombstones. Revealing an
    // exact source does consume Studio's visibility receipt in the same undo step, so a later
    // user-authored hide can never be mistaken for visibility still owned by the Stage.
    const hasExplicitSharedStagePatch = Object.prototype.hasOwnProperty.call(
      extraPatch ?? {},
      "shared3dStage",
    );
    const visibilityReceiptReconciliation = !hasExplicitSharedStagePatch
      && commitTargetPage?.shared3dStage !== undefined
      ? reconcileStudioShared3dStageVisibilityReceiptsAfterElementMutation({
          value: commitTargetPage.shared3dStage,
          beforeElements: commitBaseElements,
          nextElements: resolved,
        })
      : null;
    const resolvedExtraPatch = visibilityReceiptReconciliation
      && visibilityReceiptReconciliation.consumedElementIds.length > 0
      ? {
          ...(extraPatch ?? {}),
          shared3dStage: visibilityReceiptReconciliation.nextState,
        }
      : extraPatch;
    const hasExplicitLinked3dRenderPatch = Object.prototype.hasOwnProperty.call(
      extraPatch ?? {},
      "linked3dRender",
    );
    const effectiveShared3dStage = Object.prototype.hasOwnProperty.call(
      resolvedExtraPatch ?? {},
      "shared3dStage",
    )
      ? resolvedExtraPatch?.shared3dStage
      : commitTargetPage?.shared3dStage;
    const linkedRenderReconciliation = !hasExplicitLinked3dRenderPatch
      && commitTargetPage?.linked3dRender !== undefined
      ? reconcileStudioLinked3dRenderDocumentAfterElementMutation({
          value: commitTargetPage.linked3dRender,
          elements: resolved,
          shared3dStage: effectiveShared3dStage,
        })
      : undefined;
    if (
      !hasExplicitLinked3dRenderPatch
      && commitTargetPage?.linked3dRender !== undefined
      && linkedRenderReconciliation === null
    ) {
      setError(frozenStatus6Text("studio.frozenStatus6.deferred.shotMisaligned", "연결된 3D Shot과 Canvas 레이어가 어긋나 변경을 적용하지 않았어요."));
      return false;
    }
    const reconciledLinked3dRender = linkedRenderReconciliation ?? undefined;
    if (!hasExplicitLinked3dRenderPatch && commitTargetPage?.linked3dRender !== undefined) {
      const previousLinkedDocument = parseStudioLinked3dRenderDocument(
        commitTargetPage.linked3dRender,
      );
      if (!previousLinkedDocument) {
        setError(frozenStatus6Text("studio.frozenStatus6.deferred.receiptCorrupt", "연결된 3D render receipt가 손상되어 변경을 적용하지 않았어요."));
        return false;
      }
      const retainedBundleIds = new Set(
        reconciledLinked3dRender?.links.map(({ bundleId }) => bundleId) ?? [],
      );
      const retiredBundleIds = previousLinkedDocument.links
        .map(({ bundleId }) => bundleId)
        .filter((bundleId) => !retainedBundleIds.has(bundleId));
      if (retiredBundleIds.length > 0) {
        const detached = detachStudioLinked3dCorrections(resolved, retiredBundleIds);
        if (!detached) {
          setError(frozenStatus6Text("studio.frozenStatus6.deferred.provenanceCorrupt", "분리할 3D artist correction provenance가 손상되어 변경을 적용하지 않았어요."));
          return false;
        }
        resolved = detached;
      }
    }
    const finalExtraPatch = !hasExplicitLinked3dRenderPatch
      && commitTargetPage?.linked3dRender !== undefined
      ? {
          ...(resolvedExtraPatch ?? {}),
          linked3dRender: reconciledLinked3dRender,
        }
      : resolvedExtraPatch;
    const finalLinked3dRender = Object.prototype.hasOwnProperty.call(
      finalExtraPatch ?? {},
      "linked3dRender",
    )
      ? finalExtraPatch?.linked3dRender
      : commitTargetPage?.linked3dRender;
    const finalShared3dStage = Object.prototype.hasOwnProperty.call(
      finalExtraPatch ?? {},
      "shared3dStage",
    )
      ? finalExtraPatch?.shared3dStage
      : commitTargetPage?.shared3dStage;
    const reservedState = validateStudioLinked3dReservedPageState({
      value: finalLinked3dRender,
      elements: resolved,
    });
    if (!reservedState.ok) {
      setError(frozenStatus6Text("studio.frozenStatus6.deferred.locatorReceiptMismatch", "연결된 3D pass locator나 correction이 receipt와 달라 변경을 적용하지 않았어요."));
      return false;
    }
    if (finalLinked3dRender !== undefined) {
      const linkedValidation = validateStudioLinked3dRenderDocumentAgainstPage({
        value: finalLinked3dRender,
        elements: resolved,
        shared3dStage: finalShared3dStage,
      });
      if (!linkedValidation.ok) {
        setError(frozenStatus6Text("studio.frozenStatus6.deferred.stageLayerMismatch", "연결된 3D Stage·Shot·Canvas layer가 달라 변경을 적용하지 않았어요."));
        return false;
      }
    }
    // 슬라이더를 이어서 끄는 중이면 맨 위 단계를 바꿔 끼운다. 그 밖의 일반 커밋은 합치기 체인을 끊는다.
    const { sliderKey, sameDrag } = planStudioSliderHistoryEdit({ control: coalesceKeyRef, pages: commitBasePages, atTip: currentHistoryIndex > 0 && currentHistoryIndex === currentHistory.length - 1, pageId: commitPageId, previous: commitBaseElements, next: resolved, enabled: !extraPatch && !targetPageId });
    coalesceKeyRef.current = null;
    const localNextPages = commitBasePages.map((p) => p.id === commitPageId ? { ...p, ...finalExtraPatch, elements: resolved } : p);
    if (!admitStudioScopedPagesCommit({ owner: collaborationAccessRef, reportError: setError, lockMessage: collaborationLockMessage, previous: commitBasePages, next: localNextPages }) || !(reportRejection ? publishStudioCrdtSceneTransition(commitBasePages, localNextPages, undefined, undefined, reportRejection) : publishStudioCrdtSceneTransition(commitBasePages, localNextPages))) return false;
    const nextPages = mergeStudioCrdtFrontier(localNextPages);
    const appended = appendStudioPagesHistorySnapshot(currentHistory, sameDrag ? currentHistoryIndex - 1 : currentHistoryIndex, nextPages);
    onHistoryBranch();
    recordStudioHistoryTransition({
      mutationKind: "elements.commit",
      previousPages: commitBasePages,
      nextPages,
      previousHistoryIndex: currentHistoryIndex,
      nextHistoryIndex: appended.historyIndex,
      ...(sliderKey ? { coalesceKey: sliderKey } : {}),
    });
    // Advance refs before scheduling React state. A second synchronous commit observes this exact
    // first snapshot even though React Compiler batching has not rendered it yet.
    pagesHistoryRef.current = appended.history;
    pagesHiRef.current = appended.historyIndex;
    coalesceKeyRef.current = sliderKey;
    noteStudioSliderHistoryHead(coalesceKeyRef, appended.history[appended.historyIndex]!);
    if (!sameDrag) recordStudioHistoryJournalPages(1, appended.historyIndex);
    noteStudioHistoryRetention(appended);
    setPagesHistory(appended.history);
    setPagesHi(appended.historyIndex);
    return true;
  }
  // 같은 key의 연속 동작이면 새 히스토리 항목 대신 최상단을 교체(undo 1회로 합침).
  function commitCoalesced(nextElements: El[], key: string, patch?: Partial<Pick<PageState, "canvasH">>) {
    if (!editorMountedRef.current) return;
    const heightError = patch?.canvasH === undefined ? null : studioPageCanvasHeightAdmissionError(patch.canvasH);
    if (heightError) {
      setError(heightError);
      return;
    }
    if (documentSaveInFlightRef.current) {
      setError(frozenStatus6Text("studio.frozenStatus6.deferred.saveInProgress", "저장 중에는 원고를 변경할 수 없어요. 저장이 끝난 뒤 다시 시도해 주세요."));
      return;
    }
    // A pointer stream may emit multiple coalesced samples before React commits a render. Always
    // branch from the synchronously advanced refs so those samples form one monotonic history
    // transition instead of repeatedly branching from the render closure.
    const currentHistory = pagesHistoryRef.current;
    const currentHistoryIndex = Math.max(
      0,
      Math.min(pagesHiRef.current, Math.max(0, currentHistory.length - 1))
    );
    const commitBasePages = currentHistory[currentHistoryIndex] ?? pages;
    const commitPageId = currentPageIdRef.current || activePage.id;
    const commitTargetPage = commitBasePages.find((page) => page.id === commitPageId);
    if (!commitTargetPage) {
      setError(frozenStatus6Text("studio.frozenStatus6.deferred.pageNotFound", "현재 페이지를 찾지 못해 연속 편집을 적용하지 않았어요."));
      return;
    }
    const commitBaseElements = masterEditMode ? elements : commitTargetPage.elements;
    if (masterEditMode && collaborationAccessRef.current.locked) { setError(collaborationLockMessage()); return; }
    nextElements = normalizeStudioProceduralSourceTransition(commitBaseElements, nextElements);
    const workAssetReason = studioAuthoringDocumentError({ ...patch, elements: nextElements }) ?? studioWorkAssetSourceTransitionReason(
      commitBaseElements,
      nextElements
    );
    if (workAssetReason) {
      setError(workAssetReason);
      return;
    }
    setSharedDocumentNotice(null);
    const resolved = applyBubbleAnchors(nextElements, studioPageCanvasWidth(commitTargetPage));
    if (masterEditMode) {
      // 마스터 편집은 히스토리 밖이라 합치기(coalesce) 개념이 없다 — 마스터로 바로 커밋.
      setMaster((m) => withMasterElements(m, resolved));
      return;
    }
    if (pageEditLocked) {
      setError(frozenStatus6Text("studio.frozenStatus6.deferred.reviewLocked", "이 페이지는 검토 잠금 상태예요. 페이지 검토에서 잠금을 해제한 뒤 편집해 주세요."));
      return;
    }
    const admissionError = studioPageContentCommitAdmissionError(
      commitTargetPage,
      { ...commitTargetPage, ...patch, elements: resolved }, studioCrdtSceneRuntimeRef.current?.admitNativePageMutation,
    );
    if (admissionError) {
      setError(admissionError);
      return;
    }
    if (!advancedFillApplyingRef.current) {
      invalidateAdvancedFillWork("문서가 바뀌어 진행 중인 계산과 채우기 미리보기를 취소했어요.");
    }
    const localNextPages = commitBasePages.map((p) =>
      p.id === commitPageId ? { ...p, ...patch, elements: resolved } : p
    );
    if (!admitStudioScopedPagesCommit({ owner: collaborationAccessRef, reportError: setError, lockMessage: collaborationLockMessage, previous: commitBasePages, next: localNextPages }) || !publishStudioCrdtSceneTransition(commitBasePages, localNextPages)) return;
    const nextPages = mergeStudioCrdtFrontier(localNextPages);
    const replacesCurrentSnapshot =
      coalesceKeyRef.current === key &&
      currentHistoryIndex === currentHistory.length - 1;
    let nextHistory: PageState[][];
    let nextHistoryIndex: number;
    if (replacesCurrentSnapshot) {
      nextHistory = currentHistory.slice();
      nextHistory[currentHistoryIndex] = nextPages;
      nextHistoryIndex = currentHistoryIndex;
    } else {
      const appended = appendStudioPagesHistorySnapshot(
        currentHistory,
        currentHistoryIndex,
        nextPages
      );
      nextHistory = appended.history;
      nextHistoryIndex = appended.historyIndex;
      noteStudioHistoryRetention(appended);
    }
    onHistoryBranch();
    recordStudioHistoryTransition({
      mutationKind: "elements.coalesced-commit",
      previousPages: commitBasePages,
      nextPages,
      previousHistoryIndex: currentHistoryIndex,
      nextHistoryIndex,
      coalesceKey: key,
    });
    // Advance refs before React setters so a second sample in this task sees this exact result.
    pagesHistoryRef.current = nextHistory;
    pagesHiRef.current = nextHistoryIndex;
    // 합치기 분기는 최상단 스냅샷만 갈아끼운다 — 새 단계가 없으므로 저널도 그대로 둔다.
    if (!replacesCurrentSnapshot) recordStudioHistoryJournalPages(1, nextHistoryIndex);
    setPagesHistory(nextHistory);
    if (!replacesCurrentSnapshot) setPagesHi(nextHistoryIndex);
    coalesceKeyRef.current = key;
  }
  /**
   * 지연 커밋 배치 하나를 **획 개수만큼의 히스토리 항목**으로 펼친다.
   *
   * 배칭은 렌더와 CRDT 발행을 아끼는 성능 장치지 undo 입도가 아니다. 한 배치를 한 항목으로
   * 두면 200ms 안에 그은 해칭 40획이 ⌘Z 한 번에 전멸한다 — CSP·Photoshop·Procreate 는 전부
   * 획당 1 undo 다. 그렇다고 획마다 `commit()` 을 부르면 같은 태스크에서 장면 발행이 여러 번
   * 겹쳐 "중복된 드로우 식별자"로 거절된다(실측). 그래서 발행·검증은 배치 단위로 한 번만 하고,
   * 여기서는 방금 만들어진 스냅샷에서 뒤쪽 획을 하나씩 걷어낸 **접두 스냅샷**을 되돌려 끼운다.
   * 히스토리 배열은 순수한 로컬 UI 상태이므로 이 재구성은 문서를 건드리지 않는다.
   */
  function expandDeferredStrokeCommitHistory(batch: PendingStrokeCommitBatch): void {
    if (batch.strokes.length === 0) return;
    const history = pagesHistoryRef.current;
    const finalIndex = Math.max(
      0,
      Math.min(pagesHiRef.current, Math.max(0, history.length - 1))
    );
    const finalPages = history[finalIndex];
    const basePages = history[finalIndex - 1];
    // 직전 스냅샷이 히스토리 상한에 밀려 없어졌다면 펼칠 기준이 없다. 배치 1항목으로 남긴다 —
    // 잘못된 기준으로 접두를 만들면 undo 가 엉뚱한 상태로 점프한다.
    if (!finalPages || !basePages) return;

    // A peer may have echoed this tab's still-pending local stroke into the active React snapshot.
    // That echo is presentation/convergence evidence, not an older local undo step. Remove only
    // these exact local IDs from the previous snapshot before constructing per-stroke history.
    const echoStripped = stripStudioPendingStrokeEchoes(basePages, batch);
    const normalizedBasePages = echoStripped.status === "stripped"
      ? echoStripped.pagesList
      : basePages;
    if (batch.strokes.length === 1) {
      if (normalizedBasePages === basePages) return;
      const normalizedHistory = history.slice();
      normalizedHistory[finalIndex - 1] = normalizedBasePages;
      pagesHistoryRef.current = normalizedHistory;
      setPagesHistory(normalizedHistory);
      return;
    }

    let accHistory = history;
    if (normalizedBasePages !== basePages) {
      accHistory = history.slice();
      accHistory[finalIndex - 1] = normalizedBasePages;
    }
    let accIndex = finalIndex - 1;
    let previousPages = normalizedBasePages;
    const snapshotAt = planStudioDeferredStrokeHistoryPrefixes(finalPages, batch.pageId, batch.strokes);
    for (let kept = 1; kept <= batch.strokes.length; kept += 1) {
      const snapshot = snapshotAt(kept);
      const appended = appendStudioPagesHistorySnapshot(accHistory, accIndex, snapshot);
      recordStudioHistoryTransition({
        mutationKind: "elements.commit",
        previousPages,
        nextPages: snapshot,
        previousHistoryIndex: accIndex,
        nextHistoryIndex: appended.historyIndex,
      });
      accHistory = appended.history;
      accIndex = appended.historyIndex;
      previousPages = snapshot;
      // 한 배치를 N개 undo 단계로 펼치므로, 계량 관측도 각 append를 빠짐없이 본다.
      noteStudioHistoryRetention(appended);
    }
    pagesHistoryRef.current = accHistory;
    pagesHiRef.current = accIndex;
    // 배치 커밋은 `commit()` 에서 이미 저널에 1항목을 넣었다. 펼치기는 그 한 항목을 획 수만큼으로
    // 늘리는 일이므로 나머지 N-1 개만 더한다 — 저널의 `pages` 항목 수와 스냅샷 단계 수가 계속 같다.
    recordStudioHistoryJournalPages(batch.strokes.length - 1, accIndex);
    setPagesHistory(accHistory);
    setPagesHi(accIndex);
  }

  function releaseCommittedInkSurfaceCounts(
    released: StudioCommittedInkSurfaceCounts,
    completeGpuElementIds: ReadonlySet<string>,
  ):
    | { readonly status: "released" }
    | { readonly status: "retained"; readonly reason: string } {
    const hasCompleteGpuAuthority = pendingGpuDrawAuthoritiesRef.current.some((authority) => (
      completeGpuElementIds.has(authority.element.id)
    ));
    if (
      released.overlay === 0 && released.draft === 0 && released.gpu === 0
      && !hasCompleteGpuAuthority
    ) {
      return { status: "released" };
    }

    const overlayRenderer = liveInkOverlayRendererRef.current;
    const retainedMediaOverlayRenderer = liveRetainedMediaOverlayRendererRef.current;
    const dynamicBrushOverlayRenderer = liveDynamicBrushOverlayRendererRef.current;
    const draftPreviewStore = draftPreviewStoreRef.current;
    if (
      released.overlay > overlayRenderer.settledStrokeCount
        + retainedMediaOverlayRenderer.settledStrokeCount
        + dynamicBrushOverlayRenderer.settledStrokeCount
      || released.draft > draftPreviewStore.settledCount
    ) {
      // A ready handoff cannot consume a partial FIFO. Keep the original handoff queue and every
      // visible authority untouched until the surface graph changes or a bounded retry succeeds.
      return { status: "retained", reason: "surface-count-preflight" };
    }

    const shouldPlanGpuRelease = released.gpu > 0 || hasCompleteGpuAuthority;
    const releasedAuthorities = shouldPlanGpuRelease
      ? releaseStudioGpuPendingAuthorityPrefix({
          authorities: pendingGpuDrawAuthoritiesRef.current,
          requestedGpuStrokeCount: released.gpu,
          availableGpuStrokeCount: pendingGpuStrokesRef.current.length,
          completeElementIds: completeGpuElementIds,
        })
      : null;
    if (releasedAuthorities?.status === "rejected") {
      // Preserve the selected-provider queues and original handoffs. An accounting mismatch cannot
      // authorize migration to Konva; a later canonical retry or document edit may release them.
      return { status: "retained", reason: "gpu-authority-release-rejected" };
    }

    let nextPendingGpuStrokes = pendingGpuStrokesRef.current;
    let acceptedRebaselineRequestId: string | null = null;
    let postContactRemainderBlocksRelease = false;
    if (releasedAuthorities?.status === "released") {
      nextPendingGpuStrokes = pendingGpuStrokesRef.current.slice(
        releasedAuthorities.releasedGpuStrokeCount,
      );
      const handle = webGpuCanvasHandleRef.current;
      const activeGpuPlan = gpuLiveInkPinnedRef.current && drawingRef.current
        ? buildGpuLiveStrokePlan(drawingRef.current)
        : null;
      const nextGpuStrokes = activeGpuPlan
        ? [...nextPendingGpuStrokes, ...activeGpuPlan.strokes]
        : nextPendingGpuStrokes;
      const activeJournal = gpuLiveSourceJournalRef.current;
      const activeDrawing = gpuLiveInkPinnedRef.current ? drawingRef.current : null;
      if (
        activeGpuPlan
        && activeJournal
        && activeDrawing
        && activeGpuPlan.renderedPointCount === activeJournal.renderedPointCount
        && activeGpuLiveSourceJournalMatchesPlan(activeDrawing, activeGpuPlan, activeJournal)
      ) {
        // A settled-prefix release changes operation indices, so pay one bounded rebaseline while
        // preserving the source journal cursor. The next pointer frame remains suffix-only.
        if (!prepareLiveStrokeGpuSubmission(activeDrawing.id)) {
          onSelectedGpuLiveInkUnavailable("request-failed", activeDrawing.id);
          return { status: "retained", reason: "journal-rebaseline-not-prepared" };
        }
        const outcome = handle?.replacePinnedJournalBaseline(nextGpuStrokes);
        if (!outcome || outcome.status === "rejected") {
          onSelectedGpuLiveInkUnavailable("request-failed", activeDrawing.id);
          return { status: "retained", reason: "journal-rebaseline-rejected" };
        }
        acceptedRebaselineRequestId = outcome.requestId;
      } else if (gpuLiveInkPinnedRef.current && activeJournal) {
        // A non-prefix active projection cannot continue under the old operation indices. Cancel
        // that selected-provider operation and retain the original queues; do not switch renderer.
        onSelectedGpuLiveInkUnavailable("request-failed", activeDrawing?.id ?? "active-webgpu-stroke");
        return { status: "retained", reason: "journal-identity-mismatch" };
      } else {
        // Pointer-up sessions cannot issue a new GPU frame by coordinator contract. Keep the whole
        // selected-provider group installed until all of its canonical handoffs can release at once.
        postContactRemainderBlocksRelease = nextGpuStrokes.length > 0;
      }
    }

    if (postContactRemainderBlocksRelease) {
      return { status: "retained", reason: "post-contact-rebaseline-forbidden" };
    }

    // Mutate every visible FIFO only after the selected GPU has accepted its replacement.
    if (
      released.overlay > overlayRenderer.settledStrokeCount
        + retainedMediaOverlayRenderer.settledStrokeCount
        + dynamicBrushOverlayRenderer.settledStrokeCount
      || released.draft > draftPreviewStore.settledCount
    ) {
      // Imperative GPU adapters may synchronously publish receipts while accepting a baseline.
      // Revalidate both canonical FIFOs and retain the entire original graph on mismatch.
      return { status: "retained", reason: "surface-count-before-release" };
    }
    if (acceptedRebaselineRequestId !== null) {
      const activeStrokeId = drawingRef.current?.id;
      if (
        !activeStrokeId
        || !registerLiveStrokeGpuRequest(activeStrokeId, acceptedRebaselineRequestId)
      ) {
        onSelectedGpuLiveInkUnavailable(
          "surface-lost",
          activeStrokeId ?? "active-webgpu-stroke",
        );
        return { status: "retained", reason: "audit-rebaseline-rejected" };
      }
      gpuLiveSourceJournalFirstStrokeIndexRef.current = nextPendingGpuStrokes.length;
      gpuLiveAcceptedRequestIdRef.current = acceptedRebaselineRequestId;
      armGpuPinnedRequestWatchdog(
        acceptedRebaselineRequestId,
        STUDIO_GPU_TERMINAL_RECEIPT_TIMEOUT_MS,
      );
      applyLiveStrokeBackendPresentationEffects();
    }
    const retainedOverlayBudget = Math.max(
      0,
      released.overlay - overlayRenderer.settledStrokeCount,
    );
    const dynamicOverlayBudget = Math.max(
      0,
      retainedOverlayBudget - retainedMediaOverlayRenderer.settledStrokeCount,
    );
    const releasedOverlayCount = overlayRenderer.releaseSettledPrefix(released.overlay)
      + retainedMediaOverlayRenderer.releaseSettledPrefix(retainedOverlayBudget)
      + dynamicBrushOverlayRenderer.releaseSettledPrefix(dynamicOverlayBudget);
    const releasedDraftCount = draftPreviewStore.releaseSettledPrefix(released.draft);
    if (
      releasedOverlayCount !== released.overlay
      || releasedDraftCount !== released.draft
    ) {
      return { status: "retained", reason: "surface-release-mismatch" };
    }

    if (releasedAuthorities?.status === "released") {
      pendingGpuDrawAuthoritiesRef.current = [...releasedAuthorities.remaining];
      pendingGpuStrokesRef.current = nextPendingGpuStrokes;
      if (gpuLingerRafRef.current) globalThis.cancelAnimationFrame(gpuLingerRafRef.current);
      gpuLingerRafRef.current = 0;
      if (acceptedRebaselineRequestId === null) {
        webGpuCanvasHandleRef.current?.setPinnedVisible(false);
      }
    }
    return { status: "released" };
  }

  function scheduleCommittedInkSurfaceHandoffRetry(): void {
    if (committedInkSurfaceHandoffRafRef.current || !editorMountedRef.current) return;
    committedInkSurfaceHandoffRafRef.current = globalThis.requestAnimationFrame(() => {
      committedInkSurfaceHandoffRafRef.current = 0;
      processCommittedInkSurfaceHandoffsRef.current();
    });
  }

  function committedInkRetainedInvariantKey(
    released: StudioCommittedInkSurfaceCounts,
    completeGpuElementIds: ReadonlySet<string>,
    reason: string
  ): string {
    const journal = gpuLiveSourceJournalRef.current;
    return JSON.stringify([
      "studio-committed-ink-retained-v1",
      reason,
      studioRevisionProjectGenerationRef.current,
      committedInkSurfaceHandoffsRef.current[0] ?? null,
      released,
      [...completeGpuElementIds].sort(),
      liveInkOverlayRendererRef.current.settledStrokeCount,
      liveRetainedMediaOverlayRendererRef.current.settledStrokeCount,
      liveDynamicBrushOverlayRendererRef.current.settledStrokeCount,
      draftPreviewStoreRef.current.settledCount,
      pendingGpuStrokesRef.current.map((stroke) => stroke.id),
      pendingGpuDrawAuthoritiesRef.current.map((authority) => [
        authority.element.id,
        authority.gpuStrokeCount,
      ]),
      journal
        ? [journal.revision, journal.renderedPointCount, journal.identity]
        : null,
    ]);
  }

  function scheduleCommittedInkRetainedRetry(
    released: StudioCommittedInkSurfaceCounts,
    completeGpuElementIds: ReadonlySet<string>,
    reason: string
  ): void {
    if (committedInkSurfaceHandoffRafRef.current || !editorMountedRef.current) return;
    const revision = studioRevisionProjectGenerationRef.current;
    const invariantKey = committedInkRetainedInvariantKey(
      released,
      completeGpuElementIds,
      reason
    );
    const plan = planStudioCommittedInkRetainedRetry(
      committedInkRetainedRetryRef.current,
      { invariantKey, revision }
    );
    committedInkRetainedRetryRef.current = plan.state;
    if (plan.status === "schedule") {
      scheduleCommittedInkSurfaceHandoffRetry();
      return;
    }
    const warnedKey = JSON.stringify([invariantKey, revision]);
    if (committedInkRetainedWarnedKeyRef.current === warnedKey) return;
    committedInkRetainedWarnedKeyRef.current = warnedKey;
    console.warn(
      "[studio] committed-ink GPU release stayed retained after bounded recovery — original handoffs and visible authority remain installed until the invariant or scene revision changes.",
      { reason, revision, attempts: plan.state.attempts }
    );
  }

  // 전체 페이지 상태를 직접 커밋하는 헬퍼 (페이지 추가/삭제/이동용)
  function commitPages(
    nextPages: PageState[],
    options: {
      bypassReviewLock?: boolean;
      pendingStrokePolicy?: "preserve" | "drop";
    } = {}
  ): boolean {
    if (!editorMountedRef.current) return false;
    nextPages = normalizeStudioProceduralDocumentTransition(pagesHistoryRef.current[pagesHiRef.current] ?? pages, nextPages);
    const pageSetError = studioAuthoringDocumentError({ pagesList: nextPages }) ?? studioPageSetCommitAdmissionError(pagesHistoryRef.current[pagesHiRef.current] ?? pages, nextPages);
    if (pageSetError) {
      setError(pageSetError);
      return false;
    }
    if (documentSaveInFlightRef.current) {
      setError(frozenStatus6Text("studio.frozenStatus6.deferred.saveInProgress", "저장 중에는 원고를 변경할 수 없어요. 저장이 끝난 뒤 다시 시도해 주세요."));
      return false;
    }
    if (!admitStudioScopedPagesCommit({ owner: collaborationAccessRef, reportError: setError, lockMessage: collaborationLockMessage, master: masterEditMode, previous: pagesHistoryRef.current[pagesHiRef.current] ?? pages, next: nextPages, previewOnly: true })) return false;
    if (drawingRef.current || requireStudioDrawingPointerTransport(drawingPointerTransportRef).getSession()) {
      setError(frozenStatus6Text("studio.frozenStatus6.deferred.strokeInProgressPageLayout", "현재 획을 마친 뒤 페이지 구성을 변경할 수 있어요."));
      return false;
    }
    // Reject before flushing another accepted stroke or invalidating resource work. Rebasing below
    // changes element bodies only, so this is the same metadata that the final page set will carry.
    const pagesBeforeFlush = pagesHistoryRef.current[pagesHiRef.current] ?? pages;
    for (const nextPage of nextPages) {
      const admissionError = studioPageContentCommitAdmissionError(
        pagesBeforeFlush.find((page) => page.id === nextPage.id),
        nextPage, studioCrdtSceneRuntimeRef.current?.admitNativePageMutation,
      );
      if (admissionError) {
        setError(admissionError);
        return false;
      }
    }
    // Page-level operations can run in the same task as a released deferred stroke. Flush first,
    // then project that exact batch into the caller's stale render-derived page set. Most page
    // operations must preserve the just-finished ink even when they intentionally create a new
    // elements array (dialogue edit, grouping, locale switch, auto action). Explicit clear/delete
    // flows opt out below instead of accidentally classifying every new array as a deletion.
    const pendingBatch = pendingStrokeCommitsRef.current;
    if (pendingBatch && !flushPendingStrokeCommitsRef.current()) {
      setError(frozenStatus6Text("studio.frozenStatus6.deferred.commitFirstPageOp", "마지막 획을 원고에 확정하지 못해 페이지 작업을 실행하지 않았어요. 잠금·동기화 상태를 확인한 뒤 다시 시도해 주세요."));
      return false;
    }
    const currentHistory = pagesHistoryRef.current;
    const currentHistoryIndex = Math.max(
      0,
      Math.min(pagesHiRef.current, Math.max(0, currentHistory.length - 1))
    );
    const currentPages = currentHistory[currentHistoryIndex] ?? pages;
    if (pendingBatch) waitingStrokes.note(pendingBatch);
    let rebasedNextPages = waitingStrokes.carryPages(nextPages, options.pendingStrokePolicy === "drop" ? pages : undefined);
    rebasedNextPages = normalizeStudioProceduralDocumentTransition(currentPages, rebasedNextPages);
    const workAssetReason = studioAuthoringDocumentError({ pagesList: rebasedNextPages }) ?? studioWorkAssetDocumentSourceTransitionReason(
      currentPages,
      rebasedNextPages
    );
    if (workAssetReason) {
      setError(workAssetReason);
      return false;
    }
    setSharedDocumentNotice(null);
    if (!options.bypassReviewLock) {
      const changedLockedPageId = findChangedLockedPageId(currentPages, rebasedNextPages);
      if (changedLockedPageId) {
        setError(frozenStatus6Text("studio.frozenStatus6.deferred.lockedPageIncluded", "잠긴 페이지가 포함된 변경이에요. 페이지 검토에서 잠금을 해제한 뒤 다시 시도해 주세요."));
        return false;
      }
    }
    if (!advancedFillApplyingRef.current) {
      invalidateAdvancedFillWork("문서가 바뀌어 진행 중인 계산과 채우기 미리보기를 취소했어요.");
    }
    const document = studioCrdtDocumentRef.current;
    let resolvedPages = rebasedNextPages;
    if (document) {
      if (!admitStudioScopedPagesCommit({ owner: collaborationAccessRef, reportError: setError, lockMessage: collaborationLockMessage, previous: currentPages, next: rebasedNextPages }) || !publishStudioCrdtSceneTransition(currentPages, rebasedNextPages)) return false;
      resolvedPages = mergeStudioCrdtFrontier(rebasedNextPages);
    }
    coalesceKeyRef.current = null;
    const appended = appendStudioPagesHistorySnapshot(
      currentHistory,
      currentHistoryIndex,
      resolvedPages
    );
    onHistoryBranch();
    recordStudioHistoryTransition({
      mutationKind: "pages.commit",
      previousPages: currentPages,
      nextPages: resolvedPages,
      previousHistoryIndex: currentHistoryIndex,
      nextHistoryIndex: appended.historyIndex,
    });
    pagesHistoryRef.current = appended.history;
    pagesHiRef.current = appended.historyIndex;
    recordStudioHistoryJournalPages(1, appended.historyIndex);
    noteStudioHistoryRetention(appended);
    setPagesHistory(appended.history);
    setPagesHi(appended.historyIndex);
    return true;
  }
  const waitingStrokes = createStudioWaitingStrokeOrder({
    pendingStrokeCommitsRef, flushPendingStrokeCommitsRef, drawingRef, currentPageIdRef, activePageId: activePage.id, masterEditMode,
    documentSaveInFlightRef, collaborationAccessRef, pageEditLocked, pagesHistoryRef, renderedPages: pages, readPages: () => pagesHistoryRef.current[pagesHiRef.current] ?? pages,
  });
  registerStudioPendingStrokeCommitFlusher(pagesHistoryRef, () => {
    if (!editorMountedRef.current || drawingRef.current || !pendingStrokeCommitsRef.current) return;
    flushPendingStrokeCommitsRef.current();
  });
  return { ...waitingStrokes.inOrder({ commit, commitCoalesced, commitPages, expandDeferredStrokeCommitHistory }), releaseCommittedInkSurfaceCounts, scheduleCommittedInkRetainedRetry, scheduleCommittedInkSurfaceHandoffRetry };
}
