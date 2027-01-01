import type { StudioCrdtDocument } from "../../live/studio-crdt-document";
import type {
  StudioCrdtSceneGraphChangedIds,
  StudioCrdtSceneGraphFrontier,
} from "../../live/studio-crdt-history";
import type { StudioCrdtSceneGraphRuntime } from "../../live/StudioLiveCollaborationProvider";
import type { El } from "../../studio-element-model";
import type { PageState } from "../../project/page-state";

import { translateBilingualPair } from "@/shared/lib/i18n-bilingual-copy";

export { createStudioOfflineCapableResourceLeaseController } from "./createStudioOfflineCapableResourceLeaseController";

export interface StudioOfflineFrontierReconciliationInput {
  readonly runtime: StudioCrdtSceneGraphRuntime;
  readonly document: StudioCrdtDocument;
  readonly reportError: (message: string) => void;
  readonly currentHistory: PageState[][];
  readonly currentIndex: number;
  readonly frontier: StudioCrdtSceneGraphFrontier;
  readonly changedIds: StudioCrdtSceneGraphChangedIds | null;
  readonly referenceSources: ReadonlyMap<string, El>;
  readonly forceOfflineProjection?: boolean;
}

export interface StudioOfflineFrontierReconciliationResult {
  readonly history: PageState[][];
  readonly currentPages: PageState[];
}

function changedIdsAreEmpty(changedIds: StudioCrdtSceneGraphChangedIds | null): boolean {
  return changedIds !== null
    && changedIds.strokeIds.size === 0
    && changedIds.sceneElementIds.size === 0
    && changedIds.pageIds.size === 0
    && changedIds.layerGroupIds.size === 0;
}
export function studioCrdtFrontierHasWork(
  frontier: StudioCrdtSceneGraphFrontier,
  changedIds: StudioCrdtSceneGraphChangedIds | null,
  hasOfflinePending: boolean,
): boolean {
  if (hasOfflinePending) return true;
  if (changedIdsAreEmpty(changedIds)) return false;
  if (changedIds !== null) return true;
  return frontier.strokes.length > 0
    || frontier.sceneElements.length > 0
    || frontier.pages.length > 0
    || frontier.layerGroups.length > 0;
}

export function reconcileStudioOfflineCrdtFrontier({
  runtime,
  document,
  reportError,
  currentHistory,
  currentIndex,
  frontier,
  changedIds,
  referenceSources,
  forceOfflineProjection = false,
}: StudioOfflineFrontierReconciliationInput):
StudioOfflineFrontierReconciliationResult | null {
  const offlineBranch = runtime.offlineBranch ?? null;
  const hasOfflinePending = (offlineBranch?.status.pendingOperations ?? 0) > 0;
  if (!forceOfflineProjection && !studioCrdtFrontierHasWork(frontier, changedIds, hasOfflinePending)) return null;

  const reconciled = runtime.reconcileHistory(
    currentHistory,
    currentIndex,
    frontier,
    changedIds,
    referenceSources,
  );
  if (!reconciled.changed && !hasOfflinePending && !forceOfflineProjection) return null;

  const nextHistory = hasOfflinePending || forceOfflineProjection
    ? [...reconciled.history] : reconciled.history;
  let canonicalPages = reconciled.history[currentIndex] ?? [];
  if (offlineBranch && (hasOfflinePending || forceOfflineProjection)) {
    const rememberedCanonical = offlineBranch.canonicalPagesSnapshot();
    const cleanBaseline = rememberedCanonical.length > 0
      ? rememberedCanonical
      : offlineBranch.reconstructCanonicalPages(canonicalPages);
    const canonicalReconciled = runtime.reconcileHistory(
      [cleanBaseline],
      0,
      frontier,
      null,
      referenceSources,
    );
    canonicalPages = canonicalReconciled.history[0] ?? cleanBaseline;
    offlineBranch.observeCanonicalPages(canonicalPages);
    nextHistory[currentIndex] = offlineBranch.projectPages(canonicalPages);
  } else {
    offlineBranch?.observeCanonicalPages(canonicalPages);
  }
  if (offlineBranch?.status.canonicalAuthority) {
    promoteStudioOfflineBranchPending({ runtime, document, reportError });
  }
  return {
    history: nextHistory,
    currentPages: nextHistory[currentIndex] ?? [],
  };
}

export function promoteStudioOfflineBranchPending(input: {
  readonly runtime: StudioCrdtSceneGraphRuntime;
  readonly document: StudioCrdtDocument;
  readonly reportError: (message: string) => void;
}): void {
  const offlineBranch = input.runtime.offlineBranch;
  if (!offlineBranch?.status.canonicalAuthority) return;
  void offlineBranch.promotePending(
    input.document,
    input.runtime.flushAndWaitForDraftProtection,
  ).catch((cause: unknown) => {
    input.reportError(
      cause instanceof Error
        ? cause.message
        : "오프라인 변경을 정본에 합치지 못했어요.",
    );
  });
}

/**
 * Keep scene-diff planning inside the lazily loaded offline runtime. The Studio shell may delegate
 * the question, but must not pull the CRDT/Yjs scene bridge back into its static route graph.
 */
export function canMirrorStudioOfflinePendingStrokeTransition(
  runtime: StudioCrdtSceneGraphRuntime | null,
  previousPages: readonly PageState[],
  nextPages: readonly PageState[],
  pendingStrokeIds: readonly string[],
): boolean {
  return runtime?.offlineBranch?.canMirrorPendingStrokeTransition(
    previousPages,
    nextPages,
    pendingStrokeIds,
  ) ?? false;
}

export function stageStudioOfflineSceneTransition(
  runtime: StudioCrdtSceneGraphRuntime | null,
  previousPages: readonly PageState[],
  nextPages: readonly PageState[],
  reportNotice: (message: string) => void,
  reportError?: (message: string) => void,
  reportRejection?: import("../../project/studio-scene-mutation-rejection").StudioSceneMutationRejectionReporter,
): boolean | null {
  const offlineBranch = runtime?.offlineBranch ?? null;
  if (!offlineBranch?.shouldStageSceneTransition()) return null;
  const result = offlineBranch.stageSceneTransition(previousPages, nextPages);
  if (result.staged) {
    reportNotice(translateBilingualPair("studio.offlineBranch",
      "오프라인 변경은 서버 반영을 기다리고 있어요.", "Offline changes are waiting to be sent to the server."));
    return true;
  }
  if (result.unsupported.length > 0) {
    // 연결 패널에만 남기지 않고 명령을 실행한 편집기의 오류 안내에도 같은 거절 사유를 전달한다.
    reportError?.(result.unsupported.join("\n"));
    for (const code of result.rejectionCodes ?? []) reportRejection?.(code);
  }

  // A pointer-contact CRDT stream can materialize the exact completed local stroke before the
  // deferred React history commit runs. The lazy runtime reports an empty, supported transition so
  // this host can accept the history boundary without importing the heavy scene planner itself.
  return result.operations === 0 && result.unsupported.length === 0;
}


export function studioOfflineDocumentFrontier(document: StudioCrdtDocument): StudioCrdtSceneGraphFrontier {
  return { strokes: document.getStrokes({ includeDeleted: true }),
    sceneElements: document.getSceneElements({ includeDeleted: true }),
    pages: document.getPages(true), layerGroups: document.getLayerGroups({ includeDeleted: true }) };
}

export function subscribeStudioOfflineDocumentFrontier(
  document: StudioCrdtDocument,
  localOrigin: unknown,
  listener: (frontier: StudioCrdtSceneGraphFrontier, changedIds: StudioCrdtSceneGraphChangedIds) => void,
): () => void {
  return document.subscribeChanges((change) => listener({
    strokes: change.snapshot.strokes, sceneElements: change.snapshot.sceneElements,
    pages: change.snapshot.pages, layerGroups: change.snapshot.layerGroups,
  }, { strokeIds: change.changedStrokeIds, sceneElementIds: change.changedSceneElementIds,
    pageIds: change.changedPageIds, layerGroupIds: change.changedLayerGroupIds }), {
    includeOrigin: (origin) => origin !== localOrigin,
    includeChange: ({ changedStrokeIds, changedSceneElementIds, changedPageIds, changedLayerGroupIds }) =>
      changedStrokeIds.size > 0 || changedSceneElementIds.size > 0
      || changedPageIds.size > 0 || changedLayerGroupIds.size > 0,
    snapshotFields: ["strokes", "sceneElements", "pages", "layerGroups"] as const,
  });
}
